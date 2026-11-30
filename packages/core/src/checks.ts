// Checks before submission, minimal panel of phase 1 (PLAN 5.8, R12, R43, record 0041):
// the journal's limits (words of the text and of each abstract, references, tables,
// figures, authors, keywords, characters of the title), the word count by section,
// pending markers left while writing ("XX", "??", "[REF]"…), and tables, figures and
// references that are never cited, and what gives the authors away under double-blind
// review (blinding.ts, R9). Three levels; every warning has a stable id, so that it
// can be marked "correct" or "not applicable" in article.json and does not come back. No
// AI and nothing sent anywhere: rules on the project's own files.
import type { ArticleFile, PMNode } from "@scidesk/formats";
import { blindHandling, blindingWarnings, type BlindHandling } from "./blinding.ts";
import { citationsOf } from "./citations.ts";
import { composite, numbering } from "./docx-export.ts";
import { abbreviationReport, type AbbreviationEntry } from "./abbreviations.ts";
import { numberWarnings } from "./numbers.ts";
import { numberFormatWarnings } from "./number-format.ts";
import { orderWarnings } from "./part-order.ts";
import { now, saveJson, type Project } from "./project.ts";
import { CLOSING_ORDER, headingRole } from "./sections.ts";

export type CheckLevel = "blocking" | "review" | "info";
export type CheckCode =
  | "word-limit" | "abstract-word-limit" | "references-limit" | "tables-limit" | "figures-limit" | "figures-tables-limit"
  | "authors-limit" | "authors-advised" | "keywords-limit" | "keywords-min" | "title-characters"
  | "pending" | "uncited-table" | "uncited-figure" | "uncited-reference" | "no-limits" | "own-font"
  | "missing-declaration" | "missing-section" | "section-order" | "extra-section"
  | "blind-author" | "blind-institution" | "blind-city" | "blind-self-citation" | "blind-ethics" | "blind-section" | "blind-file-name"
  | "percent-mismatch" | "ci-reversed" | "ci-outside" | "p-value" | "abstract-number" | "abstract-translation" | "sample-size"
  | "abbr-undefined" | "abbr-before" | "abbr-repeated" | "abbr-unused" | "abbr-legend"
  | "decimal-separator" | "p-format" | "unit-space" | "ci-format" | "part-order" | "part-before-citation" | "xref-by-hand";

export interface CheckWarning {
  /** Stable: the same thing gives the same id after any edit elsewhere. */
  id: string;
  code: CheckCode;
  level: CheckLevel;
  /** For the message, in the interface's language. */
  params: Record<string, string | number>;
  /** Where it is: the document (relative to the article folder) and the block. */
  where?: { path: string; block: string };
  /**
   * Present when the user marked it (it is still returned, to be reviewed), or when the blinded
   * version deals with it (record 0088: "replaced" or "omitted", by article.json's `blinding`).
   */
  ignored?: ArticleFile["ignoredWarnings"][number] | ({ warning: string; note?: string } & BlindHandling);
}

export interface SectionCount {
  heading: string; role: string | null; words: number; counted: boolean; block: string | null;
  /** Words of the tables placed in this section (captions, cells and notes); in `words` only when they count. */
  tableWords: number;
}
export interface CheckReport {
  warnings: CheckWarning[];
  counts: {
    /** Words of the text that the journal counts: from the first section to the last, without references or back matter; with the tables' when they count. */
    main: number;
    /** Record 0056: words of the tables in the counted sections, whether they are in `main`, and who says so. */
    tableWords: number;
    tableWordsCounted: boolean;
    tableWordsBy: "article" | "journal" | "default";
    sections: SectionCount[];
    abstract: { lang: string; words: number }[];
    keywords: { lang: string; count: number }[];
    titleCharacters: number;
    references: number;
    tables: number;
    figures: number;
    authors: number;
  };
  /** The limits that apply (journal profile, article type), for showing "1234 / 3000". */
  limits: Record<string, number>;
  /** Record 0109: the article's abbreviations, with their long form and where. */
  abbreviations: AbbreviationEntry[];
}

