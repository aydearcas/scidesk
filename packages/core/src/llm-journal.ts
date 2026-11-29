// The package for an LLM that fills a journal profile (record 0106, PLAN 5.9 point 3 and
// 5.12; level 0: nothing of the project leaves the computer). The package carries the
// instructions, the profile as it is (name, guide link, style), the guide's text if the user
// pasted it, the vocabulary the profile uses and the schema of the response. The response is
// untrusted data: it is read leniently (a JSON file, a ZIP, or a chat answer with the JSON in
// a code block), cleaned against the schema (unknown keys and invalid data are dropped, with
// what was dropped said), and goes to the form, where every datum that changed is reviewed.
import JSZip from "jszip";
import {
  ARTICLE_TYPES, DECLARATIONS, SECTION_ROLES, stableStringify, toPublished, validate,
  type JournalProfileFile, type LlmPackageManifestFile,
} from "@scidesk/formats";
import { sameJson } from "./compose.ts";
import { BUNDLED_STYLES, bundledStyle } from "./resources.ts";
import { sectionLabel } from "./new-article.ts";

export type PackageLang = "es" | "en";
const RESPONSE_FILE = "response.json";
const SCHEMA_FILE = "schema/response.schema.json";
const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

const TYPE_NAMES: Record<PackageLang, Record<string, string>> = {
  es: {
    original: "Original", "brief-original": "Original breve", "systematic-review": "Revisión sistemática (y metaanálisis)", "clinical-trial": "Ensayo clínico",
    observational: "Estudio observacional", "case-report": "Caso clínico", protocol: "Protocolo", qualitative: "Estudio cualitativo", "narrative-review": "Revisión narrativa",
    letter: "Carta (al editor, de investigación o de respuesta)", guideline: "Guía o documento de consenso", other: "Otro tipo",
  },
  en: {
    original: "Original article", "brief-original": "Brief original / short report", "systematic-review": "Systematic review (and meta-analysis)", "clinical-trial": "Clinical trial",
    observational: "Observational study", "case-report": "Case report", protocol: "Protocol", qualitative: "Qualitative study", "narrative-review": "Narrative review",
    letter: "Letter (to the editor, research or reply)", guideline: "Guideline or consensus statement", other: "Other type",
  },
};

/** The vocabulary of the profile: the values an enumerated field may take, with what they mean. */
function vocabulary(lang: PackageLang): string {
  const es = lang === "es";
  const list = (items: [string, string][]) => items.map(([k, v]) => `- \`${k}\`: ${v}`).join("\n");
  return [
    es ? "# Vocabulario del perfil" : "# Vocabulary of the profile",
    "",
    es ? "## Tipos de artículo (`articleTypes[].articleType`)" : "## Article types (`articleTypes[].articleType`)",
    list(ARTICLE_TYPES.map((a) => [a, TYPE_NAMES[lang][a]])),
    "",
    es ? "## Apartados y secciones (`role`)" : "## Headings and sections (`role`)",
    list(SECTION_ROLES.map((r) => [r, sectionLabel(r, lang)])),
    "",
    es ? "## Declaraciones (`declarations[].kind`)" : "## Declarations (`declarations[].kind`)",
    list(DECLARATIONS.map((d) => [d, sectionLabel(d, lang)])),
    "",
    es ? "## Dónde va una declaración (`placement`)" : "## Where a declaration goes (`placement`)",
    list(es
      ? [["manuscript", "en el manuscrito"], ["before-references", "en el manuscrito, antes de las referencias"], ["title-page", "en la portada"], ["separate-file", "en un archivo aparte"], ["submission-form", "solo en el formulario de envío"]]
      : [["manuscript", "in the manuscript"], ["before-references", "in the manuscript, before the references"], ["title-page", "on the title page"], ["separate-file", "in a separate file"], ["submission-form", "only in the submission form"]]),
    "",
    es ? "## Estilos de cita que tiene SciDesk (`citationStyle.value.id`)" : "## Citation styles SciDesk has (`citationStyle.value.id`)",
    list(BUNDLED_STYLES.map((s) => [s.id, s.name])),
    "",
  ].join("\n");
}

