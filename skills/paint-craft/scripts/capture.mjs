#!/usr/bin/env node
/**
 * scripts/capture.mjs — Backward-Compatible CLI & ESM Shim for v2.2 callers.
 *
 * Re-exports legacy symbols from engines/p5-nocturne/render.mjs and scripts/qa.mjs,
 * and forwards direct CLI invocations to scripts/render.mjs.
 */

import fs from "node:fs";
import { fileURLToPath } from "node:url";

export { SKILL_ROOT, runRenderCli } from "./render.mjs";
export { ASSETS_DIR, VENDOR_DIR, findChromeBinary } from "../engines/p5-nocturne/render.mjs";
export { QA_PROFILES, computeQaMetricsFromRgb, analyzeImageQa, buildContactSheet } from "./qa.mjs";

import { runRenderCli } from "./render.mjs";

function isMainModule() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  runRenderCli(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exit(code);
    })
    .catch((err) => {
      console.error(`ERROR: ${err.message}`);
      process.exit(1);
    });
}