/** Why an article is not ready to submit yet, by the checks (record 0054). */
export type NotReady = "empty" | "abstract" | "keywords" | "authors" | "no-journal" | "blocking" | "pending";
export interface Readiness {
  ready: boolean;
  /** What stands in the way, in this order; empty when it is ready. */
  missing: NotReady[];
  /** Warnings that block submission, and pending markers, not marked as correct or not applicable. */
  blocking: number;
  pending: number;
}

/**
 * "Ready to submit", as far as SciDesk can tell without the journal's submission form: the
 * text has words, every abstract has words and keywords, someone signs, the article has a
 * journal whose profile has limits for its type, nothing blocks submission and no pending
 * marker is left (warnings the user marked as correct or not applicable do not count).
 * Uncited elements and other warnings to review do not stop it.
 */
export function readiness(report: CheckReport): Readiness {
  const active = report.warnings.filter((w) => !w.ignored);
  const blocking = active.filter((w) => w.level === "blocking").length;
  const pending = active.filter((w) => w.code === "pending").length;
  const missing: NotReady[] = [];
  if (report.counts.main === 0) missing.push("empty");
  if (report.counts.abstract.some((a) => a.words === 0)) missing.push("abstract");
  if (report.counts.keywords.some((k) => k.count === 0)) missing.push("keywords");
  if (report.counts.authors === 0) missing.push("authors");
  if (report.warnings.some((w) => w.code === "no-limits")) missing.push("no-journal");
  if (blocking) missing.push("blocking");
  if (pending) missing.push("pending");
  return { ready: missing.length === 0, missing, blocking, pending };
}

/** Sections that journals leave out of the word count of the text. */
const NOT_COUNTED = new Set(["references", "acknowledgements", "funding", "conflicts", "ethics", "consent", "data-availability", "registration", "ai-use", "contributions", "appendix"]);

/** Words as Word counts them: what is between spaces, if it has a letter or a digit. Citations do not count. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

/** The plain text of a block, without deleted text, citations or cross-references. */
export function blockText(n: PMNode): string {
  if (n.type === "text") return (n.marks ?? []).some((m) => m.type === "deletion") ? "" : n.text ?? "";
  if (n.type === "hardBreak") return " ";
  if (n.type === "citation" || n.type === "xref" || n.type === "noteRef") return "";
  const inner = (n.content ?? []).map(blockText);
  // blocks inside blocks (list items, cells) are separate words
  return (n.content ?? []).some((c) => c.content && c.type !== "text") ? inner.join(" ") : inner.join("");
}

/**
 * Pending markers left while writing (R12): XX (or more X), ?? (or more), and words in
 * brackets or in capitals: [REF], [CITA], [TODO], [PENDIENTE], [COMPROBAR], TODO, FIXME,
 * PENDIENTE, COMPROBAR. "comprobar" in lower case is an ordinary word and is not one.
 */
const PENDING = /(?<![\p{L}\p{N}])X{2,}(?![\p{L}\p{N}])|\?{2,}|\[(?:REFS?|CITAS?|CITE|TODO|PENDIENTE|COMPROBAR|CHECK|XX+)\]|(?<![\p{L}\p{N}])(?:TODO|FIXME|PENDIENTE|COMPROBAR)(?![\p{L}\p{N}])/giu;
export function pendingMarkers(text: string): { marker: string; index: number }[] {
  return [...text.matchAll(PENDING)]
    // bare words only in capitals; bracketed and symbols in any case
    .filter((m) => m[0].startsWith("[") || m[0].startsWith("?") || m[0] === m[0].toUpperCase())
    .map((m) => ({ marker: m[0], index: m.index! }));
}

const TEXT_BLOCKS = new Set(["paragraph", "heading", "title", "tableCaption", "tableNote", "figureCaption", "figureNote", "keyword"]);

