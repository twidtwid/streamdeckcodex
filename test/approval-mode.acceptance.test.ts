import { describe, expect, it } from "vitest";
import { approvalKeySvg, permissionKeySvg } from "../src/lib/visuals.js";

describe("approval-mode key", () => {
  it("renders every state with one Lucide glyph and a separate caption zone", () => {
    for (const mode of ["ask", "approve", "yolo", "custom"] as const) {
      const svg = approvalKeySvg(mode);
      expect(svg).toContain('stroke-linecap="round"');
      expect(svg).toContain(">Permissions</text>");
      const label =
        mode === "yolo" ? "YOLO" : `${mode[0]!.toUpperCase()}${mode.slice(1)}`;
      expect(svg).toContain(`>${label}</text>`);
      expect(svg).not.toContain("WORDMARK");
    }
  });

  it("renders explicit reasons for unverified live state", () => {
    expect(approvalKeySvg("not-exposed")).toContain(">No Data</text>");
    expect(approvalKeySvg("codex-background")).toContain(">Background</text>");
    expect(approvalKeySvg("accessibility")).toContain(">Access</text>");
    expect(approvalKeySvg("not-exposed")).toContain(">Permissions</text>");
  });
});

describe("provider permission keys", () => {
  it("aligns provider, shield and mode without conflating provider and risk", () => {
    const keys = [
      permissionKeySvg("claude", "Bypass permissions"),
      approvalKeySvg("yolo"),
      permissionKeySvg("antigravity", "Turbo"),
    ];
    const glyphs = keys.map((svg) => svg.match(/<g transform=.*?<\/g>/s)?.[0]);
    expect(glyphs[0]).toContain('stroke="#FFD166"');
    expect(new Set(glyphs).size).toBe(1);
    for (const [i, svg] of keys.entries()) {
      expect(svg).toContain(`>${["CLAUDE", "CODEX", "AGY"][i]}</text>`);
      expect(svg).toContain(`>${["Bypass", "YOLO", "Turbo"][i]}</text>`);
      expect(svg).toContain(">Permissions</text>");
      expect(svg).not.toContain('height="6" fill="#FFD166"');
    }
  });

  it("keeps both lines of long modes and the cached state visible", () => {
    const svg = permissionKeySvg("claude", "Accept edits", "CACHED");
    expect(svg).toContain(">Accept</text>");
    expect(svg).toContain(">edits</text>");
    expect(svg).toContain(">CACHED</text>");
    expect(permissionKeySvg("antigravity", "Request Review")).toMatch(
      />Request<.*>Review</s,
    );
    expect(permissionKeySvg("auto", "NO APP")).toContain(">AUTO</text>");
  });
});
