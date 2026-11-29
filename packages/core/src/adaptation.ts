// The adaptation to a journal (PLAN 5.9, P21, record 0107): what choosing or changing the
// journal of an article means, in two parts. What SciDesk applies by itself when exporting
// for the journal, without touching the text (citation style, page format, tables at the
// end, figure captions in a list and the figures apart, the blinded manuscript and the
// title page, section numbering, the tables' lines); and what the author has to do, as
// tasks that take to their place in the text (limits, sections and declarations, the
// abstract's headings, the title and abstract in other languages, a letter's opening, the
// figures' formats). No AI, and nothing changes until the author does it: the report can
// be read before using the journal, as a preview, and says what is new compared with the
// article's current journal.
import type { JournalProfileFile, PMNode } from "@scidesk/formats";
import { fold } from "./blinding.ts";
import { blockText, checkArticle, type CheckCode, type CheckLevel, type CheckWarning } from "./checks.ts";
import { composite } from "./docx-export.ts";
import { documentFontsOf } from "./document-font.ts";
import { guideRead, profileIsOld, styleFollowsJournal } from "./journal-profiles.ts";
import { IMRAD, sectionLabel } from "./new-article.ts";
import { saveJson, type ArticleData, type Project } from "./project.ts";
import { bundledStyle } from "./resources.ts";
import { sectionNumberingOf } from "./sections.ts";

type Params = Record<string, string | number | boolean>;

/** What the export for the journal does by itself. */
export type AppliedCode =
  | "style" | "format" | "tables-end" | "figure-captions" | "image-metadata" | "blinded" | "title-page"
  | "section-numbering" | "table-style" | "own-fonts";
export interface AppliedItem { code: AppliedCode; params: Params }

/** The warnings of the checks that depend on the journal. */
const JOURNAL_CHECKS = new Set<CheckCode>([
  "word-limit", "abstract-word-limit", "references-limit", "tables-limit", "figures-limit", "figures-tables-limit",
  "authors-limit", "authors-advised", "keywords-limit", "keywords-min", "title-characters",
  "missing-declaration", "missing-section", "section-order", "extra-section",
  "blind-author", "blind-institution", "blind-city", "blind-self-citation", "blind-ethics", "blind-section", "blind-file-name",
]);

export type AdaptationCode =
  | CheckCode
  | "type-missing" | "language" | "title-also" | "abstract-also" | "keywords-also"
  | "abstract-sections" | "abstract-structured" | "abstract-unstructured" | "opening"
  | "own-style" | "style-missing" | "english-variant" | "figure-format" | "elsewhere" | "optional-document" | "old-profile";

export interface AdaptationTask {
  /** Stable, like a warning's: a check's task has the check's id. */
  id: string;
  code: AdaptationCode;
  level: CheckLevel;
  params: Params;
  where?: { path: string; block: string };
  /** A task of the checks (it is also in the Warnings panel once the journal is used). */
  check: boolean;
  /** Not a task with the article's current journal (only when there is one and it is another). */
  fresh: boolean;
  /** A check marked "correct" or "not applicable", or dealt with in the blinded version. */
  ignored: boolean;
}

export interface AdaptationReport {
  journal: { id: string; title: string };
  /** The article already has this journal (the same id). */
  current: boolean;
  /** The title of the article's current journal, when it is another one: what `fresh` compares with. */
  comparedWith: string | null;
  articleType: string;
  /** The type's name in the journal's guide, when the profile has the type. */
  typeName: string | null;
  applied: AppliedItem[];
  tasks: AdaptationTask[];
}

const ABSTRACT = "manuscript/abstract.scidoc";
const BODY = "manuscript/article.scidoc";
const base = (lang: string) => lang.toLowerCase().split("-")[0];
const live = (n: PMNode) => !(n.marks ?? []).some((m) => m.type === "deletion");
/** A heading as written, to compare with the journal's: no case, accents, spaces or final colon. */
const norm = (s: string) => fold(s.trim().replace(/[.:]+$/, "")).replace(/\s+/g, " ");
const styleName = (id: string) => bundledStyle(id)?.name ?? id;

/** The project as it would be with `profile` as the article's journal (nothing is written). */
function withJournal(project: Project, folder: string, profile: JournalProfileFile): Project {
  const journals = new Map(project.journals);
  journals.set(profile.id, profile);
  return {
    ...project, journals,
    articles: project.articles.map((a) => (a.folder === folder ? { ...a, article: { ...a.article, journal: profile.id } } : a)),
  };
}

