/**
 * Judging what a probe found. A draft is kept only when the data supports it; these functions say whether it does
 * and why not. Pure: the counts come from probes.ts queries run by the caller.
 */
import type { KeyEvidenceT, RelationEvidenceT, RelationT, UnitT } from "./schema.js";

/** The share of `from` values that must be found in `to` for a join to count as real. */
export const RELATION_MIN_MATCH = 0.95;

const num = (v: unknown): number => {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return NaN;
};

/** A row from keyCheckSql; any missing count fails the judgement. */
export type KeyCounts = { row_count?: unknown; distinct_count?: unknown; null_count?: unknown };

/** A key holds when the table has rows, no key value is null and every row has its own value. */
export function judgeKey(c: KeyCounts, checkedAt: string): { ok: boolean; reason?: string; evidence: KeyEvidenceT } {
  const rows = num(c.row_count);
  const distinct = num(c.distinct_count);
  const nulls = num(c.null_count);
  const evidence: KeyEvidenceT = { checkedAt, rows: rows || 0, distinct: distinct || 0, nulls: nulls || 0 };
  if (![rows, distinct, nulls].every(Number.isFinite)) return { ok: false, reason: "the key check returned no counts", evidence };
  if (rows === 0) return { ok: false, reason: "the table has no rows", evidence };
  if (nulls > 0) return { ok: false, reason: `${nulls} of ${rows} rows have no key value`, evidence };
  if (distinct !== rows) return { ok: false, reason: `${rows - distinct} rows share a key value with another row`, evidence };
  return { ok: true, evidence };
}

/** A row from relationCheckSql; any missing count fails the judgement. */
export type RelationCounts = { from_count?: unknown; matched?: unknown; from_distinct?: unknown };

export type RelationJudgement = {
  ok: boolean;
  reason?: string;
  cardinality?: RelationT["cardinality"];
  evidence: RelationEvidenceT;
};

/**
 * A join holds when nearly every `from` value is found in `to`, at least two different values were checked, and at
 * least one side is unique (two non-unique sides are a many-to-many join: model it through its link table).
 */
export function judgeRelation(
  c: RelationCounts,
  opts: { toUnique: boolean; sampled: boolean; checkedAt: string; minMatch?: number },
): RelationJudgement {
  const fromCount = num(c.from_count);
  const matched = num(c.matched);
  const fromDistinct = num(c.from_distinct);
  const minMatch = opts.minMatch ?? RELATION_MIN_MATCH;
  const fromUnique = Number.isFinite(fromDistinct) && fromDistinct === fromCount && fromCount > 0;
  const matchRate = fromCount > 0 && Number.isFinite(matched) ? Math.min(1, matched / fromCount) : 0;
  const evidence: RelationEvidenceT = {
    checkedAt: opts.checkedAt,
    rowsChecked: Number.isFinite(fromCount) ? fromCount : 0,
    matchRate: round(matchRate),
    fromUnique,
    toUnique: opts.toUnique,
    ...(opts.sampled ? { sampled: true } : {}),
  };
  if (![fromCount, matched, fromDistinct].every(Number.isFinite)) return { ok: false, reason: "the join check returned no counts", evidence };
  if (fromCount === 0) return { ok: false, reason: "the from columns have no values to check", evidence };
  if (fromDistinct < 2) return { ok: false, reason: "the from columns hold a single value, which proves nothing", evidence };
  if (matchRate < minMatch) {
    return { ok: false, reason: `only ${pct(matchRate)} of from values are found in the to table (needs ${pct(minMatch)})`, evidence };
  }
  if (!opts.toUnique && !fromUnique) {
    return { ok: false, reason: "neither side is unique: a many-to-many join; describe it through its link table", evidence };
  }
  const cardinality: RelationT["cardinality"] = opts.toUnique ? (fromUnique ? "one_to_one" : "many_to_one") : "one_to_many";
  return { ok: true, cardinality, evidence };
}

export type MetricJudgement = { ok: boolean; value: number | null; reason?: string; notFraction?: boolean };

/** A metric query must return one row with a numeric `value`; a percent must be a fraction (0.744, not 74.4). */
export function judgeMetricRows(rows: Array<Record<string, unknown>>, unit: UnitT): MetricJudgement {
  if (rows.length !== 1) return { ok: false, value: null, reason: rows.length === 0 ? "the query returned no row" : "the query returned more than one row" };
  const row = rows[0]!;
  const key = Object.keys(row).find((k) => k.toLowerCase() === "value");
  if (key === undefined) return { ok: false, value: null, reason: `the row has no column named value (it has ${Object.keys(row).join(", ") || "none"})` };
  const raw = row[key];
  if (raw === null || raw === undefined) return { ok: false, value: null, reason: "the query returned no number (null)" };
  const value = num(raw);
  if (!Number.isFinite(value)) return { ok: false, value: null, reason: `value is not a number: ${String(raw).slice(0, 40)}` };
  if (unit === "percent" && Math.abs(value) > 1) {
    return { ok: false, value, notFraction: true, reason: `a percent is stored as a fraction (0.744 for 74.4%); this one is ${value}` };
  }
  return { ok: true, value };
}

const round = (x: number) => Math.round(x * 10000) / 10000;
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
