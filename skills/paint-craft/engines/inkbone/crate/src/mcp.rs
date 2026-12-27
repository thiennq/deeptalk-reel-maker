//! MCP server: JSON-RPC 2.0, one message per line on stdin and stdout.

use crate::SPEC;
use crate::job::{Job, Options};
use base64::Engine;
use serde_json::{Value as Json, json};
use std::fmt::Write as _;
use std::io::{BufRead, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::time::{Duration, Instant};

/// The report in a few lines, for people and for agents that count tokens.
pub fn text(report: &Json, files: &[String]) -> String {
    let mut s = String::new();
    let list = |k: &str| report[k].as_array().cloned().unwrap_or_default();
    let _ = writeln!(
        s,
        "ok: {} x {}, {} parts, {} bones",
        report["canvas"][0],
        report["canvas"][1],
        list("parts").len(),
        list("bones").len()
    );
    for c in list("clips") {
        if c["frames"] == 1 {
            continue;
        }
        let _ = write!(s, "clip {}: {} s, {} frames", c["name"], c["seconds"], c["frames"]);
        for k in ["motion", "loop_seam"] {
            if !c[k].is_null() {
                let _ = write!(s, ", {k} {}", c[k]);
            }
        }
        s.push('\n');
    }
    for (bone, tips) in report["tips"].as_object().into_iter().flatten() {
        let tips: Vec<String> = tips.as_array().into_iter().flatten().map(|p| format!("{},{}", p[0], p[1])).collect();
        let _ = writeln!(s, "tip of {bone} per frame (x,y): {}", tips.join(" "));
    }
    for w in list("warnings") {
        let _ = writeln!(s, "warning: {}", w.as_str().unwrap_or_default());
    }
    for f in files {
        let _ = writeln!(s, "wrote {f}");
    }
    s
}

fn tools() -> Json {
    json!([
        {
            "name": "inkbone_spec",
            "description": "The inkbone language: every function, with a worked example. Read it once before writing a script.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "inkbone_eval",
            "description": "Runs an inkbone script (2D drawing, bones, animation). Returns a report with warnings and a preview picture, and writes files if asked. Give either code or file.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "code": { "type": "string", "description": "The script itself" },
                    "file": { "type": "string", "description": "Path of a .ink file inside the root folder" },
                    "out": { "type": "array", "items": { "type": "string" }, "description": "Files to write inside the root folder: x.png, x.sheet.png, x.spritesheet.png, x.gif, x.apng, folder/" },
                    "preview": { "type": "string", "enum": ["still", "sheet", "none"], "description": "still: one moment. sheet: eight moments of the clip. Default: sheet if there is a clip" },
                    "time": { "type": "number", "description": "Moment of a still in seconds" },
                    "clip": { "type": "string" },
                    "scale": { "type": "number", "description": "Size factor of the files" },
                    "moments": { "type": "integer", "description": "Pictures on a sheet, default 8, up to 60" },
                    "trace": { "type": "array", "items": { "type": "string" }, "description": "Bones whose tip positions are listed for every frame, to check for sliding feet" },
                    "pixel": { "type": "number", "description": "Pixel art: page pixels per grid cell, for example 6" },
                    "colors": { "type": "integer", "description": "Number of colours for pixel art, default 24" },
                    "guide": { "type": "string", "enum": ["golden", "thirds"], "description": "Lines on top to check the composition" },
                    "bones": { "type": "boolean", "description": "Draw the skeleton on top" }
                }
            }
        }
    ])
}

/// Only paths below the root folder are allowed.
fn inside(root: &Path, p: &str) -> Result<PathBuf, String> {
    // The same rules on every system.
    let p = &p.replace('\\', "/");
    let path = Path::new(p);
    if p.is_empty() || !path.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir)) {
        return Err(format!("{p}: only paths inside the root folder are allowed"));
    }
    // Names that mean something else on Windows: streams, devices, and endings that Windows drops.
    for part in p.split('/') {
        let stem = part.split('.').next().unwrap_or_default().trim_end().to_uppercase();
        let port = stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT"));
        let device = port || ["CON", "PRN", "AUX", "NUL"].contains(&&*stem);
        if device || part.contains(':') || (part != "." && part.ends_with(['.', ' '])) {
            return Err(format!("{p}: `{part}` is not a usable file name"));
        }
    }
    // No part of the path may be a link that leads out of the root folder, or nowhere.
    let real_root = root.canonicalize().map_err(|e| e.to_string())?;
    let full = root.join(path);
    for a in full.ancestors().take_while(|a| *a != root) {
        if a.symlink_metadata().is_ok() && !a.canonicalize().is_ok_and(|r| r.starts_with(&real_root)) {
            return Err(format!("{p}: leads out of the root folder"));
        }
    }
    Ok(full)
}

