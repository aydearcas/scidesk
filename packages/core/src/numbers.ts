// Coherence of the figures (R8, PLAN 5.8, record 0108): the errors with numbers that reviewers
// find and that end in a correction, found with rules, without AI. Percentages that do not
// match their n/N (in the text, "45/120 (38,5 %)", and in the "n (%)" cells of a table whose
// column says its total); confidence intervals with their limits reversed or that leave out
// their estimate; impossible p values ("p = 0,000", p above 1); figures of the abstract that
// are nowhere in the text or the tables; abstracts in two languages with different figures;
// and sample sizes that do not agree between the abstract, the methods and the first table.
// Numbers are read in the language of their block: decimal comma in Spanish, point in English.
import type { PMNode } from "@scidesk/formats";
import type { CheckWarning } from "./checks.ts";
import { headingRole, isClosingRole } from "./sections.ts";

type Warning = Omit<CheckWarning, "ignored">;
type Where = CheckWarning["where"];

const base = (lang: string) => lang.toLowerCase().split("-")[0];

/** A number as written: a sign, digits with separators, or a leading separator (".05"). */
const NUM = String.raw`[−-]?(?:\d+(?:[.,]\d+)*|[.,]\d+)`;
/** Not inside a word or another number ("DAS28", "IL-6", "1.234"). */
const BEFORE = String.raw`(?<![\p{L}\p{N}.,]|[\p{L}][-‐])`;

/** The value of a number written in `lang` (decimal comma unless English), or NaN. */
export function parseNumber(raw: string, lang: string): number {
  let s = raw.replace(/−/g, "-").replace(/\s/g, "");
  const negative = s.startsWith("-");
  if (negative) s = s.slice(1);
  const english = base(lang) === "en";
  const dec = english ? "." : ",", th = english ? "," : ".";
  let v: string;
  if (s.includes(dec)) {
    if (s.split(dec).length > 2) return NaN;
    v = s.split(th).join("").replace(dec, ".");
  } else if (new RegExp(`^[1-9]\\d{0,2}(\\${th}\\d{3})+$`).test(s)) v = s.split(th).join("");
  else {
    // written the other way ("5.1" in Spanish): the separator is the decimal one
    if (s.split(th).length > 2) return NaN;
    v = s.replace(th, ".");
  }
  if (v.startsWith(".")) v = `0${v}`;
  const n = Number(v);
  return negative ? -n : n;
}

/** Digits after the decimal separator, as written. */
function decimals(raw: string, lang: string): number {
  const s = raw.replace(/\s/g, "");
  const english = base(lang) === "en";
  const m = (english ? /\.(\d+)$/ : /,(\d+)$/).exec(s) ?? (english ? /,(\d{1,2})$/ : /\.(\d{1,2})$/).exec(s);
  return m ? m[1].length : 0;
}

/** A number written in `lang`, with `places` decimals. */
function format(n: number, places: number, lang: string): string {
  const s = n.toFixed(places);
  return base(lang) === "en" ? s : s.replace(".", ",");
}

/** A value as a key, to compare figures written in different languages. */
const key = (n: number) => String(Math.round(n * 1e6) / 1e6);

