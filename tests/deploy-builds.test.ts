//! Which build is given the usage receiver's address: the one that replaces the live site, and
//! no other. A preview or a pull request's build that had it could send test visits as real.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = ".github/workflows";
const read = (name: string): string => readFileSync(`${DIR}/${name}`, "utf8");
const deploy = read("deploy.yml");

describe("the build that replaces the live site", () => {
  it("is given the receiver's address, and only on main", () => {
    const start = deploy.indexOf("- run: node build.mjs\n");
    expect(start).toBeGreaterThan(-1);
    const step = deploy.slice(start, start + deploy.slice(start).search(/\n {6}(- |#)/));
    expect(step).toContain("TALLY_ENDPOINT: ${{ github.ref == 'refs/heads/main' && 'https://tally.croft.ing/v1/report' || '' }}");
  });

  it("is what the upload publishes, and the publishing job runs on main only", () => {
    expect(deploy.indexOf("actions/upload-pages-artifact")).toBeGreaterThan(deploy.indexOf("- run: node build.mjs\n"));
    const job = deploy.slice(deploy.indexOf("\n  deploy:\n"));
    expect(job).toContain("if: github.ref == 'refs/heads/main'");
  });

  it("is the only place any workflow names the address", () => {
    const named = readdirSync(DIR)
      .filter((f) => /\.ya?ml$/.test(f))
      .flatMap((f) => [...read(f).matchAll(/TALLY_ENDPOINT|tally\.croft\.ing/g)].map(() => f));
    expect(named).toEqual(["deploy.yml", "deploy.yml"]);
  });
});
