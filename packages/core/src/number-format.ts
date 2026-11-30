// Numeric format (PLAN 5.8, record 0110): how numbers are written, as reviewers and copy-editors
// look at it. The decimal separator of each language (a point in English; in Spanish, the one the
// article uses most, the comma when there is a tie), p values written one way throughout ("p" or
// "P", spaces around the sign, the leading zero), the space between a number and its unit
// ("5 mg", always, as the SI asks; "38 %" and "37 °C" as the rest of the article in that
// language), and confidence intervals written one way (the label, and what goes between the two
// limits; a hyphen between negative limits is always ambiguous). No journal says it in its
// profile, so it is coherence within each language, and nothing is ever changed without asking:
// `formatFixes` gives the edits that "Correct" makes in the editor, from the same rules.
import type { PMNode } from "@scidesk/formats";
import type { CheckWarning } from "./checks.ts";
import { headingRole, isClosingRole } from "./sections.ts";

type Warning = Omit<CheckWarning, "ignored">;

const base = (lang: string) => lang.toLowerCase().split("-")[0];

export type FormatFeature = "decimal" | "p-case" | "p-space" | "p-zero" | "unit" | "percent" | "degree" | "ci-separator" | "ci-negative" | "ci-label";

/** An edit of a block's text: replace `length` characters at `index` by `text`. */
export interface FormatEdit { index: number; length: number; text: string }

export interface FormatToken {
  feature: FormatFeature;
  /** How it is written: "comma"/"point", "p"/"P", "spaced"/"tight", "glued"… */
  form: string;
  index: number;
  raw: string;
  /** The edits that write it in another form of its feature, or null when there is no safe way. */
  edit: (to: string) => FormatEdit[] | null;
}

/** Features whose forms are compared with the rest of the article; the others are always wrong. */
const ALWAYS_WRONG = new Set<FormatFeature>(["unit", "ci-negative"]);

const NUM = String.raw`[−-]?(?:\d+(?:[.,]\d+)*|[.,]\d+)`;
/** Not inside a word or another number ("DAS28", "IL-6", "1.234", "10.1016/…"). */
const BEFORE = String.raw`(?<![\p{L}\p{N}.,/]|[\p{L}][-‐])`;

// ---------------------------------------------------------------- the decimal separator

/** A number with a separator: digits and points or commas, not a date, a version nor a DOI. */
const SEPARATED = new RegExp(String.raw`${BEFORE}\d+(?:[.,]\d+)+(?![\p{N}]|[.,]\d|\/)`, "gu");
/** Numbers that are not quantities: "apartado 2.1", "versión 3.2", "tabla 2.1", the version of a tool ("Review Manager 5.4", "RoB 2.0", "SPSS 25.0"). */
const NOT_QUANTITY = /(?<![\p{L}])(?:apartados?|secci[oó]n(?:es)?|sections?|cap[ií]tulos?|chapters?|versi[oó]n|version|v|tablas?|tables?|figuras?|figures?|figs?\.|anexos?|appendix|art[ií]culo|article|SPSS|Stata|SAS|Manager|RevMan|RoB|ROBINS-I|AMSTAR|QUADAS|GRADEpro|GraphPad|Prism|Excel|Python|MATLAB|R|JASP|jamovi|Epidat|MedCalc|NVivo|EndNote|Minitab|Statistica|CTCAE|MedDRA|CIE|ICD)(?:-\d+)?\.?\s*(?:v(?:ersi[oó]n)?\.?\s*)?$/iu;

/** Which separator a number uses as decimal one in `lang`, or null when it has none or it is ambiguous. */
export function decimalForm(raw: string, lang: string): "comma" | "point" | null {
  const en = base(lang) === "en";
  const seps = raw.replace(/\d/g, "");
  if (/^\.+$/.test(seps)) {
    if (seps.length > 1) return null; // "1.234.567" or a date
    if (!en && /^[1-9]\d{0,2}\.\d{3}$/.test(raw)) return null; // thousands in Spanish ("1.500")
    return "point";
  }
  if (/^,+$/.test(seps)) {
    if (seps.length > 1) return null;
    if (en && /^[1-9]\d{0,2},\d{3}$/.test(raw)) return null; // thousands in English ("1,500")
    return "comma";
  }
  // both: the last one is the decimal ("1,234.5", "1.234,5")
  return raw.lastIndexOf(".") > raw.lastIndexOf(",") ? "point" : "comma";
}

