/**
 * Can this ontology answer a question? A lexical check, made before any model writes SQL: which governed metrics,
 * entities, tables, columns and coded values the question names, in any of the ontology's languages.
 *
 * Thai and Chinese have no spaces between words, so a phrase in those scripts matches as a substring; a phrase in a
 * spaced script matches on word boundaries (with a plural -s / -es). It finds what the ontology knows by name, not
 * meaning: "nothing matched" means "this ontology has no word for it", which is the cue to say so or to look deeper.
 */
import { allAliases, allTexts } from "./text.js";
import type { OntologyT, StatusT } from "./schema.js";

export type CoverageKind = "metric" | "entity" | "table" | "column" | "value";
export type CoverageMatch = { kind: CoverageKind; id: string; phrase: string; table?: string; column?: string; status: StatusT };
export type Coverage = {
  /** yes: a governed metric is named. partly: only tables, entities, columns or values are. no: nothing is. */
  answerable: "yes" | "partly" | "no";
  matches: CoverageMatch[];
  metrics: string[];
  entities: string[];
  tables: string[];
};

const UNSPACED = /[\p{Script=Thai}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

export function normalize(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Does `phrase` occur in the already-normalized `text`? */
export function phraseIn(text: string, phrase: string): boolean {
  const p = normalize(phrase);
  if (p.length < 2) return false;
  if (UNSPACED.test(p)) return text.includes(p);
  if (p.length < 3) return false;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(p)}(e?s)?($|[^\\p{L}\\p{N}])`, "u");
  return re.test(text);
}

const words = (name: string) => normalize((name.split(".").pop() ?? name));

/**
 * Score `question` against `o`. Only published objects count unless `includeDrafts`; deprecated ones never do.
 * A metric whose `excludes` phrase is in the question is left out: the question is about something that sounds like it.
 */
export function coverage(question: string, o: OntologyT, opts: { includeDrafts?: boolean } = {}): Coverage {
  const text = normalize(question);
  const usable = (s: StatusT) => s === "published" || (opts.includeDrafts === true && s === "draft");
  const matches: CoverageMatch[] = [];
  const first = (phrases: string[]) => phrases.find((p) => phraseIn(text, p));

  for (const m of o.metrics) {
    if (!usable(m.status)) continue;
    if (allAliases(m.excludes).some((p) => phraseIn(text, p))) continue;
    const hit = first([...allTexts(m.label), ...allTexts(m.shortLabel), ...allAliases(m.aliases), m.id.replace(/_/g, " ")]);
    if (hit) matches.push({ kind: "metric", id: m.id, phrase: hit, status: m.status });
  }
  for (const e of o.entities) {
    if (!usable(e.status)) continue;
    const hit = first([...allTexts(e.label), ...allAliases(e.aliases)]);
    if (hit) matches.push({ kind: "entity", id: e.id, phrase: hit, table: e.table, status: e.status });
  }
  for (const t of o.tables) {
    if (!usable(t.status)) continue;
    const tableWords = words(t.name);
    if (tableWords.length >= 4 && phraseIn(text, tableWords)) matches.push({ kind: "table", id: t.name, phrase: tableWords, table: t.name, status: t.status });
    for (const c of t.columns) {
      const status = c.status ?? t.status;
      if (!usable(status)) continue;
      const cw = words(c.name);
      if (cw.length >= 4 && cw !== "id" && phraseIn(text, cw)) {
        matches.push({ kind: "column", id: `${t.name}.${c.name}`, phrase: cw, table: t.name, column: c.name, status });
      }
      for (const [code, label] of Object.entries(c.values ?? {})) {
        const hit = first([...allTexts(label), ...(code.length >= 3 ? [code] : [])]);
        if (hit) matches.push({ kind: "value", id: `${t.name}.${c.name}=${code}`, phrase: hit, table: t.name, column: c.name, status });
      }
    }
  }

  const ids = (k: CoverageKind) => [...new Set(matches.filter((x) => x.kind === k).map((x) => x.id))];
  const metrics = ids("metric");
  const entities = ids("entity");
  const tables = [...new Set(matches.map((x) => x.table).filter((x): x is string => !!x))];
  const answerable = metrics.length > 0 ? "yes" : matches.length > 0 ? "partly" : "no";
  return { answerable, matches, metrics, entities, tables };
}
