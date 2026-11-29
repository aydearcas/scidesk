// The adaptation to a journal (record 0107): what the export applies by itself and what the
// author has to do, before and after using the journal.
import { describe, expect, it } from "vitest";
import type { JournalProfileFile, PMNode } from "@scidesk/formats";
import { MemoryFs } from "../src/fs.ts";
import { createDemoProject } from "../src/demo.ts";
import { loadProject } from "../src/project.ts";
import { readAsset } from "../src/node-fs.ts";
import { addArticleTranslation, adaptationReport } from "../src/adaptation.ts";
import { newProfile, setArticleJournal } from "../src/journal-profiles.ts";
import { JOURNAL_CATALOG, translationBlocks } from "../src/new-article.ts";

const rc = async () => JSON.parse(await readAsset("journals/reumatologia-clinica.json")) as JournalProfileFile;
const demo = async () => { const fs = new MemoryFs(); await createDemoProject(fs, "demo", { parts: true }); return loadProject(fs); };
const codes = (r: ReturnType<typeof adaptationReport>, what: "applied" | "tasks") => r[what].map((x) => x.code);
const readStyle = async (f: string) => readAsset(`styles/${f}`);

describe("adaptation report", () => {
  it("previews Reumatología Clínica for an article without journal, writing nothing", async () => {
    const p = await demo();
    const art = p.articles[0];
    const r = adaptationReport(p, art.folder, await rc());
    expect(art.article.journal).toBeNull();
    expect(p.journals.has("reumatologia-clinica")).toBe(false);
    expect(r).toMatchObject({ current: false, comparedWith: null, articleType: "original", typeName: "Original" });
    expect(codes(r, "applied")).toEqual(expect.arrayContaining(["style", "format", "figure-captions", "image-metadata", "blinded", "title-page"]));
    expect(r.applied.find((a) => a.code === "format")!.params).toMatchObject({ size: 12, lineSpacing: 2, margin: 2.5, pageNumbers: true });
    // what the author has to do, with where to go
    expect(codes(r, "tasks")).toEqual(expect.arrayContaining(["missing-declaration", "title-also", "abstract-also", "abstract-sections", "figure-format", "elsewhere", "optional-document"]));
    const sections = r.tasks.find((t) => t.code === "abstract-sections")!;
    expect(sections.params.expected).toBe("Antecedentes y objetivo · Pacientes o Materiales y métodos · Resultados · Discusión y Conclusiones");
    expect(sections.where?.path).toBe("manuscript/abstract.scidoc");
    expect(r.tasks.find((t) => t.code === "figure-format")!.params).toMatchObject({ number: 1, format: "SVG" });
    expect(r.tasks.find((t) => t.code === "missing-declaration")!.check).toBe(true);
    // blocking first, information last
    expect(r.tasks[0].level).toBe("blocking");
    expect(r.tasks.at(-1)!.level).toBe("info");
  });

  it("says what is new compared with the current journal", async () => {
    const p = await demo();
    const art = p.articles[0];
    await setArticleJournal(p, art.folder, await rc(), readStyle);
    const same = adaptationReport(p, art.folder, p.journals.get("reumatologia-clinica")!);
    expect(same.current).toBe(true);
    expect(same.tasks.every((t) => !t.fresh)).toBe(true);
    // a stricter limit in the form, before saving it, is a task at once
    const edited = structuredClone(p.journals.get("reumatologia-clinica")!);
    edited.articleTypes.find((t) => t.articleType === "original")!.limits.words = { value: 10, source: "guide" };
    expect(adaptationReport(p, art.folder, edited).tasks.find((t) => t.code === "word-limit")).toMatchObject({ level: "blocking", check: true });
    // another journal: The Lancet with only its style
    const lancet = newProfile({ title: "The Lancet", from: JOURNAL_CATALOG.find((j) => j.id === "the-lancet") });
    const other = adaptationReport(p, art.folder, lancet);
    expect(other.comparedWith).toBe("Reumatología Clínica");
    expect(other.tasks.find((t) => t.code === "type-missing")).toMatchObject({ fresh: true, params: { type: "original" } });
    // the article has the previous journal's style: it follows the new one
    expect(other.applied.find((a) => a.code === "style")!.params).toMatchObject({ follows: true, from: "Reumatología Clínica" });
    // what Reumatología Clínica asked and The Lancet does not is gone
    expect(codes(other, "tasks")).not.toContain("abstract-also");
    expect(codes(other, "applied")).not.toContain("blinded");
  });

  it("keeps a style the user chose as a task, and finds a letter without its opening", async () => {
    const p = await demo();
    const art = p.articles[0];
    await setArticleJournal(p, art.folder, await rc(), readStyle);
    // the user chooses another style afterwards
    art.article = { ...art.article, citationStyle: { id: "http://www.zotero.org/styles/apa" } };
    const r = adaptationReport(p, art.folder, p.journals.get("reumatologia-clinica")!);
    expect(r.tasks.find((t) => t.code === "own-style")!.params).toMatchObject({ journalStyle: "Reumatología Clínica" });
    expect(codes(r, "applied")).not.toContain("style");

    const fs = new MemoryFs();
    await createDemoProject(fs, "demo", { letter: true });
    const q = await loadProject(fs);
    const letter = q.articles.find((a) => a.article.articleType === "letter")!;
    const profile = await rc();
    profile.articleTypes.find((t) => t.articleType === "letter")!.opening = { value: "Dear Editor", source: "guide" };
    const lr = adaptationReport(q, letter.folder, profile);
    expect(lr.tasks.find((t) => t.code === "opening")!.params.opening).toBe("Dear Editor");
    expect(codes(lr, "tasks")).not.toContain("abstract-sections");
  });

  it("gives the title and abstract of one more language, and keeps the language", async () => {
    const profile = await rc();
    const { title, abstract } = translationBlocks({ lang: "en", articleType: "original", journal: profile });
    expect(title).toMatchObject({ type: "title", attrs: { lang: "en" } });
    expect(abstract!.attrs!.lang).toBe("en");
    const headings = (abstract!.content as PMNode[]).filter((n) => n.type === "heading").map((n) => n.content![0].text);
    expect(headings).toHaveLength(4);
    expect(translationBlocks({ lang: "en", articleType: "letter", journal: profile }).abstract).toBeNull();

    const p = await demo();
    const art = p.articles[0];
    await addArticleTranslation(p, art.folder, "en");
    await addArticleTranslation(p, art.folder, "en-GB");
    expect(art.article.translations).toEqual(["en"]);
    // with the English title and abstract in the text, those tasks are gone
    const body = structuredClone(art.documents.get("manuscript/article.scidoc")!.doc as PMNode);
    body.content!.splice(1, 0, { ...title, content: [{ type: "text", text: "A title" }] });
    const abs = structuredClone(art.documents.get("manuscript/abstract.scidoc")!.doc as PMNode);
    abs.content!.push(abstract!);
    const r = adaptationReport(p, art.folder, profile, { "manuscript/article.scidoc": body, "manuscript/abstract.scidoc": abs });
    expect(codes(r, "tasks")).not.toContain("title-also");
    expect(codes(r, "tasks")).not.toContain("abstract-also");
    // its keyword is still empty
    expect(codes(r, "tasks")).toContain("keywords-also");
  });
});
