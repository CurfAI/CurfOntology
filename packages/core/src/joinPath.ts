/**
 * The shortest way to join two tables through the ontology's relations, and the JOIN clause for it.
 * An agent asks for the path instead of guessing a join from column names.
 */
import { quoteColumn, quoteIdent } from "./probes.js";
import { relationId, type DialectT, type OntologyT, type RelationT, type StatusT } from "./schema.js";

export type JoinStep = {
  relation: string;
  /** The table already in the query, and the one this step brings in. */
  left: { table: string; columns: string[] };
  right: { table: string; columns: string[] };
};

/** Breadth-first over relations, either direction. Null when the tables are not connected. */
export function findJoinPath(
  o: OntologyT,
  fromTable: string,
  toTable: string,
  opts: { includeDrafts?: boolean; maxSteps?: number } = {},
): JoinStep[] | null {
  const usable = (s: StatusT) => s === "published" || (opts.includeDrafts === true && s === "draft");
  const key = (t: string) => t.toLowerCase();
  if (key(fromTable) === key(toTable)) return [];
  const edges = new Map<string, Array<{ step: JoinStep; next: string }>>();
  const add = (a: string, step: JoinStep, b: string) => {
    const list = edges.get(key(a)) ?? [];
    list.push({ step, next: b });
    edges.set(key(a), list);
  };
  for (const r of o.relations) {
    if (!usable(r.status)) continue;
    const id = relationId(r);
    add(r.from.table, { relation: id, left: r.from, right: r.to }, r.to.table);
    add(r.to.table, { relation: id, left: r.to, right: r.from }, r.from.table);
  }
  const maxSteps = opts.maxSteps ?? 6;
  const prev = new Map<string, { from: string; step: JoinStep }>();
  const seen = new Set([key(fromTable)]);
  let frontier = [fromTable];
  for (let depth = 0; depth < maxSteps && frontier.length; depth++) {
    const nextFrontier: string[] = [];
    for (const t of frontier) {
      for (const e of edges.get(key(t)) ?? []) {
        if (seen.has(key(e.next))) continue;
        seen.add(key(e.next));
        prev.set(key(e.next), { from: t, step: e.step });
        if (key(e.next) === key(toTable)) {
          const path: JoinStep[] = [];
          let cur = e.next;
          while (key(cur) !== key(fromTable)) {
            const p = prev.get(key(cur))!;
            path.unshift(p.step);
            cur = p.from;
          }
          return path;
        }
        nextFrontier.push(e.next);
      }
    }
    frontier = nextFrontier;
  }
  return null;
}

/** `FROM a JOIN b ON a.x = b.y …` for a path, with the tables aliased t0, t1, … in order. */
export function joinClause(fromTable: string, path: JoinStep[], dialect: DialectT): string {
  const alias = new Map<string, string>([[fromTable.toLowerCase(), "t0"]]);
  let sql = `FROM ${quoteIdent(fromTable, dialect)} t0`;
  path.forEach((s, i) => {
    const a = alias.get(s.left.table.toLowerCase()) ?? "t0";
    const b = `t${i + 1}`;
    alias.set(s.right.table.toLowerCase(), b);
    const on = s.left.columns
      .map((c, j) => `${a}.${quoteColumn(c, dialect)} = ${b}.${quoteColumn(s.right.columns[j] ?? c, dialect)}`)
      .join(" AND ");
    sql += ` JOIN ${quoteIdent(s.right.table, dialect)} ${b} ON ${on}`;
  });
  return sql;
}

/** Relations that touch a table, either end. */
export function relationsOf(o: OntologyT, table: string): RelationT[] {
  const t = table.toLowerCase();
  return o.relations.filter((r) => r.from.table.toLowerCase() === t || r.to.table.toLowerCase() === t);
}
