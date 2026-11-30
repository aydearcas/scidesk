// The order of tables and figures (PLAN 5.8, "out of order", record 0110). Their numbers follow
// the order of their first cross-reference (PLAN 5.4), so what can be out of order is where they
// are placed: a table placed in the text before one with a lower number, or before the text
// first cites it, when the journal has them in the text. And a "tabla 3" written by hand is not
// a cross-reference: it does not follow when the tables move, and the table counts as not cited;
// `handMentions` finds them, here and in the editor, which turns them into cross-references.
import type { PMNode } from "@scidesk/formats";
import type { CheckWarning } from "./checks.ts";
import { headingRole } from "./sections.ts";

type Warning = Omit<CheckWarning, "ignored">;

export interface HandMention {
  kind: "table" | "figure";
  number: number;
  /** Where its digits are in the text, the only part that becomes a cross-reference. */
  index: number;
  length: number;
  /** The word as written ("tabla", "Figs."). */
  word: string;
}

const WORD = String.raw`(?<![\p{L}\p{N}])(tablas?|tables?|figuras?|figures?|figs?\.)`;
const ONE = String.raw`\d+[A-Za-z]?(?![\p{L}\p{N}]|[.,]\d)`;
const LIST = String.raw`(?:\s*[,–-]\s*|\s+(?:y|e|and)\s+)`;
const MENTION = new RegExp(String.raw`${WORD}\s+(${ONE}(?:${LIST}${ONE})*)`, "giu");

/** "tabla 3", "tablas 2 y 3", "Figs. 1A–2": each number written by hand after the word. */
export function handMentions(text: string): HandMention[] {
  const out: HandMention[] = [];
  for (const m of text.matchAll(MENTION)) {
    const word = m[1];
    // a caption written as text: "Figura 1. Diagrama de flujo…"
    if (!text.slice(0, m.index).trim() && /^\s*[.:]/.test(text.slice(m.index! + m[0].length))) continue;
    const kind = /^tabl/i.test(word) ? "table" : "figure";
    const listAt = m.index! + m[0].length - m[2].length;
    for (const d of m[2].matchAll(/\d+/g)) out.push({ kind, number: Number(d[0]), index: listAt + d.index!, length: d[0].length, word });
  }
  return out;
}

