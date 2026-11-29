// Packages for an LLM (record 0018, PLAN 5.12; first kind, a journal profile: record 0106).
// SciDesk connects to no model: it writes a package (a ZIP) with the instructions, the
// context and the schema of the expected response, which the user processes with the LLM
// they prefer, and then imports the response. The manifest says what the package is, its
// confidentiality level and every file it contains (what leaves the computer). The response
// is untrusted data: it is validated against its schema and never executed.
import Type from "typebox";
import { DateTime, Lang, Strict, Uuid } from "./common.ts";
import { JournalProfile } from "./journal-profile.ts";

export const LLM_PACKAGE_KINDS = ["journal-profile"] as const;

export const LlmPackageManifest = Strict({
  format: Type.Literal("scidesk-llm-package"),
  version: Type.Literal(1),
  id: Uuid,
  kind: Type.Enum(LLM_PACKAGE_KINDS as unknown as (typeof LLM_PACKAGE_KINDS)[number][]),
  level: Type.Integer({ minimum: 0, maximum: 3, description: "Confidentiality level (record 0018): 0 public, 1 loose terms, 2 chosen fragments, 3 whole document." }),
  created: DateTime,
  lang: Lang,
  generator: Type.String({ description: "The program and version that wrote it." }),
  contents: Type.Array(Strict({
    path: Type.String({ minLength: 1 }),
    description: Type.String(),
  }), { description: "Every file of the package: exactly what leaves the computer." }),
  response: Strict({
    file: Type.String({ description: "Name of the file the LLM must return." }),
    schema: Type.String({ description: "Path, inside the package, of the response's JSON Schema." }),
  }),
}, { title: "SciDesk package for an LLM (manifest.json)" });

export type LlmPackageManifestFile = Type.Static<typeof LlmPackageManifest>;

/** What the LLM returns for a journal profile: the profile, and what it could not settle. */
export const JournalProfileResponse = Strict({
  format: Type.Literal("scidesk-llm-response"),
  kind: Type.Literal("journal-profile"),
  package: Uuid,
  profile: JournalProfile,
  notes: Type.Optional(Type.Array(Type.String(), { description: "Doubts, contradictions of the guide, or data it could not find." })),
}, { title: "SciDesk LLM response: journal profile" });

export type JournalProfileResponseFile = Type.Static<typeof JournalProfileResponse>;