/** Checks one article. `live` replaces saved documents by what is on screen, keyed by path in the article. */
export function checkArticle(project: Project, folder: string, live: Record<string, PMNode> = {}): CheckReport {
  const art0 = project.articles.find((a) => a.folder === folder);
  if (!art0) throw new Error(`no article ${folder}`);
  // the article with what is on screen
  const documents = new Map(art0.documents);
  for (const [p, doc] of Object.entries(live)) documents.set(p, { ...(documents.get(p) ?? { schemaVersion: 1, documentType: "article", lang: art0.article.lang, changes: {}, comments: {} }), doc } as never);
  const art = { ...art0, documents };
  const warnings: CheckWarning[] = [];
  const journal = art.article.journal ? project.journals.get(art.article.journal) : undefined;
  const rules = journal?.articleTypes.find((t) => t.articleType === art.article.articleType);
  const limits: Record<string, number> = {};
  for (const [k, v] of Object.entries(rules?.limits ?? {})) if (v && typeof (v as { value?: unknown }).value === "number") limits[k] = (v as { value: number }).value;
  if (journal?.abstract?.keywordsMin?.value !== undefined) limits.keywordsMin = journal.abstract.keywordsMin.value;
  const add = (w: Omit<CheckWarning, "ignored">) => warnings.push(w);

  // ---------------------------------------------------------------- counts
  const body = documents.get("manuscript/article.scidoc")!.doc as PMNode;
  const { tree, tables, figures } = composite(art);
  // record 0056: the tables' words count if the article says so, else if the journal says so
  const journalSays = rules?.limits.wordsIncludeTables?.value;
  const articleSays = art.article.countTableWords ?? null;
  const tableWordsCounted = articleSays ?? journalSays ?? false;
  const tableWordsBy = articleSays !== null ? "article" : journalSays !== undefined ? "journal" : "default";
  const sections: SectionCount[] = [];
  let current: SectionCount | null = null;
  for (const n of body.content ?? []) {
    if ((n.marks ?? []).some((m) => m.type === "deletion")) continue;
    if (n.type === "title") continue;
    if (n.type === "heading" && ((n.attrs!.level as number) ?? 1) === 1) {
      // record 0071: its own type, or the one its name says ("Agradecimientos" does not count)
      const role = headingRole(n);
      current = { heading: blockText(n), role, words: 0, counted: !NOT_COUNTED.has(role ?? ""), block: (n.attrs!.id as string) ?? null, tableWords: 0 };
      sections.push(current);
      continue;
    }
    if (!current) { current = { heading: "", role: null, words: 0, counted: true, block: null, tableWords: 0 }; sections.push(current); }
    if (n.type === "tableRef") {
      const part = tables.get(n.attrs!.id as string);
      const words = part ? countWords(blockText(part)) : 0;
      current.tableWords += words;
      if (tableWordsCounted) current.words += words;
      continue;
    }
    if (n.type === "figureRef") continue; // figures are not text
    current.words += countWords(blockText(n)); // subheadings count, as in Word
  }
  const main = sections.filter((s) => s.counted).reduce((a, s) => a + s.words, 0);
  const tableWords = sections.filter((s) => s.counted).reduce((a, s) => a + s.tableWords, 0);

  const abstractDoc = documents.get("manuscript/abstract.scidoc")?.doc as PMNode | undefined;
  const abstract = (abstractDoc?.content ?? []).map((s) => ({
    lang: (s.attrs!.lang as string) ?? art.article.lang,
    words: countWords((s.content ?? []).filter((n) => n.type !== "keywords" && n.type !== "heading").map(blockText).join(" ")),
    keywords: (s.content ?? []).filter((n) => n.type === "keywords").flatMap((k) => (k.content ?? []).filter((x) => blockText(x).trim())).length,
    block: s.attrs!.id as string,
  }));
  const title = (body.content ?? []).find((n) => n.type === "title");
  const titleCharacters = title ? blockText(title).trim().length : 0;
  const trees = [...(abstractDoc ? [abstractDoc] : []), tree];
  const cited = new Set(trees.flatMap(citationsOf).flatMap((c) => (c.attrs!.items as { ref: string }[]).map((i) => i.ref)));
  const authors = art.authors.authors.length;
  const tableNo = numbering(tree, [...tables.keys()]);
  const figureNo = numbering(tree, [...figures.keys()]);

  // ---------------------------------------------------------------- limits
  const over = (code: CheckCode, id: string, value: number, limit: number | undefined, level: CheckLevel = "blocking", extra: Record<string, string | number> = {}, where?: CheckWarning["where"]) => {
    if (limit !== undefined && value > limit) add({ id, code, level, params: { value, limit, ...extra }, where });
  };
  if (!journal || !rules) add({ id: `no-limits:${art.article.journal ?? "none"}:${art.article.articleType}`, code: "no-limits", level: "info", params: { journal: journal?.journal.title.value ?? "", type: art.article.articleType } });
  over("word-limit", "word-limit", main, limits.words);
  for (const a of abstract) over("abstract-word-limit", `abstract-word-limit:${a.lang}`, a.words, limits.abstractWords, "blocking", { lang: a.lang }, { path: "manuscript/abstract.scidoc", block: a.block });
  over("references-limit", "references-limit", cited.size, limits.references);
  over("tables-limit", "tables-limit", tables.size, limits.tables);
  over("figures-limit", "figures-limit", figures.size, limits.figures);
  over("figures-tables-limit", "figures-tables-limit", tables.size + figures.size, limits.figuresAndTables);
  over("authors-limit", "authors-limit", authors, limits.authors);
  over("authors-advised", "authors-advised", authors, limits.authorsAdvised, "review");
  for (const a of abstract) {
    over("keywords-limit", `keywords-limit:${a.lang}`, a.keywords, limits.keywords, "blocking", { lang: a.lang }, { path: "manuscript/abstract.scidoc", block: a.block });
    if (limits.keywordsMin !== undefined && a.keywords < limits.keywordsMin) add({ id: `keywords-min:${a.lang}`, code: "keywords-min", level: "review", params: { value: a.keywords, limit: limits.keywordsMin, lang: a.lang }, where: { path: "manuscript/abstract.scidoc", block: a.block } });
  }
  over("title-characters", "title-characters", titleCharacters, limits.titleCharacters, "blocking", {}, title ? { path: "manuscript/article.scidoc", block: title.attrs!.id as string } : undefined);

  // ---------------------------------------------------------------- sections the journal asks for (record 0072)
  // the level-1 sections of the body, by their type (their own, or what their name says)
  const sectionsHere = (tree.content ?? []).filter((n) => n.type === "heading" && ((n.attrs!.level as number) ?? 1) === 1 && !(n.marks ?? []).some((m) => m.type === "deletion"))
    .map((n) => ({ role: headingRole(n), block: n.attrs!.id as string, text: blockText(n).trim() }));
  const has = (role: string) => sectionsHere.some((s) => s.role === role);
  // a declaration the journal requires in the manuscript, missing: it would be sent back
  for (const d of journal?.declarations ?? []) {
    const placement = d.placement?.value;
    if (!d.required.value || (placement && placement !== "manuscript" && placement !== "before-references") || has(d.kind)) continue;
    add({ id: `missing-declaration:${d.kind}`, code: "missing-declaration", level: "blocking", params: { role: d.kind, placement: placement ?? "manuscript" } });
  }
  // the sections of this type of article, when the journal fixes them: missing, in another order, or not among them
  const fixed = rules?.sections?.value;
  if (fixed?.length) {
    const body = sectionsHere.filter((s) => !(CLOSING_ORDER as readonly string[]).includes(s.role ?? ""));
    for (const role of fixed) if (!(CLOSING_ORDER as readonly string[]).includes(role) && !has(role)) add({ id: `missing-section:${role}`, code: "missing-section", level: "review", params: { role } });
    const inOrder = body.filter((s) => s.role && fixed.includes(s.role as never)).map((s) => s.role!);
    const expected = fixed.filter((r) => inOrder.includes(r));
    if (inOrder.join() !== expected.join()) add({ id: `section-order:${art.article.articleType}`, code: "section-order", level: "review", params: { roles: fixed.join(",") } });
    for (const s of body) if (!s.role || !fixed.includes(s.role as never)) add({ id: `extra-section:${s.block}`, code: "extra-section", level: "review", params: { heading: s.text, roles: fixed.join(",") }, where: { path: "manuscript/article.scidoc", block: s.block } });
  }

  // ---------------------------------------------------------------- pending markers, in every document of the article
  for (const [path, file] of documents) {
    if (!/\.(scidoc|scitable|scifigure)$/.test(path)) continue;
    const visit = (n: PMNode, block: string | null) => {
      const id = typeof n.attrs?.id === "string" ? (n.attrs.id as string) : block;
      if (TEXT_BLOCKS.has(n.type)) {
        const seen = new Map<string, number>();
        for (const m of pendingMarkers(blockText(n))) {
          const k = m.marker.toUpperCase();
          const i = seen.get(k) ?? 0;
          seen.set(k, i + 1);
          add({ id: `pending:${path}:${id}:${k}:${i}`, code: "pending", level: "review", params: { marker: m.marker, text: blockText(n).slice(Math.max(0, m.index - 30), m.index + m.marker.length + 30).trim() }, where: id ? { path, block: id } : undefined });
        }
        return;
      }
      n.content?.forEach((c) => visit(c, id));
    };
    visit(file.doc as PMNode, null);
  }

  // ---------------------------------------------------------------- coherence of the figures (R8, record 0108)
  const partFiles = new Map<PMNode, string>();
  for (const n of body.content ?? []) {
    if (n.type !== "tableRef" && n.type !== "figureRef") continue;
    const part = (n.type === "tableRef" ? tables : figures).get(n.attrs!.id as string);
    if (part) partFiles.set(part, n.attrs!.src as string);
  }
  const firstTable = [...tableNo].find(([, no]) => no === 1)?.[0];
  for (const w of numberWarnings({ tree, abstract: abstractDoc, tables, partPath: (p) => partFiles.get(p), firstTable, lang: art.article.lang, text: blockText })) add(w);

  // ---------------------------------------------------------------- abbreviations (R11, record 0109)
  const abbreviations = abbreviationReport({ tree, abstract: abstractDoc, partPath: (p) => partFiles.get(p), numbers: new Map([...tableNo, ...figureNo]), lang: art.article.lang, text: blockText });
  for (const w of abbreviations.warnings) add(w);

  // ---------------------------------------------------------------- numeric format and order (record 0110)
  for (const w of numberFormatWarnings({ tree, abstract: abstractDoc, partPath: (p) => partFiles.get(p), numbers: new Map([...tableNo, ...figureNo]), lang: art.article.lang, text: blockText })) add(w);
  const fmt = journal?.manuscriptFormat;
  const inText = { tables: fmt?.tables?.value !== "end", figures: !fmt?.figureCaptionsList?.value };
  for (const w of orderWarnings({ tree, tableNo, figureNo, inText, partPath: (p) => partFiles.get(p), text: blockText })) add(w);

  // ---------------------------------------------------------------- own font or size (record 0047)
  // fragments with a font or size of their own: shown only in the free font mode, sent to
  // the coauthors and never to the journal; "Adapt to the journal" removes them
  let fragments = 0;
  let first: CheckWarning["where"];
  for (const [path, file] of documents) {
    if (!/\.(scidoc|scitable|scifigure)$/.test(path)) continue;
    const visit = (n: PMNode, block: string | null) => {
      const id = typeof n.attrs?.id === "string" ? (n.attrs.id as string) : block;
      if (n.type === "text" && n.marks?.some((m) => m.type === "fontFamily" || m.type === "fontSize")) {
        fragments++;
        if (!first && id) first = { path, block: id };
      }
      n.content?.forEach((c) => visit(c, id));
    };
    visit(file.doc as PMNode, null);
  }
  if (fragments) add({ id: "own-font", code: "own-font", level: "info", params: { count: fragments }, where: first });

  // ---------------------------------------------------------------- never cited
  const targets = new Set<string>();
  const findXrefs = (n: PMNode) => { if (n.type === "xref") targets.add(n.attrs!.target as string); n.content?.forEach(findXrefs); };
  trees.forEach(findXrefs);
  for (const id of tables.keys()) if (!targets.has(id)) add({ id: `uncited-table:${id}`, code: "uncited-table", level: "review", params: { number: tableNo.get(id)! }, where: { path: "manuscript/article.scidoc", block: id } });
  for (const id of figures.keys()) if (!targets.has(id)) add({ id: `uncited-figure:${id}`, code: "uncited-figure", level: "review", params: { number: figureNo.get(id)! }, where: { path: "manuscript/article.scidoc", block: id } });
  for (const r of project.library.references) {
    if (cited.has(r.id)) continue;
    const a = (r.csl.author as { family?: string; literal?: string }[] | undefined)?.[0];
    const year = (r.csl.issued as { "date-parts"?: number[][] } | undefined)?.["date-parts"]?.[0]?.[0];
    add({ id: `uncited-reference:${r.id}`, code: "uncited-reference", level: "info", params: { reference: `${a?.family ?? a?.literal ?? "?"} ${year ?? ""}`.trim(), title: String(r.csl.title ?? "").slice(0, 80) } });
  }

  // ---------------------------------------------------------------- blinded manuscript (R9, record 0087)
  for (const w of blindingWarnings(project, art, documents, tree, blockText, figures, figureNo)) add(w);

  // ---------------------------------------------------------------- ignored
  const ignored = new Map(art.article.ignoredWarnings.map((w) => [w.warning, w]));
  for (const w of warnings) { const i = ignored.get(w.id); if (i) w.ignored = i; }
  // record 0088: what the blinded version replaces or leaves out no longer gives the authors away
  for (const w of warnings) if (!w.ignored && w.code.startsWith("blind-")) { const h = blindHandling(art, w); if (h) w.ignored = { warning: w.id, ...h }; }
  const order: Record<CheckLevel, number> = { blocking: 0, review: 1, info: 2 };
  warnings.sort((a, b) => Number(!!a.ignored) - Number(!!b.ignored) || order[a.level] - order[b.level]);
  return {
    warnings,
    counts: {
      main, tableWords, tableWordsCounted, tableWordsBy, sections: sections.filter((s) => s.heading || s.words || s.tableWords), abstract: abstract.map(({ lang, words }) => ({ lang, words })),
      keywords: abstract.map(({ lang, keywords }) => ({ lang, count: keywords })), titleCharacters, references: cited.size,
      tables: tables.size, figures: figures.size, authors,
    },
    limits,
    abbreviations: abbreviations.list,
  };
}

