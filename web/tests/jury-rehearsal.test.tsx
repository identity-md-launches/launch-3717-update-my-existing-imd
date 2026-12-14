import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { it, expect } from "vitest";
import { JuryRehearsal } from "../src/ui/JuryRehearsal";
import proof from "../src/operator/rehearsal-receipt.json";

it("publishes the matching test receipt and 50 distinct reports", () => {
  expect(JSON.parse(readFileSync("public/evidence/rehearsal-1c355ace.json", "utf8"))).toEqual(proof);
  expect(proof).toMatchObject({testOnly:true,goal:"1c355ace-f742-4377-9377-09eb85d58b8a",fixtures:12,valid:50});
  for (const key of ["task","agent","seat","sha256","submission"] as const)
    expect(new Set(proof.links.map(row => row[key])).size).toBe(50);
});
it("shows rehearsal evidence without live actions", () => {
  const html = renderToStaticMarkup(<JuryRehearsal />);
  expect(html).toContain("50/50");
  expect(html).toContain("12 sample wishes");
  expect(html).toContain("No gifts were awarded");
  expect(html).toContain("https://explorer.imd.fun/jobs/"+proof.goal);
  expect(html).toContain("./evidence/rehearsal-1c355ace.json");
  expect(html).not.toMatch(/<button|<form|<input|startAttempt|setJudgingTerms/);
});