function instructions(lang: PackageLang, id: string, hasGuide: boolean, url: string): string {
  if (lang === "en") return `# Fill in a journal profile for SciDesk

SciDesk is a word processor for scientific articles. It needs the requirements of a journal, taken from its author guide, as a JSON profile. Do the following and answer only with the JSON.

## What to read
- The journal's **author guide**: ${hasGuide ? "its text is in `context/guide.txt` (pasted by the user from" : "at"} ${url}${hasGuide ? ")" : ""}. ${hasGuide ? "Use that text; open the link only for what it lacks." : "If you cannot open it, say so in `notes` and do not make up anything."}
- \`context/profile.json\`: the profile as it is now. Keep \`id\`, \`schemaVersion\` and \`sources\` (you may set \`accessed\` of the guide to the day you read it). Keep what is already filled in unless the guide says otherwise.
- \`context/vocabulary.md\`: the values the enumerated fields take.
- \`${SCHEMA_FILE}\`: the JSON Schema of your answer. The answer must validate against it.

## Rules
1. **Every datum is \`{ "value": …, "source": "guide", "quote": "…" }\`.** \`quote\` is the literal sentence of the guide that supports the value, short (one sentence, up to about 300 characters), in the language of the guide. Do not paraphrase in \`quote\`.
2. **What the guide does not say is left out.** Do not use usual values, other journals' values or guesses. A limit the guide does not give is absent, not 0.
3. **Article types**: only those the guide describes, each with the closest \`articleType\` of the vocabulary and its name in the guide in \`journalName\` (by language: \`{"es": "…"}\`, \`{"en": "…"}\`). Limits are whole numbers: \`words\` of the main text, \`abstractWords\`, \`references\`, \`tables\`, \`figures\`; \`figuresAndTables\` when the guide counts them together; \`authors\` when it is a maximum and \`authorsAdvised\` when it only advises; \`keywords\`; \`titleCharacters\`; \`wordsIncludeTables\` only if the guide says whether tables count.
4. **Abstract**: \`abstract.structured\` and its headings (\`sections\`, each a \`role\` of the vocabulary and its \`label\` as the guide writes it, by language). An article type with a different abstract carries its own \`abstract\`.
5. **Citation style**: if one of the styles of the vocabulary matches what the guide asks (the guide's examples), put its id; if none does, keep the current one and say in \`notes\` which style the guide asks for.
6. **Format, review, declarations, figures, submission**: fill in \`manuscriptFormat\`, \`review\`, \`declarations\` (required or not, and where they go), \`contributionsFormat\`, \`optionalDocuments\`, \`figures\` and \`submission\` with what the guide says.
7. **\`notes\`** of the profile: what the guide says that has no field. **\`notes\`** of the answer: your doubts, contradictions in the guide, or what you could not find.

## Answer
A single JSON object, valid against \`${SCHEMA_FILE}\`:

\`\`\`json
{ "format": "scidesk-llm-response", "kind": "journal-profile", "package": "${id}", "profile": { … }, "notes": ["…"] }
\`\`\`

Return it as a file called \`${RESPONSE_FILE}\`, or as a single \`json\` code block. Nothing else.
`;
  return `# Rellenar el perfil de una revista para SciDesk

SciDesk es un procesador de texto para artículos científicos. Necesita los requisitos de una revista, sacados de su guía para autores, como un perfil en JSON. Haz lo siguiente y responde solo con el JSON.

## Qué leer
- La **guía para autores** de la revista: ${hasGuide ? "su texto está en `context/guide.txt` (lo pegó el usuario desde" : "en"} ${url}${hasGuide ? ")" : ""}. ${hasGuide ? "Usa ese texto; abre el enlace solo para lo que le falte." : "Si no puedes abrirla, dilo en `notes` y no inventes nada."}
- \`context/profile.json\`: el perfil tal como está. Conserva \`id\`, \`schemaVersion\` y \`sources\` (puedes poner en \`accessed\` de la guía el día en que la leíste). Conserva lo que ya está relleno salvo que la guía diga otra cosa.
- \`context/vocabulary.md\`: los valores que admiten los campos con lista cerrada.
- \`${SCHEMA_FILE}\`: el JSON Schema de tu respuesta. La respuesta tiene que validar con él.

## Reglas
1. **Cada dato es \`{ "value": …, "source": "guide", "quote": "…" }\`.** \`quote\` es la frase literal de la guía que respalda el valor, breve (una frase, hasta unos 300 caracteres), en el idioma de la guía. No parafrasees en \`quote\`.
2. **Lo que la guía no dice se omite.** No uses valores habituales, de otras revistas ni supuestos. Un límite que la guía no da no aparece; no es 0.
3. **Tipos de artículo**: solo los que describe la guía, cada uno con el \`articleType\` más cercano del vocabulario y su nombre en la guía en \`journalName\` (por idioma: \`{"es": "…"}\`, \`{"en": "…"}\`). Los límites son números enteros: \`words\` del texto, \`abstractWords\`, \`references\`, \`tables\`, \`figures\`; \`figuresAndTables\` cuando la guía las cuenta juntas; \`authors\` cuando es un máximo y \`authorsAdvised\` cuando solo lo aconseja; \`keywords\`; \`titleCharacters\`; \`wordsIncludeTables\` solo si la guía dice si las tablas cuentan.
4. **Resumen**: \`abstract.structured\` y sus apartados (\`sections\`, cada uno con un \`role\` del vocabulario y su \`label\` como lo escribe la guía, por idioma). Un tipo de artículo con un resumen distinto lleva su propio \`abstract\`.
5. **Estilo de cita**: si uno de los estilos del vocabulario coincide con lo que pide la guía (sus ejemplos), pon su id; si ninguno coincide, conserva el actual y di en \`notes\` qué estilo pide la guía.
6. **Formato, revisión, declaraciones, figuras y envío**: rellena \`manuscriptFormat\`, \`review\`, \`declarations\` (si son obligatorias y dónde van), \`contributionsFormat\`, \`optionalDocuments\`, \`figures\` y \`submission\` con lo que diga la guía.
7. **\`notes\`** del perfil: lo que la guía dice y no tiene campo. **\`notes\`** de la respuesta: tus dudas, contradicciones de la guía o lo que no encontraste.

## Respuesta
Un único objeto JSON, válido según \`${SCHEMA_FILE}\`:

\`\`\`json
{ "format": "scidesk-llm-response", "kind": "journal-profile", "package": "${id}", "profile": { … }, "notes": ["…"] }
\`\`\`

Devuélvelo como un archivo llamado \`${RESPONSE_FILE}\`, o en un único bloque de código \`json\`. Nada más.
`;
}

