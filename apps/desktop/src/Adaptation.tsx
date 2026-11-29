// The adaptation to a journal in the "Journal" view (PLAN 5.9, P21, record 0107): for the
// article on screen and the profile in the form (saved or not, its journal or not yet), what
// SciDesk applies by itself when exporting for the journal, and what the author has to do,
// each task with where to go or what to add. Before using a journal it is a preview; what
// the article's current journal did not ask is marked "new".
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { JournalProfileFile } from "@scidesk/formats";
import { sectionLabel, type AdaptationReport, type AdaptationTask, type AppliedItem, type CheckWarning } from "@scidesk/core";
import { useCheckMessage } from "./ChecksPanel.tsx";
import { LevelIcon } from "./icons.tsx";

export interface AdaptationActions {
  onGo: (where: { path: string; block: string }) => void;
  onAddSection: (role: string) => void;
  onUseStyle: (id: string) => void;
  /** With the profile whose headings the new abstract takes (the one in the form). */
  onAddTranslation: (lang: string, what: "title" | "abstract", profile?: JournalProfileFile) => void;
  onVariants: (variant: "british" | "american") => void;
  onShowWarnings: () => void;
}

export function AdaptationPanel({ report, articleTitle, open, onToggle, actions }: {
  report: AdaptationReport | null;
  articleTitle: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  actions: AdaptationActions;
}) {
  const { t, i18n } = useTranslation();
  const checkMessage = useCheckMessage();
  if (!report) return null;
  const lang = (l: unknown) => t(`ui.journal.adapt.langIn.${String(l).slice(0, 2).toLowerCase()}`, { defaultValue: String(l) });
  const section = (role: unknown) => sectionLabel(String(role), i18n.language);
  const tasks = report.tasks.filter((x) => !x.ignored);
  const ignored = report.tasks.length - tasks.length;
  const todo = tasks.filter((x) => x.level !== "info");

  const applied = (a: AppliedItem) => {
    const p = a.params;
    switch (a.code) {
      case "style": return t(p.follows ? "ui.journal.adapt.applied.styleFollows" : "ui.journal.adapt.applied.style", { style: p.style, from: p.from });
      case "format": {
        const spacing = p.lineSpacing === 2 ? t("ui.journal.adapt.applied.double") : p.lineSpacing ? t("ui.journal.adapt.applied.spacing", { value: Number(p.lineSpacing).toLocaleString(i18n.language) }) : "";
        const extra = [p.pageNumbers ? t("ui.journal.adapt.applied.pages") : "", p.lineNumbers ? t("ui.journal.adapt.applied.lines") : ""].filter(Boolean).join("");
        return t("ui.journal.adapt.applied.format", { font: p.font, size: p.size, spacing, margin: Number(p.margin).toLocaleString(i18n.language), extra });
      }
      case "section-numbering": return p.value === "none" ? t("ui.journal.adapt.applied.noNumbering") : t("ui.journal.adapt.applied.numbering", { value: p.value === "1." ? "1., 1.1." : "1, 1.1" });
      case "table-style": return t("ui.journal.adapt.applied.table-style", { style: t(`ui.journal.tableStyles.${p.style}`).toLocaleLowerCase(i18n.language) });
      default: return t(`ui.journal.adapt.applied.${a.code}`, { count: Number(p.count ?? 0) });
    }
  };

  const message = (x: AdaptationTask) => {
    const p = x.params;
    if (x.check) return checkMessage(x as Pick<CheckWarning, "code" | "params">);
    switch (x.code) {
      case "type-missing": return p.types
        ? t("ui.journal.adapt.task.type-missing", { type: t(`ui.articleTypes.${p.type}`), types: String(p.types).split(",").map((k) => t(`ui.articleTypes.${k}`)).join(", ") })
        : t("ui.journal.adapt.task.type-none", { type: t(`ui.articleTypes.${p.type}`) });
      case "language": return t("ui.journal.adapt.task.language", { lang: lang(p.lang), langs: String(p.langs).split(",").map(lang).join(", ") });
      case "abstract-sections": return t(p.current ? "ui.journal.adapt.task.abstract-sections" : "ui.journal.adapt.task.abstract-sections-none", { lang: lang(p.lang), expected: p.expected, current: p.current });
      case "english-variant": return t("ui.journal.adapt.task.english-variant", { variant: t(`ui.journal.english.${p.variant}`).toLocaleLowerCase(i18n.language) });
      case "elsewhere": return t("ui.journal.adapt.task.elsewhere", { section: section(p.role), placement: t(`ui.journal.adapt.placeIn.${p.placement}`) });
      case "optional-document": {
        const rules = [
          p.min !== undefined && p.max !== undefined ? t("ui.journal.adapt.task.fromTo", { min: p.min, max: p.max }) : p.max !== undefined ? t("ui.journal.adapt.task.upTo", { max: p.max }) : "",
          p.maxCharacters !== undefined ? t("ui.journal.adapt.task.chars", { count: Number(p.maxCharacters) }) : "",
        ].filter(Boolean).join(", ");
        return t("ui.journal.adapt.task.optional-document", { kind: t(`ui.journal.optionalDocs.${p.kind}`).toLocaleLowerCase(i18n.language), rules: rules ? ` (${rules})` : "" });
      }
      case "old-profile": return t("ui.journal.adapt.task.old-profile", { date: p.date ? new Date(`${p.date}T12:00:00`).toLocaleDateString(i18n.language, { day: "numeric", month: "long", year: "numeric" }) : "" });
      default: return t(`ui.journal.adapt.task.${x.code}`, { ...p, lang: lang(p.lang) } as Record<string, string>);
    }
  };

  const buttons = (x: AdaptationTask) => {
    const out: ReactNode[] = [];
    if ((x.code === "missing-declaration" || x.code === "missing-section") && x.params.role) out.push(<button key="add" className="btn" onClick={() => actions.onAddSection(String(x.params.role))}>{t("addNamed", { section: section(x.params.role) })}</button>);
    if (x.code === "title-also" || x.code === "abstract-also") {
      const what = x.code === "title-also" ? "title" : "abstract";
      out.push(<button key="tr" className="btn" onClick={() => actions.onAddTranslation(String(x.params.lang), what)}>{t(`ui.journal.adapt.add.${what}`, { lang: lang(x.params.lang) })}</button>);
    }
    if (x.code === "own-style") out.push(<button key="style" className="btn" onClick={() => actions.onUseStyle(String(x.params.id))}>{t("ui.journal.adapt.useStyle")}</button>);
    if (x.code === "english-variant") out.push(<button key="en" className="btn" onClick={() => actions.onVariants(x.params.variant as "british" | "american")}>{t("ui.journal.adapt.variants")}</button>);
    if (x.code.startsWith("blind-") && report.current) out.push(<button key="w" className="btn quiet" onClick={actions.onShowWarnings}>{t("ui.journal.adapt.inWarnings")}</button>);
    if (x.where && !(x.code === "title-also" || x.code === "abstract-also")) out.push(<button key="go" className="btn quiet" onClick={() => actions.onGo(x.where!)}>{t("goTo")}</button>);
    return out;
  };

  const heading = report.current ? t("ui.journal.adapt.titleCurrent", { article: articleTitle }) : t("ui.journal.adapt.titlePreview", { article: articleTitle });
  return (
    <details className="adaptation" open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <b>{heading}</b>
        <span className="muted"> · {t("ui.journal.adapt.appliedCount", { count: report.applied.length })} · {todo.length ? t("ui.journal.adapt.tasksCount", { count: todo.length }) : t("ui.journal.adapt.noTasksShort")}</span>
      </summary>
      <p className="muted small adaptation-type">
        {report.typeName && report.typeName !== t(`ui.articleTypes.${report.articleType}`)
          ? t("ui.journal.adapt.type", { type: t(`ui.articleTypes.${report.articleType}`), name: report.typeName })
          : t("ui.journal.adapt.typeNone", { type: t(`ui.articleTypes.${report.articleType}`) })}
        {report.comparedWith && <> {t("ui.journal.adapt.compared", { journal: report.comparedWith })}</>}
      </p>
      <div className="adaptation-cols">
        <section aria-label={t("ui.journal.adapt.appliedTitle")}>
          <h3>{t("ui.journal.adapt.appliedTitle")}</h3>
          <ul className="adaptation-applied">{report.applied.map((a) => <li key={a.code}>{applied(a)}</li>)}</ul>
        </section>
        <section aria-label={t("ui.journal.adapt.tasksTitle")}>
          <h3>{t("ui.journal.adapt.tasksTitle")}</h3>
          {tasks.length === 0 && <p className="muted">{t("ui.journal.adapt.noTasks")}</p>}
          <ul className="adaptation-tasks">
            {tasks.map((x) => {
              const b = buttons(x);
              return (
                <li key={x.id} className={`check ${x.level}`}>
                  <div className="check-text">
                    <LevelIcon level={x.level} />
                    <span><span className="sr-only">{t(`levels.${x.level}`)}: </span>{message(x)}
                      {x.fresh && <span className="badge accent adaptation-new" title={t("ui.journal.adapt.newHint", { journal: report.comparedWith })}>{t("ui.journal.adapt.new")}</span>}
                    </span>
                  </div>
                  {b.length > 0 && <div className="check-actions">{b}</div>}
                </li>
              );
            })}
          </ul>
          {ignored > 0 && <p className="muted small">{t("ui.journal.adapt.ignored", { count: ignored })}</p>}
        </section>
      </div>
    </details>
  );
}
