// Numeric format and the order of tables and figures (PLAN 5.8, record 0110).
import { describe, expect, it } from "vitest";
import type { PMNode } from "@scidesk/formats";
import { MemoryFs } from "../src/fs.ts";
import { createDemoProject } from "../src/demo.ts";
import { loadProject, saveDocument } from "../src/project.ts";
import { checkArticle } from "../src/checks.ts";
import { decimalForm, formatFixes, formatTokens, numberFormatWarnings } from "../src/number-format.ts";
import { handMentions, orderWarnings } from "../src/part-order.ts";

const forms = (text: string, lang: string, feature: string) => formatTokens(text, lang).filter((t) => t.feature === feature).map((t) => t.form);
/** The text with the edits of `formatFixes` made. */
const fix = (text: string, lang: string, feature: Parameters<typeof formatFixes>[2], from: string, to: string) =>
  formatFixes(text, lang, feature, from, to).reverse().reduce((t, e) => t.slice(0, e.index) + e.text + t.slice(e.index + e.length), text);

describe("the decimal separator", () => {
  it("tells a decimal from thousands, in each language", () => {
    expect(decimalForm("2,5", "es")).toBe("comma");
    expect(decimalForm("0,001", "es")).toBe("comma");
    expect(decimalForm("2.5", "es")).toBe("point");
    expect(decimalForm("0.500", "es")).toBe("point");
    expect(decimalForm("1.500", "es")).toBeNull(); // thousands
    expect(decimalForm("1,500", "en")).toBeNull();
    expect(decimalForm("1,5", "en")).toBe("comma");
    expect(decimalForm("1,234.5", "en")).toBe("point");
    expect(decimalForm("1.234,5", "es")).toBe("comma");
    expect(decimalForm("1.234.567", "es")).toBeNull();
  });

  it("leaves out what is not a quantity", () => {
    const t = "Véase el apartado 2.1, la versión 3.2 y la tabla 2.1; con Review Manager 5.4 y RoB 2.0, el 12.05.2020, doi 10.1016/j.x.";
    expect(forms(t, "es", "decimal")).toEqual([]);
    expect(forms("3.1. Magnitud del problema", "es", "decimal")).toEqual([]);
    expect(forms("OR = 5.7; IC95%: 3.8–7.9", "es", "decimal")).toEqual(["point", "point", "point"]);
  });

  it("is written the other way by swapping the separators", () => {
    expect(fix("OR = 5.7; 1,234.5 casos", "es", "decimal", "point", "comma")).toBe("OR = 5,7; 1.234,5 casos");
  });
});

describe("p values, units and confidence intervals", () => {
  it("reads how p values are written, and rewrites them", () => {
    const t = "p<0,05, P = 0,03, p = ,01 y p <0,2";
    expect(forms(t, "es", "p-case")).toEqual(["p", "P", "p", "p"]);
    expect(forms(t, "es", "p-space")).toEqual(["tight", "spaced", "spaced", "mixed"]);
    expect(forms(t, "es", "p-zero")).toEqual(["zero", "zero", "bare", "zero"]);
    expect(forms("pH = 7,4 y p. 23", "es", "p-case")).toEqual([]);
    expect(fix(t, "es", "p-space", "tight", "spaced")).toBe("p < 0,05, P = 0,03, p = ,01 y p <0,2");
    expect(fix(t, "es", "p-zero", "bare", "zero")).toBe("p<0,05, P = 0,03, p = 0,01 y p <0,2");
    expect(fix(t, "es", "p-case", "P", "p")).toBe("p<0,05, p = 0,03, p = ,01 y p <0,2");
  });

  it("finds a number glued to its unit, and the space before % and °C", () => {
    expect(formatTokens("125mg, 0,5-1,0mg/kg/día, 24h, 10h30, DAS28, 1990s y 5 mg", "es").filter((t) => t.feature === "unit").map((t) => t.raw)).toEqual(["125mg", "1,0mg", "24h"]);
    expect(fix("Dosis de 125mg cada 24h", "es", "unit", "glued", "")).toBe("Dosis de 125 mg cada 24 h");
    expect(forms("el 38 %, el 12% y 37 °C o 38°C", "es", "percent")).toEqual(["spaced", "glued"]);
    expect(forms("el 38 %, el 12% y 37 °C o 38°C", "es", "degree")).toEqual(["spaced", "glued"]);
    expect(fix("el 12% y el 3 %", "es", "percent", "glued", "spaced")).toBe("el 12 % y el 3 %");
  });

  it("reads the label and the separator of a confidence interval", () => {
    const t = "OR 2,1 (IC 95 %: 1,2-3,4), HR 0,8 (IC del 95 % 0,6 a 0,9) y DM −1,2 (IC 95 %: −2,0-−0,4)";
    expect(forms(t, "es", "ci-separator")).toEqual(["hyphen", "word", "hyphen"]);
    expect(forms(t, "es", "ci-label")).toEqual(["IC95", "ICdel95", "IC95"]);
    expect(forms(t, "es", "ci-negative")).toEqual(["ambiguous"]);
    expect(fix(t, "es", "ci-negative", "ambiguous", "")).toContain("(IC 95 %: −2,0 a −0,4)");
    expect(fix("(95% CI 1.2, 3.4) and (95% CI 0.5–0.9)", "en", "ci-separator", "comma", "dash")).toBe("(95% CI 1.2–3.4) and (95% CI 0.5–0.9)");
    // a hyphen between negative limits is never the fix
    expect(formatFixes("IC 95 %: −2,0 a −0,4", "es", "ci-separator", "word", "hyphen")).toEqual([]);
  });
});

