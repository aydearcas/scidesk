#!/usr/bin/env node
// SciDesk's command line (R33), on the same core as the app.
//   scidesk new <dir> --name <name> --title <title> [--lang es] [--type original] [--also en]
//                [--journal reumatologia-clinica] [--style <style>]   (the wizard's choices; journals: scidesk journals)
//   scidesk add-article <dir> --title <title> [--folder <name>] [--lang es] [--type …] [--also en] [--journal …] [--style …]
//                another article in the project (folder from the title by default)
//   scidesk demo <dir>                 a new project with two paragraphs, a citation and two references
//   scidesk check <dir>                validate the project and check each article (limits, words, pending, uncited, spelling; --all-words)
//   scidesk table-words <dir> on|off|journal [--article main]   whether the tables' words count (record 0056)
//   scidesk section-numbering <dir> none|1.|1|journal [--article main]   numbered sections (record 0070)
//   scidesk ignore <dir> <warning id> [--as correct|not-applicable] [--note <text>] [--restore] [--article main]
//   scidesk spell-ignore <dir> <word> [--undo] [--article main]   a word the checker does not underline in this article
//   scidesk blind-replace <dir> <text> [<replacement>] [--undo] [--article main]   replaced in the blinded version only (record 0088)
//   scidesk blind-omit <dir> <heading id> [--undo] [--article main]   a section out of the blinded version, on the title page
//   scidesk export <dir> [--profile coauthors|journal|title-page|pdf] [--article main]
//                [--standard tagged|ua-1|a-2a|a-4] [--typst]   (pdf: needs the scidesk-pdf binary)
//   scidesk import <dir> <copy.docx> --by <name> [--article main]
//   scidesk show <dir> <proposals.json>
//   scidesk comments <dir> [--all] [--article main]   the comments with their replies (--all: the resolved too)
//   scidesk refs <dir> <file.ris|.nbib|.bib|.json>   import references into the own library
//   scidesk from-word <dir> <file.docx>              a new project from a Word document
//   scidesk library <dir> [--search <words>]         the library, with how often each is cited
//   scidesk ref-delete <dir> <reference id>          delete a reference that is not cited
//   scidesk authors <dir> [--article main]          who signs, with affiliations, CRediT and warnings
//   scidesk recover <dir> [--apply|--discard] [--store <folder>]   unsaved changes left by a closed window
//   scidesk styles                                   the citation styles included
//   scidesk journals [--area rheumatology,cardiology]   the journals SciDesk knows (with a profile or only
//                                                    their style); with areas, those suggested for them first
//   scidesk zotero-collections                       the collections of Zotero (local API, Zotero open)
//   scidesk zotero <dir>                             sync a library linked to a Zotero collection
//                (new … --zotero <collection key> links a new project's library to that collection)
//   scidesk areas                                    the main areas a user can choose (first start, Settings)
//   scidesk style <dir> <style> [--article main]     choose an article's style (id, file or name)
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { appLocalDataDir, readAsset, NodeFs, NodeStore, nodeRasterizer, nodeResources, nodeTypstCompiler, scideskPdfBinary } from "./node-fs.ts";
import { exportPdf, manuscriptTypst, type PdfStandard } from "./typst-export.ts";
import { Recovery } from "./recovery.ts";
import { addArticle, articleFolder, createProject, loadProject, ProjectError } from "./project.ts";
import { createDemoProject } from "./demo.ts";
import { JOURNAL_CATALOG, journalTranslations } from "./new-article.ts";
import { AREAS, areaFit, splitByAreas } from "./areas.ts";
import { collectionTree, fetchTransport, syncZoteroLibrary, ZoteroLocal, zoteroLibraryMode } from "./zotero.ts";
import { exportDocx, type ExportProfile } from "./docx-export.ts";
import { importCopy } from "./round.ts";
import { exportTitlePage } from "./title-page.ts";
import { importReferences } from "./library-import.ts";
import { projectFromWord } from "./word-import.ts";
import { deleteReference, referenceUses, searchLibrary, setCitationStyle, summarize } from "./library.ts";
import { BUNDLED_STYLES, findStyle } from "./resources.ts";
import { checkAuthorship, displayName } from "./authorship.ts";
import { checkArticle, ignoreWarning, restoreWarning, setCountTableWords } from "./checks.ts";
import { ignoreWord, spellingReport, unignoreWord } from "./spelling.ts";
import { articleComments } from "./comments.ts";
import { listSnapshots, loadSnapshot, saveSnapshot } from "./snapshot.ts";
import { compareVersions, currentFiles, restoreSnapshot } from "./history.ts";
import { defaultBlindReplacement, setBlindOmitted, setBlindReplacement } from "./blinding.ts";
import { titlePageModel } from "./title-page.ts";
import { sectionNumberingOf, sectionNumbers, setSectionNumbering, type SectionNumbering } from "./sections.ts";
import { copyState, knownJournals, newProfile, profileIssues, saveStoredProfile, saveStoredReview, setArticleJournal, storedGuide, storedProfile, storedProfiles, storedReview, writeProjectJournal } from "./journal-profiles.ts";
import { changedData, journalPackageZip, readJournalResponse } from "./llm-journal.ts";
import { adaptationReport } from "./adaptation.ts";
import type { JournalProfileFile, PMNode } from "@scidesk/formats";

