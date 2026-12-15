import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, redact, type Db } from "../src/db/index.js";
import { exampleDb } from "./helpers.js";

describe("SQLite adapter", () => {
  let db: Db;
  beforeAll(async () => {
    db = await openDb(exampleDb());
  });
  afterAll(() => db.close());

  it("reads the catalog with keys and foreign keys", async () => {
    const tables = await db.introspect();
    expect(tables.map((t) => t.name)).toEqual(["agencies", "budget_requests", "budget_requests_fy2568", "disbursements", "provinces"]);
    const req = tables.find((t) => t.name === "budget_requests")!;
    expect(req.primaryKey).toEqual(["request_id"]);
    expect(req.foreignKeys).toEqual([{ columns: ["agency_code"], refTable: "agencies", refColumns: ["agency_code"] }]);
    expect(req.columns.find((c) => c.name === "requested_thb")?.type).toBe("number");
    expect(req.columns.find((c) => c.name === "fiscal_year")?.type).toBe("integer");
  });

  it("refuses anything but a single read", async () => {
    await expect(db.query("DELETE FROM agencies")).rejects.toThrow();
    await expect(db.query("SELECT 1; DROP TABLE agencies")).rejects.toThrow();
    await expect(db.query("SELECT * FROM agencies; ")).resolves.toHaveLength(24);
    expect(await db.query("SELECT COUNT(*) AS n FROM agencies")).toEqual([{ n: 24 }]);
  });

  it("never creates a database at a mistyped path", async () => {
    await expect(openDb("sqlite:./no-such-budget.db")).rejects.toThrow();
    const { existsSync } = await import("node:fs");
    expect(existsSync("./no-such-budget.db")).toBe(false);
  });

  it("never shows a password in a label", () => {
    expect(redact("postgres://reader:s3cret@db.example.com:5432/budget")).not.toContain("s3cret");
  });
});
