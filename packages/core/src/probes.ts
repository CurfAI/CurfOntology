/**
 * The read-only queries the tools run to check a draft against the data, built for each SQL dialect.
 * Pure string building; every name is quoted, every query passes assertReadOnlySql.
 */
import type { DialectT } from "./schema.js";

/** Quote a (possibly schema-qualified) table or column name for `dialect`. */
export function quoteIdent(name: string, dialect: DialectT): string {
  const backtick = dialect === "mysql" || dialect === "bigquery";
  const q = (part: string) => (backtick ? "`" + part.replace(/`/g, "``") + "`" : '"' + part.replace(/"/g, '""') + '"');
  return name.split(".").map(q).join(".");
}

/** Quote a column name (never split on dots). */
export function quoteColumn(name: string, dialect: DialectT): string {
  const backtick = dialect === "mysql" || dialect === "bigquery";
  return backtick ? "`" + name.replace(/`/g, "``") + "`" : '"' + name.replace(/"/g, '""') + '"';
}

/** The text type a value is cast to so any column compares and sorts the same way. */
export function textType(dialect: DialectT): string {
  switch (dialect) {
    case "mysql":
      return "CHAR";
    case "bigquery":
      return "STRING";
    case "duckdb":
    case "snowflake":
      return "VARCHAR";
    default:
      return "TEXT";
  }
}

const asText = (expr: string, d: DialectT) => `CAST(${expr} AS ${textType(d)})`;

/** Rows in a table. Reads `row_count`. */
export function rowCountSql(table: string, d: DialectT): string {
  return `SELECT COUNT(*) AS row_count FROM ${quoteIdent(table, d)}`;
}

/**
 * Per-column facts: how many rows have a value, how many distinct values, smallest and largest (compared as text).
 * Reads `nn_<i>`, `d_<i>`, `mn_<i>`, `mx_<i>` for the i-th column, and `row_count`.
 */
export function columnProfileSql(table: string, columns: string[], d: DialectT): string {
  const parts = columns.map((c, i) => {
    const col = quoteColumn(c, d);
    return `COUNT(${col}) AS nn_${i}, COUNT(DISTINCT ${col}) AS d_${i}, MIN(${asText(col, d)}) AS mn_${i}, MAX(${asText(col, d)}) AS mx_${i}`;
  });
  return `SELECT COUNT(*) AS row_count${parts.length ? ", " + parts.join(", ") : ""} FROM ${quoteIdent(table, d)}`;
}

/** The most common values of one column, as text, with their row counts. Reads `value`, `n`. */
export function topValuesSql(table: string, column: string, limit: number, d: DialectT): string {
  const col = quoteColumn(column, d);
  const k = Math.min(Math.max(Math.floor(limit), 1), 100);
  return `SELECT ${asText(col, d)} AS value, COUNT(*) AS n FROM ${quoteIdent(table, d)} WHERE ${col} IS NOT NULL GROUP BY ${asText(col, d)} ORDER BY n DESC LIMIT ${k}`;
}

/** Is a key unique and never null? Reads `row_count`, `distinct_count`, `null_count`. */
export function keyCheckSql(table: string, key: string[], d: DialectT): string {
  const t = quoteIdent(table, d);
  const cols = key.map((c) => quoteColumn(c, d));
  const notNull = cols.map((c) => `${c} IS NOT NULL`).join(" AND ");
  const anyNull = cols.map((c) => `${c} IS NULL`).join(" OR ");
  return (
    `SELECT (SELECT COUNT(*) FROM ${t}) AS row_count, ` +
    `(SELECT COUNT(*) FROM (SELECT DISTINCT ${cols.join(", ")} FROM ${t} WHERE ${notNull}) k) AS distinct_count, ` +
    `(SELECT COUNT(*) FROM ${t} WHERE ${anyNull}) AS null_count`
  );
}

/**
 * Does `from(columns)` find its rows in `to(columns)`? Up to `sample` non-null `from` rows are checked (0 = all).
 * Both sides are compared as text, so a code stored as text on one side and a number on the other still matches.
 * Reads `from_count`, `matched`, `from_distinct`.
 */
export function relationCheckSql(
  rel: { from: { table: string; columns: string[] }; to: { table: string; columns: string[] } },
  d: DialectT,
  sample = 20000,
): string {
  const fc = rel.from.columns.map((c) => quoteColumn(c, d));
  const tc = rel.to.columns.map((c) => quoteColumn(c, d));
  const fSel = fc.map((c, i) => `${asText(c, d)} AS k${i}`).join(", ");
  const tSel = tc.map((c, i) => `${asText(c, d)} AS k${i}`).join(", ");
  const fNN = fc.map((c) => `${c} IS NOT NULL`).join(" AND ");
  const tNN = tc.map((c) => `${c} IS NOT NULL`).join(" AND ");
  const on = fc.map((_, i) => `f.k${i} = t.k${i}`).join(" AND ");
  const keys = fc.map((_, i) => `k${i}`).join(", ");
  const limit = sample > 0 ? ` LIMIT ${Math.floor(sample)}` : "";
  return (
    `WITH f AS (SELECT ${fSel} FROM ${quoteIdent(rel.from.table, d)} WHERE ${fNN}${limit}), ` +
    `t AS (SELECT DISTINCT ${tSel} FROM ${quoteIdent(rel.to.table, d)} WHERE ${tNN}) ` +
    `SELECT (SELECT COUNT(*) FROM f) AS from_count, ` +
    `(SELECT COUNT(*) FROM f JOIN t ON ${on}) AS matched, ` +
    `(SELECT COUNT(*) FROM (SELECT DISTINCT ${keys} FROM f) x) AS from_distinct`
  );
}

/** Run a metric's query and read at most two rows: enough to tell one row from several. */
export function metricRunSql(sql: string): string {
  const body = sql.trim().replace(/;+\s*$/, "");
  return `SELECT * FROM (${body}) metric_query LIMIT 2`;
}
