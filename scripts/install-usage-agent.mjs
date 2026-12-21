import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { label, usageJob } from "./lib/usage-job.mjs";
import { readUsageFile, USAGE_FILE } from "../src/lib/usage-file.ts";

const agentDir = join(homedir(), "Library/LaunchAgents");
const plist = join(agentDir, label + ".plist");
const helper = join(import.meta.dirname, "codex-usage-snapshot.mjs");
const domain = "gui/" + process.getuid();
const service = domain + "/" + label;

function launch(...args) {
  const result = spawnSync("launchctl", args, {
    stdio: "ignore",
    timeout: 10000,
  });
  if (result.status === null) throw new Error("Could not run launchctl.");
  return result.status;
}

function loaded() {
  const code = launch("print", service);
  if (code === 0) return true;
  if (code === 113) return false;
  throw new Error(
    "Cannot inspect the LaunchAgent. Run this in your logged-in Mac account.",
  );
}

function existingJob() {
  const stat = lstatSync(plist, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.uid !== process.getuid() || stat.size > 16384)
    throw new Error("Unexpected LaunchAgent file. No changes made.");
  const job = JSON.parse(
    execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], {
      input: readFileSync(plist),
      stdio: ["pipe", "pipe", "pipe"],
    }),
  );
  if (
    job.Label !== label ||
    !Array.isArray(job.ProgramArguments) ||
    job.ProgramArguments.length !== 2 ||
    job.ProgramArguments[1] !== helper
  )
    throw new Error(
      "Another installation owns this LaunchAgent. Uninstall it from the original plugin first.",
    );
  return job;
}

function createJob() {
  if (!existsSync(helper))
    throw new Error("Missing snapshot helper. Reinstall DeckMeter.");
  mkdirSync(agentDir, { recursive: true });
  const xml = execFileSync(
    "/usr/bin/plutil",
    ["-convert", "xml1", "-o", "-", "-"],
    { input: JSON.stringify(usageJob(helper)) },
  );
  const temp = plist + "." + randomUUID();
  writeFileSync(temp, xml, { flag: "wx", mode: 0o600 });
  try {
    linkSync(temp, plist);
  } finally {
    unlinkSync(temp);
  }
}

function main([option, ...extra]) {
  if (
    extra.length ||
    !["--install", "--status", "--uninstall"].includes(option)
  )
    throw new Error("Choose --install, --status or --uninstall.");
  const job = existingJob();
  const active = loaded();
  if (option === "--status") {
    const state = active
      ? "loaded"
      : job
        ? "installed, unloaded"
        : "not installed";
    const freshness = readUsageFile(USAGE_FILE, Date.now())
      ? "fresh"
      : "stale or missing";
    console.log(
      "Codex usage agent: " + state + ". Snapshot: " + freshness + ".",
    );
    return;
  }
  if (active && !job)
    throw new Error(
      "A different job is loaded under this label. No changes made.",
    );
  if (option === "--uninstall") {
    if (active && launch("bootout", service) !== 0)
      throw new Error("Could not unload the agent. Kept its files.");
    if (job) {
      unlinkSync(plist);
      if (existsSync(USAGE_FILE)) unlinkSync(USAGE_FILE);
    }
    console.log("Codex usage agent uninstalled.");
    return;
  }
  if (job && !existsSync(job.ProgramArguments[0]))
    throw new Error(
      "The Node runtime changed. Run --uninstall, then --install.",
    );
  if (!active) {
    if (!job) createJob();
    try {
      if (launch("bootstrap", domain, plist) !== 0)
        throw new Error("Could not load the agent.");
    } catch (error) {
      if (!job) unlinkSync(plist);
      throw error;
    }
  }
  console.log("Codex usage agent loaded. Check --status in a minute.");
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(
    error.code || error instanceof SyntaxError
      ? "Could not manage the usage agent. Check the installed files."
      : error.message,
  );
  process.exitCode = 1;
}
