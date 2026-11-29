// Abbreviations (R11, record 0109): definitions, uses, checks by scope and the legend of each table.
import { describe, expect, it } from "vitest";
import type { PMNode } from "@scidesk/formats";
import { MemoryFs } from "../src/fs.ts";
import { createDemoProject } from "../src/demo.ts";
import { loadProject, saveDocument } from "../src/project.ts";
import { checkArticle } from "../src/checks.ts";
import { abbreviationReport, abbreviationsIn, findDefinitions, legendLine, legendOf, longFormFor, looksLikeAbbreviation } from "../src/abbreviations.ts";

describe("what an abbreviation is", () => {
  it("looks like one: capitals for the most part, not a Roman numeral nor a word in capitals", () => {
    for (const t of ["PCR", "DAS28", "IgG", "TNFα", "COVID-19", "CI", "DM", "MD", "IL-6", "EdVS", "mRNA"]) expect(looksLikeAbbreviation(t), t).toBe(true);
    for (const t of ["II", "IV", "pH", "Hola", "A", "CRÍTICO", "IMPORTANTE", "MODERADA"]) expect(looksLikeAbbreviation(t), t).toBe(false);
  });

  it("is found in a text, whole or by its parts, and in the singular", () => {
    const shorts = (t: string, known: string[] = []) => abbreviationsIn(t, (s) => known.includes(s)).map((x) => x.short);
    expect(shorts("La IL-6 y el anti-TNF bajaron con los DMARDs; Anti-CD20 también.")).toEqual(["IL-6", "TNF", "DMARD", "CD20"]);
    expect(shorts("El DAS28-VSG bajó.", ["DAS28", "VSG"])).toEqual(["DAS28", "VSG"]);
    expect(shorts("El DAS28-VSG bajó.")).toEqual(["DAS28-VSG"]);
    // what journals take without a definition
    expect(shorts("El ADN y el VIH, en 3 UI/L.")).toEqual([]);
  });
});

describe("definitions", () => {
  it("finds the long form letter by letter (Schwartz and Hearst)", () => {
    expect(longFormFor("PCR", "Se midió la proteína C reactiva")).toBe("proteína C reactiva");
    expect(longFormFor("VSG", "y la velocidad de sedimentación globular")).toBe("velocidad de sedimentación globular");
    expect(longFormFor("DAS28", "the Disease Activity Score 28")).toBe("Disease Activity Score 28");
    expect(longFormFor("PCR", "la cifra de leucocitos")).toBeNull();
  });

  it("finds 'long form (SHORT)', 'SHORT (long form)' and, when the letters do not match, a guess", () => {
    const d = findDefinitions("Con artritis reumatoide (AR) y DAS28 (Disease Activity Score 28), y fármacos antirreumáticos modificadores de la enfermedad (DMARDs).");
    expect(d.map((x) => [x.short, x.long, x.guessed])).toEqual([
      ["AR", "artritis reumatoide", false],
      ["DAS28", "Disease Activity Score 28", false],
      ["DMARD", "antirreumáticos modificadores de la enfermedad", true],
    ]);
    // a parenthesis that is not a definition
    expect(findDefinitions("Se midieron enzimas musculares (CPK) en el segundo investigador (AG).")).toEqual([]);
    expect(findDefinitions("En 120 pacientes (n = 120) del grupo A (IC 95 %: 1-2).")).toEqual([]);
  });

  it("reads a table's legend and where it ends, and writes one", () => {
    expect(legendOf("PCR: proteína C reactiva; VSG: velocidad de sedimentación globular.")?.items).toEqual(new Map([["PCR", "proteína C reactiva"], ["VSG", "velocidad de sedimentación globular"]]));
    expect(legendOf("Abreviaturas: DE, desviación estándar; RIC, rango intercuartílico.")?.items.get("RIC")).toBe("rango intercuartílico");
    const merged = "CI: Intervalo de confianza; MD: Diferencia media a. Los grupos eran similares.";
    const l = legendOf(merged)!;
    expect(l.items.get("MD")).toBe("Diferencia media");
    expect(merged.slice(l.end).trim()).toBe("a. Los grupos eran similares.");
    expect(legendOf("Mediana (rango intercuartílico).")).toBeNull();
    expect(legendOf("a. No existe grupo de comparación.")).toBeNull();
    expect(legendLine(["VSG", "PCR", "RIC"], (s) => ({ PCR: "proteína C reactiva", VSG: "velocidad de sedimentación globular" } as Record<string, string>)[s], "es"))
      .toBe("PCR: proteína C reactiva; RIC: XX; VSG: velocidad de sedimentación globular.");
  });
});

const p = (id: string, text: string): PMNode => ({ type: "paragraph", attrs: { id }, content: [{ type: "text", text }] });
const h = (id: string, text: string, role: string): PMNode => ({ type: "heading", attrs: { id, level: 1, role }, content: [{ type: "text", text }] });
const text = (n: PMNode): string => (n.type === "text" ? n.text ?? "" : (n.content ?? []).map(text).join(""));

