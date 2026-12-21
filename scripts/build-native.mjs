import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nativeHelperPath } from "./lib/native-helper-path.mjs";

import { signNativeHelper } from "./lib/sign-native.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = nativeHelperPath(root);
mkdirSync(dirname(output), { recursive: true });
const xcodeDeveloper = "/Applications/Xcode.app/Contents/Developer";
const moduleCache = resolve(tmpdir(), "streamdeckcodex-clang-module-cache");
mkdirSync(moduleCache, { recursive: true });
const nativeDirectory = resolve(root, "native");
const nativeSources = readdirSync(nativeDirectory)
  .filter((file) => file.endsWith(".swift"))
  .sort((left, right) => {
    if (left === "main.swift") return 1;
    if (right === "main.swift") return -1;
    return left.localeCompare(right);
  })
  .map((file) => resolve(nativeDirectory, file));
if (!nativeSources.some((file) => file.endsWith("/main.swift"))) {
  throw new Error("Native helper sources have no main.swift entry point");
}

// The host SDK can default to a newer OS than the installer advertises.
const manifest = JSON.parse(
  readFileSync(resolve(dirname(output), "../manifest.json"), "utf8"),
);
const minimum = manifest.OS.find(
  (entry) => entry.Platform === "mac",
)?.MinimumVersion;
if (!minimum) throw new Error("Missing macOS deployment target");

const buildDir = mkdtempSync(resolve(tmpdir(), "streamdeckcodex-swift-"));
const options = {
  stdio: "inherit",
  env: {
    ...process.env,
    ...(process.env["DEVELOPER_DIR"]
      ? {}
      : existsSync(xcodeDeveloper)
        ? { DEVELOPER_DIR: xcodeDeveloper }
        : {}),
    CLANG_MODULE_CACHE_PATH:
      process.env["CLANG_MODULE_CACHE_PATH"] ?? moduleCache,
  },
};
try {
  const slices = ["arm64", "x86_64"].map((arch) => {
    const slice = resolve(buildDir, arch, "codex-ui-control");
    mkdirSync(dirname(slice));
    execFileSync(
      "/usr/bin/xcrun",
      [
        "swiftc",
        "-O",
        "-target",
        `${arch}-apple-macos${minimum}`,
        ...nativeSources,
        "-framework",
        "AppKit",
        "-framework",
        "ApplicationServices",
        "-o",
        slice,
      ],
      options,
    );
    return slice;
  });
  execFileSync(
    "/usr/bin/xcrun",
    ["lipo", "-create", ...slices, "-output", output],
    options,
  );
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}

signNativeHelper(output, process.env.STREAMDECKCODEX_CODESIGN_IDENTITY);
