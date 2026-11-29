// Coherence of the figures (R8, record 0108).
import { describe, expect, it } from "vitest";
import type { PMNode } from "@scidesk/formats";
import { MemoryFs } from "../src/fs.ts";
import { createDemoProject } from "../src/demo.ts";
import { loadProject, saveDocument } from "../src/project.ts";
import { checkArticle } from "../src/checks.ts";
import { abstractNumberWarnings, numbersIn, parseNumber, tableNumberWarnings, textNumberWarnings } from "../src/numbers.ts";

const codes = (text: string, lang = "es") => textNumberWarnings(text, lang, undefined, "x").map((w) => w.code);

describe("numbers as written", () => {
  it("reads them in the block's language", () => {
    expect(parseNumber("38,5", "es")).toBe(38.5);
    expect(parseNumber("1.234", "es")).toBe(1234);
    expect(parseNumber("1.234,5", "es")).toBe(1234.5);
    expect(parseNumber("0.048", "es")).toBe(0.048);
    expect(parseNumber("5.1", "es")).toBe(5.1);
    expect(parseNumber("38.5", "en")).toBe(38.5);
    expect(parseNumber("1,234", "en")).toBe(1234);
    expect(parseNumber(".05", "en")).toBe(0.05);
    expect(parseNumber("−0,5", "es")).toBe(-0.5);
  });

  it("finds the numbers of a text, not inside words nor the 95 of a confidence interval", () => {
    const n = numbersIn("El DAS28-VSG bajó de 5,1 a 2,6 (IC 95 %: 2,2-3,0) en 120 pacientes; IL-6 normal.", "es").map((x) => x.value);
    expect(n).toEqual([5.1, 2.6, 2.2, 3, 120]);
  });
});

describe("in a block of text", () => {
  it("finds a percentage that does not match its n/N", () => {
    expect(codes("Respondieron 45/120 (38,5 %).")).toEqual(["percent-mismatch"]);
    const w = textNumberWarnings("Respondieron 45/120 (38,5 %).", "es", undefined, "x")[0];
    expect(w.params).toMatchObject({ computed: "37,5", written: "38,5" });
    expect(codes("Respondieron 45/120 (37,5 %) y 45 de 120 (38 %).")).toEqual([]);
    expect(codes("45 of 120 patients (37.5%) responded; 7/9 (77.7%) did not.", "en")).toEqual([]);
    expect(codes("45 of 120 (40%) responded.", "en")).toEqual(["percent-mismatch"]);
  });

  it("finds confidence intervals reversed or without their estimate", () => {
    expect(codes("HR 0,65 (IC 95 %: 0,48-0,88)")).toEqual([]);
    expect(codes("OR 1.8 (95% CI 1.2 to 2.6)", "en")).toEqual([]);
    expect(codes("OR 1.8 (95% CI, 1.2, 2.6)", "en")).toEqual([]);
    expect(codes("HR 0,65 (IC 95 %: 0,88-0,48)")).toEqual(["ci-reversed"]);
    expect(codes("HR 0,95 (IC del 95 %: 0,48–0,88)")).toEqual(["ci-outside"]);
    expect(codes("una diferencia de −0,5 (IC 95 %: −0,9 a −0,1)")).toEqual([]);
    expect(codes("38,5 % (IC 95 %: 30,1-47,2 %)")).toEqual([]);
    // as GRADE writes them: units, and "fewer" or "more" for each bound
    expect(codes("(DM 0 puntos; IC95% −1,04 a 1,04)")).toEqual([]);
    expect(codes("(MD 2,1 puntos menos; IC95% 2,65 menos a 1,55 menos)")).toEqual([]);
    expect(codes("(MD 26 puntos; IC95% 16,26 a 35,74)")).toEqual([]);
    expect(codes("una diferencia media de 2804,7 UI/L entre grupos (IC95% 6102,4 menos a 493 más)")).toEqual([]);
    expect(codes("(MD 19 U/L menos; IC95% 6,25 menos a 44,95 más)")).toEqual(["ci-outside"]);
    expect(codes("(MD 1.2 points fewer; 95% CI 2.0 fewer to 0.4 fewer)", "en")).toEqual([]);
  });

  it("finds impossible p values", () => {
    expect(codes("p = 0,000")).toEqual(["p-value"]);
    expect(codes("P = 1.2", "en")).toEqual(["p-value"]);
    expect(codes("p < 0,001; p = 0,04; P = .05; pH = 7,4")).toEqual([]);
  });
});