/** What is around a match, cut at whole words, with "…" where it is cut. */
function snippet(text: string, index: number, length: number): string {
  let from = Math.max(0, index - 30), to = Math.min(text.length, index + length + 30);
  if (from > 0) { const sp = text.indexOf(" ", from); from = sp >= 0 && sp < index ? sp + 1 : index; }
  if (to < text.length) { const sp = text.lastIndexOf(" ", to); to = sp > index + length ? sp : index + length; }
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

// ---------------------------------------------------------------- in a block of text

const PERCENT = new RegExp(String.raw`${BEFORE}(\d[\d.,]*)\s*(?:\/|\s(?:de|of|out of)\s)\s*(\d[\d.,]*)\s*[(\[]\s*(${NUM})\s*%\s*[)\]]`, "gu");
const CI_LABEL = String.raw`(?:(?:IC|CI)(?:\s+del)?(?:\s*\d{2}\s*%)?|\d{2}\s*%\s*(?:IC|CI))`;
/** Up to three words after a number: its unit and its direction ("2,1 puntos menos", "117 U/L menos"). */
const WORDS = String.raw`((?:\s+(?!(?:a|to|y|and|e)(?![\p{L}]))[\p{L}/·]+){0,3})`;
export const ciPattern = (lang: string) => new RegExp(
  String.raw`${BEFORE}(${NUM})(?:\s*%)?${WORDS}\s*[(\[;,]\s*${CI_LABEL}\s*[:,]?\s*(${NUM})(?:\s*%)?${WORDS}\s*(?:[–—]|-|\sto\s|\sa\s|;\s?${base(lang) === "en" ? String.raw`|,\s` : ""})\s*(${NUM})(?:\s*%)?${WORDS}`, "gu");
/** GRADE's "fewer"/"more" ("26,6 menos a 5,0 más"): the sign of a difference. */
const direction = (words: string) =>
  /(?<![\p{L}])(?:menos|fewer|less|lower)(?![\p{L}])/iu.test(words) ? -1 : /(?<![\p{L}])(?:más|mas|more|higher)(?![\p{L}])/iu.test(words) ? 1 : 0;
const P_VALUE = new RegExp(String.raw`(?<![\p{L}\p{N}])[pP]\s*(=|<|>|≤|≥)\s*(${NUM})`, "gu");

/** Is `written` what n/N gives, rounded (or cut) to its decimals? */
function percentMatches(n: number, total: number, written: number, places: number): boolean {
  const computed = (100 * n) / total, f = 10 ** places;
  return Math.abs(computed - written) <= 0.5 / f + 1e-9 || Math.abs(Math.trunc(computed * f) / f - written) < 1e-9;
}

/** The warnings of one block of text: percentages, confidence intervals and p values. */
export function textNumberWarnings(text: string, lang: string, where: Where, idBase: string): Warning[] {
  const out: Warning[] = [];
  const seen = new Map<string, number>();
  const id = (code: string, what: string) => {
    const k = `${code}:${idBase}:${what}`;
    const i = seen.get(k) ?? 0;
    seen.set(k, i + 1);
    return `${k}:${i}`;
  };
  for (const m of text.matchAll(PERCENT)) {
    const n = parseNumber(m[1], lang), total = parseNumber(m[2], lang), written = parseNumber(m[3], lang);
    if (!(total > 0) || !Number.isFinite(n) || !Number.isFinite(written) || n > total) continue;
    const places = decimals(m[3], lang);
    if (percentMatches(n, total, written, places)) continue;
    out.push({ id: id("percent-mismatch", m[0].replace(/\s+/g, "")), code: "percent-mismatch", level: "review", params: { text: snippet(text, m.index!, m[0].length), n: m[1], total: m[2], written: m[3], computed: format((100 * n) / total, places, lang) }, ...(where ? { where } : {}) });
  }
  for (const m of text.matchAll(ciPattern(lang))) {
    // "2,65 menos a 1,55 menos", or "0,75 a 2,25 puntos menos" (the upper's direction for both)
    const dEst = direction(m[2]), dHi = direction(m[6]), dLo = direction(m[4]) || dHi;
    const signed = (raw: string, d: number) => { const v = parseNumber(raw, lang); return d ? d * Math.abs(v) : v; };
    let est = signed(m[1], dEst);
    const lo = signed(m[3], dLo), hi = signed(m[5], dHi);
    if (![est, lo, hi].every(Number.isFinite)) continue;
    // a difference written without its direction ("una diferencia de 2804,7 UI/L") against bounds that have one
    if (!dEst && (dLo || dHi) && (est < lo || est > hi) && -est >= lo && -est <= hi) est = -est;
    const params = { text: snippet(text, m.index!, m[0].length), estimate: `${m[1]}${m[2]}`.trim(), lower: `${m[3]}${m[4]}`.trim(), upper: `${m[5]}${m[6]}`.trim() };
    if (lo > hi) out.push({ id: id("ci-reversed", m[0].replace(/\s+/g, "")), code: "ci-reversed", level: "review", params, ...(where ? { where } : {}) });
    else if (est < lo || est > hi) out.push({ id: id("ci-outside", m[0].replace(/\s+/g, "")), code: "ci-outside", level: "review", params, ...(where ? { where } : {}) });
  }
  for (const m of text.matchAll(P_VALUE)) {
    const v = parseNumber(m[2], lang);
    if (!Number.isFinite(v)) continue;
    const kind = v > 1 ? "over-one" : v === 0 && (m[1] === "=" || m[1] === "<" || m[1] === "≤") ? "zero" : v < 0 ? "over-one" : null;
    if (kind) out.push({ id: id("p-value", m[0].replace(/\s+/g, "")), code: "p-value", level: "review", params: { text: snippet(text, m.index!, m[0].length), kind, value: m[0].trim() }, ...(where ? { where } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------- the "n (%)" cells of a table

const CELL = /^\s*(\d[\d.,]*)\s*[(\[]\s*(\d+(?:[.,]\d+)?)\s*(%?)\s*[)\]]\s*$/u;
const TOTAL = /(?<![\p{L}])[nN]\s*=\s*(\d[\d.,\s]*\d|\d)/u;

/**
 * A table's cells written "n (%)": in a row whose label says "%" (or with the % in the cell),
 * checked against the total of their column, when its header says "n = 120".
 */
export function tableNumberWarnings(table: PMNode, path: string, lang: string, text: (n: PMNode) => string): Warning[] {
  const grid = (table.content ?? []).find((n) => n.type === "table");
  if (!grid) return [];
  const out: Warning[] = [];
  const totals = new Map<number, number>();
  const percentCols = new Set<number>();
  for (const row of grid.content ?? []) {
    const header = (row.content ?? []).every((c) => c.type === "tableHeader");
    let col = 0;
    for (const cell of row.content ?? []) {
      const span = Number(cell.attrs?.colspan ?? 1) || 1;
      const t = text(cell);
      if (header) {
        const m = TOTAL.exec(t);
        for (let c = col; c < col + span; c++) {
          if (m) totals.set(c, parseNumber(m[1].replace(/\s/g, ""), lang));
          if (t.includes("%")) percentCols.add(c);
        }
      } else if (col > 0) {
        const m = CELL.exec(t);
        const label = text((row.content ?? [])[0]);
        const total = totals.get(col);
        if (m && total && (m[3] || label.includes("%") || percentCols.has(col))) {
          const n = parseNumber(m[1], lang), written = parseNumber(m[2], lang), places = decimals(m[2], lang);
          if (Number.isFinite(n) && n <= total && !percentMatches(n, total, written, places)) {
            const block = String((cell.content ?? [])[0]?.attrs?.id ?? table.attrs?.id ?? "");
            out.push({
              id: `percent-mismatch:${path}:${block}`, code: "percent-mismatch", level: "review",
              params: { text: `${label.trim()}: ${t.trim()}`, n: m[1], total: String(total), written: m[2], computed: format((100 * n) / total, places, lang) },
              where: { path, block },
            });
          }
        }
      }
      col += span;
    }
  }
  return out;
}

// ---------------------------------------------------------------- figures of the abstract

/** The numbers of a text, as values; not inside words, nor the "95" of "IC 95 %". */
export function numbersIn(text: string, lang: string): { raw: string; value: number; index: number }[] {
  const clean = text.replace(new RegExp(CI_LABEL, "gu"), (s) => " ".repeat(s.length));
  return [...clean.matchAll(new RegExp(String.raw`${BEFORE}${NUM}(?![\p{L}\p{N}])`, "gu"))]
    .map((m) => ({ raw: m[0].replace(/[.,]$/, ""), value: parseNumber(m[0].replace(/[.,]$/, ""), lang), index: m.index! }))
    .filter((x) => Number.isFinite(x.value));
}

/** Small whole numbers are often written in words in the text ("tres meses"): they are not compared. */
const worthComparing = (n: number) => !(Number.isInteger(n) && Math.abs(n) <= 10);

const SAMPLE = [
  /(?<![\p{L}])[nN]\s*=\s*(\d[\d.,]*)/gu,
  /(?<![\p{L}\p{N}.,])(\d[\d.,]*)\s+(?:pacientes|participantes|sujetos|personas|enfermos|casos|patients|participants|subjects|individuals|people|cases)(?![\p{L}])/giu,
];
function sampleSizes(text: string, lang: string): number[] {
  return SAMPLE.flatMap((re) => [...text.matchAll(re)].map((m) => parseNumber(m[1].replace(/[.,]$/, ""), lang))).filter((n) => Number.isInteger(n) && n > 0);
}

export interface ArticleText {
  /** The abstract by language, with its blocks (headings and keywords left out). */
  abstracts: { lang: string; blocks: { id: string; text: string }[] }[];
  /** The text of the body that counts (no references nor back matter), tables and figures included. */
  body: string;
  /** The text of the methods sections. */
  methods: string;
  /** The header of the first table. */
  firstTableHeader: string;
  /** The article's language, for the body and the tables. */
  lang: string;
}

/**
 * Figures of the abstract that are nowhere in the text or the tables, abstracts in two languages
 * with different figures, and sample sizes that do not agree.
 */
export function abstractNumberWarnings(a: ArticleText): Warning[] {
  const out: Warning[] = [];
  const path = "manuscript/abstract.scidoc";
  const bodyValues = new Set(numbersIn(a.body, a.lang).map((x) => key(x.value)));
  const enough = a.body.split(/\s+/).filter(Boolean).length >= 50;
  const valuesOf = (ab: ArticleText["abstracts"][number]) => ab.blocks.flatMap((b) => numbersIn(b.text, ab.lang).filter((x) => worthComparing(x.value)).map((x) => ({ ...x, block: b.id })));
  for (const ab of a.abstracts) {
    if (!enough) break;
    const seen = new Set<string>();
    for (const x of valuesOf(ab)) {
      const k = key(x.value);
      if (bodyValues.has(k) || seen.has(k)) continue;
      seen.add(k);
      out.push({ id: `abstract-number:${base(ab.lang)}:${k}`, code: "abstract-number", level: "review", params: { value: x.raw, lang: ab.lang }, where: { path, block: x.block } });
    }
  }
  // the abstract in its language against each other one, both ways
  for (let i = 0; i < a.abstracts.length; i++) for (let j = 0; j < a.abstracts.length; j++) {
    if (i === j) continue;
    const mine = valuesOf(a.abstracts[i]), other = new Set(valuesOf(a.abstracts[j]).map((x) => key(x.value)));
    if (!other.size) continue;
    const seen = new Set<string>();
    for (const x of mine) {
      const k = key(x.value);
      if (other.has(k) || seen.has(k)) continue;
      seen.add(k);
      out.push({ id: `abstract-translation:${base(a.abstracts[i].lang)}:${base(a.abstracts[j].lang)}:${k}`, code: "abstract-translation", level: "review", params: { value: x.raw, lang: a.abstracts[i].lang, other: a.abstracts[j].lang }, where: { path, block: x.block } });
    }
  }
  // sample sizes: two places with nothing in common
  const places: [string, number[]][] = [
    ["abstract", [...new Set(a.abstracts.flatMap((ab) => ab.blocks.flatMap((b) => sampleSizes(b.text, ab.lang))))]],
    ["methods", [...new Set(sampleSizes(a.methods, a.lang))]],
    // the groups of the first table, and their sum when it has no column for the total
    ["table", (() => { const v = sampleSizes(a.firstTableHeader, a.lang); return [...new Set(v.length > 1 ? [...v, v.reduce((x, y) => x + y, 0)] : v)]; })()],
  ];
  const given = places.filter(([, v]) => v.length);
  const disjoint = given.some(([, v], i) => given.some(([, w], j) => j > i && !v.some((x) => w.includes(x))));
  if (disjoint) {
    const show = (v: number[]) => (v.length ? v.sort((x, y) => x - y).map((n) => format(n, 0, a.lang)).join(", ") : "—");
    out.push({ id: "sample-size", code: "sample-size", level: "review", params: Object.fromEntries(places.map(([k, v]) => [k, show(v)])) });
  }
  return out;
}

// ---------------------------------------------------------------- the article

const TEXT_BLOCKS = new Set(["paragraph", "heading", "title", "tableCaption", "tableNote", "figureCaption", "figureNote", "keyword"]);

/**
 * All of R8 for an article: `tree` is the composite body, `abstract` the abstract's document,
 * `partPath` the file of a table or figure of the tree, and `text` gives the plain text of a block.
 */
export function numberWarnings(opts: { tree: PMNode; abstract?: PMNode; tables: Map<string, PMNode>; partPath: (part: PMNode) => string | undefined; firstTable?: string; lang: string; text: (n: PMNode) => string }): Warning[] {
  const { tree, abstract, tables, partPath, lang, text } = opts;
  const out: Warning[] = [];
  const live = (n: PMNode) => !(n.marks ?? []).some((m) => m.type === "deletion");
  // every block of text of the body, the abstract and the parts
  const visit = (n: PMNode, path: string, blockLang: string, block: string | null) => {
    if (!live(n)) return;
    const id = typeof n.attrs?.id === "string" ? (n.attrs.id as string) : block;
    const l = typeof n.attrs?.lang === "string" && n.attrs.lang ? (n.attrs.lang as string) : blockLang;
    if (n.type === "tablePart" || n.type === "figurePart") {
      const src = partPath(n) ?? path;
      n.content?.forEach((c) => visit(c, src, l, id));
      if (n.type === "tablePart") out.push(...tableNumberWarnings(n, src, l, text));
      return;
    }
    if (TEXT_BLOCKS.has(n.type)) {
      out.push(...textNumberWarnings(text(n), l, id ? { path, block: id } : undefined, `${path}:${id ?? ""}`));
      return;
    }
    n.content?.forEach((c) => visit(c, path, l, id));
  };
  visit(tree, "manuscript/article.scidoc", lang, null);
  if (abstract) visit(abstract, "manuscript/abstract.scidoc", lang, null);

  // the body that counts, and the methods
  let role: string | null = null;
  const body: string[] = [], methods: string[] = [];
  const all = (n: PMNode): string[] => (TEXT_BLOCKS.has(n.type) ? [text(n)] : (n.content ?? []).flatMap(all));
  for (const n of tree.content ?? []) {
    if (!live(n) || n.type === "title") continue;
    if (n.type === "heading" && ((n.attrs?.level as number) ?? 1) === 1) { role = headingRole(n); continue; }
    if (role === "references" || (role && isClosingRole(role))) continue;
    const t = all(n);
    body.push(...t);
    if (role === "methods" || role === "patients-methods") methods.push(...t);
  }
  const first = opts.firstTable ? tables.get(opts.firstTable) : undefined;
  const grid = first?.content?.find((n) => n.type === "table");
  const headerRows = (grid?.content ?? []).filter((r) => (r.content ?? []).every((c) => c.type === "tableHeader"));
  const abstracts = (abstract?.content ?? []).filter((s) => s.type === "abstractSection" && live(s)).map((s) => ({
    lang: String(s.attrs?.lang ?? lang),
    blocks: (s.content ?? []).filter((n) => n.type === "paragraph" && live(n)).map((n) => ({ id: String(n.attrs?.id ?? s.attrs?.id), text: text(n) })),
  }));
  out.push(...abstractNumberWarnings({ abstracts, body: body.join("\n"), methods: methods.join("\n"), firstTableHeader: headerRows.map((r) => all(r).join(" ")).join(" "), lang }));
  return out;
}