describe("the checks of an article", () => {
  const table = (notes: string[]): PMNode => ({
    type: "tablePart", attrs: { id: "t-aaaaaaaaaa" },
    content: [
      { type: "tableCaption", attrs: { id: "b-cap0000000" }, content: [{ type: "text", text: "Actividad por grupo" }] },
      { type: "table", attrs: { id: "b-tab0000000" }, content: [{ type: "tableRow", content: [{ type: "tableCell", attrs: {}, content: [p("b-cel0000000", "PCR, mg/L; VSG, mm/h; RIC")] }] }] },
      ...notes.map((t, i) => ({ type: "tableNote", attrs: { id: `n-note00000${i}`, kind: "general" }, content: [{ type: "text", text: t }] })),
    ],
  });
  const run = (body: PMNode[], abstract?: PMNode) => abbreviationReport({ tree: { type: "doc", content: body }, abstract, partPath: () => "tables/tabla-1.scitable", numbers: new Map([["t-aaaaaaaaaa", 1]]), lang: "es", text });

  it("finds what is used before its definition, never defined, defined and never used, and defined twice", () => {
    const r = run([
      h("b-h1", "Introducción", "introduction"),
      p("b-1", "La PCR sube en la artritis reumatoide (AR)."),
      p("b-2", "Medimos la proteína C reactiva (PCR) y la velocidad de sedimentación globular (VSG)."),
      p("b-3", "La AR y la PCR se asociaron con el HAQ. De nuevo, la artritis reumatoide (AR) es frecuente."),
      h("b-h2", "Agradecimientos", "acknowledgements"),
      p("b-4", "A la SER y al Dr. JM."),
    ]);
    const codes = r.warnings.map((w) => `${w.code}:${w.params.short}`).sort();
    expect(codes).toEqual(["abbr-before:PCR", "abbr-repeated:AR", "abbr-undefined:HAQ", "abbr-unused:VSG"]);
    expect(r.warnings.find((w) => w.code === "abbr-before")!.where).toEqual({ path: "manuscript/article.scidoc", block: "b-1" });
    expect(r.list.map((a) => [a.short, a.long, a.uses])).toEqual([["AR", "artritis reumatoide", 1], ["HAQ", null, 1], ["PCR", "proteína C reactiva", 2], ["VSG", "velocidad de sedimentación globular", 0]]);
  });

  it("checks each abstract on its own", () => {
    const abstract: PMNode = { type: "doc", content: [{ type: "abstractSection", attrs: { id: "b-abs", lang: "es" }, content: [p("b-a1", "La PCR bajó.")] }] };
    const r = run([p("b-1", "Medimos la proteína C reactiva (PCR). La PCR bajó.")], abstract);
    expect(r.warnings.map((w) => `${w.code}:${w.params.scope}`)).toEqual(["abbr-undefined:abstract"]);
  });

  it("asks each table for its legend, with what the text defines, and keeps it up to date", () => {
    const body = [p("b-1", "Medimos la proteína C reactiva (PCR) y la velocidad de sedimentación globular (VSG): PCR y VSG.")];
    const none = run([...body, table([])]).warnings.find((w) => w.code === "abbr-legend")!;
    expect(none.params).toMatchObject({ kind: "table", number: 1, missing: "PCR, RIC, VSG", unknown: "RIC", note: "", line: "PCR: proteína C reactiva; RIC: XX; VSG: velocidad de sedimentación globular." });
    // a legend with what the table no longer uses, and what followed it in the note is kept
    const stale = run([...body, table(["PCR: proteína C reactiva; DE: desviación estándar; RIC: rango intercuartílico; VSG: velocidad. a. Datos sintéticos."])]).warnings.find((w) => w.code === "abbr-legend")!;
    expect(stale.params).toMatchObject({ missing: "", stale: "DE", note: "n-note000000", line: "PCR: proteína C reactiva; RIC: rango intercuartílico; VSG: velocidad. a. Datos sintéticos." });
    // complete: nothing to say
    expect(run([...body, table(["PCR: proteína C reactiva; RIC: rango intercuartílico; VSG: velocidad."])]).warnings.filter((w) => w.code === "abbr-legend")).toEqual([]);
  });

  it("are in the demo's checks, with its table's legend", async () => {
    const fs = new MemoryFs();
    await createDemoProject(fs, "demo", { parts: true });
    const pr = await loadProject(fs);
    const art = pr.articles[0];
    const r = checkArticle(pr, art.folder);
    // the demo's table explains DAS28-VSG in its general note; its figure uses it without a legend
    expect(r.abbreviations.find((a) => a.short === "DAS28-VSG")?.long).toContain("índice de actividad");
    expect(r.warnings.filter((w) => w.code === "abbr-legend").map((w) => w.params.kind)).toEqual(["figure"]);
    // a new abbreviation in the text, never defined
    const body = structuredClone(art.documents.get("manuscript/article.scidoc")!);
    const content = (body.doc as PMNode).content!;
    content.splice(content.findIndex((n) => n.attrs?.role === "methods") + 1, 1, p("b-numbers01", "Se midió el HAQ al inicio y el HAQ al año."));
    await saveDocument(pr, art, "manuscript/article.scidoc", body);
    expect(checkArticle(pr, art.folder).warnings.find((w) => w.code === "abbr-undefined")).toMatchObject({ params: { short: "HAQ", count: 2 }, where: { block: "b-numbers01" } });
  });
});