/// Wrong types would otherwise be ignored, and the caller would wonder why nothing happened.
fn check_types(a: &Json) -> Result<(), String> {
    let known = tools()[1]["inputSchema"]["properties"].clone();
    for (k, v) in a.as_object().into_iter().flatten() {
        let ok = match known[k]["type"].as_str() {
            Some("string") => v.is_string(),
            Some("number") => v.is_number(),
            Some("integer") => v.is_u64(),
            Some("boolean") => v.is_boolean(),
            Some("array") => v.is_string() || v.as_array().is_some_and(|l| l.iter().all(Json::is_string)),
            _ => {
                let all: Vec<_> = known.as_object().unwrap().keys().cloned().collect();
                return Err(format!("unknown argument `{k}`, there are: {}", all.join(", ")));
            }
        };
        if !ok && !v.is_null() {
            return Err(format!("`{k}` must be of type {}", known[k]["type"].as_str().unwrap_or_default()));
        }
    }
    Ok(())
}

fn strings(v: &Json) -> Vec<String> {
    match v {
        Json::String(s) => vec![s.clone()],
        v => v.as_array().into_iter().flatten().filter_map(|s| s.as_str().map(str::to_string)).collect(),
    }
}

fn eval(root: &Path, a: &Json) -> Result<Vec<Json>, String> {
    check_types(a)?;
    let src = match (a["code"].as_str(), a["file"].as_str()) {
        (Some(c), None) => c.to_string(),
        (None, Some(f)) => std::fs::read_to_string(inside(root, f)?).map_err(|e| format!("{f}: {e}"))?,
        _ => return Err("give either `code` or `file`".into()),
    };
    let mut out = vec![];
    for f in strings(&a["out"]) {
        let mut p = inside(root, f.trim_end_matches(['/', '\\']))?.to_string_lossy().into_owned();
        if f.ends_with(['/', '\\']) {
            p.push(std::path::MAIN_SEPARATOR);
        }
        out.push(p);
    }
    if let Some(p) = a["preview"].as_str()
        && !["still", "sheet", "none"].contains(&p)
    {
        return Err(format!("unknown preview \"{p}\", use still, sheet or none"));
    }
    let opt = Options {
        out,
        time: a["time"].as_f64().unwrap_or(0.0),
        scale: a["scale"].as_f64(),
        clip: a["clip"].as_str().map(str::to_string),
        moments: a["moments"].as_u64().map(|n| n as usize),
        trace: strings(&a["trace"]),
        pixel: a["pixel"].as_f64(),
        colors: a["colors"].as_u64().map(|n| n as usize),
        guide: a["guide"].as_str().map(str::to_string),
        bones: a["bones"].as_bool().unwrap_or(false),
        root: Some(root.to_path_buf()),
        ..Default::default()
    };
    let job = Job::new(&src, opt)?;
    // Names as seen from the root folder, not full paths of this computer.
    let start = root.to_string_lossy().into_owned();
    let short = |f: String| f.strip_prefix(&start).unwrap_or(&f).replace('\\', "/").trim_start_matches('/').to_string();
    let files: Vec<String> = job.export()?.into_iter().map(short).collect();
    let moving = job.scene.clips.iter().any(|c| c.frames() > 1);
    let pic = match a["preview"].as_str() {
        Some("none") => None,
        Some("still") => Some(job.still(700.0 / job.scene.width.max(job.scene.height))),
        Some("sheet") => Some(job.sheet(320.0)?),
        None if moving => Some(job.sheet(320.0)?),
        _ => Some(job.still(700.0 / job.scene.width.max(job.scene.height))),
    };
    let mut content = vec![json!({ "type": "text", "text": text(&job.report(), &files) })];
    if let Some(p) = pic {
        let data = base64::engine::general_purpose::STANDARD.encode(p.encode_png().map_err(|e| e.to_string())?);
        content.push(json!({ "type": "image", "data": data, "mimeType": "image/png" }));
    }
    Ok(content)
}

/// Longest time for one script.
const LIMIT: Duration = Duration::from_secs(120);