/** The longest increasing subsequence of `values`, as a set of positions. */
function increasing(values: number[]): Set<number> {
  const tails: number[] = [], prev: number[] = new Array(values.length).fill(-1);
  values.forEach((v, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (values[tails[mid]] < v) lo = mid + 1; else hi = mid; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const keep = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return keep;
}

/**
 * Where a part goes after its first citation: after the block that first cites it, and after
 * the tables and figures already placed there, unless one of its kind has a higher number.
 * The id of that block, or null when it is not cited in a block of the body.
 */
function placeAfterCitation(content: PMNode[], citedAt: number, kind: string, number: number, numberOf: (n: PMNode) => number | undefined): string | null {
  let i = citedAt;
  while (i + 1 < content.length) {
    const next = content[i + 1];
    if (next.type !== "tablePart" && next.type !== "figurePart") break;
    if (next.type === kind && (numberOf(next) ?? 0) > number) break;
    i++;
  }
  const id = content[i]?.attrs?.id;
  return typeof id === "string" ? id : null;
}

/**
 * The order of the tables and figures of the composite body `tree`: placed out of the order
 * of their numbers, before their first citation (only for those that go in the text for the
 * journal, `inText`), and the numbers written by hand. `partPath` gives the file of a part.
 */
export function orderWarnings(opts: {
  tree: PMNode; tableNo: Map<string, number>; figureNo: Map<string, number>;
  inText: { tables: boolean; figures: boolean };
  partPath: (part: PMNode) => string | undefined;
  text: (n: PMNode) => string;
}): Warning[] {
  const { tree, tableNo, figureNo, inText, partPath, text } = opts;
  const out: Warning[] = [];
  const content = (tree.content ?? []).filter((n) => !(n.marks ?? []).some((m) => m.type === "deletion"));
  const numberOf = (n: PMNode) => (n.type === "tablePart" ? tableNo : figureNo).get(String(n.attrs?.id));

  // the first citation of each part: the top-level block where its first cross-reference is
  const firstCited = new Map<string, number>();
  content.forEach((n, i) => {
    const visit = (x: PMNode) => {
      if (x.type === "xref" && !(x.marks ?? []).some((m) => m.type === "deletion")) {
        const t = String(x.attrs?.target);
        if (!firstCited.has(t)) firstCited.set(t, i);
      }
      x.content?.forEach(visit);
    };
    visit(n);
  });

  for (const type of ["tablePart", "figurePart"] as const) {
    const placed = content.map((n, i) => ({ n, i })).filter(({ n }) => n.type === type && numberOf(n) !== undefined);
    const kind = type === "tablePart" ? "table" : "figure";
    const inTextHere = type === "tablePart" ? inText.tables : inText.figures;
    const before = new Set<string>();
    // before its first citation
    if (inTextHere) for (const { n, i } of placed) {
      const id = String(n.attrs!.id);
      const cited = firstCited.get(id);
      if (cited === undefined || cited <= i) continue;
      // cited inside another table or figure: no paragraph to go after
      const after = content[cited].type === "tablePart" || content[cited].type === "figurePart" ? null : placeAfterCitation(content, cited, type, numberOf(n)!, numberOf);
      before.add(id);
      out.push({
        id: `part-before-citation:${id}`, code: "part-before-citation", level: "review",
        params: { kind, number: numberOf(n)!, part: id, after: after ?? "" },
        where: { path: "manuscript/article.scidoc", block: id },
      });
    }
    // out of the order of their numbers: those outside the longest run in order
    const keep = increasing(placed.map(({ n }) => numberOf(n)!));
    placed.forEach(({ n }, k) => {
      const id = String(n.attrs!.id);
      if (keep.has(k) || before.has(id)) return;
      const number = numberOf(n)!;
      // the first placed after it with a lower number, or the last placed before it with a higher one
      const later = placed.slice(k + 1).find(({ n: m }) => numberOf(m)! < number);
      const earlier = [...placed.slice(0, k)].reverse().find(({ n: m }) => numberOf(m)! > number);
      const cited = firstCited.get(id);
      const after = cited !== undefined && content[cited].type !== "tablePart" && content[cited].type !== "figurePart" ? placeAfterCitation(content, cited, type, number, numberOf) : null;
      out.push({
        id: `part-order:${id}`, code: "part-order", level: "review",
        params: { kind, number, other: numberOf((later ?? earlier)!.n)!, side: later ? "before" : "after", part: id, after: after && after !== id ? after : "" },
        where: { path: "manuscript/article.scidoc", block: id },
      });
    });
  }

  // numbers written by hand, in the body (not in the references) and in the tables and figures
  const byNumber = (kind: "table" | "figure", no: number) => [...(kind === "table" ? tableNo : figureNo)].find(([, x]) => x === no)?.[0];
  const caption = (id: string) => {
    const part = content.find((n) => String(n.attrs?.id) === id);
    const cap = part?.content?.find((c) => c.type === "tableCaption" || c.type === "figureCaption");
    const t = cap ? text(cap).trim() : "";
    return t.length > 60 ? `${t.slice(0, 59)}…` : t;
  };
  let role: string | null = null;
  const seen = new Map<string, number>();
  const look = (n: PMNode, path: string) => {
    if ((n.marks ?? []).some((m) => m.type === "deletion")) return;
    if (n.type === "heading") return;
    const id = typeof n.attrs?.id === "string" ? (n.attrs.id as string) : null;
    if (id && /^(paragraph|tableCaption|tableNote|figureCaption|figureNote)$/.test(n.type)) {
      for (const h of handMentions(text(n))) {
        const k = `${path}:${id}:${h.kind}:${h.number}`;
        const i = seen.get(k) ?? 0;
        seen.set(k, i + 1);
        const target = byNumber(h.kind, h.number);
        out.push({
          id: `xref-by-hand:${k}:${i}`, code: "xref-by-hand", level: "review",
          params: { kind: h.kind, number: h.number, word: h.word, target: target ?? "", caption: target ? caption(target) : "", occurrence: i },
          where: { path, block: id },
        });
      }
      return;
    }
    n.content?.forEach((c) => look(c, path));
  };
  for (const n of content) {
    if (n.type === "heading" && ((n.attrs?.level as number) ?? 1) === 1) { role = headingRole(n); continue; }
    if (n.type === "tablePart" || n.type === "figurePart") { look(n, partPath(n) ?? "manuscript/article.scidoc"); continue; }
    if (role === "references") continue;
    look(n, "manuscript/article.scidoc");
  }
  return out;
}