export interface PackageFile { path: string; description: string; text: string }

/**
 * What the package for a journal profile contains, file by file: shown to the user before it
 * is created (record 0018: the exact list of what leaves the computer), and then zipped.
 */
export function journalPackageFiles(profile: JournalProfileFile, opts: { guide?: string; lang?: PackageLang; generator?: string; id?: string }): { manifest: LlmPackageManifestFile; files: PackageFile[] } {
  const lang = opts.lang ?? "es";
  const id = opts.id ?? crypto.randomUUID();
  const es = lang === "es";
  const guide = opts.guide?.trim() ?? "";
  const url = (profile.sources.find((s) => s.kind === "author-guide") ?? profile.sources[0]).url;
  const { updated: _, ...shown } = profile;
  const files: PackageFile[] = [
    { path: es ? "INSTRUCCIONES.md" : "INSTRUCTIONS.md", description: es ? "Lo que tiene que hacer el LLM" : "What the LLM has to do", text: instructions(lang, id, !!guide, url) },
    { path: "context/profile.json", description: es ? "El perfil tal como está ahora (nombre de la revista, enlace a la guía, estilo de cita y lo que ya hayas rellenado)" : "The profile as it is now (journal name, guide link, citation style and what you have filled in)", text: stableStringify(shown) },
    ...(guide ? [{ path: "context/guide.txt", description: es ? "El texto de la guía que pegaste" : "The text of the guide you pasted", text: guide }] : []),
    { path: "context/vocabulary.md", description: es ? "Los valores que admiten los campos (tipos de artículo, apartados, declaraciones, estilos)" : "The values the fields take (article types, headings, declarations, styles)", text: vocabulary(lang) },
    { path: SCHEMA_FILE, description: es ? "El esquema de la respuesta" : "The schema of the answer", text: stableStringify(toPublished("llm-response-journal-profile")) },
  ];
  const manifest: LlmPackageManifestFile = {
    format: "scidesk-llm-package", version: 1, id, kind: "journal-profile", level: 0, created: now(), lang,
    generator: opts.generator ?? "SciDesk",
    contents: files.map((f) => ({ path: f.path, description: f.description })),
    response: { file: RESPONSE_FILE, schema: SCHEMA_FILE },
  };
  return { manifest, files };
}