/** The article with what is on screen. */
function withLive(art: ArticleData, docs: Record<string, PMNode>): ArticleData {
  const documents = new Map(art.documents);
  for (const [p, doc] of Object.entries(docs)) {
    const file = documents.get(p);
    if (file) documents.set(p, { ...file, doc } as never);
  }
  return { ...art, documents };
}

const IMAGE_FORMAT: Record<string, string> = { jpg: "jpeg", jpeg: "jpeg", tif: "tiff", tiff: "tiff", png: "png", svg: "svg", eps: "eps", pdf: "pdf" };

/** The tasks the article has with `profile` as its journal. */
function tasksWith(project: Project, folder: string, profile: JournalProfileFile, docs: Record<string, PMNode>): Omit<AdaptationTask, "fresh">[] {
  const p = withJournal(project, folder, profile);
  const art = withLive(p.articles.find((a) => a.folder === folder)!, docs);
  const tasks: Omit<AdaptationTask, "fresh">[] = [];
  const add = (code: AdaptationCode, level: CheckLevel, id: string, params: Params = {}, where?: AdaptationTask["where"]) =>
    tasks.push({ id: `adapt:${id}`, code, level, params, ...(where ? { where } : {}), check: false, ignored: false });

  // ---------------------------------------------------------------- the checks that depend on the journal
  for (const w of checkArticle(p, folder, docs).warnings as CheckWarning[]) {
    if (!JOURNAL_CHECKS.has(w.code)) continue;
    tasks.push({ id: w.id, code: w.code, level: w.level, params: w.params, ...(w.where ? { where: w.where } : {}), check: true, ignored: !!w.ignored });
  }

  const type = art.article.articleType;
  const rules = profile.articleTypes.find((t) => t.articleType === type);
  const lang = art.article.lang;
  if (!rules) add("type-missing", "review", `type:${type}`, { type, types: profile.articleTypes.map((t) => t.articleType).join(",") });
  const langs = profile.languages.value;
  if (!langs.manuscript.some((l) => base(l) === base(lang))) add("language", "blocking", `language:${base(lang)}`, { lang, langs: langs.manuscript.join(",") });

  // ---------------------------------------------------------------- the title and the abstract in other languages
  const body = (art.documents.get(BODY)?.doc as PMNode | undefined)?.content ?? [];
  const titles = body.filter((n) => n.type === "title" && live(n));
  const titleLangs = titles.map((n, i) => base(String(n.attrs?.lang ?? (i === 0 ? lang : ""))));
  const sections = ((art.documents.get(ABSTRACT)?.doc as PMNode | undefined)?.content ?? []).filter((s) => s.type === "abstractSection" && live(s));
  const sectionIn = (l: string) => sections.find((s) => base(String(s.attrs?.lang ?? lang)) === base(l));
  const others = (list?: string[]) => [...new Set((list ?? []).map(base))].filter((l) => l !== base(lang));
  const firstTitle = titles[0] ? { path: BODY, block: String(titles[0].attrs!.id) } : undefined;
  for (const l of others(langs.titleAlso)) if (!titleLangs.includes(l)) add("title-also", "blocking", `title:${l}`, { lang: l }, firstTitle);
  // an article without abstract (a letter) asks for none in other languages either
  if (sections.length) {
    const first = { path: ABSTRACT, block: String(sections[0].attrs!.id) };
    for (const l of others(langs.abstractAlso)) if (!sectionIn(l)) add("abstract-also", "blocking", `abstract:${l}`, { lang: l }, first);
    for (const l of others(langs.keywordsAlso)) {
      const s = sectionIn(l);
      const keywords = (s?.content ?? []).filter((n) => n.type === "keywords").flatMap((k) => (k.content ?? []).filter((x) => blockText(x).trim()));
      if (s && !keywords.length) add("keywords-also", "blocking", `keywords:${l}`, { lang: l }, { path: ABSTRACT, block: String(s.attrs!.id) });
    }
  }

  // ---------------------------------------------------------------- the abstract's headings
  const abstractRules = rules?.abstract ?? (IMRAD.has(type) ? profile.abstract : undefined);
  if (abstractRules && type !== "letter") {
    for (const s of sections) {
      const l = String(s.attrs?.lang ?? lang);
      const headings = (s.content ?? []).filter((n) => n.type === "heading" && live(n)).map((n) => blockText(n).trim());
      const where = { path: ABSTRACT, block: String(s.attrs!.id) };
      const expected = abstractRules.sections?.value;
      if (!abstractRules.structured.value) {
        if (headings.length) add("abstract-unstructured", "review", `abstract-unstructured:${base(l)}`, { lang: l, count: headings.length }, where);
      } else if (!expected?.length) {
        if (!headings.length) add("abstract-structured", "review", `abstract-structured:${base(l)}`, { lang: l }, where);
      } else {
        // the journal's headings where the profile gives them in this language; elsewhere, how many
        const named = expected.every((e) => Object.keys(e.label).some((k) => base(k) === base(l)));
        const labels = expected.map((e) => e.label[Object.keys(e.label).find((k) => base(k) === base(l)) ?? ""] ?? sectionLabel(e.role, l));
        const differs = named ? labels.map(norm).join("|") !== headings.map(norm).join("|") : headings.length !== expected.length;
        if (differs) add("abstract-sections", "review", `abstract-sections:${base(l)}`, { lang: l, expected: labels.join(" · "), current: headings.join(" · "), named }, where);
      }
    }
  }

  // ---------------------------------------------------------------- a fixed opening ("Señor editor:")
  const opening = rules?.opening?.value?.trim();
  if (opening) {
    const first = body.find((n) => n.type === "paragraph" && live(n) && blockText(n).trim());
    if (!first || !norm(blockText(first)).startsWith(norm(opening))) add("opening", "review", "opening", { opening }, first ? { path: BODY, block: String(first.attrs!.id) } : firstTitle);
  }

  // ---------------------------------------------------------------- the citation style
  const journalStyle = profile.citationStyle.value.id;
  if (art.article.citationStyle.id !== journalStyle) {
    if (!bundledStyle(journalStyle)) add("style-missing", "review", "style-missing", { style: journalStyle });
    else if (!styleFollowsJournal(project, project.articles.find((a) => a.folder === folder)!, profile)) {
      add("own-style", "review", `own-style:${journalStyle}`, { style: styleName(art.article.citationStyle.id), journalStyle: styleName(journalStyle), id: journalStyle });
    }
  }

  // ---------------------------------------------------------------- English as the journal spells it
  const variant = profile.manuscriptFormat?.englishVariant?.value;
  const inEnglish = base(lang) === "en" || art.article.translations.some((l) => base(l) === "en");
  if (variant && inEnglish) {
    const gb = /^en-gb$/i.test(lang);
    // an article in English already marked as the journal's variant has nothing to do
    if (base(lang) !== "en" || gb !== (variant === "british")) add("english-variant", "review", `english:${variant}`, { variant });
  }

  // ---------------------------------------------------------------- the figures' formats
  const formats = profile.figures?.formats?.value?.map((f) => f.toLowerCase().replace(/^\./, "")).map((f) => IMAGE_FORMAT[f] ?? f);
  const { tree } = composite(art);
  if (formats?.length) {
    let n = 0;
    for (const node of tree.content ?? []) {
      if (node.type !== "figurePart" || !live(node)) continue;
      n++;
      const ext = (/\.([a-z0-9]+)$/i.exec(String(node.attrs!.image ?? ""))?.[1] ?? "").toLowerCase();
      const format = IMAGE_FORMAT[ext] ?? ext;
      if (format && !formats.includes(format)) add("figure-format", "review", `figure-format:${node.attrs!.id}`, { number: n, format: format.toUpperCase(), formats: profile.figures!.formats!.value.join(", ") }, { path: BODY, block: String(node.attrs!.id) });
    }
  }

  // ---------------------------------------------------------------- what goes outside the manuscript, and what the journal also takes
  for (const d of profile.declarations ?? []) {
    const where = d.placement?.value;
    if (d.required.value && (where === "submission-form" || where === "separate-file")) add("elsewhere", "info", `elsewhere:${d.kind}`, { role: d.kind, placement: where });
  }
  for (const o of profile.optionalDocuments ?? []) {
    const r = o.rules.value;
    add("optional-document", "info", `optional:${o.kind}`, { kind: o.kind, ...(r.min !== undefined ? { min: r.min } : {}), ...(r.max !== undefined ? { max: r.max } : {}), ...(r.maxCharacters !== undefined ? { maxCharacters: r.maxCharacters } : {}) });
  }
  if (profileIsOld(profile)) add("old-profile", "review", "old-profile", { date: guideRead(profile) ?? "" });
  return tasks;
}