/** Swaps points and commas: the same number with the other decimal separator. */
const swapSeparators = (raw: string, index: number): FormatEdit[] =>
  [...raw].flatMap((c, i) => (c === "." || c === "," ? [{ index: index + i, length: 1, text: c === "." ? "," : "." }] : []));

// ---------------------------------------------------------------- p values

const P_VALUE = /(?<![\p{L}\p{N}])([pP])(\s*)(<=|>=|[<>=≤≥])(\s*)([.,]\d+|\d+(?:[.,]\d+)?)/gu;

// ---------------------------------------------------------------- units

/** SI units always written apart from their number; longest first. */
const UNITS = [
  "cmH2O", "mmHg", "mmol", "µmol", "μmol", "nmol", "pmol", "mOsm", "kcal", "kDa", "mEq", "kHz", "MHz", "mGy", "cGy", "mSv", "MBq",
  "ppm", "lpm", "rpm", "bpm", "kPa", "min", "mcg", "mg", "µg", "μg", "ng", "pg", "kg", "mL", "ml", "dL", "dl", "µL", "μL",
  "cm", "mm", "km", "nm", "µm", "μm", "ms", "Hz", "Gy", "Bq", "UI", "IU", "kV", "mA", "mW", "dB", "h", "g",
];
const GLUED_UNIT = new RegExp(String.raw`${BEFORE}(\d+(?:[.,]\d+)?)(${UNITS.join("|")})(?![\p{L}\p{N}])`, "gu");
const PERCENT = new RegExp(String.raw`${BEFORE}(\d+(?:[.,]\d+)?)(\s?)%`, "gu");
const DEGREE = new RegExp(String.raw`${BEFORE}(\d+(?:[.,]\d+)?)(\s?)°\s?[CF](?![\p{L}])`, "gu");

// ---------------------------------------------------------------- confidence intervals

const CI = new RegExp(
  String.raw`(?<![\p{L}])((?:IC|CI)(?:\s+del)?(?:\s*\d{2}\s*%)?|\d{2}\s*%\s*(?:IC|CI))(?![\p{L}])(\s*[:,]?\s*)(${NUM})(\s*%)?(\s*[–—-]\s*|\s+(?:a|to)\s+|\s*;\s*|\s*,\s+)(${NUM})`,
  "gu",
);
const ciSeparator = (sep: string): string => {
  const s = sep.trim();
  return s === "-" ? "hyphen" : s === "–" || s === "—" ? "dash" : s === "a" || s === "to" ? "word" : s === ";" ? "semicolon" : "comma";
};
const separatorText = (form: string, lang: string): string | null =>
  ({ hyphen: "-", dash: "–", word: base(lang) === "en" ? " to " : " a ", semicolon: "; ", comma: ", " } as Record<string, string>)[form] ?? null;
/** The label without spaces nor "%": "IC 95 %" and "IC95%" are written alike; "IC del 95 %" is not. */
const ciLabel = (label: string) => label.replace(/[\s%]/g, "");
const negative = (n: string) => /^[−-]/.test(n);

