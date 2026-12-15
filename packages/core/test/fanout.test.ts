import { describe, expect, it } from "vitest";
import { fanoutProblems, validateOntology, type OntologyT } from "../src/index.js";
import { sample } from "./fixture.js";

// The fixture: budget_requests(agency_code) -> agencies(agency_code), many to one.
const o = (): OntologyT => {
  const s = sample();
  s.tables.find((t) => t.name === "agencies")!.columns.push({ name: "headcount", type: "integer" });
  return s;
};

describe("join fan-out", () => {
  it("flags an aggregate of the one side read across the many side", () => {
    const sql = "SELECT SUM(a.headcount) AS value FROM budget_requests r JOIN agencies a ON r.agency_code = a.agency_code";
    expect(fanoutProblems(sql, o())).toEqual([expect.stringContaining("SUM over agencies.headcount counts each agencies row once per matching budget_requests row")]);
    // Unqualified, AS alias, AVG, COUNT, and a comma join are the same mistake.
    expect(fanoutProblems("SELECT AVG(headcount) AS value FROM budget_requests AS r JOIN agencies AS a ON r.agency_code = a.agency_code", o())).toHaveLength(1);
    expect(fanoutProblems("SELECT COUNT(a.agency_name) AS value FROM agencies a, budget_requests r WHERE r.agency_code = a.agency_code", o())).toHaveLength(1);
    expect(fanoutProblems("SELECT SUM(CASE WHEN r.status = 'approved' THEN a.headcount ELSE 0 END) AS value FROM budget_requests r JOIN agencies a ON r.agency_code = a.agency_code", o())).toHaveLength(1);
  });

  it("passes the many side, COUNT(DISTINCT), one table, and an aggregate per subquery", () => {
    const ok = [
      "SELECT SUM(r.amount) AS value FROM budget_requests r JOIN agencies a ON r.agency_code = a.agency_code WHERE a.agency_name = 'X'",
      "SELECT COUNT(DISTINCT a.agency_code) AS value FROM budget_requests r JOIN agencies a ON r.agency_code = a.agency_code",
      "SELECT COUNT(*) AS value FROM budget_requests r JOIN agencies a ON r.agency_code = a.agency_code",
      "SELECT SUM(headcount) AS value FROM agencies",
      "SELECT (SELECT SUM(amount) FROM budget_requests) * 1.0 / NULLIF((SELECT SUM(headcount) FROM agencies), 0) AS value",
      "SELECT SUM(x.h) AS value FROM (SELECT a.headcount AS h FROM agencies a) x JOIN budget_requests r ON 1 = 1",
    ];
    for (const sql of ok) expect(fanoutProblems(sql, o()), sql).toEqual([]);
  });

  it("is a validation warning on the metric", () => {
    const s = o();
    s.metrics.push({ id: "staff", label: "Staff", unit: "count", sql: "SELECT SUM(a.headcount) AS value FROM budget_requests r JOIN agencies a ON r.agency_code = a.agency_code", tables: ["budget_requests", "agencies"], status: "draft", source: "defined", version: 1 });
    expect(validateOntology(s).filter((i) => i.code === "join_fanout")).toMatchObject([{ level: "warning", path: "metrics/staff" }]);
  });
});
