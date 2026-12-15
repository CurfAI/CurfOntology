import { describe, expect, it } from "vitest";
import { assertReadOnlySql, readOnlySqlProblem, tablesNamedIn } from "../src/index.js";

describe("assertReadOnlySql", () => {
  it("allows ordinary reads", () => {
    for (const sql of [
      "SELECT SUM(amount) AS value FROM budget_requests",
      "WITH x AS (SELECT * FROM t) SELECT COUNT(*) AS value FROM x",
      "select replace(name, 'a', 'b') from t",
      "SELECT export, comment, close, \"createdAt\" FROM trade;",
      "SELECT 'DROP TABLE x; --' AS s FROM t",
      "SELECT SUM(วงเงิน) AS value FROM คำขอ",
    ]) {
      expect(readOnlySqlProblem(sql), sql).toBeNull();
    }
  });

  it("refuses writes, DDL and several statements", () => {
    for (const sql of [
      "DELETE FROM t",
      "UPDATE t SET a = 1",
      "WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d",
      "SELECT * INTO new_t FROM t",
      "SELECT 1; DROP TABLE t",
      "SELECT 1 FROM t; SELECT 2",
      "REPLACE INTO t VALUES (1)",
      "PRAGMA table_info(t)",
    ]) {
      expect(() => assertReadOnlySql(sql), sql).toThrow(/SQL refused/);
    }
  });

  it("refuses file, network and sleep functions", () => {
    for (const sql of [
      "SELECT * FROM read_csv('x.csv')",
      "SELECT pg_read_file('/etc/passwd')",
      "SELECT pg_sleep(10)",
      "SELECT load_file('/etc/passwd')",
      "SELECT * FROM \"data/x.parquet\"",
      "SELECT lo_import('/etc/passwd')",
      "SELECT * FROM dblink('host=x', 'select 1') AS t(a int)",
    ]) {
      expect(() => assertReadOnlySql(sql), sql).toThrow(/SQL refused/);
    }
  });

  it("is not fooled by comments or string tricks", () => {
    for (const sql of [
      "SELECT '\\''; DELETE FROM t; --'",
      "SELECT $$x$$",
      "SELECT E'\\'' FROM t",
      "SELECT 1 /* /* nested */ */",
      "SELECT 1 -- x\n; DELETE FROM t",
    ]) {
      expect(() => assertReadOnlySql(sql), sql).toThrow(/SQL refused/);
    }
  });
});

describe("tablesNamedIn", () => {
  it("lists FROM and JOIN targets", () => {
    expect(tablesNamedIn('SELECT * FROM a JOIN "B" ON a.x = "B".y LEFT JOIN s.c ON 1=1')).toEqual(["a", "b", "s.c"]);
  });
});
