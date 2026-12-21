import { build } from "esbuild";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = resolve(".cache/master-profile-visuals");
mkdirSync(root, { recursive: true });
const bundle = resolve(root, "visuals.mjs");
await build({
  stdin: {
    contents:
      'export * from "./src/lib/visuals.ts"; export {COMMANDS} from "./src/lib/commands.ts";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: bundle,
});
const v = await import(pathToFileURL(bundle));
for (const [device, columns, rows] of [
  ["plus", 4, 2],
  ["mini", 3, 2],
]) {
  const zip = resolve(
    `com.todd.streamdeckcodex.sdPlugin/streamdeckai-${device}.streamDeckProfile`,
  );
  const entries = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" })
    .trim()
    .split("\n");
  const base = entries.find((e) => e.endsWith(".sdProfile/"));
  const data = (p) =>
    JSON.parse(execFileSync("unzip", ["-p", zip, p], { encoding: "utf8" }));
  const profile = data(base + "manifest.json"),
    sheets = [];
  for (const [pageIndex, id] of profile.Pages.Pages.entries()) {
    const page = data(`${base}Profiles/${id}/manifest.json`);
    const actions = page.Controllers.find((c) => c.Type === "Keypad").Actions;
    const keys = [];
    for (let i = 0; i < columns * rows; i++) {
      const a = actions[`${i % columns},${Math.floor(i / columns)}`],
        stem = resolve(root, `${device}-${pageIndex}-${i}`);
      let svg;
      if (!a)
        svg =
          '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#090B0F"/></svg>';
      else if (a.UUID.startsWith("com.elgato.streamdeck.page."))
        svg = readFileSync(
          `assets/profile-navigation/${a.UUID.split(".").at(-1)}.svg`,
          "utf8",
        );
      else if (a.UUID.endsWith("-weekly")) {
        const claude = a.UUID.includes("claude-");
        svg = v.usageKeySvg(
          { usedPercent: claude ? 40 : 25, observedAt: Date.now() },
          "weekly",
          Date.now(),
          {
            heading: claude ? "CLAUDE LEFT" : "CODEX LEFT",
            accent: claude ? v.PROVIDER_ACCENT.claude : v.PROVIDER_ACCENT.codex,
            footer: "EXAMPLE",
          },
        );
      } else if (a.UUID.endsWith("-context")) {
        const claude = a.UUID.includes("claude-");
        svg = v.contextKeySvg(
          {
            remainingPercent: claude ? 76 : 89,
            observedAt: Date.now(),
            threadId: "example",
          },
          "remaining",
          {
            heading: claude ? "CLAUDE CONTEXT" : "CODEX CONTEXT",
            accent: claude ? v.PROVIDER_ACCENT.claude : v.PROVIDER_ACCENT.codex,
            footer: "EXAMPLE",
          },
        );
      } else if (a.UUID.endsWith(".keycap"))
        svg = v.keycapSvg(
          a.Settings.label,
          a.Settings.description,
          a.Settings.icon,
        );
      else if (a.UUID.endsWith(".approval-mode"))
        svg = v.permissionKeySvg("claude", "Auto");
      else {
        const c = v.COMMANDS.find((c) => c.id === a.Settings.commandId);
        if (!c) throw Error(a.UUID);
        svg = v.commandKeySvg(c.label, c.accent, c.icon);
      }
      writeFileSync(stem + ".svg", svg);
      execFileSync("rsvg-convert", [
        "-w",
        "144",
        "-h",
        "144",
        "-o",
        stem + ".png",
        stem + ".svg",
      ]);
      keys.push(stem + ".png");
    }
    const sheet = resolve(root, `${device}-${pageIndex}.png`);
    execFileSync("magick", [
      "montage",
      ...keys,
      "-tile",
      `${columns}x${rows}`,
      "-geometry",
      "144x144+8+8",
      "-background",
      "#05070A",
      sheet,
    ]);
    sheets.push(sheet);
  }
  execFileSync("magick", [
    "montage",
    ...sheets.slice(0, 6),
    "-tile",
    "2x3",
    "-geometry",
    "+12+12",
    "-background",
    "#05070A",
    resolve(root, device + "-overview.png"),
  ]);
  console.log(`${device}: rendered ${sheets.length} actual Master pages`);
}