/** Marks a warning "correct" or "not applicable" (R12): saved in article.json, so that it does not come back. */
export async function ignoreWarning(project: Project, folder: string, id: string | string[], status: "correct" | "not-applicable", note?: string) {
  const art = project.articles.find((a) => a.folder === folder);
  if (!art) throw new Error(`no article ${folder}`);
  // record 0085: several at once ("ignore all the 'not cited'"), in one write
  const ids = new Set(Array.isArray(id) ? id : [id]);
  const date = now();
  const entries = [...ids].map((warning) => ({ warning, status, date, ...(note?.trim() ? { note: note.trim() } : {}) }));
  const article = { ...art.article, ignoredWarnings: [...art.article.ignoredWarnings.filter((w) => !ids.has(w.warning)), ...entries] };
  await saveJson(project, `articles/${folder}/article.json`, article);
  art.article = article;
}

/**
 * Record 0056: whether the tables' words count in this article's word count; null follows
 * the journal profile (and, when it does not say, they do not count).
 */
export async function setCountTableWords(project: Project, folder: string, value: boolean | null) {
  const art = project.articles.find((a) => a.folder === folder);
  if (!art) throw new Error(`no article ${folder}`);
  const { countTableWords: _, ...rest } = art.article;
  const article = value === null ? rest : { ...rest, countTableWords: value };
  await saveJson(project, `articles/${folder}/article.json`, article);
  art.article = article;
}

