// The package for an LLM that fills a journal profile, and its answer (record 0106).
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { validate, type JournalProfileFile } from "@scidesk/formats";
import { newProfile } from "../src/journal-profiles.ts";
import { changedData, cleanProfile, journalPackageFiles, journalPackageZip, readJournalResponse, ResponseError, type ResponseIssue } from "../src/llm-journal.ts";

const base = () => newProfile({ title: "Journal of Imaginary Rheumatology", guideUrl: "https://example.org/authors", lang: "en" });

describe("the package", () => {
  it("lists every file, level 0, with the guide only when there is one", () => {
    const { manifest, files } = journalPackageFiles(base(), { lang: "es" });
    expect(manifest).toMatchObject({ format: "scidesk-llm-package", kind: "journal-profile", level: 0, lang: "es", response: { file: "response.json" } });
    expect(validate("llm-package", manifest)).toEqual([]);
    expect(files.map((f) => f.path)).toEqual(["INSTRUCCIONES.md", "context/profile.json", "context/vocabulary.md", "schema/response.schema.json"]);
    expect(files[0].text).toContain(manifest.id);
    expect(files[0].text).toContain("https://example.org/authors");
    const withGuide = journalPackageFiles(base(), { lang: "en", guide: "Original articles: up to 3000 words." });
    expect(withGuide.files.map((f) => f.path)).toContain("context/guide.txt");
    expect(withGuide.files[0].path).toBe("INSTRUCTIONS.md");
    expect(withGuide.manifest.contents.map((c) => c.path)).toEqual(withGuide.files.map((f) => f.path));
  });

  it("zips the manifest and the files", async () => {
    const { bytes, manifest } = await journalPackageZip(base(), { lang: "en", guide: "Guide" });
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort()).toEqual(["INSTRUCTIONS.md", "context/guide.txt", "context/profile.json", "context/vocabulary.md", "manifest.json", "schema/response.schema.json"]);
    expect(JSON.parse(await zip.files["manifest.json"].async("string")).id).toBe(manifest.id);
    const schema = JSON.parse(await zip.files["schema/response.schema.json"].async("string"));
    expect(schema.$id).toBe("https://scidesk.app/schema/v1/llm-response-journal-profile.schema.json");
  });
});

/** An answer as an LLM might give it: mostly right, with the usual slips. */
function answer(b: JournalProfileFile, id: string) {
  return {
    format: "scidesk-llm-response", kind: "journal-profile", package: id,
    profile: {
      ...b,
      id: "something-else",
      journal: { ...b.journal, issnPrint: { value: "1234-567", source: "guide" }, publisher: { value: "Imaginary Press", source: "guide", quote: "Published by Imaginary Press." } },
      citationStyle: { value: { id: "http://www.zotero.org/styles/journal-of-imaginary-rheumatology" }, source: "guide" },
      articleTypes: [
        { articleType: "original", journalName: { en: "Original article" }, limits: { words: { value: 3000, source: "guide", quote: "Original articles should not exceed 3000 words." }, references: { value: "40 references", source: "guide" } } },
        { articleType: "editorial", journalName: { en: "Editorial" }, limits: {} },
        { articleType: "letter", journalName: { en: "Letter" }, limits: { words: { value: 600 } } },
      ],
      review: { blind: { value: "triple", source: "guide" }, separateTitlePage: { value: true, source: "guide" } },
      confidence: "high",
      notes: [{ value: "Highlights are encouraged.", source: "guide" }],
    },
    notes: ["The guide does not give the abstract's length."],
  };
}

