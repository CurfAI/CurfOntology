import { describe, expect, it } from "vitest";
import {
  coverage,
  findFamilies,
  findJoinPath,
  joinClause,
  judgeKey,
  judgeMetricRows,
  judgeRelation,
  keyCheckSql,
  quoteIdent,
  readOnlySqlProblem,
  relationCheckSql,
  splitPeriod,
  topValuesSql,
} from "../src/index.js";
import { sample } from "./fixture.js";

const at = "2026-12-15T00:00:00Z";

describe("probes", () => {
  it("quotes per dialect and stays read-only", () => {
    expect(quoteIdent("finance.budget", "postgres")).toBe('"finance"."budget"');
    expect(quoteIdent('we"ird', "sqlite")).toBe('"we""ird"');
    expect(quoteIdent("t", "mysql")).toBe("`t`");
    for (const d of ["postgres", "mysql", "sqlite", "duckdb"] as const) {
      const rel = { from: { table: "budget_requests", columns: ["agency_code"] }, to: { table: "agencies", columns: ["agency_code"] } };
      for (const sql of [relationCheckSql(rel, d), keyCheckSql("agencies", ["agency_code"], d), topValuesSql("t", "c", 10, d)]) {
        expect(readOnlySqlProblem(sql), `${d}: ${sql}`).toBeNull();
      }
    }
  });
});

describe("evidence", () => {
  it("judges keys", () => {
    expect(judgeKey({ row_count: 10, distinct_count: 10, null_count: 0 }, at).ok).toBe(true);
    expect(judgeKey({ row_count: "10", distinct_count: "9", null_count: "0" }, at).reason).toMatch(/share a key/);
    expect(judgeKey({ row_count: 10, distinct_count: 9, null_count: 1 }, at).reason).toMatch(/no key value/);
  });

  it("judges joins and their direction", () => {
    expect(judgeRelation({ from_count: 100, matched: 100, from_distinct: 20 }, { toUnique: true, sampled: false, checkedAt: at })).toMatchObject({ ok: true, cardinality: "many_to_one" });
    expect(judgeRelation({ from_count: 20, matched: 20, from_distinct: 20 }, { toUnique: true, sampled: false, checkedAt: at }).cardinality).toBe("one_to_one");
    expect(judgeRelation({ from_count: 100, matched: 80, from_distinct: 20 }, { toUnique: true, sampled: false, checkedAt: at }).reason).toMatch(/only 80%/);
    expect(judgeRelation({ from_count: 100, matched: 100, from_distinct: 20 }, { toUnique: false, sampled: false, checkedAt: at }).reason).toMatch(/many-to-many/);
    expect(judgeRelation({ from_count: 100, matched: 100, from_distinct: 1 }, { toUnique: true, sampled: false, checkedAt: at }).reason).toMatch(/single value/);
  });

  it("judges a metric's rows", () => {
    expect(judgeMetricRows([{ value: "12.5" }], "currency")).toEqual({ ok: true, value: 12.5 });
    expect(judgeMetricRows([{ VALUE: 0.7 }], "percent").ok).toBe(true);
    expect(judgeMetricRows([{ value: 74.4 }], "percent").notFraction).toBe(true);
    expect(judgeMetricRows([{ value: 1 }, { value: 2 }], "count").ok).toBe(false);
    expect(judgeMetricRows([{ total: 1 }], "count").reason).toMatch(/no column named value/);
    expect(judgeMetricRows([{ value: null }], "count").reason).toMatch(/null/);
  });
});

describe("families", () => {
  it("splits periods", () => {
    expect(splitPeriod("budget_requests_fy2568")).toEqual({ base: "budget_requests", period: "FY2568" });
    expect(splitPeriod("sales_2024_03")).toEqual({ base: "sales", period: "2024-03" });
    expect(splitPeriod("orders_archive")).toEqual({ base: "orders", period: "archive" });
    expect(splitPeriod("orders")).toBeNull();
  });

  it("groups same-shape tables and leaves different shapes apart", () => {
    const cols = [{ name: "id" }, { name: "amount" }];
    const fams = findFamilies([
      { name: "budget_requests", columns: cols },
      { name: "budget_requests_fy2568", columns: cols },
      { name: "budget_requests_fy2567", columns: cols },
      { name: "orders", columns: cols },
      { name: "orders_2024", columns: [{ name: "id" }] },
    ]);
    expect(fams).toEqual([
      { id: "budget_requests", members: [{ table: "budget_requests", period: "current" }, { table: "budget_requests_fy2568", period: "FY2568" }, { table: "budget_requests_fy2567", period: "FY2567" }] },
    ]);
  });
});

describe("coverage", () => {
  it("finds a governed metric in English and in Thai (no spaces)", () => {
    const o = sample();
    expect(coverage("What is the total requested budget this year?", o)).toMatchObject({ answerable: "yes", metrics: ["total_requested"] });
    expect(coverage("อัตราการอนุมัติของปีนี้เป็นเท่าไร", o)).toMatchObject({ answerable: "yes", metrics: ["approval_rate"] });
  });

  it("finds entities and coded values, honours excludes, and says no", () => {
    const o = sample();
    const c = coverage("How many requests were cut for each department?", o);
    expect(c.answerable).toBe("partly");
    expect(c.entities).toEqual(["agency"]);
    expect(c.matches.some((m) => m.kind === "value" && m.id === "budget_requests.status=cut")).toBe(true);
    expect(coverage("What is the average approval time?", o).metrics).not.toContain("approval_rate");
    expect(coverage("How many nurses work at night?", o).answerable).toBe("no");
  });

  it("ignores drafts unless asked", () => {
    const o = sample();
    o.metrics[0]!.status = "draft";
    expect(coverage("total requested", o).metrics).toEqual([]);
    expect(coverage("total requested", o, { includeDrafts: true }).metrics).toEqual(["total_requested"]);
  });
});

describe("join paths", () => {
  it("finds a path either way and writes the JOIN", () => {
    const o = sample();
    const path = findJoinPath(o, "agencies", "budget_requests")!;
    expect(path).toHaveLength(1);
    expect(joinClause("agencies", path, "sqlite")).toBe('FROM "agencies" t0 JOIN "budget_requests" t1 ON t0."agency_code" = t1."agency_code"');
    expect(findJoinPath(o, "agencies", "nowhere")).toBeNull();
  });
});