const [cmd, dir, ...rest] = process.argv.slice(2);
const opt = (name: string, def?: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : def;
};
const positional = rest.filter((a, i) => !a.startsWith("--") && !rest[i - 1]?.startsWith("--"));

async function main() {
  if (cmd === "styles") {
    for (const s of BUNDLED_STYLES) console.log(`${s.file.replace(/\.csl$/, "").padEnd(36)} ${s.format.padEnd(12)} ${s.name}${s.parent ? ` (uses ${s.parent})` : ""}`);
    return;
  }
  if (cmd === "zotero-collections") {
    for (const c of collectionTree(await new ZoteroLocal(fetchTransport()).collections())) console.log(`${c.key}  ${"  ".repeat(c.depth)}${c.name} (${c.items})`);
    return;
  }
  if (cmd === "areas") {
    for (const a of AREAS) console.log(`${a.id.padEnd(26)} ${a.group.padEnd(9)} ${String(a.openalex).padEnd(5)} ${a.name.en} / ${a.name.es}`);
    return;
  }
  if (cmd === "journal-package" || cmd === "journal-answer") {
    // record 0106: a profile of this computer (or SciDesk's), as a package for an LLM, and its answer back
    const all = process.argv.slice(3);
    const flag = (name: string) => { const i = all.indexOf(`--${name}`); return i >= 0 ? all[i + 1] : undefined; };
    const args = all.filter((a, i) => !a.startsWith("--") && !all[i - 1]?.startsWith("--"));
    const store = new NodeStore(flag("store") ?? appLocalDataDir());
    const id = args[0];
    const entry = JOURNAL_CATALOG.find((j) => j.id === id);
    const profile: JournalProfileFile | null = id ? (await storedProfile(store, id)) ?? (entry?.profile ? JSON.parse(await readAsset(`journals/${entry.profile}`)) : entry ? newProfile({ title: entry.title, from: entry }) : null) : null;
    if (!profile) throw new Error(`usage: scidesk ${cmd} <profile id> ${cmd === "journal-package" ? "[--guide guide.txt] [--lang es|en] [--out package.zip]" : "<answer file>"} [--store <dir>]`);
    if (cmd === "journal-package") {
      const guide = flag("guide") ? await readFile(flag("guide")!, "utf8") : await storedGuide(store, profile.id);
      const { bytes, manifest } = await journalPackageZip(profile, { guide, lang: flag("lang") === "en" ? "en" : "es", generator: "SciDesk CLI" });
      const out = flag("out") ?? `paquete-llm-perfil-${profile.id}.zip`;
      await writeFile(out, bytes);
      await saveStoredReview(store, profile.id, { ...(await storedReview(store, profile.id)), packageId: manifest.id });
      console.log(`${out}: level ${manifest.level}, ${manifest.contents.map((c) => c.path).join(", ")}`);
    } else {
      if (!args[1]) throw new Error(`usage: scidesk journal-answer <profile id> <answer file> [--store <dir>]`);
      const review = await storedReview(store, profile.id);
      const r = await readJournalResponse(new Uint8Array(await readFile(args[1])), profile, review.packageId);
      const changed = changedData(profile, r.profile);
      await saveStoredProfile(store, r.profile);
      await saveStoredReview(store, profile.id, { ...review, pending: [...review.pending.filter((x) => !changed.some((c) => c.path === x.path)), ...changed] });
      for (const c of changed) console.log(`to review  ${c.path}${"before" in c ? `  (before: ${JSON.stringify(c.before)})` : ""}`);
      for (const i of r.issues) console.log(`${i.code.padEnd(11)}${i.path ?? ""}${i.detail ? `  ${i.detail}` : ""}`);
      for (const n of r.notes) console.log(`note       ${n}`);
      console.log(`${profile.id}: saved on this computer; ${changed.length} data to review in the Journal view`);
    }
    return;
  }
  if (cmd === "journals") {
    const all = process.argv.slice(3);
    const i = all.indexOf("--area");
    const areas = i >= 0 ? (all[i + 1] ?? "").split(",").map((a) => a.trim()).filter(Boolean) : [];
    const unknown = areas.filter((a) => !AREAS.some((x) => x.id === a));
    if (unknown.length) throw new Error(`unknown area ${unknown.join(", ")} (see: scidesk areas)`);
    // record 0105: this computer's profiles first, then SciDesk's
    const j = all.indexOf("--store");
    const known = knownJournals(await storedProfiles(new NodeStore(j >= 0 ? all[j + 1] : appLocalDataDir())).catch(() => []));
    const { suggested, others } = splitByAreas(known, areas);
    const line = (j: (typeof known)[number]) => console.log(`${j.id.padEnd(38)} ${j.origin === "mine" ? "yours     " : j.profile ? "profile   " : "style only"}  ${j.title}${areas.length && areaFit(j.areas, areas) === 1 ? "  (general)" : ""}`);
    if (areas.length) { console.log("suggested for your areas:"); suggested.forEach(line); console.log(others.length ? "other journals:" : ""); }
    others.forEach(line);
    return;
  }
  if (!cmd || !dir) {
    console.log("usage: scidesk <new|add-article|journal|adapt|zotero|table-words|section-numbering|demo|from-word|check|export|import|refs|library|ref-delete|style|authors|recover|ignore|show|comments|history|snapshot|compare|restore> <project folder> …  |  scidesk styles  |  scidesk journals  |  scidesk journal-package <id>  |  scidesk journal-answer <id> <answer>  |  scidesk areas  |  scidesk zotero-collections");
    process.exit(2);
  }
  const fs = new NodeFs(dir);
  switch (cmd) {
    case "new":
    case "add-article": {
      const lang = opt("lang", "es")!;
      // record 0105: a profile of this computer wins over SciDesk's of the same id
      const mine = opt("journal") ? await storedProfile(new NodeStore(opt("store", appLocalDataDir())!), opt("journal")!) : null;
      const entry = opt("journal") ? JOURNAL_CATALOG.find((j) => j.id === opt("journal")) : undefined;
      if (opt("journal") && !entry && !mine) throw new Error(`unknown journal ${opt("journal")} (see: scidesk journals)`);
      const profile = mine ?? (entry?.profile ? JSON.parse(await readAsset(`journals/${entry.profile}`)) : null);
      const style = opt("style") ? findStyle(opt("style")!)?.id : mine?.citationStyle.value.id ?? entry?.styleId;
      if (opt("style") && !style) throw new Error(`unknown style ${opt("style")} (see: scidesk styles)`);
      const choices = {
        title: opt("title", "Título del artículo")!, lang,
        articleType: opt("type", "original"), translations: opt("also")?.split(",") ?? (profile ? journalTranslations(profile, lang) : []),
        journal: profile, citationStyle: style, readStyle: (file: string) => readAsset(`styles/${file}`),
      };
      if (cmd === "add-article") {
        const before = await loadProject(fs);
        const folder = opt("folder") ?? (await articleFolder(before, choices.title));
        const p = await addArticle(before, { ...choices, folder });
        console.log(`added articles/${folder} (${p.articles.length} articles in the project)`);
        break;
      }
      let library: ReturnType<typeof zoteroLibraryMode> | undefined;
      const zotero = opt("zotero") ? new ZoteroLocal(fetchTransport()) : null;
      if (zotero) {
        const col = (await zotero.collections()).find((c) => c.key === opt("zotero"));
        if (!col) throw new Error(`no Zotero collection ${opt("zotero")} (see: scidesk zotero-collections)`);
        library = zoteroLibraryMode(col);
      }
      const p = await createProject(fs, { ...choices, name: opt("name", basename(dir))!, fileName: basename(fs.root), library });
      if (zotero) {
        const r = await syncZoteroLibrary(p, zotero);
        console.log(`linked to Zotero: ${r.total} references`);
      }
      console.log(`created ${p.manifestPath} (project ${p.manifest.id})`);
      break;
    }
    case "table-words": {
      const p = await loadProject(fs);
      const v = positional[0];
      if (!["on", "off", "journal"].includes(v ?? "")) throw new Error("usage: scidesk table-words <dir> on|off|journal [--article main]");
      const folder = opt("article", "main")!;
      await setCountTableWords(p, folder, v === "journal" ? null : v === "on");
      const r = checkArticle(p, folder);
      console.log(`${folder}: ${r.counts.main} words in the text; tables ${r.counts.tableWords}, ${r.counts.tableWordsCounted ? "counted" : "not counted"} (${r.counts.tableWordsBy})`);
      break;
    }
    case "section-numbering": {
      const p = await loadProject(fs);
      const v = positional[0];
      if (!["none", "1.", "1", "journal"].includes(v ?? "")) throw new Error("usage: scidesk section-numbering <dir> none|1.|1|journal [--article main]");
      const folder = opt("article", "main")!;
      await setSectionNumbering(p, folder, v === "journal" ? null : (v as SectionNumbering));
      const n = sectionNumberingOf(p, folder);
      const doc = p.articles.find((a) => a.folder === folder)!.documents.get("manuscript/article.scidoc")?.doc as PMNode | undefined;
      const numbers = doc ? sectionNumbers(doc, n.value) : new Map<string, string>();
      console.log(`${folder}: ${n.value === "none" ? "not numbered" : `numbered «${n.value}»`} (${n.from})`);
      for (const h of doc?.content ?? []) if (h.type === "heading") console.log(`  ${"  ".repeat(((h.attrs!.level as number) ?? 1) - 1)}${numbers.get(h.attrs!.id as string) ?? "—"} ${(h.content ?? []).map((c) => c.text ?? "").join("")}`);
      break;
    }
    case "zotero": {
      const p = await loadProject(fs);
      const r = await syncZoteroLibrary(p, new ZoteroLocal(fetchTransport()));
      console.log(`${r.total} references: ${r.added.length} added, ${r.updated.length} updated, ${r.removed.length} removed${r.keptCited.length ? `, ${r.keptCited.length} kept because cited (no longer in the collection)` : ""}`);
      for (const k of r.keptCited) console.log(`  kept: ${k.id} ${k.title}`);
      break;
    }
    case "demo": {
      await createDemoProject(fs, basename(fs.root));
      console.log(`demo project in ${fs.root}`);
      break;
    }
    case "check": {
      const p = await loadProject(fs);
      console.log(`${p.manifest.name}: ${p.articles.length} article(s), ${p.library.references.length} reference(s); ${p.issues.length} warning(s)${p.normalised.length ? `; normalised on load: ${p.normalised.length}` : ""}`);
      for (const i of p.issues) console.log(`  ${i.level} ${i.file ?? ""} ${i.path ?? ""}: ${i.message}`);
      for (const a of p.articles) {
        const r = checkArticle(p, a.folder);
        const lim = (k: string) => (r.limits[k] !== undefined ? ` / ${r.limits[k]}` : "");
        console.log(`
${a.folder}: ${r.counts.main}${lim("words")} words in the text (tables ${r.counts.tableWords}, ${r.counts.tableWordsCounted ? "counted" : "not counted"} by ${r.counts.tableWordsBy}); abstract ${r.counts.abstract.map((x) => `${x.lang} ${x.words}${lim("abstractWords")}`).join(", ") || "-"}; ${r.counts.references}${lim("references")} references, ${r.counts.tables} tables, ${r.counts.figures} figures`);
        for (const s of r.counts.sections) console.log(`    ${String(s.words).padStart(5)}  ${s.heading || "(before the first heading)"}${s.counted ? "" : "  (not counted)"}`);
        // record 0110: the blocks of a numeric format warning are for the editor's "Correct"
        for (const w of r.warnings.filter((x) => !x.ignored)) console.log(`  ${w.level.padEnd(8)} ${w.id}  ${JSON.stringify(w.params, (k, v) => (k === "blocks" ? undefined : v))}`);
        const ignored = r.warnings.filter((x) => x.ignored).length;
        if (ignored) console.log(`  (${ignored} ignored)`);
        // record 0061: the words the dictionaries do not know, as the editor underlines them
        const { nodeCheck } = await import("@scidesk/spell/node");
        const s = await spellingReport(p, a.folder, nodeCheck);
        const total = s.issues.reduce((n, i) => n + i.count, 0);
        console.log(`  spelling: ${total} of ${s.words} words not recognised (${s.issues.length} distinct)${s.unchecked.length ? `; no dictionary for ${s.unchecked.join(", ")}` : ""}`);
        for (const i of s.issues.slice(0, rest.includes("--all-words") ? undefined : 30)) console.log(`    ${String(i.count).padStart(4)}  ${i.word}  (${i.lang})`);
        if (!rest.includes("--all-words") && s.issues.length > 30) console.log(`    … ${s.issues.length - 30} more (--all-words)`);
      }
      break;
    }
    case "spell-ignore": {
      const word = positional[0];
      if (!word) throw new Error("usage: scidesk spell-ignore <dir> <word> [--undo] [--article main]");
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      if (rest.includes("--undo")) await unignoreWord(p, folder, word); else await ignoreWord(p, folder, word);
      console.log(`${word}: ${rest.includes("--undo") ? "underlined again" : "ignored"} in ${folder}`);
      break;
    }
    case "blind-replace": {
      const text = positional[0];
      if (!text) throw new Error("usage: scidesk blind-replace <dir> <text> [<replacement>] [--undo] [--article main]");
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      const art = p.articles.find((a) => a.folder === folder);
      if (!art) throw new Error(`no article ${folder}`);
      const replacement = rest.includes("--undo") ? null : positional[1] ?? defaultBlindReplacement("blind-self-citation", art.article.lang);
      await setBlindReplacement(p, folder, text, replacement);
      console.log(replacement === null ? `${text}: as written in the blinded version` : `${text} → ${replacement} in the blinded version of ${folder}`);
      break;
    }
    case "blind-omit": {
      const heading = positional[0];
      if (!heading) throw new Error("usage: scidesk blind-omit <dir> <heading id> [--undo] [--article main]");
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      await setBlindOmitted(p, folder, heading, !rest.includes("--undo"));
      console.log(`${heading}: ${rest.includes("--undo") ? "back in" : "out of"} the blinded version of ${folder}${rest.includes("--undo") ? "" : ", on the title page"}`);
      break;
    }
    case "export": {
      const p = await loadProject(fs);
      const profile = opt("profile", "coauthors")!;
      if (profile === "pdf") {
        const folder = opt("article", "main")!;
        if (rest.includes("--typst")) {
          // the Typst source and its files, to look at or compile by hand
          const b = await manuscriptTypst(p, folder, await nodeResources());
          const base = `articles/${folder}/exports/${folder}-typst`;
          await fs.write(`${base}/main.typ`, b.source);
          for (const [f, bytes] of Object.entries(b.files)) await fs.write(`${base}/${f}`, bytes);
          console.log(`Typst source in ${base}/`);
        }
        const bin = scideskPdfBinary();
        if (!bin) throw new Error("the scidesk-pdf binary is not built: cargo build --release --bin scidesk-pdf --manifest-path apps/desktop/src-tauri/Cargo.toml (or set SCIDESK_PDF)");
        const r = await exportPdf(p, folder, await nodeResources(), nodeTypstCompiler(bin), { standard: opt("standard", "tagged") as PdfStandard });
        console.log(JSON.stringify({ file: r.path, pages: r.pages, kb: Math.round(r.bytes.length / 1024), warnings: r.warnings }));
        break;
      }
      if (profile === "title-page") {
        const t = await exportTitlePage(p, opt("article", "main")!, await nodeResources());
        console.log(JSON.stringify({ file: t.path, kb: Math.round(t.bytes.length / 1024), warnings: t.warnings }));
        break;
      }
      // record 0068: SVG figures with the PNG Word asks for, when the scidesk-pdf binary is built
      const raster = scideskPdfBinary();
      const r = await exportDocx(p, opt("article", "main")!, profile as ExportProfile, { ...(await nodeResources()), ...(raster ? { rasterize: nodeRasterizer(raster) } : {}) });
      console.log(JSON.stringify({ file: r.path, snapshot: r.snapshot, kb: Math.round(r.bytes.length / 1024), warnings: r.warnings }));
      break;
    }
    case "import": {
      const file = positional[0];
      const by = opt("by");
      if (!file || !by) throw new Error("usage: scidesk import <dir> <copy.docx> --by <name of who returned it>");
      const p = await loadProject(fs);
      const r = await importCopy(p, opt("article", "main")!, new Uint8Array(await readFile(file)), { fileName: basename(file), returnedBy: { name: by } });
      const s = r.set;
      console.log(JSON.stringify({ round: r.roundFolder, proposals: r.proposalsFile, sent: r.sent.id, foundBy: r.foundBy, ...(r.sent.score !== undefined ? { match: Math.round(r.sent.score * 100) / 100 } : {}), count: s.proposals.length, tracked: s.proposals.filter((x) => x.tracked).length, untracked: s.proposals.filter((x) => !x.tracked).length, hiddenNoise: s.hiddenNoise, integrity: s.integrity }));
      break;
    }
    case "from-word": {
      const file = positional[0];
      if (!file) throw new Error("usage: scidesk from-word <empty folder> <file.docx>");
      // record 0060: Word's language marks are checked with the dictionaries
      const { nodeCheck } = await import("@scidesk/spell/node");
      const { report } = await projectFromWord(fs, new Uint8Array(await readFile(file)), { fileName: basename(file), checkLang: nodeCheck });
      console.log(JSON.stringify(report));
      break;
    }
    case "refs": {
      const file = positional[0];
      if (!file) throw new Error("usage: scidesk refs <dir> <file.ris|.nbib|.bib|.json>");
      const p = await loadProject(fs);
      const r = await importReferences(p, { name: basename(file), text: await readFile(file, "utf8") });
      console.log(JSON.stringify({ format: r.format, added: r.added.length, duplicates: r.duplicates.length, copy: r.importedCopy, keptAside: r.unmapped }));
      break;
    }
    case "library": {
      const p = await loadProject(fs);
      const uses = referenceUses(p);
      const hits = searchLibrary(p.library, opt("search", "")!, Infinity);
      for (const { entry } of hits) console.log(`${entry.id}  ${String(uses.get(entry.id)?.length ?? 0).padStart(3)}×  ${summarize(entry.csl).line}`);
      console.log(`${hits.length} of ${p.library.references.length} reference(s)`);
      break;
    }
    case "ref-delete": {
      const p = await loadProject(fs);
      await deleteReference(p, positional[0] ?? "");
      console.log(`deleted ${positional[0]}`);
      break;
    }
    case "journal": {
      // record 0105: the article's journal; a profile of this computer, of the project, of SciDesk's or a file
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      const art = p.articles.find((a) => a.folder === folder);
      if (!art) throw new Error(`no article ${folder}`);
      const store = new NodeStore(opt("store", appLocalDataDir())!);
      const readStyle = (f: string) => readAsset(`styles/${f}`);
      const key = positional[0];
      if (rest.includes("--none")) { await setArticleJournal(p, folder, null); console.log(`${folder}: no journal`); break; }
      if (rest.includes("--update-copy")) {
        const id = art.article.journal;
        const mine = id ? await storedProfile(store, id) : null;
        if (!mine) throw new Error("the article's journal has no profile on this computer");
        await writeProjectJournal(p, mine, readStyle);
        console.log(`${folder}: copy of ${mine.journal.title.value} updated`);
        break;
      }
      if (!key) {
        const id = art.article.journal;
        const copy = id ? p.journals.get(id) : undefined;
        console.log(copy ? `${folder}: ${copy.journal.title.value} (${id}); this computer: ${copyState(copy, await storedProfile(store, id!))}` : `${folder}: no journal`);
        break;
      }
      let profile: JournalProfileFile | null = null;
      if (key.endsWith(".json")) {
        profile = JSON.parse(await readFile(key, "utf8"));
        const issues = profileIssues(profile);
        if (issues.length) throw new Error(`not a valid journal profile: ${issues[0].path} ${issues[0].message}`);
      } else {
        const entry = JOURNAL_CATALOG.find((j) => j.id === key);
        profile = (await storedProfile(store, key)) ?? p.journals.get(key) ?? (entry?.profile ? JSON.parse(await readAsset(`journals/${entry.profile}`)) : null);
        if (!profile) throw new Error(`no profile ${key} on this computer, in the project or in SciDesk${entry ? " (SciDesk has only its style: make its profile in the window)" : ""}`);
      }
      await saveSnapshot(p, folder, "Antes de cambiar de revista", { reason: "before-journal" });
      const r = await setArticleJournal(p, folder, profile, readStyle);
      console.log(`${folder}: ${profile!.journal.title.value} (${profile!.id})${r.styleChanged ? `; style ${art.article.citationStyle.id}` : ""}`);
      break;
    }
    case "adapt": {
      // record 0107: what a journal means for the article: its own (no id) or another, as a preview
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      const art = p.articles.find((a) => a.folder === folder);
      if (!art) throw new Error(`no article ${folder}`);
      const key = positional[0] ?? art.article.journal;
      if (!key) throw new Error("the article has no journal: give one (an id or a .json profile)");
      let profile: JournalProfileFile | null;
      if (key.endsWith(".json")) profile = JSON.parse(await readFile(key, "utf8"));
      else {
        const entry = JOURNAL_CATALOG.find((j) => j.id === key);
        profile = (key === art.article.journal ? p.journals.get(key) : undefined)
          ?? (await storedProfile(new NodeStore(opt("store", appLocalDataDir())!), key)) ?? p.journals.get(key)
          ?? (entry?.profile ? JSON.parse(await readAsset(`journals/${entry.profile}`)) : null);
      }
      if (!profile) throw new Error(`no profile ${key} on this computer, in the project or in SciDesk`);
      const issues = profileIssues(profile);
      if (issues.length) throw new Error(`not a valid journal profile: ${issues[0].path} ${issues[0].message}`);
      const r = adaptationReport(p, folder, profile);
      const params = (x: Record<string, unknown>) => Object.entries(x).map(([k, v]) => `${k}=${v}`).join(" ");
      console.log(`${folder}: ${r.journal.title} (${r.journal.id})${r.current ? ", the article's journal" : ", preview"}${r.comparedWith ? `; new = not asked by ${r.comparedWith}` : ""}`);
      console.log("SciDesk does when exporting:");
      for (const a of r.applied) console.log(`  ${a.code} ${params(a.params)}`);
      console.log("What you have to do:");
      for (const x of r.tasks.filter((x) => !x.ignored)) console.log(`  [${x.level}] ${x.code} ${params(x.params)}${x.fresh ? " (new)" : ""}${x.where ? ` @ ${x.where.path}#${x.where.block}` : ""}`);
      const ignored = r.tasks.filter((x) => x.ignored).length;
      if (ignored) console.log(`  (${ignored} marked correct or not applicable)`);
      break;
    }
    case "style": {
      const s = findStyle(positional[0] ?? "");
      if (!s) throw new Error(`unknown style ${positional[0] ?? ""}: see 'scidesk styles'`);
      const p = await loadProject(fs);
      await setCitationStyle(p, opt("article", "main")!, s.id);
      console.log(`${opt("article", "main")}: ${s.name} (${s.id})`);
      break;
    }
    case "authors": {
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      const art = p.articles.find((a) => a.folder === folder);
      if (!art) throw new Error(`no article ${folder}`);
      const m = titlePageModel(p, folder);
      const byId = new Map(p.people.people.map((x) => [x.id, x]));
      art.authors.authors.forEach((a, i) => {
        const t = m.authors[i];
        console.log(`${String(i + 1).padStart(2)}. ${displayName(byId.get(a.person)!)} ${t.affiliations.join(",")}${a.corresponding ? " *" : ""}${t.equal ?? ""}  CRediT: ${a.credit.map((c) => c.role + (c.degree ? `(${c.degree})` : "")).join(", ") || "—"}`);
      });
      m.affiliations.forEach((line, i) => console.log(`    ${i + 1} ${line}`));
      for (const i of checkAuthorship(p, folder, p.people, art.authors)) console.log(`  ${i.level} ${i.code}${i.id ? ` ${displayName(byId.get(i.id) ?? { kind: "group", name: i.id } as never)}` : ""}${i.detail ? `: ${i.detail}` : ""}`);
      break;
    }
    case "recover": {
      const p = await loadProject(fs);
      const r = new Recovery(new NodeStore(opt("store", appLocalDataDir())!), p);
      const { pending, dropped } = await r.pending();
      for (const d of dropped) console.log(`dropped (${d.reason}): ${d.key}`);
      for (const x of pending) {
        const action = rest.includes("--apply") ? "apply" : rest.includes("--discard") ? "discard" : "list";
        let note = "";
        if (action === "apply") { const { snapshot } = await r.apply(x); note = snapshot ? ` -> recovered; the disk's version is in snapshot ${snapshot}` : " -> recovered"; }
        if (action === "discard") { await r.discard(x); note = " -> discarded"; }
        console.log(`${x.entry.article}/${x.entry.path}  ${x.entry.recorded}  ${x.state === "clean" ? "clean" : "the file changed on disk since"}${note}`);
      }
      if (!pending.length) console.log("nothing to recover");
      break;
    }
    case "ignore": {
      const id = positional[0];
      if (!id) throw new Error("usage: scidesk ignore <dir> <warning id> [--as correct|not-applicable] [--note <text>] [--restore]");
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      if (rest.includes("--restore")) { await restoreWarning(p, folder, id); console.log(`restored ${id}`); break; }
      const as = opt("as", "correct") as "correct" | "not-applicable";
      await ignoreWarning(p, folder, id, as, opt("note"));
      console.log(`${id}: ${as}`);
      break;
    }
    case "show": {
      const set = JSON.parse(await readFile(positional[0] ?? "", "utf8"));
      for (const x of set.proposals) {
        if (x.status === "noise-hidden") continue;
        if (x.kind === "comment") {
          // record 0096: a new comment, or what the copy did with one sent
          const c = x.comment;
          const what = c.removed ? "quita el comentario" : c.thread ? [c.replies.length ? `responde «${c.replies.map((r: { text: string }) => r.text).join(" / ")}»` : "", c.resolved === true ? "lo resuelve" : c.resolved === false ? "lo reabre" : ""].filter(Boolean).join(" y ") : `comenta «${c.text}»${c.replies.length ? ` (${c.replies.length} respuestas)` : ""}`;
          console.log(`comentario ${x.author.name}: ${what} sobre «${x.before}»${c.thread ? ` (${c.thread})` : ""}`);
          continue;
        }
        console.log(`${x.tracked ? "marcada   " : "sin marcar"} ${x.author.name}: ${x.kind} «${x.before}» → «${x.after}»  (${x.anchor.block ?? "tras " + x.anchor.after} ${x.anchor.from ?? ""}–${x.anchor.to ?? ""})`);
      }
      console.log(`integridad: ${set.integrity}; ruido oculto: ${set.hiddenNoise}`);
      break;
    }
    case "comments": {
      const p = await loadProject(fs);
      const all = articleComments(p, opt("article", "main")!);
      const shown = rest.includes("--all") ? all : all.filter((c) => !c.record.resolved);
      const short = (s: string) => (s.length > 60 ? `${s.slice(0, 40)}…${s.slice(-15)}` : s);
      for (const c of shown) {
        console.log(`${c.record.resolved ? "resuelto " : ""}«${short(c.quote)}» (${c.file})`);
        console.log(`  ${c.record.author.name}, ${c.record.date.slice(0, 16).replace("T", " ")}: ${c.record.text.replace(/\n/g, " / ")}`);
        for (const r of c.record.replies) console.log(`    ${r.author.name}, ${r.date.slice(0, 16).replace("T", " ")}: ${r.text.replace(/\n/g, " / ")}`);
      }
      const resolved = all.length - all.filter((c) => !c.record.resolved).length;
      console.log(`${all.length} ${all.length === 1 ? "comentario" : "comentarios"}${resolved ? `, ${resolved} ${resolved === 1 ? "resuelto" : "resueltos"}${rest.includes("--all") ? "" : " (--all para verlos)"}` : ""}`);
      break;
    }
    // record 0099: the history of versions
    case "history": {
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      const KIND = { named: "con nombre", sent: "enviada", auto: "automática" } as const;
      for (const s of await listSnapshots(p.fs, folder)) console.log(`${s.id}  ${s.created.slice(0, 16).replace("T", " ")}  ${KIND[s.kind].padEnd(10)}  ${s.label}${s.author ? ` (${s.author.name})` : ""}`);
      break;
    }
    case "snapshot": {
      const name = positional[0];
      if (!name) throw new Error("usage: scidesk snapshot <dir> <name> [--author <name>] [--article main]");
      const p = await loadProject(fs);
      const author = opt("author", "");
      const s = await saveSnapshot(p, opt("article", "main")!, name, { kind: "named", ...(author ? { author: { name: author } } : {}) });
      console.log(`versión «${name}» guardada: ${s.id}`);
      break;
    }
    case "compare": {
      const [a, b] = rest.filter((x) => /^s-/.test(x));
      if (!a) throw new Error("usage: scidesk compare <dir> <snapshot> [<newer snapshot>] [--article main]");
      const p = await loadProject(fs);
      const folder = opt("article", "main")!;
      const older = (await loadSnapshot(p.fs, a)).files;
      const newer = b ? (await loadSnapshot(p.fs, b)).files : currentFiles(p, folder);
      const blocks = compareVersions(older, newer, folder).filter((x) => x.status !== "same");
      const STATUS = { changed: "cambia", added: "nuevo", removed: "quitado" } as const;
      for (const x of blocks) {
        console.log(`${STATUS[x.status as keyof typeof STATUS]}  ${x.section ?? ""}  (${x.id})`);
        if (x.status === "changed") for (const h of x.hunks) console.log(`  ${h.before ? `−«${h.before}» ` : ""}${h.after ? `+«${h.after}»` : ""}`);
        else console.log(`  «${(x.before || x.after).slice(0, 100)}»`);
      }
      console.log(`${blocks.length} ${blocks.length === 1 ? "bloque distinto" : "bloques distintos"}`);
      break;
    }
    case "restore": {
      const id = rest.find((x) => /^s-/.test(x));
      if (!id) throw new Error("usage: scidesk restore <dir> <snapshot> [--article main]");
      const p = await loadProject(fs);
      const r = await restoreSnapshot(p, opt("article", "main")!, id);
      console.log(`restaurada ${id}: ${r.written} archivos escritos; para deshacerlo, scidesk restore ${dir} ${r.before}`);
      break;
    }
    default:
      throw new Error(`unknown command ${cmd}`);
  }
}

main().catch((e) => {
  console.error(e instanceof ProjectError ? e.message : e?.stack ?? e);
  process.exit(1);
});
