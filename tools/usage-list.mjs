// Writes tally-registry.json, the shelf's list of usage counters as plain data, from
// src/usage/registry.ts. Run it (`npm run usage:list`) only once the receiver holds the new
// names: croft-stack tally/deploy/registries/fun.json, converged. The site publishes this file.
import { build } from "esbuild";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Inside node_modules, so a bare import in the bundle still resolves; removed at the end.
const dir = await mkdtemp(join("node_modules", ".usage-list-"));
try {
  const outfile = join(dir, "registry.mjs");
  await build({
    entryPoints: ["src/usage/registry.ts"],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    define: { "process.env.FUN_DEV_GAMES": '""' },
    logLevel: "error",
  });
  const { REGISTRY } = await import(pathToFileURL(outfile).href);
  await writeFile("tally-registry.json", `${JSON.stringify(REGISTRY, null, 2)}\n`);
  console.log(`tally-registry.json: ${Object.keys(REGISTRY.metrics).length} counters declared`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
