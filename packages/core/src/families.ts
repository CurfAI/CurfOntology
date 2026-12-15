/**
 * Table families: tables with the same columns whose names differ only by a period or an archive suffix,
 * such as `budget_requests` and `budget_requests_fy2568`. An agent that knows they are one family picks the
 * right year instead of adding two years together. Found by rules, not by a model.
 */

export type FamilyInput = { name: string; columns: Array<{ name: string; type?: string }> };
export type FamilyMember = { table: string; period: string };
export type Family = { id: string; members: FamilyMember[] };

const SUFFIXES: Array<{ re: RegExp; period: (m: RegExpMatchArray) => string }> = [
  { re: /^(.+?)_fy_?(\d{4})$/i, period: (m) => `FY${m[2]}` },
  { re: /^(.+?)_(\d{4})_(\d{2})$/, period: (m) => `${m[2]}-${m[3]}` },
  { re: /^(.+?)_(\d{4})q([1-4])$/i, period: (m) => `${m[2]}Q${m[3]}` },
  { re: /^(.+?)_(\d{4})$/, period: (m) => m[2]! },
  { re: /^(.+?)_(archive|archived|old|backup|bak|hist|history|copy|prev|previous)$/i, period: (m) => m[2]!.toLowerCase() },
];

/** The base name and period of a table name, or null when it has no period suffix. */
export function splitPeriod(name: string): { base: string; period: string } | null {
  const leaf = name.split(".").pop() ?? name;
  const prefix = name.slice(0, name.length - leaf.length);
  for (const s of SUFFIXES) {
    const m = leaf.match(s.re);
    if (m) return { base: prefix + m[1]!, period: s.period(m) };
  }
  return null;
}

const shape = (t: FamilyInput) =>
  t.columns
    .map((c) => c.name.toLowerCase())
    .sort()
    .join("\u0000");

const familyId = (base: string) => {
  const id = (base.split(".").pop() ?? base).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^[^a-z]+/, "");
  return (id || "family").slice(0, 64);
};

/**
 * Group tables into families. A table joins its base table's family when their column names are the same;
 * the base table's period is "current". Two suffixed tables with no base table still form a family.
 */
export function findFamilies(tables: FamilyInput[]): Family[] {
  const byName = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  const groups = new Map<string, { base: string; members: FamilyMember[]; shape: string }>();
  for (const t of tables) {
    const sp = splitPeriod(t.name);
    if (!sp) continue;
    const key = `${sp.base.toLowerCase()}\u0001${shape(t)}`;
    let g = groups.get(key);
    if (!g) {
      g = { base: sp.base, members: [], shape: shape(t) };
      const baseTable = byName.get(sp.base.toLowerCase());
      if (baseTable && shape(baseTable) === g.shape) g.members.push({ table: baseTable.name, period: "current" });
      groups.set(key, g);
    }
    g.members.push({ table: t.name, period: sp.period });
  }
  const out: Family[] = [];
  for (const g of groups.values()) {
    if (g.members.length < 2) continue;
    g.members.sort((a, b) => (a.period === "current" ? -1 : b.period === "current" ? 1 : b.period.localeCompare(a.period)));
    out.push({ id: familyId(g.base), members: g.members });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