describe("in a table", () => {
  const cell = (type: string, text: string, id: string): PMNode => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [{ type: "paragraph", attrs: { id }, content: [{ type: "text", text }] }] });
  const text = (n: PMNode): string => n.type === "text" ? n.text ?? "" : (n.content ?? []).map(text).join("");
  const table = (rows: [string, string, string][]): PMNode => ({
    type: "tablePart", attrs: { id: "t-aaaaaaaaaa" },
    content: [{ type: "table", content: rows.map((r, i) => ({ type: "tableRow", content: r.map((c, j) => cell(i === 0 ? "tableHeader" : "tableCell", c, `b-${i}${j}aaaaaaaa`)) })) }],
  });
  it("checks the n (%) cells against the total of their column", () => {
    const t = table([["Variable", "Tratados (n = 60)", "Control (n = 60)"], ["Mujeres, n (%)", "43 (71,7)", "40 (60,0)"], ["Edad, media (DE)", "54,1 (9,8)", "53,0 (10,2)"]]);
    const w = tableNumberWarnings(t, "tables/tabla-1.scitable", "es", text);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ code: "percent-mismatch", params: { n: "40", total: "60", computed: "66,7" }, where: { path: "tables/tabla-1.scitable", block: "b-12aaaaaaaa" } });
  });
});

describe("the abstract", () => {
  const body = "Se incluyeron 120 pacientes con artritis reumatoide de inicio. ".repeat(6) + "La mediana del DAS28-VSG bajó de 5,1 a 2,6 al año.";
  it("finds figures of the abstract that are not in the text, and abstracts in two languages that differ", () => {
    const w = abstractNumberWarnings({
      abstracts: [
        { lang: "es", blocks: [{ id: "b-es", text: "En 120 pacientes, el DAS28-VSG bajó de 5,1 a 2,8 a los 12 meses." }] },
        { lang: "en", blocks: [{ id: "b-en", text: "In 120 patients, DAS28-ESR fell from 5.1 to 2.6 at 12 months." }] },
      ],
      body, methods: "Se incluyeron 120 pacientes.", firstTableHeader: "Total (n = 120)", lang: "es",
    });
    expect(w.filter((x) => x.code === "abstract-number").map((x) => x.params.value)).toEqual(["2,8", "12", "12"]);
    expect(w.filter((x) => x.code === "abstract-translation").map((x) => `${x.params.lang}:${x.params.value}`)).toEqual(["es:2,8", "en:2.6"]);
    expect(w.some((x) => x.code === "sample-size")).toBe(false);
  });

  it("finds sample sizes that do not agree, adding up the groups of the first table", () => {
    const run = (header: string, methods = "Se incluyeron 118 pacientes.") => abstractNumberWarnings({
      abstracts: [{ lang: "es", blocks: [{ id: "b", text: "Estudiamos 120 pacientes." }] }], body, methods, firstTableHeader: header, lang: "es",
    }).filter((x) => x.code === "sample-size");
    expect(run("Total (n = 120)")[0].params).toEqual({ abstract: "120", methods: "118", table: "120" });
    expect(run("A (n = 60) B (n = 60)", "Se incluyeron 120 pacientes.")).toEqual([]);
  });
});

describe("in the checks", () => {
  it("are warnings of the demo, each with its place", async () => {
    const fs = new MemoryFs();
    await createDemoProject(fs, "demo", { parts: true });
    const p = await loadProject(fs);
    const art = p.articles[0];
    const body = structuredClone(art.documents.get("manuscript/article.scidoc")!);
    const content = (body.doc as PMNode).content!;
    const methods = content.findIndex((n) => n.attrs?.role === "methods");
    content.splice(methods + 1, 1, { type: "paragraph", attrs: { id: "b-numbers01", lang: null }, content: [{ type: "text", text: "Respondieron 45/120 (38,5 %), con p = 0,000." }] });
    await saveDocument(p, art, "manuscript/article.scidoc", body);
    const r = checkArticle(p, art.folder);
    const mine = r.warnings.filter((w) => w.where?.block === "b-numbers01").map((w) => w.code);
    expect(mine).toEqual(["percent-mismatch", "p-value"]);
    // the demo's table is right: 86/120 is 71,7 %
    expect(r.warnings.some((w) => w.code === "percent-mismatch" && w.where?.path.startsWith("tables/"))).toBe(false);
  });
});