/// Every script runs in a process of its own. Whatever goes wrong there, the server stays alive.
fn in_own_process(root: &Path, args: &Json) -> Result<Vec<Json>, String> {
    let broken = |e: std::io::Error| format!("could not start the worker: {e}");
    let mut child = Command::new(std::env::current_exe().map_err(broken)?)
        .arg("worker")
        .arg(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(broken)?;
    let mut input = child.stdin.take().unwrap();
    let mut output = child.stdout.take().unwrap();
    let text = args.to_string();
    // Separate threads, so that neither side waits for the other with a full pipe.
    std::thread::spawn(move || input.write_all(text.as_bytes()));
    let reader = std::thread::spawn(move || {
        let mut s = String::new();
        output.read_to_string(&mut s).map(|_| s)
    });
    let start = Instant::now();
    while !reader.is_finished() {
        if start.elapsed() > LIMIT {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("stopped after {} seconds, the script is too much work", LIMIT.as_secs()));
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    let _ = child.wait();
    let reply = reader.join().ok().and_then(Result::ok).unwrap_or_default();
    match serde_json::from_str::<Json>(&reply) {
        Ok(mut r) if r["ok"].is_array() => Ok(r["ok"].as_array_mut().map(std::mem::take).unwrap_or_default()),
        Ok(r) => Err(r["error"].as_str().unwrap_or("unknown error").to_string()),
        Err(_) => Err("the script needs too much memory or is nested too deeply".into()),
    }
}

/// The other side of `in_own_process`.
pub fn worker(root: &Path) -> ExitCode {
    let mut text = String::new();
    let args = std::io::stdin().read_to_string(&mut text).ok().and_then(|_| serde_json::from_str::<Json>(&text).ok());
    let run = std::panic::AssertUnwindSafe(|| eval(root, &args.unwrap_or_default()));
    let r = std::panic::catch_unwind(run).unwrap_or_else(|_| Err("inkbone hit a bug with this script".into()));
    println!(
        "{}",
        match r {
            Ok(c) => json!({ "ok": c }),
            Err(e) => json!({ "error": e }),
        }
    );
    ExitCode::SUCCESS
}

fn answer(root: &Path, m: &Json) -> Option<Json> {
    if !m.is_object() {
        // Batches were dropped from the protocol.
        return Some(
            json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32600, "message": "expected one request" } }),
        );
    }
    let id = m.get("id")?.clone();
    let ok = |r: Json| Some(json!({ "jsonrpc": "2.0", "id": id, "result": r }));
    let fail =
        |code: i32, msg: String| Some(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": msg } }));
    let p = &m["params"];
    match m["method"].as_str() {
        Some("initialize") => ok(json!({
            "protocolVersion": p["protocolVersion"]
                .as_str()
                .filter(|v| ["2024-11-05", "2025-03-26"].contains(v))
                .unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "inkbone", "version": env!("CARGO_PKG_VERSION") },
            "instructions": "Read inkbone_spec once, then write a script, run it with inkbone_eval, look at the preview and improve it."
        })),
        Some("ping") => ok(json!({})),
        Some("tools/list") => ok(json!({ "tools": tools() })),
        Some("tools/call") => {
            let r = match p["name"].as_str() {
                Some("inkbone_spec") => Ok(vec![json!({ "type": "text", "text": SPEC })]),
                Some("inkbone_eval") => in_own_process(root, &p["arguments"]),
                n => return fail(-32602, format!("unknown tool {}", n.unwrap_or("(none)"))),
            };
            ok(match r {
                Ok(c) => json!({ "content": c }),
                Err(e) => {
                    json!({ "content": [{ "type": "text", "text": format!("error: {e}") }], "isError": true })
                }
            })
        }
        _ => fail(-32601, format!("unknown method {}", m["method"])),
    }
}

pub fn serve(root: PathBuf) -> ExitCode {
    let root = match root.canonicalize() {
        Ok(r) if r.is_dir() => r,
        _ => {
            eprintln!("error: {} is not a folder", root.display());
            return ExitCode::from(2);
        }
    };
    // Shorter paths in messages, and `/` works in them. Windows adds this prefix.
    let root = match root.to_string_lossy().strip_prefix(r"\\?\") {
        Some(p) if !p.starts_with("UNC") => PathBuf::from(p),
        _ => root,
    };
    let mut input = std::io::stdin().lock();
    loop {
        let mut line = vec![];
        if !input.read_until(b'\n', &mut line).is_ok_and(|n| n > 0) {
            break;
        }
        if line.iter().all(u8::is_ascii_whitespace) {
            continue;
        }
        let reply = match serde_json::from_slice::<Json>(&line) {
            Ok(m) => answer(&root, &m),
            Err(_) => {
                Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "not valid JSON" } }))
            }
        };
        if let Some(r) = reply {
            let mut out = std::io::stdout().lock();
            if writeln!(out, "{r}").and_then(|_| out.flush()).is_err() {
                break;
            }
        }
    }
    ExitCode::SUCCESS
}