const p = (id: string, text: string, lang?: string): PMNode => ({ type: "paragraph", attrs: { id, ...(lang ? { lang } : {}) }, content: [{ type: "text", text }] });
const h = (id: string, text: string, role: string): PMNode => ({ type: "heading", attrs: { id, level: 1, role }, content: [{ type: "text", text }] });
const text = (n: PMNode): string => (n.type === "text" ? n.text ?? "" : n.type === "xref" ? "" : (n.content ?? []).map(text).join(""));
const table = (id: string, cells: string[]): PMNode => ({
  type: "tablePart", attrs: { id },
  content: [
    { type: "tableCaption", attrs: { id: `b-cap${id.slice(2, 9)}` }, content: [{ type: "text", text: "Resultados" }] },
    { type: "table", attrs: { id: `b-tab${id.slice(2, 9)}` }, content: [{ type: "tableRow", content: cells.map((c, i) => ({ type: "tableCell", attrs: {}, content: [p(`b-c${i}${id.slice(2, 9)}`, c)] })) }] },
  ],
});

describe("the numeric format of an article", () => {
  const run = (body: PMNode[], abstract?: PMNode) => numberFormatWarnings({ tree: { type: "doc", content: body }, abstract, partPath: () => "tables/tabla-1.scitable", numbers: new Map([["t-aaaaaaaaaa", 1]]), lang: "es", text });

  it("compares each table with the rest of the text in its language", () => {
    const ws = run([
      h("b-h1", "Resultados", "results"),
      p("b-1", "La media fue 2,5 (DE 1,2) y la mediana 3,1, con p < 0,05 y p < 0,01."),
      table("t-aaaaaaaaaa", ["71.6", "49.3 ± 14.4", "p=0,02"]),
      h("b-h2", "Financiación", "funding"),
      p("b-2", "Proyecto PI20.123 y 1.5 millones."), // the back matter is left out
    ]);
    expect(ws.map((w) => [w.code, w.params.feature, w.params.found, w.params.expected, w.params.scope, w.params.count])).toEqual([
      ["decimal-separator", "decimal", "point", "comma", "table", 3],
      ["p-format", "p-space", "tight", "spaced", "table", 1],
    ]);
    const w = ws[0];
    expect(w).toMatchObject({ id: "decimal-separator:decimal:table:t-aaaaaaaaaa:point", where: { path: "tables/tabla-1.scitable" }, params: { number: 1, fixable: 1, examples: "«71.6», «49.3», «14.4»", sample: "2,5" } });
  });

  it("wants the decimal point in English, whatever the rest says, and the space before a unit always", () => {
    const abstract: PMNode = { type: "doc", content: [{ type: "abstractSection", attrs: { id: "b-abs", lang: "en" }, content: [p("b-a1", "Mean 2,5 and 3.1 mg; a dose of 5mg.")] }] };
    const ws = run([p("b-1", "La media fue 2,5.")], abstract);
    expect(ws.map((w) => [w.code, w.params.found, w.params.scope, w.params.lang])).toEqual([
      ["decimal-separator", "comma", "abstract", "en"],
      ["unit-space", "glued", "abstract", "en"],
    ]);
  });

  it("is in the checks of the demo only when something is written another way", async () => {
    const fs = new MemoryFs();
    await createDemoProject(fs, "demo", { parts: true });
    const pr = await loadProject(fs);
    const art = pr.articles[0];
    const codes = (r: ReturnType<typeof checkArticle>) => r.warnings.filter((w) => ["decimal-separator", "p-format", "unit-space", "ci-format"].includes(w.code)).map((w) => w.code);
    expect(codes(checkArticle(pr, art.folder))).toEqual([]);
    const body = structuredClone(art.documents.get("manuscript/article.scidoc")!);
    const content = (body.doc as PMNode).content!;
    content.splice(content.findIndex((n) => n.attrs?.role === "methods") + 1, 1, p("b-numbers01", "Se administraron 15mg semanales."));
    await saveDocument(pr, art, "manuscript/article.scidoc", body);
    expect(checkArticle(pr, art.folder).warnings.find((w) => w.code === "unit-space")).toMatchObject({ params: { examples: "«15mg»" }, where: { block: "b-numbers01" } });
  });
});