/** What the export for the journal does by itself with `profile` as the article's journal. */
function appliedWith(project: Project, folder: string, profile: JournalProfileFile, docs: Record<string, PMNode>): AppliedItem[] {
  const p = withJournal(project, folder, profile);
  const art = withLive(p.articles.find((a) => a.folder === folder)!, docs);
  const items: AppliedItem[] = [];
  const { tables, figures } = composite(art);
  const fmt = profile.manuscriptFormat;

  // the style: the article's is already the journal's, or becomes it on using the journal
  const journalStyle = profile.citationStyle.value.id;
  const original = project.articles.find((a) => a.folder === folder)!;
  if (art.article.citationStyle.id === journalStyle) items.push({ code: "style", params: { style: styleName(journalStyle), follows: false } });
  else if (styleFollowsJournal(project, original, profile)) items.push({ code: "style", params: { style: styleName(journalStyle), follows: true, from: styleName(art.article.citationStyle.id) } });

  // the page, as the Word and the PDF for the journal write it
  const font = documentFontsOf(p, folder).journal;
  const margins = fmt?.sideMarginsCm?.value;
  items.push({
    code: "format", params: {
      font: font.family, size: font.size,
      ...(fmt?.lineSpacing ? { lineSpacing: fmt.lineSpacing.value } : {}),
      margin: margins ? (margins.max ?? margins.min) : 2.5,
      pageNumbers: fmt?.pageNumbers?.value !== false,
      lineNumbers: fmt?.lineNumbers?.value === true,
    },
  });
  if (fmt?.tables?.value === "end" && tables.size) items.push({ code: "tables-end", params: { count: tables.size } });
  if (fmt?.figureCaptionsList?.value === true && figures.size) items.push({ code: "figure-captions", params: { count: figures.size } });
  if (figures.size) items.push({ code: "image-metadata", params: { count: figures.size } });
  const blind = profile.review?.blind?.value;
  if (blind === "double") items.push({ code: "blinded", params: {} });
  if (blind === "double" || profile.review?.separateTitlePage?.value) items.push({ code: "title-page", params: {} });
  const numbering = sectionNumberingOf(p, folder);
  if (numbering.from === "journal") items.push({ code: "section-numbering", params: { value: numbering.value } });
  if (fmt?.tableStyle && tables.size) items.push({ code: "table-style", params: { style: fmt.tableStyle.value } });
  const own = checkArticle(p, folder, docs).warnings.find((w) => w.code === "own-font");
  if (own) items.push({ code: "own-fonts", params: { count: Number(own.params.count) } });
  return items;
}