/** The package as a ZIP: manifest.json and the files of journalPackageFiles. */
export async function journalPackageZip(profile: JournalProfileFile, opts: Parameters<typeof journalPackageFiles>[1]): Promise<{ bytes: Uint8Array; manifest: LlmPackageManifestFile; files: PackageFile[] }> {
  const { manifest, files } = journalPackageFiles(profile, opts);
  const zip = new JSZip();
  zip.file("manifest.json", stableStringify(manifest));
  for (const f of files) zip.file(f.path, f.text);
  return { bytes: await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }), manifest, files };
}

// ---------------------------------------------------------------- reading the response

export interface ResponseIssue {
  /** What happened: a datum dropped, a value replaced, the response's own warnings. */
  code: "not-json" | "no-profile" | "other-package" | "other-kind" | "dropped" | "unknown-key" | "kept-style" | "kept";
  path?: string;
  detail?: string;
}

export interface ReadResponse {
  profile: JournalProfileFile;
  /** The LLM's doubts and what it could not find. */
  notes: string[];
  issues: ResponseIssue[];
}

export class ResponseError extends Error {
  readonly code: "not-json" | "no-profile";
  constructor(code: "not-json" | "no-profile", message: string) { super(message); this.code = code; }
}

/** The JSON of an answer: the file, the one in a ZIP, or the code block of a chat answer. */
async function responseText(input: string | Uint8Array): Promise<string> {
  if (typeof input !== "string") {
    // a ZIP (PK): its response.json, or its only JSON other than the package's own files
    if (input[0] === 0x50 && input[1] === 0x4b) {
      const zip = await JSZip.loadAsync(input);
      const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
      const pick = names.find((n) => /(^|\/)response\.json$/i.test(n))
        ?? names.find((n) => /\.json$/i.test(n) && !/(^|\/)(manifest|profile|response\.schema)\.json$/i.test(n) && !n.startsWith("schema/"));
      if (!pick) throw new ResponseError("no-profile", "the ZIP has no response.json");
      return zip.files[pick].async("string");
    }
    return new TextDecoder().decode(input);
  }
  return input;
}

function parseJson(text: string): unknown {
  const t = text.replace(/^﻿/, "").trim();
  const candidates: string[] = [t];
  // a chat answer: the json code block(s), the largest first
  const fences = [...t.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]).sort((a, b) => b.length - a.length);
  candidates.push(...fences);
  const first = t.indexOf("{"), last = t.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(t.slice(first, last + 1));
  for (const c of candidates) { try { return JSON.parse(c); } catch { /* the next one */ } }
  throw new ResponseError("not-json", "the answer has no valid JSON");
}

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const isObj = (v: unknown): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);
const isDatum = (v: unknown): v is { value: unknown; source: string; quote?: unknown } => isObj(v) && "value" in v;
/** A datum, or what is left of one (its source or quote without its value). */
const datumLike = (v: unknown) => isObj(v) && ("value" in v || "source" in v || "quote" in v);

/** Drops keys the schema does not have (an object with additionalProperties: false). */
function prune(schema: Json, value: Json, path: string, issues: ResponseIssue[]): void {
  if (!schema || value == null) return;
  if (Array.isArray(value) && schema.items) { value.forEach((v, i) => prune(schema.items, v, `${path}/${i}`, issues)); return; }
  if (!isObj(value)) return;
  if (schema.properties) {
    for (const k of Object.keys(value)) {
      if (k in schema.properties) prune(schema.properties[k], value[k], `${path}/${k}`, issues);
      else if (schema.additionalProperties === false) { delete value[k]; issues.push({ code: "unknown-key", path: `${path}/${k}` }); }
    }
  }
}

const pointer = (path: string) => path.split("/").slice(1).map((s) => (/^\d+$/.test(s) ? Number(s) : s.replace(/~1/g, "/").replace(/~0/g, "~")));
function getAt(o: Json, segs: (string | number)[]): Json { let cur = o; for (const s of segs) { if (cur == null) return undefined; cur = cur[s]; } return cur; }
function removeAt(o: Json, segs: (string | number)[]) {
  const parent = getAt(o, segs.slice(0, -1));
  const k = segs[segs.length - 1];
  if (Array.isArray(parent) && typeof k === "number") parent.splice(k, 1); else if (isObj(parent)) delete parent[k as string];
}

