// Abbreviations (PLAN 5.4 and 5.8, R11, record 0109): the list of the article's abbreviations,
// found where they are defined ("proteína C reactiva (PCR)", "DAS28 (Disease Activity Score
// 28)", and the legend of a table, "PCR: proteína C reactiva"), and four checks in each
// scope (the text, each abstract, each table and figure, which must stand alone): used before
// its definition, used and never defined, defined and never used, and defined twice. Each
// table and figure gets its legend of abbreviations, kept up to date from the definitions,
// as one of its general notes. No AI: rules on the article's own text.
import type { PMNode } from "@scidesk/formats";
import type { CheckWarning } from "./checks.ts";
import { headingRole, isClosingRole } from "./sections.ts";

type Warning = Omit<CheckWarning, "ignored">;
type Where = { path: string; block: string };

const base = (lang: string) => lang.toLowerCase().split("-")[0];

/** Words written in capitals in tables (GRADE's importance and certainty), not abbreviations. */
const CAPITAL_WORDS = new Set(["ALTA", "ALTO", "MODERADA", "MODERADO", "BAJA", "BAJO", "MUY", "CRÍTICO", "CRITICO", "IMPORTANTE", "NO", "SÍ", "SI", "NOTA", "AVISO", "TOTAL", "FIN", "HIGH", "MODERATE", "LOW", "VERY", "CRITICAL", "IMPORTANT", "NOT", "YES", "NOTE", "WARNING", "END"]);

/** Written in capitals for the most part, with at least two ("PCR", "DAS28", "IgG", "TNFα", "COVID-19"); not a small Roman numeral nor a word in capitals. */
export function looksLikeAbbreviation(t: string): boolean {
  if (t.length < 2 || t.length > 12) return false;
  const letters = [...t].filter((ch) => /\p{L}/u.test(ch));
  const upper = letters.filter((ch) => /\p{Lu}/u.test(ch)).length;
  if (upper < 2 || upper * 2 < letters.length) return false;
  // Roman numerals as they are used (stage II, type IV, 1 to 39), not "CI", "DM" or "MD"
  if (/^X{0,3}(?:IX|IV|V?I{0,3})$/.test(t) || CAPITAL_WORDS.has(t)) return false;
  // a word in capitals: an accented vowel, or eight letters or more and nothing else
  return !/[ÁÉÍÓÚ]/.test(t) && !(letters.length === t.length && t.length >= 8 && upper === letters.length);
}

/** A plural written with a final "s" ("DMARDs", "PtCs", "AINEs") is the same abbreviation. */
export const singular = (t: string) => (/[\p{Lu}\p{N}]s$/u.test(t) && looksLikeAbbreviation(t.slice(0, -1)) ? t.slice(0, -1) : t);

/** What journals take without a definition, and units. */
const WELL_KNOWN = new Set(["DNA", "RNA", "ADN", "ARN", "HIV", "VIH", "AIDS", "SIDA", "UK", "USA", "EE", "UU", "EEUU", "UI", "IU", "DOI", "URL", "PMID", "ISSN", "ISBN", "ORCID", "PDF"]);

const TOKEN = /(?<![\p{L}\p{N}])[\p{L}\p{N}]+(?:[-‐][\p{L}\p{N}]+)*(?![\p{L}\p{N}])/gu;

/**
 * The abbreviations used in a text, with where: a word with hyphens is taken whole when it is
 * known or looks like one ("IL-6", "COVID-19"), or by its parts ("anti-TNF", "DAS28-VSG" when
 * DAS28 and VSG are defined apart).
 */
export function abbreviationsIn(text: string, known: (s: string) => boolean = () => false): { short: string; index: number }[] {
  const out: { short: string; index: number }[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const whole = m[0];
    const parts = whole.split(/[-‐]/);
    let at = m.index!;
    const byParts = () => parts.map((p) => { const i = at; at += p.length + 1; return { short: p, index: i }; }).filter((x) => looksLikeAbbreviation(x.short));
    // "Anti-TNF", "anti-CD20": a plain word in it means its parts are what counts
    const plain = parts.some((x) => /^\p{Lu}?\p{Ll}{2,}$/u.test(x));
    if (known(singular(whole))) out.push({ short: whole, index: m.index! });
    else if (plain) out.push(...byParts());
    else if (parts.length > 1 && parts.some((x) => known(singular(x)))) out.push(...byParts().filter((x) => known(singular(x.short)) || looksLikeAbbreviation(x.short)));
    else if (looksLikeAbbreviation(whole)) out.push({ short: whole, index: m.index! });
    else if (parts.length > 1) out.push(...byParts());
  }
  // what journals take without a definition, unless the article defines it as something else
  return out.map((x) => ({ ...x, short: singular(x.short) })).filter((x) => !WELL_KNOWN.has(x.short) || known(x.short));
}

