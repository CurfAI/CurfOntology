/**
 * Join fan-out: the most common way a metric query runs, returns one sensible-looking number, and is wrong.
 *
 *   SELECT SUM(d.amount) / SUM(r.approved) FROM disbursements d JOIN budget_requests r ON d.request_id = r.request_id
 *
 * Each request has several disbursements, so the join repeats each request once per disbursement and SUM(r.approved)
 * counts it that many times. The relations already say which side of a join is "many", so this is caught by rule:
 * aggregating a column of the "one" side (SUM, AVG, or COUNT without DISTINCT) in a query block that also reads the
 * "many" side of a relation between them.
 *
 * Conservative on purpose: only columns it can tie to a described table are judged, a derived table is never
 * resolved, and each SELECT block is judged on its own (so the fix, an aggregate per subquery, passes).
 */
import { tokenizeSql, type SqlToken } from "./sqlGuard.js";
import type { OntologyT } from "./schema.js";

const NOT_ALIAS = new Set([
  "on", "using", "where", "join", "left", "right", "inner", "outer", "full", "cross", "natural", "lateral", "group",
  "order", "having", "limit", "offset", "union", "intersect", "except", "window", "qualify", "fetch", "for", "select",
]);
const AGGREGATES = new Set(["sum", "avg", "count"]);

type Block = { tables: Map<string, string>; aggregates: Array<{ fn: string; refs: Array<{ qualifier?: string; column: string }> }> };

const isName = (t: SqlToken | undefined) => !!t && (t.kind === "word" || t.kind === "quoted");
const isPunct = (t: SqlToken | undefined, v: string) => !!t && t.kind === "punct" && t.value === v;

/** Split a query into SELECT blocks: the tables each reads (by alias and by name) and the aggregates it computes. */
function blocks(toks: SqlToken[]): Block[] {
  const all: Block[] = [{ tables: new Map(), aggregates: [] }];
  // Each open parenthesis either starts a subquery (a new block) or belongs to the block around it.
  const stack: number[] = [0];
  const current = () => all[stack[stack.length - 1]!]!;

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (isPunct(t, "(")) {
      const next = toks[i + 1];
      if (next?.kind === "word" && (next.value === "select" || next.value === "with")) {
        all.push({ tables: new Map(), aggregates: [] });
        stack.push(all.length - 1);
      } else stack.push(stack[stack.length - 1]!);
      continue;
    }
    if (isPunct(t, ")")) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (t.kind === "word" && (t.value === "from" || t.value === "join")) {
      // FROM a [AS] x, b [AS] y   /   JOIN c [AS] z
      let j = i + 1;
      for (;;) {
        if (!isName(toks[j])) break;
        const parts = [toks[j]!.value];
        while (isPunct(toks[j + 1], ".") && isName(toks[j + 2])) {
          parts.push(toks[j + 2]!.value);
          j += 2;
        }
        const table = parts.join(".");
        j++;
        if (toks[j]?.kind === "word" && toks[j]!.value === "as") j++;
        let alias: string | undefined;
        if (isName(toks[j]) && !(toks[j]!.kind === "word" && NOT_ALIAS.has(toks[j]!.value))) {
          alias = toks[j]!.value;
          j++;
        }
        const block = current();
        block.tables.set(table, table);
        block.tables.set(parts[parts.length - 1]!, table);
        if (alias) block.tables.set(alias, table);
        if (t.value === "from" && isPunct(toks[j], ",")) {
          j++;
          continue;
        }
        break;
      }
      continue;
    }
    if (t.kind === "word" && AGGREGATES.has(t.value) && isPunct(toks[i + 1], "(")) {
      // Read the argument up to its closing parenthesis.
      let depth = 0;
      let j = i + 1;
      const inner: SqlToken[] = [];
      for (; j < toks.length; j++) {
        if (isPunct(toks[j], "(")) depth++;
        else if (isPunct(toks[j], ")") && --depth === 0) break;
        if (j > i + 1) inner.push(toks[j]!);
      }
      const distinct = inner[0]?.kind === "word" && inner[0].value === "distinct";
      const nested = inner.some((x) => x.kind === "word" && (x.value === "select" || x.value === "with"));
      if (!distinct && !nested) {
        const refs: Block["aggregates"][number]["refs"] = [];
        for (let k = 0; k < inner.length; k++) {
          const x = inner[k]!;
          if (!isName(x)) continue;
          if (isPunct(inner[k - 1], ".")) continue;
          if (isPunct(inner[k + 1], ".") && isName(inner[k + 2])) {
            refs.push({ qualifier: x.value, column: inner[k + 2]!.value });
            k += 2;
          } else if (isPunct(inner[k + 1], "(")) continue;
          else if (x.kind === "quoted" || !/^(case|when|then|else|end|and|or|not|null|is|in|as|cast|coalesce|nullif|between|like|true|false|interval|distinct|over|partition|by|filter|where)$/.test(x.value)) {
            refs.push({ column: x.value });
          }
        }
        if (refs.length) current().aggregates.push({ fn: t.value, refs });
      }
      // The argument is scanned for tables and parentheses like the rest of the query.
    }
  }
  return all;
}

/** Problems of join fan-out in a metric query, as sentences. Empty when none is found (or the SQL cannot be read). */
export function fanoutProblems(sql: string, o: Pick<OntologyT, "tables" | "relations">): string[] {
  let toks: SqlToken[];
  try {
    toks = tokenizeSql(sql);
  } catch {
    return [];
  }
  const described = new Map(o.tables.map((t) => [t.name.toLowerCase(), t]));
  const problems = new Set<string>();

  for (const b of blocks(toks)) {
    const read = new Set([...b.tables.values()].filter((t) => described.has(t)));
    if (read.size < 2 || !b.aggregates.length) continue;
    // "one" side table -> the "many" side tables of relations both of which this block reads.
    const manyOf = new Map<string, string[]>();
    for (const r of o.relations) {
      if (r.status === "deprecated" || r.cardinality === "one_to_one") continue;
      const [many, one] = r.cardinality === "one_to_many" ? [r.to.table, r.from.table] : [r.from.table, r.to.table];
      const m = many.toLowerCase();
      const n = one.toLowerCase();
      if (m === n || !read.has(m) || !read.has(n)) continue;
      manyOf.set(n, [...(manyOf.get(n) ?? []), m]);
    }
    if (!manyOf.size) continue;

    for (const agg of b.aggregates) {
      for (const ref of agg.refs) {
        let table: string | undefined;
        if (ref.qualifier) table = b.tables.get(ref.qualifier);
        else {
          const owners = [...read].filter((t) => described.get(t)!.columns.some((c) => c.name.toLowerCase() === ref.column));
          if (owners.length === 1) table = owners[0];
        }
        if (!table) continue;
        const many = manyOf.get(table);
        if (!many) continue;
        const col = described.get(table)!.columns.find((c) => c.name.toLowerCase() === ref.column)?.name ?? ref.column;
        problems.add(
          `${agg.fn.toUpperCase()} over ${described.get(table)!.name}.${col} counts each ${described.get(table)!.name} row once per matching ${many.map((x) => described.get(x)!.name).join(" / ")} row (join fan-out); aggregate each table in its own subquery`,
        );
      }
    }
  }
  return [...problems];
}