/** Data that cannot go away without their group: then the group goes. */
const REQUIRED_DATUM = /^(\/abstract\/structured|\/articleTypes\/\d+\/abstract\/structured|\/review\/blind|\/submission\/system)$/;
/** Top-level groups a profile cannot do without: the form's stay. */
const RESTORE = new Set(["journal", "citationStyle", "languages", "articleTypes", "sources", "id", "schemaVersion"]);

/**
 * Cleans what the LLM returned against the schema, starting from `base` (the form as it was):
 * the id, version and sources stay; unknown keys go; each invalid datum goes (or its group, or,
 * at the top, the form's value stays). Gives the profile and what was dropped or kept.
 */
export function cleanProfile(raw: unknown, base: JournalProfileFile, issues: ResponseIssue[] = []): JournalProfileFile {
  const p: Json = isObj(raw) ? structuredClone(raw) : {};
  delete p.updated;
  p.schemaVersion = 1;
  p.id = base.id;
  const schema = toPublished("journal-profile");
  prune(schema, p, "", issues);
  // the sources: the form's, plus any valid one the answer adds; every datum points to one that exists
  const sources: Json[] = structuredClone(base.sources);
  if (Array.isArray(p.sources)) {
    for (const s of p.sources) {
      if (!isObj(s)) continue;
      const mine = sources.find((x) => x.id === s.id);
      if (mine) { if (typeof s.accessed === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.accessed)) mine.accessed = s.accessed; }
      else if (validate("journal-profile", { ...base, sources: [s] }).length === 0) sources.push(s);
    }
  }
  p.sources = sources;
  const ids = new Set(sources.map((s) => s.id));
  const fallback = ids.has("guide") ? "guide" : sources[0].id;
  const visit = (v: Json) => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (!isObj(v)) return;
    if (isDatum(v) && (typeof v.source !== "string" || !ids.has(v.source))) v.source = fallback;
    if (isDatum(v) && typeof v.quote === "string" && !v.quote.trim()) delete v.quote;
    for (const x of Object.values(v)) visit(x);
  };
  for (const [k, v] of Object.entries(p)) if (k !== "sources") visit(v);
  // what a profile cannot do without and the answer left out: the form's
  for (const k of RESTORE) if (p[k] === undefined) p[k] = structuredClone((base as Json)[k]);
  if (!Array.isArray(p.articleTypes)) p.articleTypes = [];
  // a style SciDesk does not have: the form's stays
  const style = p.citationStyle?.value?.id;
  if (typeof style === "string" && style !== base.citationStyle.value.id && !bundledStyle(style)) {
    issues.push({ code: "kept-style", path: "/citationStyle", detail: style });
    p.citationStyle = structuredClone(base.citationStyle);
  }
  // one article type per kind, each with its name and limits (perhaps empty)
  const seen = new Set<string>();
  p.articleTypes = p.articleTypes.filter((t: Json) => {
    const k = isObj(t) ? t.articleType : null;
    if (typeof k !== "string" || seen.has(k)) return false;
    seen.add(k);
    if (!isObj(t.journalName)) t.journalName = {};
    if (!isObj(t.limits)) t.limits = {};
    return true;
  });
  let previous = "";
  for (let round = 0; round < 300; round++) {
    const errs = validate("journal-profile", p);
    if (!errs.length) break;
    const e = errs[0];
    const path = e.path === "/" ? "" : (e.path ?? "");
    const missing = /required propert(?:y|ies) '?([^',\s]+)/.exec(e.message)?.[1];
    const segs = pointer(missing ? `${path}/${missing}` : path);
    if (!segs.length || `${path} ${e.message}` === previous) break;
    previous = `${path} ${e.message}`;
    // the datum the error is in, or the item of a list
    let cut = segs.length;
    for (let i = segs.length; i > 0; i--) {
      if (datumLike(getAt(p, segs.slice(0, i))) || typeof segs[i - 1] === "number") { cut = i; break; }
    }
    const at = `/${segs.slice(0, cut).join("/")}`;
    const top = String(segs[0]);
    if (at === "/journal/title") { p.journal.title = structuredClone(base.journal.title); issues.push({ code: "kept", path: at, detail: e.message }); continue; }
    if (cut <= 1) {
      if (RESTORE.has(top)) { p[top] = structuredClone((base as Json)[top]); issues.push({ code: "kept", path: `/${top}`, detail: e.message }); }
      else { delete p[top]; issues.push({ code: "dropped", path: `/${top}`, detail: e.message }); }
      continue;
    }
    if (REQUIRED_DATUM.test(at)) {
      // without it, its group goes: the abstract, the review, the submission
      const group = segs.slice(0, cut - 1);
      removeAt(p, group);
      issues.push({ code: "dropped", path: `/${group.join("/")}`, detail: e.message });
      continue;
    }
    removeAt(p, segs.slice(0, cut));
    issues.push({ code: "dropped", path: at, detail: e.message });
  }
  // empty optional groups left behind
  for (const k of ["manuscriptFormat", "figures", "review"] as const) if (isObj(p[k]) && Object.keys(p[k]).length === 0) delete p[k];
  for (const k of ["declarations", "optionalDocuments", "notes"] as const) if (Array.isArray(p[k]) && p[k].length === 0) delete p[k];
  const left = validate("journal-profile", p);
  if (left.length) throw new ResponseError("no-profile", `the profile is still not valid: ${left[0].path} ${left[0].message}`);
  return p as JournalProfileFile;
}