const ORDER: Record<CheckLevel, number> = { blocking: 0, review: 1, info: 2 };

/**
 * The adaptation report of an article to `profile`, with what is on screen (`docs`, by path
 * in the article, as for the checks). Nothing is written: `profile` need not be the article's
 * journal yet, nor saved.
 */
export function adaptationReport(project: Project, folder: string, profile: JournalProfileFile, docs: Record<string, PMNode> = {}): AdaptationReport {
  const art = project.articles.find((a) => a.folder === folder);
  if (!art) throw new Error(`no article ${folder}`);
  const currentId = art.article.journal;
  const currentProfile = currentId ? project.journals.get(currentId) : undefined;
  const current = currentId === profile.id;
  const tasks = tasksWith(project, folder, profile, docs);
  // what is new compared with the article's current journal, when it is another one
  const before = currentProfile && !current ? new Set(tasksWith(project, folder, currentProfile, docs).map((t) => t.id)) : null;
  const all = tasks.map((t) => ({ ...t, fresh: before ? !before.has(t.id) : false }));
  all.sort((a, b) => Number(a.ignored) - Number(b.ignored) || ORDER[a.level] - ORDER[b.level] || Number(b.fresh) - Number(a.fresh));
  const rules = profile.articleTypes.find((t) => t.articleType === art.article.articleType);
  return {
    journal: { id: profile.id, title: profile.journal.title.value },
    current,
    comparedWith: before ? currentProfile!.journal.title.value : null,
    articleType: art.article.articleType,
    typeName: rules ? (rules.journalName[art.article.lang] ?? rules.journalName[base(art.article.lang)] ?? Object.values(rules.journalName)[0] ?? null) : null,
    applied: appliedWith(project, folder, profile, docs),
    tasks: all,
  };
}

/**
 * Record 0107: one more language of the title, the abstract and the keywords (the journal asks
 * for them), kept in article.json; the blocks themselves go in the text (`translationBlocks`).
 */
export async function addArticleTranslation(project: Project, folder: string, lang: string) {
  const art = project.articles.find((a) => a.folder === folder);
  if (!art) throw new Error(`no article ${folder}`);
  if (base(lang) === base(art.article.lang) || art.article.translations.some((l) => base(l) === base(lang))) return;
  const article = { ...art.article, translations: [...art.article.translations, lang] };
  await saveJson(project, `articles/${folder}/article.json`, article);
  art.article = article;
}