/** Every number written in a way that the numeric format compares, in a block of text in `lang`. */
export function formatTokens(text: string, lang: string): FormatToken[] {
  const out: FormatToken[] = [];
  for (const m of text.matchAll(SEPARATED)) {
    const form = decimalForm(m[0], lang);
    if (!form || NOT_QUANTITY.test(text.slice(Math.max(0, m.index! - 20), m.index))) continue;
    // a section number written by hand at the start of a paragraph: "3.1. Magnitud del problema"
    if (!text.slice(0, m.index).trim() && /^\.?\s+\p{Lu}/u.test(text.slice(m.index! + m[0].length))) continue;
    out.push({ feature: "decimal", form, index: m.index!, raw: m[0], edit: (to) => (to === form ? [] : swapSeparators(m[0], m.index!)) });
  }
  for (const m of text.matchAll(P_VALUE)) {
    const [raw, p, s1, op, s2, value] = m;
    const at = m.index!;
    out.push({ feature: "p-case", form: p, index: at, raw, edit: (to) => (to === "p" || to === "P" ? [{ index: at, length: 1, text: to }] : null) });
    const space = s1 && s2 ? "spaced" : !s1 && !s2 ? "tight" : "mixed";
    out.push({
      feature: "p-space", form: space, index: at, raw,
      edit: (to) => (to === "spaced" || to === "tight" ? [{ index: at + 1, length: s1.length + op.length + s2.length, text: to === "spaced" ? ` ${op} ` : op }] : null),
    });
    const valueAt = at + 1 + s1.length + op.length + s2.length;
    const zero = /^[.,]/.test(value) ? "bare" : /^0[.,]/.test(value) ? "zero" : null;
    if (zero) out.push({
      feature: "p-zero", form: zero, index: at, raw,
      edit: (to) => (to === "zero" ? [{ index: valueAt, length: 0, text: "0" }] : to === "bare" ? [{ index: valueAt, length: 1, text: "" }] : null),
    });
  }
  for (const m of text.matchAll(GLUED_UNIT)) {
    const at = m.index! + m[1].length;
    out.push({ feature: "unit", form: "glued", index: m.index!, raw: m[0], edit: () => [{ index: at, length: 0, text: " " }] });
  }
  for (const [re, feature] of [[PERCENT, "percent"], [DEGREE, "degree"]] as const) for (const m of text.matchAll(re)) {
    const at = m.index! + m[1].length;
    const space = m[2];
    out.push({
      feature, form: space ? "spaced" : "glued", index: m.index!, raw: m[0],
      edit: (to) => (to === "spaced" ? (space ? [] : [{ index: at, length: 0, text: " " }]) : to === "glued" ? (space ? [{ index: at, length: space.length, text: "" }] : []) : null),
    });
  }
  for (const m of text.matchAll(CI)) {
    const [raw, label, gap, low, pct = "", sep, high] = m;
    const at = m.index!;
    const sepAt = at + label.length + gap.length + low.length + pct.length;
    out.push({ feature: "ci-label", form: ciLabel(label), index: at, raw, edit: () => null });
    const form = ciSeparator(sep);
    const ambiguous = form === "hyphen" && (negative(low) || negative(high));
    if (ambiguous) out.push({ feature: "ci-negative", form: "ambiguous", index: at, raw, edit: () => [{ index: sepAt, length: sep.length, text: separatorText("word", lang)! }] });
    out.push({
      feature: "ci-separator", form, index: at, raw,
      edit: (to) => {
        if (to === form) return [];
        // a hyphen between negative limits reads as a minus sign
        if (to === "hyphen" && (negative(low) || negative(high))) return null;
        const t = separatorText(to, lang);
        return t === null ? null : [{ index: sepAt, length: sep.length, text: t }];
      },
    });
  }
  return out;
}

/** The edits that write every `feature` written as `from` in a block of text, as `to`. */
export function formatFixes(text: string, lang: string, feature: FormatFeature, from: string, to: string): FormatEdit[] {
  const edits = formatTokens(text, lang).filter((t) => t.feature === feature && t.form === from).flatMap((t) => t.edit(to) ?? []);
  return edits.sort((a, b) => a.index - b.index);
}

/** The code of the warning of each feature. */
const CODE: Record<FormatFeature, "decimal-separator" | "p-format" | "unit-space" | "ci-format"> = {
  decimal: "decimal-separator", "p-case": "p-format", "p-space": "p-format", "p-zero": "p-format",
  unit: "unit-space", percent: "unit-space", degree: "unit-space", "ci-separator": "ci-format", "ci-negative": "ci-format", "ci-label": "ci-format",
};

// ---------------------------------------------------------------- the article

interface Scope { key: string; kind: "text" | "abstract" | "table" | "figure"; number?: number; lang: string }
interface Block { path: string; id: string; lang: string; scope: Scope; text: string }

const PART_TEXT = new Set(["tableCaption", "tableNote", "figureCaption", "figureNote", "paragraph"]);

/**
 * The numeric format of an article: `tree` is the composite body, `abstract` the abstract's
 * document, `partPath` the file of a table or figure, `numbers` their numbers, `text` the plain
 * text of a block. The body leaves out headings (their numbers), the references and the back
 * matter (codes of projects and approvals).
 */
