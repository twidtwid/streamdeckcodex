import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { build } from "esbuild";
import opentype from "opentype.js";
import { meterMark, pluginArtwork } from "./lib/deckmeter-mark.mjs";

// Import the shipped artwork, without booting Stream Deck or reading live accounts.
const bundle = resolve(".cache/deckmeter/visuals.mjs");
await build({
  stdin: {
    contents: ["visuals", "commands", "model", "reasoning"]
      .map((name) => `export * from "./src/lib/${name}.ts";`)
      .join("\n"),
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: bundle,
});
const v = await import(pathToFileURL(bundle));
const { claude, codex, antigravity } = v.PROVIDER_ACCENT;
const colors = [claude, codex, antigravity];
const names = ["Claude", "Codex", "Antigravity"];
const font = opentype.parse(
  readFileSync("assets/fonts/barlow-condensed/BarlowCondensed-BlackItalic.otf")
    .buffer,
);
const directory = "marketplace/media";
mkdirSync(directory, { recursive: true });
const magick = process.env.MAGICK ?? "magick";

function render(svg, file, width) {
  const pixels = execFileSync("rsvg-convert", ["-w", String(width * 2)], {
    input: svg,
    maxBuffer: 32 * 1024 * 1024,
  });
  execFileSync(
    magick,
    [
      "png:-",
      "-resize",
      width + "x",
      "-strip",
      "-define",
      "png:exclude-chunks=date,time",
      "-quality",
      "95",
      file,
    ],
    { input: pixels },
  );
}
const now = Date.UTC(2026, 0, 1);
function quota(usedPercent, days, labels) {
  return v.usageKeySvg(
    { observedAt: now, usedPercent, resetsAt: now / 1000 + 86400 * days },
    "weekly",
    now,
    labels,
  );
}
function context(remainingPercent, heading, accent) {
  return v.contextKeySvg(
    { observedAt: now, remainingPercent, threadId: "sample" },
    "remaining",
    { heading, accent },
  );
}
const usage = [
  quota(28, 4, { heading: "CLAUDE LEFT", accent: claude }),
  quota(42, 2),
  quota(17, 3, {
    heading: "AGY GEMINI",
    accent: antigravity,
    footer: "WEEK LEFT · 3D",
  }),
];
const contexts = [
  context(61, "CLAUDE CONTEXT", claude),
  context(74),
  context(47, "AGY CONTEXT", antigravity),
];
const permissions = [
  v.permissionKeySvg("claude", "Auto"),
  v.approvalKeySvg("ask"),
  v.permissionKeySvg("antigravity", "Default"),
];
const allKeys = [...usage, ...contexts, ...permissions];
const white = "#F6F9FF",
  muted = "#B6C5DB";
function group(x, y, body, scale = 1) {
  return `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;
}
function rect(x, y, w, h, r, c, other = "") {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" ${other}/>`;
}
function label(
  text,
  x,
  y,
  size,
  color = white,
  weight = 600,
  anchor = "start",
  space = 0,
) {
  return `<text x="${x}" y="${y}" fill="${color}" text-anchor="${anchor}" letter-spacing="${space}" font-family="Helvetica Neue,Helvetica,Arial,sans-serif" font-size="${size}" font-weight="${weight}">${text.replaceAll("&", "&amp;")}</text>`;
}
// Position display text by the actual ink bounds of the bundled typeface.
function headline(text, x, y, width, color = white) {
  const path = font.getPath(text, 0, 0, 150);
  const box = path.getBoundingBox();
  return group(
    x,
    y,
    `<path fill="${color}" transform="translate(${-box.x1} ${-box.y1})" d="${path.toPathData(2)}"/>`,
    width / (box.x2 - box.x1),
  );
}
function brand(x, y) {
  return group(
    x,
    y,
    group(4, 0, `<g transform="skewX(-10)">${meterMark(colors)}</g>`, 0.78) +
      headline("DECKMETER", 48, 5, 153),
  );
}
function chips(x, y) {
  return group(
    x,
    y,
    names
      .map((name, i) => {
        const w = [136, 128, 192][i],
          c = colors[i];
        return group(
          [0, 149, 290][i],
          0,
          rect(
            0,
            0,
            w,
            48,
            24,
            c,
            `fill-opacity=".09" stroke="${c}" stroke-opacity=".52"`,
          ) +
            `<circle cx="23" cy="24" r="5" fill="${c}"/>` +
            label(name, 39, 31, 21, c, 700),
        );
      })
      .join(""),
  );
}
const defs = `<defs>
 <linearGradient id="bg" x2="1" y2=".6"><stop stop-color="#080C14"/><stop offset="1" stop-color="#121B2C"/></linearGradient>
 <radialGradient id="glow"><stop stop-color="#217D9D" stop-opacity=".58"/><stop offset="1" stop-color="#132E44" stop-opacity="0"/></radialGradient>
 <radialGradient id="violet"><stop stop-color="#7746B3" stop-opacity=".58"/><stop offset="1" stop-color="#3F2A6F" stop-opacity="0"/></radialGradient>
 <linearGradient id="rim" x2=".15" y2="1"><stop stop-color="#708298"/><stop offset=".18" stop-color="#374457"/><stop offset=".6" stop-color="#1A2230"/><stop offset="1" stop-color="#3B4759"/></linearGradient>
 <linearGradient id="case" x2=".5" y2="1"><stop stop-color="#2A3342"/><stop offset="1" stop-color="#10151E"/></linearGradient>
 <linearGradient id="edge" x2="0" y2="1"><stop stop-color="#586171"/><stop offset=".3" stop-color="#303745"/><stop offset="1" stop-color="#171C26"/></linearGradient>
 <pattern id="mesh" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#ABC4FF" opacity=".14"/></pattern>
 <clipPath id="face"><rect width="144" height="144" rx="12"/></clipPath>
 </defs>`;
function canvas(art) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="640" viewBox="0 0 1280 640">${defs}
 ${rect(0, 0, 1280, 640, 0, "url(#bg)")}
 <ellipse cx="924" cy="132" rx="610" ry="460" fill="url(#glow)"/>
 <ellipse cx="1110" cy="565" rx="570" ry="440" fill="url(#violet)"/>
 ${rect(0, 0, 1280, 640, 0, "url(#mesh)")}
 ${art}</svg>`;
}
function frame(w, h) {
  return (
    rect(-2, 9, w + 4, h + 3, 37, "#04070D", 'opacity=".85"') +
    rect(0, 0, w, h, 36, "url(#rim)") +
    rect(2, 2, w - 4, h - 4, 34, "url(#case)")
  );
}
function key(svg, x, y, size) {
  return group(
    x,
    y,
    rect(-9, -8, 162, 164, 19, "#04060A") +
      rect(-6, -6, 156, 156, 16, "url(#edge)") +
      `<g clip-path="url(#face)">${svg}</g>`,
    size / 144,
  );
}
function grid(keys, cols, x, y, width) {
  const w = cols * 176 + 30;
  return group(
    x,
    y,
    frame(w, Math.ceil(keys.length / cols) * 176 + 30) +
      keys
        .map((svg, i) =>
          key(svg, 31 + (i % cols) * 176, 31 + Math.floor(i / cols) * 176, 144),
        )
        .join(""),
    width / w,
  );
}

function hero(social) {
  const footer = social
    ? "100% local · No API keys · Stream Deck, Mini, Neo, XL & +"
    : "Stream Deck, Mini, Neo, XL & +";
  return (
    group(
      65,
      0,
      group(
        6,
        110,
        `<g transform="skewX(-10)">${meterMark(colors)}</g>`,
        0.85,
      ) +
        label(
          "STREAM DECK   /   macOS",
          60,
          138,
          18,
          muted,
          700,
          "start",
          2.4,
        ) +
        headline("DECKMETER", 0, 187, 572) +
        label("Usage, context & permissions", 0, 344, 35, white, 700) +
        chips(0, 385) +
        rect(0, 485, 570, 1, 0, "#344057") +
        label(footer, 0, 528, social ? 19 : 24, muted),
    ) + grid(allKeys, 3, 696, 59, 520)
  );
}
function gallery(number, body) {
  return canvas(
    brand(64, 50) +
      label(`0${number}   /   04`, 1212, 77, 17, muted, 700, "end", 2) +
      body,
  );
}
const status = gallery(
  1,
  headline("WHAT’S LEFT?", 63, 167, 465) +
    label("Check your remaining quota.", 66, 317, 27) +
    label("See how much context remains", 66, 365, 27) +
    label("in your current conversation.", 66, 402, 27) +
    chips(66, 479) +
    grid([...usage, ...contexts], 3, 604, 136, 608),
);
const controls = gallery(
  2,
  headline("CHANGE PERMISSIONS", 64, 123, 670) +
    label("Press a key to switch modes.", 1214, 184, 24, muted, 500, "end") +
    names
      .map((n, i) =>
        group(
          175 + 326 * i,
          253,
          key(permissions[i], 0, 0, 234) +
            label(n, 117, 298, 25, colors[i], 700, "middle"),
        ),
      )
      .join(""),
);

// Use the manifest's 200 × 100 feedback layout for the four touch regions.
const strip = JSON.parse(
  readFileSync(
    "com.todd.streamdeckcodex.sdPlugin/layouts/command.json",
    "utf8",
  ),
);
function dial(feedback, index) {
  const content = strip.items
    .map((item) => {
      const [x, y, w, h] = item.rect;
      if (item.type === "bar")
        return (
          rect(x, y, w, h, h / 2, item.bar_bg_c) +
          rect(
            x,
            y,
            (w * feedback.indicator.value) / 100,
            h,
            h / 2,
            feedback.indicator.bar_fill_c,
          )
        );
      return label(
        feedback[item.key],
        x + w / 2,
        y + h / 2 + item.font.size * 0.34,
        item.font.size,
        item.color ?? muted,
        item.font.weight,
        "middle",
      );
    })
    .join("");
  return group(
    index * 200,
    0,
    content +
      `<circle cx="100" cy="186" r="66" fill="#030509"/><circle cx="100" cy="182" r="62" fill="url(#rim)"/>
 <circle cx="100" cy="181" r="57" fill="url(#case)" stroke="#070B10" stroke-width="4"/>
 <circle cx="100" cy="181" r="55" stroke="#627084" stroke-width="2" stroke-dasharray="1 7" fill="none"/>` +
      rect(98, 132, 4, 15, 2, white),
  );
}
function plus() {
  const commands = ["fast", "dictate", "new-chat", "compact"].map((id) => {
    const c = v.COMMANDS.find((c) => c.id === id);
    return v.commandKeySvg(c.label, c.accent, c.icon);
  });
  const keys = [...commands, usage[0], usage[1], contexts[0], contexts[1]];
  const compact = v.DIAL_COMMANDS.find((c) => c.id === "compact");
  const feedback = [
    {
      title: "SESSION 2/5",
      value: "Build",
      indicator: v.statusIndicator("running"),
    },
    {
      title: "ACTION",
      value: compact.dialLabel ?? compact.label,
      indicator: {
        value:
          ((v.DIAL_COMMANDS.indexOf(compact) + 1) * 100) /
          v.DIAL_COMMANDS.length,
        bar_fill_c: "#2F81F7",
      },
    },
    v.modelFeedback(
      { selected: "astra", applied: "astra" },
      v.FALLBACK_MODEL_FAMILIES.map((slug) => ({
        slug,
        label: slug.toUpperCase(),
      })),
    ),
    v.reasoningFeedback({ selected: "high", applied: "high" }, [
      "low",
      "medium",
      "high",
      "xhigh",
    ]),
  ];
  return group(
    566,
    97,
    frame(862, 662) +
      keys
        .map((svg, i) =>
          key(svg, 59 + 200 * (i % 4), 34 + 174 * Math.floor(i / 4), 144),
        )
        .join("") +
      group(
        31,
        380,
        rect(0, 0, 800, 100, 12, "#06090F") + feedback.map(dial).join(""),
      ),
    0.745,
  );
}
const dials = gallery(
  3,
  headline("STREAM DECK +", 64, 178, 425) +
    label("Turn a dial to preview.", 66, 317, 29) +
    label("Press to apply.", 66, 359, 29) +
    label("The touch strip shows the session,", 66, 439, 23, muted, 500) +
    label("action, model and reasoning level.", 66, 473, 23, muted, 500) +
    plus(),
);
function privacyMark() {
  const rings = colors
    .map(
      (
        c,
        i,
      ) => `<circle r="${171 + i * 31}" fill="none" stroke="${c}" stroke-width="2" opacity=".23"/>
 <circle r="${171 + i * 31}" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round" stroke-dasharray="190 2000" transform="rotate(${-70 + 115 * i})"/>`,
    )
    .join("");
  return group(943, 332, rings + group(-133, -133, pluginArtwork, 266 / 512));
}
const privacy = gallery(
  4,
  headline("100% LOCAL", 62, 171, 518) +
    label("DeckMeter reads status on your Mac.", 66, 342, 29) +
    label("No API keys. No telemetry.", 66, 388, 29) +
    label(
      "Your apps still connect to their providers.",
      66,
      473,
      23,
      muted,
      500,
    ) +
    privacyMark(),
);
render(canvas(hero(true)), "assets/social-preview.png", 1280);
execFileSync(magick, [
  "assets/social-preview.png",
  "-strip",
  "-sampling-factor",
  "4:4:4",
  "-quality",
  "94",
  "assets/social-preview.jpg",
]);
render(pluginArtwork, `${directory}/app-icon.png`, 288);
for (const [name, art] of Object.entries({
  thumbnail: canvas(hero(false)),
  "gallery-01-live-status": status,
  "gallery-02-controls": controls,
  "gallery-03-workflows": dials,
  "gallery-04-key-actions": privacy,
})) {
  render(art, `${directory}/${name}.png`, 1920);
}
console.log(
  "Generated DeckMeter social previews, Marketplace icon, thumbnail and four gallery images.",
);