const STOP = new Set(["el", "la", "los", "las", "un", "una", "unos", "unas", "del", "de", "con", "en", "por", "y", "o", "the", "a", "an", "of", "with", "in", "and", "or", "by"]);

/**
 * The long form of `short` at the end of `before` (Schwartz and Hearst's rule: every letter and
 * digit of the short form, right to left, in the long form, the first at the start of a word,
 * within min(|short| + 5, 2|short|) words); null when they do not match.
 */
export function longFormFor(short: string, before: string): string | null {
  const s = short.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (s.length < 2) return null;
  const words = before.trim().split(/\s+/);
  const limit = Math.min(s.length + 5, s.length * 2);
  const cand = words.slice(-limit).join(" ");
  let si = s.length - 1, li = cand.length - 1;
  while (si >= 0) {
    const c = s[si];
    while (li >= 0 && (cand[li].toLowerCase() !== c || (si === 0 && li > 0 && /[\p{L}\p{N}]/u.test(cand[li - 1])))) li--;
    if (li < 0) return null;
    si--; li--;
  }
  const start = cand.lastIndexOf(" ", li) + 1;
  const long = cand.slice(start).trim();
  return long && !/[()]/.test(long) && !long.split(/\s+/).includes(short) ? long : null;
}

const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * When the letters do not match in order (an English abbreviation of a Spanish term, "fármacos
 * antirreumáticos modificadores de la enfermedad (DMARD)"): the last words of the clause, after
 * any figure, when at least half the letters of the short form start one of them.
 */
function guessLongForm(before: string, short: string): string | null {
  const clause = before.split(/[,;:.()[\]](?:\s|$)/).pop()!.trim();
  let words = clause.split(/\s+/).filter(Boolean);
  const lastFigure = words.map((w) => /[\p{N}%]/u.test(w)).lastIndexOf(true);
  words = words.slice(lastFigure + 1);
  const letters = [...fold(short).replace(/[^\p{L}\p{N}]/gu, "")];
  words = words.slice(-Math.min(8, Math.max(3, letters.length + 1)));
  const fits = (ws: string[]) => {
    const initials = ws.map((w) => fold(w)[0]);
    return letters.filter((c) => { const i = initials.indexOf(c); if (i < 0) return false; initials.splice(i, 1); return true; }).length * 2 >= letters.length;
  };
  // the fewest last words that fit, not starting with "de", "la", "y"…
  for (let n = 1; n <= words.length; n++) {
    const ws = words.slice(-n);
    if (!STOP.has(ws[0].toLowerCase()) && fits(ws)) return ws.join(" ");
  }
  return null;
}

export interface FoundDefinition {
  short: string;
  long: string;
  /** Where the definition starts and ends in the text (the long form and its parenthesis). */
  index: number;
  end: number;
  /** The long form was not matched letter by letter: the words before it, to be checked. */
  guessed: boolean;
}

const PAREN = /\(([^()]{1,80})\)/gu;

/** The definitions of a text: "long form (SHORT)" and "SHORT (long form)". */
export function findDefinitions(text: string): FoundDefinition[] {
  const out: FoundDefinition[] = [];
  for (const m of text.matchAll(PAREN)) {
    const inside = m[1].split(/[,;]/)[0].trim();
    const before = text.slice(0, m.index!);
    const end = m.index! + m[0].length;
    if (looksLikeAbbreviation(inside) && !/\s/.test(inside) && /\p{L}/u.test(before)) {
      const long = longFormFor(inside, before);
      const guess = long ?? guessLongForm(before, inside);
      const at = guess ? before.lastIndexOf(guess) : -1;
      if (guess && !looksLikeAbbreviation(guess)) out.push({ short: singular(inside), long: guess, index: at >= 0 ? at : m.index!, end, guessed: !long });
      continue;
    }
    // "DAS28 (Disease Activity Score 28)": only when the letters match
    const word = /([\p{L}\p{N}]+(?:[-‐][\p{L}\p{N}]+)*)\s*$/u.exec(before)?.[1];
    if (word && looksLikeAbbreviation(word) && /\s/.test(m[1].trim())) {
      const long = longFormFor(word, m[1].trim());
      if (long && long === m[1].trim()) out.push({ short: singular(word), long, index: m.index! - word.length - (before.length - before.trimEnd().length), end, guessed: false });
    }
  }
  return out;
}

/**
 * A legend of abbreviations at the start of a note, "PCR: proteína C reactiva; VSG: velocidad…"
 * (with "Abreviaturas:" before, or not, and "," or "=" for ":"): its items, and where it ends
 * (a period ends it; what follows is another note written in the same paragraph).
 */
export function legendOf(text: string): { items: Map<string, string>; end: number } | null {
  let i = /^\s*(?:(?:Abreviaturas|Abbreviations)\s*[:.]\s*)?/iu.exec(text)![0].length;
  const items = new Map<string, string>();
  while (i < text.length) {
    const m = /^([^:;=,.]{1,16}?)\s*[:=,]\s*/u.exec(text.slice(i));
    if (!m) break;
    const key = m[1].trim();
    if (!looksLikeAbbreviation(key) && !/^[\p{Lu}\p{N}]/u.test(key)) break;
    const rest = text.slice(i + m[0].length);
    const stop = /;|\.(?:\s|$)/u.exec(rest);
    let value = (stop ? rest.slice(0, stop.index) : rest).trim();
    // "CI: Intervalo de confianza a. Los grupos…": the letter is the next note's, written in the same paragraph
    const letter = stop && stop[0] !== ";" ? /\s+\p{Ll}$/u.exec(rest.slice(0, stop.index)) : null;
    if (letter) value = rest.slice(0, letter.index).trim();
    if (!value || value.length > 120) break;
    items.set(singular(key), value);
    if (letter) { i += m[0].length + letter.index; break; }
    i += m[0].length + (stop ? stop.index + stop[0].length : rest.length);
    if (!stop || stop[0] !== ";") break;
    while (text[i] === " ") i++;
  }
  return items.size && [...items.keys()].some(looksLikeAbbreviation) ? { items, end: i } : null;
}
export const legendItems = (text: string) => legendOf(text)?.items ?? null;

/** The legend line of a table or figure: its abbreviations in alphabetical order; "XX" (a pending marker) where no definition is known. */
export function legendLine(shorts: string[], expansion: (s: string) => string | undefined, lang: string): string {
  const sorted = [...new Set(shorts)].sort((a, b) => a.localeCompare(b, base(lang), { sensitivity: "base" }));
  return `${sorted.map((s) => `${s}: ${expansion(s) ?? "XX"}`).join("; ")}.`;
}

export interface AbbreviationEntry {
  short: string;
  /** The long form: from its first definition in the text, a legend or an abstract; null when it is never defined. */
  long: string | null;
  guessed: boolean;
  /** Where it is first defined, and first used (outside its definitions). */
  definedAt: Where | null;
  firstUse: Where | null;
  uses: number;
  /** The scopes it is used in: "body", "abstract:es", "table:<id>", "figure:<id>". */
  scopes: string[];
}

export interface AbbreviationReport {
  list: AbbreviationEntry[];
  warnings: Warning[];
}

interface Block { id: string; text: string; lang: string; legend?: { items: Map<string, string>; end: number } }
interface Scope { key: string; kind: "body" | "abstract" | "table" | "figure"; lang: string; path: string; blocks: Block[]; part?: { id: string; number: number; legendNote: string | null } }

/**
 * The abbreviations of an article: `tree` is the composite body, `abstract` the abstract's
 * document, `partPath` the file of a table or figure of the tree, `numbers` their numbers, and
 * `text` the plain text of a block.
 */
export function abbreviationReport(opts: { tree: PMNode; abstract?: PMNode; partPath: (part: PMNode) => string | undefined; numbers: Map<string, number>; lang: string; text: (n: PMNode) => string }): AbbreviationReport {
  const { tree, abstract, partPath, numbers, lang, text } = opts;
  const live = (n: PMNode) => !(n.marks ?? []).some((m) => m.type === "deletion");
  const langOf = (n: PMNode, l: string) => (typeof n.attrs?.lang === "string" && n.attrs.lang ? (n.attrs.lang as string) : l);
  const scopes: Scope[] = [];
  const body: Scope = { key: "body", kind: "body", lang, path: "manuscript/article.scidoc", blocks: [] };
  scopes.push(body);
  // text blocks of a subtree, in order
  const blocksOf = (n: PMNode, l: string, into: Block[]) => {
    if (!live(n)) return;
    if (["paragraph", "tableCaption", "tableNote", "figureCaption", "figureNote"].includes(n.type)) {
      into.push({ id: String(n.attrs?.id ?? ""), text: text(n), lang: langOf(n, l) });
      return;
    }
    n.content?.forEach((c) => blocksOf(c, langOf(n, l), into));
  };
  let role: string | null = null;
  for (const n of tree.content ?? []) {
    if (!live(n) || n.type === "title") continue;
    if (n.type === "heading") { if (((n.attrs?.level as number) ?? 1) === 1) role = headingRole(n); continue; }
    if (n.type === "tablePart" || n.type === "figurePart") {
      const kind = n.type === "tablePart" ? "table" : "figure";
      const id = String(n.attrs?.id ?? "");
      const scope: Scope = { key: `${kind}:${id}`, kind, lang, path: partPath(n) ?? body.path, blocks: [], part: { id, number: numbers.get(id) ?? 0, legendNote: null } };
      blocksOf(n, lang, scope.blocks);
      // the legend: a general note written as one
      for (const c of n.content ?? []) {
        const legend = (c.type === "tableNote" || c.type === "figureNote") && c.attrs?.kind === "general" && live(c) ? legendOf(text(c)) : null;
        if (!legend) continue;
        const b = scope.blocks.find((x) => x.id === c.attrs?.id);
        if (b) b.legend = legend;
        scope.part!.legendNote ??= String(c.attrs?.id);
      }
      scopes.push(scope);
      continue;
    }
    // the references and the back matter (declarations, contributions, acknowledgements) are not checked
    if (role === "references" || (role && isClosingRole(role))) continue;
    blocksOf(n, lang, body.blocks);
  }
  for (const s of (abstract?.content ?? []).filter((x) => x.type === "abstractSection" && live(x))) {
    const l = String(s.attrs?.lang ?? lang);
    const scope: Scope = { key: `abstract:${base(l)}`, kind: "abstract", lang: l, path: "manuscript/abstract.scidoc", blocks: [] };
    for (const c of s.content ?? []) if (c.type === "paragraph") blocksOf(c, l, scope.blocks);
    scopes.push(scope);
  }

  // ---------------------------------------------------------------- definitions, everywhere
  interface Def { short: string; long: string; guessed: boolean; scope: Scope; block: number; index: number; end: number; legend: boolean }
  const defs: Def[] = [];
  for (const scope of scopes) scope.blocks.forEach((b, i) => {
    if (b.legend) for (const [short, long] of b.legend.items) defs.push({ short, long, guessed: false, scope, block: i, index: 0, end: b.legend.end, legend: true });
    // what follows a legend in the same note is text like any other
    for (const d of findDefinitions(b.text.slice(b.legend?.end ?? 0))) defs.push({ ...d, index: d.index + (b.legend?.end ?? 0), end: d.end + (b.legend?.end ?? 0), scope, block: i, legend: false });
  });
  const defined = new Set(defs.map((d) => d.short));
  const known = (s: string) => defined.has(s);
  /** The long form for a legend: a legend's, then the text's, then an abstract's in the article's language. */
  const expansion = (short: string, l: string) => {
    const of = defs.filter((d) => d.short === short && !/^XX+$/.test(d.long));
    const pick = of.find((d) => d.legend) ?? of.find((d) => d.scope.kind === "body") ?? of.find((d) => base(d.scope.lang) === base(l)) ?? of[0];
    return pick?.long;
  };

  // ---------------------------------------------------------------- uses, scope by scope
  interface Use { short: string; scope: Scope; block: number; index: number }
  const uses: Use[] = [];
  for (const scope of scopes) scope.blocks.forEach((b, i) => {
    // a block written in capitals (a heading in a table) says nothing
    const letters = b.text.replace(/[^\p{L}]/gu, "");
    const capitals = letters.replace(/[^\p{Lu}]/gu, "").length;
    if (letters.length > 20 && capitals > letters.length * 0.6) return;
    // a line of the text in capitals ("ANEXOS", "ÍNDICE"), not in a table, whose cells may be one abbreviation
    if ((scope.kind === "body" || scope.kind === "abstract") && letters.length >= 5 && capitals >= letters.length * 0.9) return;
    const inDef = defs.filter((d) => d.scope === scope && d.block === i);
    for (const u of abbreviationsIn(b.text, known)) {
      if (inDef.some((d) => u.index >= d.index && u.index < d.end)) continue;
      uses.push({ short: u.short, scope, block: i, index: u.index });
    }
  });

  const warnings: Warning[] = [];
  const where = (scope: Scope, block: number): Where => ({ path: scope.path, block: scope.blocks[block].id });
  const scopeParams = (scope: Scope) => ({ scope: scope.kind, lang: scope.lang, number: scope.part?.number ?? 0 });
  for (const scope of scopes) {
    if (scope.kind === "table" || scope.kind === "figure") continue;
    const here = uses.filter((u) => u.scope === scope);
    const defsHere = defs.filter((d) => d.scope === scope);
    for (const short of new Set([...here.map((u) => u.short), ...defsHere.map((d) => d.short)])) {
      const d = defsHere.filter((x) => x.short === short);
      const u = here.filter((x) => x.short === short);
      const first = d[0];
      const long = expansion(short, scope.lang);
      if (!first) {
        warnings.push({ id: `abbr-undefined:${scope.key}:${short}`, code: "abbr-undefined", level: "review", params: { short, long: long ?? "", count: u.length, ...scopeParams(scope) }, where: where(scope, u[0].block) });
        continue;
      }
      const before = u.filter((x) => x.block < first.block || (x.block === first.block && x.index < first.index));
      if (before.length) warnings.push({ id: `abbr-before:${scope.key}:${short}`, code: "abbr-before", level: "review", params: { short, long: first.long, ...scopeParams(scope) }, where: where(scope, before[0].block) });
      if (d.length > 1) warnings.push({ id: `abbr-repeated:${scope.key}:${short}`, code: "abbr-repeated", level: "review", params: { short, long: first.long, count: d.length, ...scopeParams(scope) }, where: where(scope, d[1].block) });
      // defined in the text and used only in a table or figure is used
      const elsewhere = scope.kind === "body" && uses.some((x) => x.short === short && (x.scope.kind === "table" || x.scope.kind === "figure"));
      if (!u.length && !elsewhere) warnings.push({ id: `abbr-unused:${scope.key}:${short}`, code: "abbr-unused", level: "review", params: { short, long: first.long, ...scopeParams(scope) }, where: where(scope, first.block) });
    }
  }
  // each table and figure: what it uses, explained in its own caption or notes
  for (const scope of scopes) {
    if (scope.kind !== "table" && scope.kind !== "figure") continue;
    const used = [...new Set(uses.filter((u) => u.scope === scope).map((u) => u.short))];
    const explained = new Set(defs.filter((d) => d.scope === scope).map((d) => d.short));
    const alpha = (a: string, b: string) => a.localeCompare(b, base(scope.lang), { sensitivity: "base" });
    const missing = used.filter((s) => !explained.has(s)).sort(alpha);
    // a legend with what the part no longer uses, or with what it still has to write
    const legend = scope.part!.legendNote ? scope.blocks.find((b) => b.id === scope.part!.legendNote) : undefined;
    const items = legend?.legend?.items ?? null;
    const stale = items ? [...items.keys()].filter((s) => !used.includes(s)).sort(alpha) : [];
    if (!missing.length && !stale.length) continue;
    // the note as it will be: the new legend, and what followed the old one
    const rest = legend?.legend ? legend.text.slice(legend.legend.end).trim() : "";
    const line = `${legendLine(used, (s) => items?.get(s) ?? expansion(s, scope.lang), scope.lang)}${rest ? ` ${rest}` : ""}`;
    warnings.push({
      id: `abbr-legend:${scope.part!.id}:${missing.join(",")}:${stale.join(",")}`, code: "abbr-legend", level: "review",
      params: { kind: scope.kind, number: scope.part!.number, missing: missing.join(", "), stale: stale.join(", "), unknown: used.filter((s) => !items?.get(s) && !expansion(s, scope.lang)).sort(alpha).join(", "), line, note: scope.part!.legendNote ?? "", part: scope.part!.id },
      where: legend ? { path: scope.path, block: legend.id } : { path: scope.path, block: scope.part!.id },
    });
  }

  // ---------------------------------------------------------------- the list
  const list: AbbreviationEntry[] = [...new Set([...defs.map((d) => d.short), ...uses.map((u) => u.short)])].map((short) => {
    const d = defs.filter((x) => x.short === short && !/^XX+$/.test(x.long));
    const first = d.find((x) => x.scope.kind === "body") ?? d[0];
    const u = uses.filter((x) => x.short === short);
    const firstUse = u.find((x) => x.scope.kind === "body") ?? u[0];
    return {
      short, long: expansion(short, lang) ?? null, guessed: !!first?.guessed && !d.some((x) => !x.guessed),
      definedAt: first ? where(first.scope, first.block) : null, firstUse: firstUse ? where(firstUse.scope, firstUse.block) : null,
      uses: u.length, scopes: [...new Set(u.map((x) => x.scope.key))],
    };
  }).sort((a, b) => a.short.localeCompare(b.short, base(lang), { sensitivity: "base" }));
  return { list, warnings };
}
