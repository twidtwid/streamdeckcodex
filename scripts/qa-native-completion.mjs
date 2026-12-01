#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
const call = spawnSync(process.env.QA_NATIVE_REAL, args, { encoding: "utf8" });
let operation = args[0];
if (operation === "claude")
  operation = JSON.parse(Buffer.from(args[1], "base64").toString()).operation;
let result;
try {
  result = JSON.parse(call.stdout);
} catch {
  result = { ok: false, message: call.stderr };
}
appendFileSync(
  process.env.QA_NATIVE_LOG,
  JSON.stringify({ operation, result }) + "\n",
);
process.stdout.write(call.stdout ?? "");
process.stderr.write(call.stderr ?? "");
process.exit(call.status ?? 1);