describe("the order of tables and figures", () => {
  it("finds the numbers written by hand", () => {
    expect(handMentions("Véanse la tabla 3, las tablas 2 y 4 y las Figs. 1A–2.").map((m) => `${m.kind}${m.number}`)).toEqual(["table3", "table2", "table4", "figure1", "figure2"]);
    const t = "en la tabla 12.";
    const [m] = handMentions(t);
    expect(t.slice(m.index, m.index + m.length)).toBe("12");
    // a caption written as text, and what is not a mention
    expect(handMentions("Figura 1. Diagrama de flujo")).toEqual([]);
    expect(handMentions("la tabla de 2 × 2 y la tabla 2.1")).toEqual([]);
  });

  const xref = (target: string): PMNode => ({ type: "xref", attrs: { target } });
  const cite = (id: string, ...targets: string[]): PMNode => ({ type: "paragraph", attrs: { id }, content: targets.flatMap((t) => [{ type: "text", text: "Véase la tabla " }, xref(t), { type: "text", text: ". " }]) });
  const run = (content: PMNode[], inText = true) => {
    const ids = content.filter((n) => n.type === "tablePart").map((n) => String(n.attrs!.id));
    const order: string[] = [];
    const visit = (n: PMNode) => { if (n.type === "xref" && !order.includes(String(n.attrs!.target))) order.push(String(n.attrs!.target)); n.content?.forEach(visit); };
    content.forEach(visit);
    for (const id of ids) if (!order.includes(id)) order.push(id);
    return orderWarnings({ tree: { type: "doc", content }, tableNo: new Map(order.map((id, i) => [id, i + 1])), figureNo: new Map(), inText: { tables: inText, figures: true }, partPath: () => undefined, text });
  };

  it("finds a table placed out of the order of its number, or before its first citation", () => {
    const ws = run([
      cite("b-1", "t-aaaaaaaaaa", "t-bbbbbbbbbb"),
      table("t-bbbbbbbbbb", ["x"]),
      table("t-aaaaaaaaaa", ["y"]),
      table("t-cccccccccc", ["z"]),
      cite("b-2", "t-cccccccccc"),
    ]);
    expect(ws.map((w) => [w.code, w.params.number, w.params.other ?? "", w.params.side ?? "", w.params.after])).toEqual([
      ["part-before-citation", 3, "", "", "b-2"],
      ["part-order", 2, 1, "before", "t-aaaaaaaaaa"],
    ]);
    // tables at the end for the journal: where they are placed in the text does not matter for it
    expect(run([table("t-cccccccccc", ["z"]), cite("b-2", "t-cccccccccc")], false)).toEqual([]);
  });

  it("goes after the tables already placed after the same citation", () => {
    const ws = run([cite("b-1", "t-aaaaaaaaaa", "t-bbbbbbbbbb"), table("t-aaaaaaaaaa", ["y"]), p("b-3", "Texto."), table("t-bbbbbbbbbb", ["x"])]);
    expect(ws).toEqual([]);
    const before = run([table("t-bbbbbbbbbb", ["x"]), cite("b-1", "t-aaaaaaaaaa", "t-bbbbbbbbbb"), table("t-aaaaaaaaaa", ["y"])]);
    expect(before.map((w) => [w.code, w.params.number, w.params.after])).toEqual([["part-before-citation", 2, "t-aaaaaaaaaa"]]);
  });

  it("says which table a number written by hand is today", () => {
    const ws = run([cite("b-1", "t-aaaaaaaaaa"), table("t-aaaaaaaaaa", ["y"]), p("b-2", "Como en la tabla 1 y la tabla 5.")]);
    expect(ws.map((w) => [w.code, w.params.number, w.params.target, w.params.caption])).toEqual([
      ["xref-by-hand", 1, "t-aaaaaaaaaa", "Resultados"],
      ["xref-by-hand", 5, "", ""],
    ]);
  });
});
