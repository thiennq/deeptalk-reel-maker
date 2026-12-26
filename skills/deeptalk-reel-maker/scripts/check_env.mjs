#!/usr/bin/env node
/** Preflight environment checker for deeptalk-reel-maker skill (Node.js only, no Python required). */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const OVERLAY_KIT_DEFAULT = path.resolve(__dirname, "..", "assets", "overlay-kit");
export const ART_GEN_DEFAULT = path.join(os.homedir(), ".agents", "skills", "deeptalk-art-gen", "SKILL.md");

function whichBinary(binary) {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [binary], {
    encoding: "utf8",
  });
  if (res.status === 0 && res.stdout) {
    return res.stdout.trim().split(/\r?\n/)[0] || null;
  }
  return null;
}

function cmdVersion(cmd, timeoutMs = 8000) {
  try {
    const res = spawnSync(cmd[0], cmd.slice(1), {
      encoding: "utf8",
      timeout: timeoutMs,
    });
    const combined = `${res.stdout || ""}\n${res.stderr || ""}`.trim();
    const firstLine = combined.split(/\r?\n/).find((l) => l.trim().length > 0);
    return res.status === 0 && firstLine ? firstLine.slice(0, 120) : null;
  } catch {
    return null;
  }
}

function checkBinary(name, binary, required, installHint, versionArgs = null) {
  const binPath = whichBinary(binary);
  const version = binPath && versionArgs ? cmdVersion([binPath, ...versionArgs]) : null;
  return {
    name,
    kind: "binary",
    required,
    ok: Boolean(binPath),
    path: binPath,
    version,
    installHint,
  };
}

function checkPath(name, targetPath, required, installHint) {
  const exists = fs.existsSync(targetPath);
  return {
    name,
    kind: "path",
    required,
    ok: exists,
    path: exists ? targetPath : null,
    version: null,
    installHint,
  };
}

export function runChecks(overlayKitDir, { checkHyperframesCli = true } = {}) {
  const checks = [
    checkBinary("node", "node", true, "Install Node.js LTS (e.g. `brew install node` or nvm)", ["-v"]),
    checkBinary("npx", "npx", true, "Installed together with Node.js", ["-v"]),
    checkBinary("ffmpeg", "ffmpeg", true, "Install FFmpeg (`brew install ffmpeg`)", ["-version"]),
    checkBinary("ffprobe", "ffprobe", true, "Installed together with FFmpeg (`brew install ffmpeg`)", ["-version"]),
    checkBinary("vnsay", "vnsay", false, "Install vnsay CLI (or use `vieneu` for voiceover)", ["--version"]),
    checkBinary(
      "vieneu",
      "vieneu",
      false,
      "Install VieNeu-TTS-Rust from https://github.com/vuisme/VieNeu-TTS-Rust/releases",
      ["--version"]
    ),
    checkBinary(
      "seek2mp4",
      "seek2mp4",
      false,
      "Install fast HTML-to-MP4 renderer (`npm i -g seek2mp4 && seek2mp4 setup`)",
      ["--version"]
    ),
    checkPath("deeptalk-art-gen", ART_GEN_DEFAULT, true, "Install `~/.agents/skills/deeptalk-art-gen/SKILL.md`"),
    checkPath(
      "overlay-kit",
      path.join(overlayKitDir, "scripts", "render_video.mjs"),
      true,
      `Build overlay-kit at \`${overlayKitDir}\``
    ),
  ];

  const hasVoiceEngine = checks.some((c) => (c.name === "vnsay" || c.name === "vieneu") && c.ok);

  if (checkHyperframesCli) {
    const hfPath = whichBinary("hyperframes");
    let hfVer = null;
    if (hfPath) {
      hfVer = cmdVersion([hfPath, "--version"]);
    } else if (whichBinary("npx")) {
      hfVer = cmdVersion(["npx", "--yes", "hyperframes", "--version"], 25000);
    }
    checks.push({
      name: "hyperframes",
      kind: "cli",
      required: true,
      ok: Boolean(hfVer || hfPath),
      path: hfPath || (hfVer ? "npx hyperframes" : null),
      version: hfVer,
      installHint: "Ensure internet access for `npx --yes hyperframes` or install globally (`npm i -g hyperframes`)",
    });
  }

  const missingRequired = checks.filter((c) => c.required && !c.ok);
  const missingOptional = checks.filter((c) => !c.required && !c.ok);

  return {
    ok: missingRequired.length === 0,
    hasVoiceEngine,
    checks,
    missingRequired: missingRequired.map((c) => c.name),
    missingOptional: missingOptional.map((c) => c.name),
  };
}

function main() {
  const { values } = parseArgs({
    options: {
      "overlay-kit": { type: "string", default: OVERLAY_KIT_DEFAULT },
      "skip-hyperframes": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });

  if (values.help) {
    console.log("Usage: node check_env.mjs [--overlay-kit <dir>] [--skip-hyperframes] [--json]");
    process.exit(0);
  }

  const kitDir = values["overlay-kit"].replace(/^~(?=$|\/|\\)/, os.homedir());
  const report = runChecks(path.resolve(kitDir), {
    checkHyperframesCli: !values["skip-hyperframes"],
  });

  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log("deeptalk-reel-maker environment check");
    console.log("-".repeat(52));
    for (const c of report.checks) {
      const req = c.required ? "REQ" : "OPT";
      const status = c.ok ? "OK  " : "MISS";
      const detail = c.version || c.path || c.installHint;
      console.log(`[${status}] (${req}) ${c.name.padEnd(20)} ${detail}`);
    }
    console.log("-".repeat(52));
    if (!report.hasVoiceEngine) {
      console.log("WARN: No local TTS CLI found (`vnsay` or `vieneu`). Voiceover audition will be skipped unless installed.");
    }
    if (report.ok) {
      console.log("READY: All required dependencies are installed.");
    } else {
      console.log(`MISSING REQUIRED: ${report.missingRequired.join(", ")}`);
    }
  }
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
