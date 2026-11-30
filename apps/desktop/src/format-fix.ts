// Record 0110: what the checks of the numeric format and of the order of tables and figures do in
// the text, with the same rules as the core (formatFixes, handMentions): write the numbers of a
// table, the abstract or the text like the rest; turn "tabla 3" written by hand into a
// cross-reference; and take a table or figure after its first citation. Each, one undo step;
// with the change tracking on, the edits are tracked like any other.
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { formatFixes, handMentions, type CheckWarning, type FormatFeature } from "@scidesk/core";
import { movePart } from "./part-drag.ts";

/** Other inline nodes and deleted text, which no number crosses. */
const STOP = "￼";

/** The text of a textblock, and the document position of each of its characters. */
function textOf(node: PMNode, pos: number): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  node.forEach((child, offset) => {
    const p = pos + 1 + offset;
    if (child.isText) {
      const deleted = child.marks.some((m) => m.type.name === "deletion");
      for (let i = 0; i < child.text!.length; i++) { text += deleted ? STOP : child.text![i]; at.push(p + i); }
    } else { text += STOP; at.push(p); }
  });
  return { text, at };
}

/** The textblocks with these ids, with their position. */
function blocksById(doc: PMNode, ids: Set<string>): { node: PMNode; pos: number }[] {
  const out: { node: PMNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) { if (ids.has(node.attrs.id)) out.push({ node, pos }); return false; }
    return true;
  });
  return out;
}

/** A range of the text as document positions (an empty one is an insertion point). */
function range(t: { text: string; at: number[] }, block: { node: PMNode; pos: number }, index: number, length: number): [number, number] {
  const from = index < t.at.length ? t.at[index] : block.pos + block.node.nodeSize - 1;
  return [from, length ? t.at[index + length - 1] + 1 : from];
}

/**
 * Writes the numbers of each warning (decimal-separator, p-format, unit-space, ci-format) as the
 * rest of the article does, in one step. Gives how many numbers changed.
 */
export function fixNumberFormat(editor: Editor, warnings: CheckWarning[]): number {
  const edits: { from: number; to: number; text: string }[] = [];
  let changed = 0;
  for (const w of warnings) {
    const ids = new Set(String(w.params.blocks ?? "").split(",").filter(Boolean));
    for (const block of blocksById(editor.state.doc, ids)) {
      const t = textOf(block.node, block.pos);
      const fixes = formatFixes(t.text, String(w.params.lang), w.params.feature as FormatFeature, String(w.params.found), String(w.params.expected));
      for (const f of fixes) {
        const [from, to] = range(t, block, f.index, f.length);
        edits.push({ from, to, text: f.text });
      }
    }
    changed += Number(w.params.count) || 0;
  }
  if (!edits.length) return 0;
  const tr = editor.state.tr;
  // from the end, so that the positions before stay valid
  for (const e of edits.sort((a, b) => b.from - a.from)) {
    if (e.text) tr.insertText(e.text, e.from, e.to);
    else tr.delete(e.from, e.to);
  }
  editor.view.dispatch(tr);
  return changed;
}

/** Turns numbers written by hand ("tabla 3") into cross-references to the table or figure that has that number; one step. */
export function handToXref(editor: Editor, warnings: CheckWarning[]): number {
  const schema = editor.state.schema;
  const edits: { from: number; to: number; target: string }[] = [];
  const byBlock = new Map<string, CheckWarning[]>();
  for (const w of warnings) if (w.where && w.params.target) byBlock.set(w.where.block, [...(byBlock.get(w.where.block) ?? []), w]);
  for (const block of blocksById(editor.state.doc, new Set(byBlock.keys()))) {
    const t = textOf(block.node, block.pos);
    const mentions = handMentions(t.text);
    for (const w of byBlock.get(block.node.attrs.id) ?? []) {
      const same = mentions.filter((m) => m.kind === w.params.kind && m.number === Number(w.params.number));
      const m = same[Number(w.params.occurrence) || 0];
      if (!m) continue;
      const [from, to] = range(t, block, m.index, m.length);
      edits.push({ from, to, target: String(w.params.target) });
    }
  }
  if (!edits.length) return 0;
  const tr = editor.state.tr;
  for (const e of edits.sort((a, b) => b.from - a.from)) tr.replaceWith(e.from, e.to, schema.nodes.xref.create({ target: e.target }));
  editor.view.dispatch(tr);
  return edits.length;
}

/** Takes a table or figure after the block `after` (after its first citation, by the checks); one step. */
export function movePartAfter(editor: Editor, part: string, after: string): boolean {
  const { doc } = editor.state;
  let from = -1, gap = -1;
  doc.forEach((n, offset) => {
    if (n.attrs.id === part && /^(table|figure)(Part|Ref)$/.test(n.type.name)) from = offset;
    if (n.attrs.id === after) gap = offset + n.nodeSize;
  });
  if (from < 0 || gap < 0) return false;
  const tr = movePart(editor.state, from, gap);
  if (!tr) return false;
  editor.view.dispatch(tr);
  return true;
}