/** Reads what the LLM returned for the package `packageId`, over the form's profile `base`. */
export async function readJournalResponse(input: string | Uint8Array, base: JournalProfileFile, packageId?: string): Promise<ReadResponse> {
  const value = parseJson(await responseText(input));
  const issues: ResponseIssue[] = [];
  let raw: Json;
  let notes: string[] = [];
  if (isObj(value) && isObj(value.profile)) {
    raw = value.profile;
    if (Array.isArray(value.notes)) notes = value.notes.filter((n: unknown) => typeof n === "string" && n.trim()).map((n: string) => n.trim());
    if (value.kind !== undefined && value.kind !== "journal-profile") issues.push({ code: "other-kind", detail: String(value.kind) });
    if (packageId && typeof value.package === "string" && value.package !== packageId) issues.push({ code: "other-package", detail: value.package });
  } else if (isObj(value) && ("journal" in value || "articleTypes" in value)) {
    raw = value; // the bare profile
  } else throw new ResponseError("no-profile", "the answer has no journal profile");
  return { profile: cleanProfile(raw, base, issues), notes, issues };
}

// ---------------------------------------------------------------- what to review

export interface ChangedDatum {
  /** JSON pointer of the datum in the new profile (/articleTypes/0/limits/words). */
  path: string;
  /** Its value in the form before, if it had one. */
  before?: unknown;
}

/** The base's counterpart of a path of the new profile: list items are matched by what they are (article type, declaration kind), not by place. */
function counterpart(base: Json, next: Json, segs: (string | number)[]): Json {
  let b = base, n = next;
  for (const s of segs) {
    if (b == null) return undefined;
    if (typeof s === "number" && Array.isArray(b) && Array.isArray(n)) {
      const item = n[s];
      const key = isObj(item) ? (item.articleType ?? item.kind) : undefined;
      b = key !== undefined ? b.find((x: Json) => isObj(x) && (x.articleType ?? x.kind) === key) : b[s];
      n = item;
    } else { b = b[s]; n = n?.[s]; }
  }
  return b;
}

/** The data of `next` that are new or differ from `base`: what the user reviews after importing. */
export function changedData(base: JournalProfileFile, next: JournalProfileFile): ChangedDatum[] {
  const out: ChangedDatum[] = [];
  const walk = (v: Json, segs: (string | number)[]) => {
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, [...segs, i])); return; }
    if (!isObj(v)) return;
    if (isDatum(v)) {
      if (segs[0] === "sources") return;
      const b = counterpart(base, next, segs);
      if (!isDatum(b) || !sameJson(b.value, v.value)) out.push({ path: `/${segs.join("/")}`, ...(isDatum(b) ? { before: b.value } : {}) });
      return;
    }
    for (const [k, x] of Object.entries(v)) walk(x, [...segs, k]);
  };
  for (const [k, v] of Object.entries(next)) if (k !== "sources") walk(v, [k]);
  return out;
}
