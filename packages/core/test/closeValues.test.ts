import { describe, it, expect } from "vitest";
import { closeValues, similarity, textFilters } from "../src/index.js";

describe("textFilters", () => {
  it("finds equality, LIKE and IN literals with and without a table prefix", () => {
    const f = textFilters(`SELECT * FROM budget_requests b WHERE b.province = 'เพชรบุรี' AND status LIKE '%appr%' AND "Ministry" IN ('A','B')`);
    expect(f).toEqual([
      { table: "b", column: "province", op: "=", value: "เพชรบุรี" },
      { table: null, column: "status", op: "like", value: "%appr%" },
      { table: null, column: "Ministry", op: "in", value: "A" },
      { table: null, column: "Ministry", op: "in", value: "B" },
    ]);
  });
  it("ignores not-equal filters and unescapes doubled quotes", () => {
    expect(textFilters(`SELECT 1 WHERE a <> 'x' AND b != 'y'`)).toEqual([]);
    expect(textFilters(`SELECT 1 WHERE name = 'O''Neil'`)[0]!.value).toBe("O'Neil");
  });
});

describe("closeValues", () => {
  it("finds a stored value that differs by spacing or a suffix", () => {
    expect(closeValues("เพชรบุรี", ["กรุงเทพมหานคร", "เพชรบุรี ", "ราชบุรี"])).toContain("เพชรบุรี ");
    expect(closeValues("กรุงเทพ", ["กรุงเทพมหานคร", "ราชบุรี"])[0]).toBe("กรุงเทพมหานคร");
  });
  it("ranks the nearest first, never returns the wanted text, and returns nothing when nothing is near", () => {
    expect(closeValues("Approved", ["approved ", "Rejected", "Approved"])[0]).toBe("approved ");
    expect(closeValues("Approved", ["Approved"])).toEqual([]);
    expect(closeValues("zzzz", ["alpha", "beta"])).toEqual([]);
  });
  it("is symmetric enough to trust and bounded", () => {
    expect(similarity("abc", "abc")).toBe(1);
    expect(similarity("abc", "xyz")).toBe(0);
    expect(closeValues("a b", Array.from({ length: 50 }, (_, i) => `a b ${i}`), { limit: 3 })).toHaveLength(3);
  });
});