/** Shows a warning again. */
export async function restoreWarning(project: Project, folder: string, id: string) {
  const art = project.articles.find((a) => a.folder === folder);
  if (!art) throw new Error(`no article ${folder}`);
  const article = { ...art.article, ignoredWarnings: art.article.ignoredWarnings.filter((w) => w.warning !== id) };
  await saveJson(project, `articles/${folder}/article.json`, article);
  art.article = article;
}

/** Pending markers left, for the export for the journal to say so (R12). */
export function pendingCount(project: Project, folder: string): number {
  return checkArticle(project, folder).warnings.filter((w) => w.code === "pending" && !w.ignored).length;
}

/**
 * What the export for the journal says before sending (R12, R9): pending markers left, and
 * what may give the authors away under double-blind review, not marked as correct.
 */
export function journalExportWarnings(project: Project, folder: string): string[] {
  const active = checkArticle(project, folder).warnings.filter((w) => !w.ignored);
  const pending = active.filter((w) => w.code === "pending").length;
  const blinding = active.filter((w) => w.code.startsWith("blind-")).length;
  return [
    ...(pending ? [`${pending} pending marker(s) left in the text (XX, ??, [REF]…)`] : []),
    ...(blinding ? [`${blinding} thing(s) in the text may identify the authors (double-blind review)`] : []),
  ];
}