describe("reading the answer", () => {
  it("keeps what is valid and drops the rest, saying what", async () => {
    const b = base();
    const r = await readJournalResponse(JSON.stringify(answer(b, "11111111-1111-4111-8111-111111111111")), b, "11111111-1111-4111-8111-111111111111");
    expect(validate("journal-profile", r.profile)).toEqual([]);
    expect(r.profile.id).toBe(b.id);
    expect(r.profile.journal.publisher?.value).toBe("Imaginary Press");
    expect(r.profile.journal.issnPrint).toBeUndefined();
    expect(r.profile.citationStyle).toEqual(b.citationStyle);
    expect(r.profile.articleTypes.map((t) => t.articleType)).toEqual(["original", "letter"]);
    expect(r.profile.articleTypes[0].limits.words?.value).toBe(3000);
    expect(r.profile.articleTypes[0].limits.references).toBeUndefined();
    // a datum without its source gets the guide
    expect(r.profile.articleTypes[1].limits.words).toEqual({ value: 600, source: "guide" });
    // a review that is not one of the four goes whole
    expect(r.profile.review).toBeUndefined();
    expect(r.notes).toEqual(["The guide does not give the abstract's length."]);
    const codes = (c: ResponseIssue["code"]) => r.issues.filter((i) => i.code === c).map((i) => i.path);
    expect(codes("unknown-key")).toContain("/confidence");
    expect(codes("kept-style")).toEqual(["/citationStyle"]);
    expect(codes("dropped")).toEqual(expect.arrayContaining(["/journal/issnPrint", "/articleTypes/1", "/review"]));
  });

  it("reads a chat answer with the JSON in a code block, a bare profile and a ZIP", async () => {
    const b = base();
    const json = JSON.stringify(answer(b, "11111111-1111-4111-8111-111111111111"), null, 2);
    const chat = `Here is the profile:\n\n\`\`\`json\n${json}\n\`\`\`\n\nLet me know if you need anything else.`;
    expect((await readJournalResponse(chat, b)).profile.journal.publisher?.value).toBe("Imaginary Press");
    const bare = { ...b, journal: { ...b.journal, homepage: { value: "https://example.org", source: "guide" } } };
    expect((await readJournalResponse(JSON.stringify(bare), b)).profile.journal.homepage?.value).toBe("https://example.org");
    const zip = new JSZip();
    zip.file("manifest.json", "{}");
    zip.file("response.json", json);
    const bytes = await zip.generateAsync({ type: "uint8array" });
    expect((await readJournalResponse(bytes, b)).profile.journal.publisher?.value).toBe("Imaginary Press");
  });

  it("says when the answer is for another package, and refuses one without a profile", async () => {
    const b = base();
    const r = await readJournalResponse(JSON.stringify(answer(b, "22222222-2222-4222-8222-222222222222")), b, "11111111-1111-4111-8111-111111111111");
    expect(r.issues.some((i) => i.code === "other-package")).toBe(true);
    await expect(readJournalResponse("I could not open the guide, sorry.", b)).rejects.toBeInstanceOf(ResponseError);
    await expect(readJournalResponse(JSON.stringify({ hello: 1 }), b)).rejects.toThrow(/no journal profile/);
  });

  it("keeps the form's name, style and languages when the answer breaks them", () => {
    const b = base();
    const issues: ResponseIssue[] = [];
    const p = cleanProfile({ journal: { title: { value: 7 } }, languages: { value: { manuscript: [] }, source: "guide" }, articleTypes: "none" }, b, issues);
    expect(p.journal.title).toEqual(b.journal.title);
    expect(p.languages).toEqual(b.languages);
    expect(p.articleTypes).toEqual([]);
    expect(validate("journal-profile", p)).toEqual([]);
  });
});

describe("what to review", () => {
  it("lists the new and changed data, matching article types by kind", () => {
    const b = base();
    b.articleTypes = [
      { articleType: "letter", journalName: { en: "Letter" }, limits: { words: { value: 500, source: "guide" } } },
      { articleType: "original", journalName: { en: "Original" }, limits: { words: { value: 3000, source: "guide" } } },
    ];
    const next: JournalProfileFile = structuredClone(b);
    next.articleTypes = [
      { articleType: "original", journalName: { en: "Original" }, limits: { words: { value: 3000, source: "guide", quote: "3000 words" }, references: { value: 40, source: "guide" } } },
      { articleType: "letter", journalName: { en: "Letter" }, limits: { words: { value: 600, source: "guide" } } },
    ];
    next.journal.publisher = { value: "Imaginary Press", source: "guide" };
    expect(changedData(b, next)).toEqual([
      { path: "/journal/publisher" },
      { path: "/articleTypes/0/limits/references" },
      { path: "/articleTypes/1/limits/words", before: 500 },
    ]);
  });
});
