/**
 * Why a query returned nothing: a text filter names a value the column does not hold ("เพชรบุรี" where the table
 * stores "เพชรบุรี " or a code). These two helpers find the filters in a SELECT and the stored values closest to
 * what was asked, so the agent can correct the literal instead of reporting "no data".
 *
 * Pure: strings in, strings out, no database, no file system.
 * Character bigrams, not words: Thai and Chinese have no spaces to split on.
 */

export type TextFilter = { table: string | null; column: string; op: "=" | "like" | "in"; value: string };

/** `col = 'x'`, `t.col LIKE '%x%'`, `col IN ('a','b')` — the literals a query compares a column to. */
export function textFilters(sql: string): TextFilter[] {
  const out: TextFilter[] = [];
  const id = String.raw`(?:"([^"]+)"|([A-Za-z_][\w$]*))`;
  const col = String.raw`(?:${id}\s*\.\s*)?${id}`;
  const cmp = new RegExp(String.raw`${col}\s*(=|!?=|<>|ILIKE|LIKE)\s*'((?:[^']|'')*)'`, "gi");
  for (const m of sql.matchAll(cmp)) {
    const op = m[5]!.toLowerCase();
    if (op === "!=" || op === "<>") continue; // a "not equal" that matches nothing returns rows, not none
    out.push({ table: m[1] ?? m[2] ?? null, column: (m[3] ?? m[4])!, op: op === "=" ? "=" : "like", value: m[6]!.replace(/''/g, "'") });
  }
  const inList = new RegExp(String.raw`${col}\s+IN\s*\(\s*((?:'(?:[^']|'')*'\s*,?\s*)+)\)`, "gi");
  for (const m of sql.matchAll(inList)) {
    for (const lit of m[5]!.matchAll(/'((?:[^']|'')*)'/g)) {
      out.push({ table: m[1] ?? m[2] ?? null, column: (m[3] ?? m[4])!, op: "in", value: lit[1]!.replace(/''/g, "'") });
    }
  }
  return out;
}

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const bigrams = (s: string): Map<string, number> => {
  const grams = new Map<string, number>();
  const padded = ` ${s} `;
  for (let i = 0; i < padded.length - 1; i++) {
    const g = padded.slice(i, i + 2);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  return grams;
};

/** Dice coefficient over character bigrams, 0..1. */
export function similarity(a: string, b: string): number {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const gx = bigrams(x), gy = bigrams(y);
  let shared = 0, total = 0;
  for (const [g, n] of gx) { shared += Math.min(n, gy.get(g) ?? 0); total += n; }
  for (const n of gy.values()) total += n;
  return total === 0 ? 0 : (2 * shared) / total;
}

/**
 * The stored values nearest to `wanted`, best first. A value that contains what was asked (or is contained by it)
 * counts even when the lengths differ a lot ("กรุงเทพ" in "กรุงเทพมหานคร"); the rest must clear `minScore`.
 * The wanted text itself is never returned (it is the one that matched nothing).
 */
export function closeValues(wanted: string, candidates: readonly string[], opts: { limit?: number; minScore?: number } = {}): string[] {
  const limit = opts.limit ?? 5;
  const minScore = opts.minScore ?? 0.45;
  const w = norm(wanted.replace(/%/g, ""));
  if (!w) return [];
  const scored: Array<{ v: string; s: number }> = [];
  const seen = new Set<string>();
  for (const v of candidates) {
    if (typeof v !== "string" || seen.has(v)) continue;
    seen.add(v);
    if (v === wanted) continue;
    const n = norm(v);
    if (!n) continue;
    const contained = n.includes(w) || w.includes(n);
    const s = contained ? 0.5 + 0.5 * similarity(w, n) : similarity(w, n);
    if (contained ? w.length >= 2 : s >= minScore) scored.push({ v, s });
  }
  return scored.sort((a, b) => b.s - a.s || a.v.length - b.v.length).slice(0, limit).map((x) => x.v);
}
