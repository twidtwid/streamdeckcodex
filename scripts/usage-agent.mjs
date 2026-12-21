// Print the same job as the packaged installer, without loading it.
import { resolve } from "node:path";
import { usageJob } from "./lib/usage-job.mjs";

const helper = resolve(
  import.meta.dirname,
  "../com.todd.streamdeckcodex.sdPlugin/bin/codex-usage-snapshot.mjs",
);
console.log(JSON.stringify(usageJob(helper)));
