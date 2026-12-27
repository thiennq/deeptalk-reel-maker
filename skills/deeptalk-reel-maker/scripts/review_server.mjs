#!/usr/bin/env node
/** Lightweight zero-dependency HTTP server for Gate 1 & Gate 2 review pages.
 *
 * Routes:
 *   GET  /                               -> Project index
 *   GET  /fonts/<name>.ttf               -> Fonts bundled with overlay-kit
 *   GET  /projects/:slug/gate1           -> Gate 1 HTML (fetches gate1.json)
 *   GET  /projects/:slug/gate2           -> Gate 2 HTML (fetches gate2.json)
 *   POST /projects/:slug/gate1-feedback  -> Saves gate1_feedback.json
 *   POST /projects/:slug/gate2-feedback  -> Saves gate2_feedback.json
 *   GET  /projects/:slug/<path>          -> Static files inside projects/<slug>/
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATES_DIR = path.resolve(__dirname, "..", "templates");
export const GATE1_TPL = path.join(TEMPLATES_DIR, "gate1_script.tpl.html");
export const GATE2_TPL = path.join(TEMPLATES_DIR, "gate2_slides.tpl.html");
export const FONTS_DIR = path.resolve(__dirname, "..", "assets", "overlay-kit", "assets", "fonts");
export const DEFAULT_PROJECTS_DIR = path.resolve(process.cwd(), "projects");

const SLUG_RE = /^[a-zA-Z0-9._-]+$/;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".ttf": "font/ttf",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendFile(res, filePath, contentType) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": contentType || MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  fs.createReadStream(filePath).pipe(res);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function renderIndexPage(projectsDir) {
  let slugs = [];
  if (fs.existsSync(projectsDir)) {
    slugs = fs
      .readdirSync(projectsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && SLUG_RE.test(d.name))
      .map((d) => d.name)
      .sort();
  }
  const rows = slugs
    .map((slug) => {
      const pDir = path.join(projectsDir, slug);
      const hasG1 = fs.existsSync(path.join(pDir, "gate1.json"));
      const hasG2 = fs.existsSync(path.join(pDir, "gate2.json"));
      const g1 = hasG1 ? `<a href="/projects/${encodeURIComponent(slug)}/gate1">Gate 1</a>` : `<span style="opacity:.4">Gate 1</span>`;
      const g2 = hasG2 ? `<a href="/projects/${encodeURIComponent(slug)}/gate2">Gate 2</a>` : `<span style="opacity:.4">Gate 2</span>`;
      return `<li><b>${slug}</b> — ${g1} · ${g2}</li>`;
    })
    .join("\n");

  return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8" /><title>Deeptalk Reel Maker — Projects</title>
<style>body{font-family:-apple-system,sans-serif;background:#0f1116;color:#eef0f6;padding:32px;max-width:720px;margin:0 auto;}
a{color:#e4c772;text-decoration:none;font-weight:600;}a:hover{text-decoration:underline;}li{margin:10px 0;}</style></head>
<body><h1>Deeptalk Reel Maker — Review Server</h1><ul>${rows || "<li>Chưa có project nào trong thư mục projects/.</li>"}</ul></body></html>`;
}

export function createReviewServer({ projectsDir = DEFAULT_PROJECTS_DIR } = {}) {
  const absProjectsDir = path.resolve(projectsDir);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    if (req.method === "GET" && (pathname === "/" || pathname === "/projects" || pathname === "/projects/")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(renderIndexPage(absProjectsDir));
      return;
    }

    const font = pathname.match(/^\/fonts\/([a-z-]+\.ttf)$/);
    if (req.method === "GET" && font) {
      sendFile(res, path.join(FONTS_DIR, font[1]));
      return;
    }

    const match = pathname.match(/^\/projects\/([^/]+)\/(.+?)\/?$/);
    if (!match) {
      sendJson(res, 404, { error: "Not found" });
      return;
    }

    const [, slug, rest] = match;
    if (!SLUG_RE.test(slug) || slug === "." || slug === "..") {
      sendJson(res, 400, { error: "Invalid project slug" });
      return;
    }

    const projectRoot = path.resolve(absProjectsDir, slug);
    if (!projectRoot.startsWith(absProjectsDir + path.sep)) {
      sendJson(res, 403, { error: "Forbidden" });
      return;
    }

    // Dynamic review UI routes
    if (req.method === "GET" && rest === "gate1") {
      sendFile(res, GATE1_TPL, "text/html; charset=utf-8");
      return;
    }
    if (req.method === "GET" && rest === "gate2") {
      sendFile(res, GATE2_TPL, "text/html; charset=utf-8");
      return;
    }

    // Feedback persistence endpoints
    if (req.method === "POST" && (rest === "gate1-feedback" || rest === "gate2-feedback")) {
      try {
        const body = await readJsonBody(req);
        fs.mkdirSync(projectRoot, { recursive: true });
        const outName = rest === "gate1-feedback" ? "gate1_feedback.json" : "gate2_feedback.json";
        const outPath = path.join(projectRoot, outName);
        fs.writeFileSync(outPath, JSON.stringify(body, null, 2) + "\n", "utf8");
        sendJson(res, 200, { ok: true, path: outPath });
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }

    // Static assets inside projects/:slug/ (gate1.json, gate2.json, scenes/*, voice_samples/*, etc.)
    if (req.method === "GET") {
      const targetPath = path.resolve(projectRoot, rest);
      if (!targetPath.startsWith(projectRoot + path.sep)) {
        sendJson(res, 403, { error: "Forbidden" });
        return;
      }
      sendFile(res, targetPath);
      return;
    }

    sendJson(res, 405, { error: "Method not allowed" });
  });
}

function main() {
  const { values } = parseArgs({
    options: {
      port: { type: "string", default: "4173" },
      host: { type: "string", default: "127.0.0.1" },
      "projects-dir": { type: "string", default: DEFAULT_PROJECTS_DIR },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });

  if (values.help) {
    console.log("Usage: node review_server.mjs [--port 4173] [--host 127.0.0.1] [--projects-dir ./projects]");
    process.exit(0);
  }

  const port = Number.parseInt(values.port, 10);
  const host = values.host;
  const projectsDir = path.resolve(values["projects-dir"]);

  const server = createReviewServer({ projectsDir });
  server.listen(port, host, () => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : port;
    console.log(`Review server listening at http://${host}:${actualPort}`);
    console.log(`Projects dir: ${projectsDir}`);
    console.log(`Gate 1 URL:   http://${host}:${actualPort}/projects/<slug>/gate1`);
    console.log(`Gate 2 URL:   http://${host}:${actualPort}/projects/<slug>/gate2`);
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main();
}
