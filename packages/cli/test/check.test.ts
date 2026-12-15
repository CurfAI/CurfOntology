import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openDb } from "../src/db/index.js";
import { checkOntology } from "../src/check.js";
import { loadOntology } from "../src/files.js";
import { exampleDb, exampleOntology } from "./helpers.js";

const edit = (file: string, from: string, to: string) => {
  const s = readFileSync(file, "utf8");
  if (!s.includes(from)) throw new Error(`${from} not in ${file}`);
  writeFileSync(file, s.replace(from, to));
};

describe("check", () => {
  it("passes the published example", async () => {
    const db = await openDb(exampleDb());
    try {
      const { ontology } = await loadOntology(exampleOntology());
      const r = await checkOntology(db, ontology);
      expect(r.issues).toEqual([]);
      expect(r.counts).toEqual({ errors: 0, warnings: 0, passed: 17 });
    } finally {
      await db.close();
    }
  });

  it("fails a published object that no longer holds, and only warns on a draft", async () => {
    const db = await openDb(exampleDb());
    const dir = exampleOntology();
    edit(path.join(dir, "metrics", "approval_rate.yaml"), "SUM(approved_thb) * 1.0", "100.0 * SUM(approved_thb)");
    edit(path.join(dir, "metrics", "total_requested.yaml"), "SUM(requested_thb)", "SUM(requested_amount)");
    edit(path.join(dir, "metrics", "total_requested.yaml"), "status: published", "status: draft");
    edit(path.join(dir, "relations.yaml"), "to: { table: provinces, columns: [province_code] }", "to: { table: provinces, columns: [name_en] }");
    edit(path.join(dir, "tables", "provinces.yaml"), "  - name: region", "  - name: population\n    type: integer\n  - name: region");
    try {
      const { ontology } = await loadOntology(dir);
      const r = await checkOntology(db, ontology);
      const by = (code: string) => r.issues.filter((i) => i.code === code);
      expect(by("percent_not_fraction")).toMatchObject([{ level: "error", path: "metrics/approval_rate" }]);
      expect(by("metric_failed")).toMatchObject([{ level: "warning", path: "metrics/total_requested" }]);
      expect(by("join_broken")).toMatchObject([{ level: "error" }]);
      expect(by("missing_column")).toMatchObject([{ level: "error", path: "tables/provinces" }]);
      expect(r.counts.errors).toBe(3);

      const strict = await checkOntology(db, ontology, { strict: true });
      expect(strict.counts.errors).toBe(4);
    } finally {
      await db.close();
    }
  });

  it("records fresh evidence when asked, keeping the files' comments", async () => {
    const db = await openDb(exampleDb());
    const dir = exampleOntology();
    const file = path.join(dir, "metrics", "request_count.yaml");
    writeFileSync(file, "# Reviewed by the budget team.\n" + readFileSync(file, "utf8"));
    try {
      const { ontology, located } = await loadOntology(dir);
      await checkOntology(db, ontology, { updateEvidence: true, dir, located, now: () => "2026-12-15T00:00:00.000Z" });
      const after = readFileSync(file, "utf8");
      expect(after.startsWith("# Reviewed by the budget team.")).toBe(true);
      expect(after).toContain("value: 420");
      expect(readFileSync(path.join(dir, "relations.yaml"), "utf8")).toContain("matchRate: 1");
      const again = await loadOntology(dir);
      expect(again.ontology.metrics.find((m) => m.id === "request_count")?.evidence).toEqual({ checkedAt: "2026-12-15T00:00:00.000Z", value: 420 });
    } finally {
      await db.close();
    }
  });
});
