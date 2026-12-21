import { copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";
import { buildInfo as sharedBuildInfo } from "./lib/bundle-entry.mjs";

const root = resolve(import.meta.dirname, "..");

const buildInfo = sharedBuildInfo(root);

const outfile =
  process.env.STREAMDECK_BUNDLE_OUTFILE ??
  resolve(root, "com.todd.streamdeckcodex.sdPlugin", "bin", "plugin.js");
await build({
  entryPoints: [resolve(root, "src", "plugin.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  define: {
    __STREAMDECK_CODEX_BUILD__: JSON.stringify(buildInfo),
  },
  outfile,
  sourcemap: true,
});

await build({
  entryPoints: [resolve(root, "src", "usage-helper.ts")],
  platform: "node",
  target: "node24",
  format: "esm",
  bundle: true,
  define: { __STREAMDECK_CODEX_BUILD__: JSON.stringify(buildInfo) },
  outfile: resolve(dirname(outfile), "codex-usage-snapshot.mjs"),
});

await build({
  entryPoints: [resolve(root, "scripts/install-usage-agent.mjs")],
  platform: "node",
  target: "node24",
  format: "esm",
  bundle: true,
  outfile: resolve(dirname(outfile), "usage-agent.mjs"),
});
copyFileSync(
  resolve(root, "scripts/usage-agent.sh"),
  resolve(dirname(outfile), "usage-agent.sh"),
);

console.log(
  `Built DeckMeter ${buildInfo.pluginVersion} ${buildInfo.commit} (${buildInfo.treeState})`,
);
