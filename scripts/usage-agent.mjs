// Emit only the plist payload. Installation and launchctl stay explicit.
import { resolve } from "node:path";

console.log(
  JSON.stringify({
    Label: "com.todd.streamdeckcodex.usage-helper",
    ProgramArguments: [
      process.execPath,
      resolve(
        import.meta.dirname,
        "..",
        "com.todd.streamdeckcodex.sdPlugin",
        "bin",
        "codex-usage-snapshot.mjs",
      ),
    ],
    RunAtLoad: true,
    StartInterval: 60,
    ProcessType: "Background",
  }),
);