export function numberFormatWarnings(opts: { tree: PMNode; abstract?: PMNode; partPath: (part: PMNode) => string | undefined; numbers: Map<string, number>; lang: string; text: (n: PMNode) => string }): Warning[] {
  const { tree, abstract, partPath, numbers, lang, text } = opts;
  const live = (n: PMNode) => !(n.marks ?? []).some((m) => m.type === "deletion");
  const own = (n: PMNode, l: string) => (typeof n.attrs?.lang === "string" && n.attrs.lang ? (n.attrs.lang as string) : l);
  const blocks: Block[] = [];
  const scopes = new Map<string, Scope>();
  const scopeOf = (key: string, s: Omit<Scope, "key">) => scopes.get(key) ?? (scopes.set(key, { key, ...s }), scopes.get(key)!);
  // paragraphs of the body, inside lists and quotes too
  const bodyBlocks = (n: PMNode, l: string) => {
    if (!live(n)) return;
    const bl = own(n, l);
    if (n.type === "paragraph" || n.type === "title") {
      if (typeof n.attrs?.id === "string") blocks.push({ path: "manuscript/article.scidoc", id: n.attrs.id as string, lang: bl, scope: scopeOf(`text:${base(bl)}`, { kind: "text", lang: bl }), text: text(n) });
      return;
    }
    n.content?.forEach((c) => bodyBlocks(c, bl));
  };
  const partBlocks = (part: PMNode, l: string) => {
    const pl = own(part, l);
    const kind = part.type === "tablePart" ? "table" : "figure";
    const id = String(part.attrs?.id);
    const scope = scopeOf(`${kind}:${id}`, { kind, number: numbers.get(id), lang: pl });
    const path = partPath(part) ?? "manuscript/article.scidoc";
    const visit = (n: PMNode, bl: string) => {
      if (!live(n)) return;
      const nl = own(n, bl);
      if (PART_TEXT.has(n.type)) {
        if (typeof n.attrs?.id === "string") blocks.push({ path, id: n.attrs.id as string, lang: nl, scope, text: text(n) });
        return;
      }
      n.content?.forEach((c) => visit(c, nl));
    };
    part.content?.forEach((c) => visit(c, pl));
  };
  let role: string | null = null;
  for (const n of tree.content ?? []) {
    if (!live(n)) continue;
    if (n.type === "tablePart" || n.type === "figurePart") { partBlocks(n, lang); continue; }
    if (n.type === "heading") { if (((n.attrs?.level as number) ?? 1) === 1) role = headingRole(n); continue; }
    if (role === "references" || (role && isClosingRole(role))) continue;
    bodyBlocks(n, lang);
  }
  for (const s of abstract?.content ?? []) {
    if (s.type !== "abstractSection" || !live(s)) continue;
    const al = own(s, lang);
    const scope = scopeOf(`abstract:${base(al)}`, { kind: "abstract", lang: al });
    for (const p of s.content ?? []) if (p.type === "paragraph" && live(p) && typeof p.attrs?.id === "string") blocks.push({ path: "manuscript/abstract.scidoc", id: p.attrs.id as string, lang: own(p, al), scope, text: text(p) });
  }

  // the forms of each feature in each language, and which comes first
  const tokens = blocks.flatMap((b) => formatTokens(b.text, b.lang).map((t) => ({ ...t, block: b })));
  const tally = new Map<string, Map<string, number>>();
  for (const t of tokens) {
    const k = `${base(t.block.lang)}:${t.feature}`;
    const m = tally.get(k) ?? new Map<string, number>();
    m.set(t.form, (m.get(t.form) ?? 0) + 1);
    tally.set(k, m);
  }
  const expected = (l: string, feature: FormatFeature): string | null => {
    if (ALWAYS_WRONG.has(feature)) return null;
    if (feature === "decimal" && base(l) === "en") return "point";
    const m = tally.get(`${base(l)}:${feature}`)!;
    const most = Math.max(...m.values());
    const top = [...m].filter(([, c]) => c === most).map(([f]) => f);
    if (top.length === 1) return top[0];
    if (feature === "decimal") return top.includes("comma") ? "comma" : top[0];
    return top[0]; // a tie: the one written first
  };

  const out: Warning[] = [];
  const groups = new Map<string, typeof tokens>();
  for (const t of tokens) {
    const want = expected(t.block.lang, t.feature);
    if (want === t.form) continue;
    const k = `${CODE[t.feature]}:${t.feature}:${t.block.scope.key}:${t.form}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  for (const [id, ts] of groups) {
    const t = ts[0];
    const scope = t.block.scope;
    const want = expected(t.block.lang, t.feature);
    // an example of how the rest is written, for the message
    const sample = want ? tokens.find((x) => x.feature === t.feature && x.form === want && base(x.block.lang) === base(t.block.lang))?.raw : undefined;
    const fixable = ts.every((x) => x.edit(want ?? "") !== null);
    out.push({
      id, code: CODE[t.feature], level: "review",
      params: {
        feature: t.feature, found: t.form, expected: want ?? "", count: ts.length,
        examples: [...new Set(ts.map((x) => x.raw.trim()))].slice(0, 3).map((x) => `«${x}»`).join(", "),
        sample: sample ?? "", scope: scope.kind, number: scope.number ?? 0, lang: t.block.lang,
        blocks: [...new Set(ts.map((x) => x.block.id))].join(","), fixable: fixable ? 1 : 0,
      },
      where: { path: t.block.path, block: t.block.id },
    });
  }
  return out;
}
