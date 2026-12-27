//! inkbone: draw, rig and animate 2D figures from one text file.

mod builtins;
mod eval;
mod job;
mod mcp;
mod parse;
mod pixel;
mod render;
mod rig;
mod scene;
#[cfg(test)]
mod tests;

use job::{Job, Options};
use std::alloc::{GlobalAlloc, Layout, System};
use std::io::{Read, Write};
use std::process::ExitCode;
use std::sync::atomic::{AtomicUsize, Ordering};

pub const SPEC: &str = include_str!("../SPEC.md");

const HELP: &str = "\
inkbone - draw, rig and animate 2D figures from one text file

USAGE
  inkbone eval FILE.ink [--out FILE]...   run a script and write pictures
  inkbone check FILE.ink                  run a script and only report problems
  inkbone spec                            print the language
  inkbone mcp [--root FOLDER]             serve AI agents over stdin and stdout
  inkbone --version

  FILE.ink can be - to read from stdin.

OUTPUT, chosen by the name of the file
  hero.png                one picture (see --time)
  hero.sheet.png          eight moments with their times, to judge a movement
  hero.spritesheet.png    all frames of all clips for a game, plus hero.spritesheet.json
  hero.gif  hero.apng     the animation
  frames/                 a folder with one PNG per frame

OPTIONS
  --time SECONDS   moment for a single picture (default 0)
  --clip NAME      which clip (default: the first one)
  --scale N        size factor, 2 doubles the pixels
  --moments N      pictures on a .sheet.png (default 8, up to 60)
  --trace BONE     list where the tip of this bone is in every frame, can be repeated
  --bones          draw the skeleton on top
  --pixel SIZE     pixel art, one grid cell covers SIZE pixels of the page
  --colors N       number of colours for pixel art (default 24)
  --guide KIND     lines of the `golden` section or of `thirds` on top
  --jobs N         threads (default: half of the processor)
  --quick          skip the checks that render the scene
  --json           report as JSON

EXIT CODES  0 fine, 1 mistake in the script, 2 wrong use, 3 file error
";

/// Counts the memory in use. A runaway script ends with a clear message instead of slowing down the whole computer.
struct Capped;

static IN_USE: AtomicUsize = AtomicUsize::new(0);
const MEMORY_LIMIT: usize = 3 << 30;

fn reserve(size: usize) {
    if IN_USE.fetch_add(size, Ordering::Relaxed) + size > MEMORY_LIMIT {
        // Nothing may be allocated here.
        let _ = std::io::stderr().write_all(b"error: the script needs more than 3 GB of memory\n");
        std::process::abort();
    }
}

// SAFETY: every call goes to the system allocator unchanged.
unsafe impl GlobalAlloc for Capped {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        reserve(l.size());
        unsafe { System.alloc(l) }
    }
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        reserve(l.size());
        unsafe { System.alloc_zeroed(l) }
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, size: usize) -> *mut u8 {
        reserve(size);
        IN_USE.fetch_sub(l.size(), Ordering::Relaxed);
        unsafe { System.realloc(p, l, size) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        IN_USE.fetch_sub(l.size(), Ordering::Relaxed);
        unsafe { System.dealloc(p, l) }
    }
}

#[global_allocator]
static MEMORY: Capped = Capped;

fn main() -> ExitCode {
    // Scripts may be nested, so there is far more room than the usual few megabytes.
    let work = std::thread::Builder::new().stack_size(256 << 20).spawn(start).expect("no thread left");
    work.join().unwrap_or(ExitCode::from(101))
}

fn start() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let rest = args.get(1..).unwrap_or_default();
    match args.first().map(String::as_str) {
        Some("eval") => run(rest, true),
        Some("check") => run(rest, false),
        Some("spec") => {
            print!("{SPEC}");
            ExitCode::SUCCESS
        }
        // Started by the MCP server for every script.
        Some("worker") if rest.len() == 1 => mcp::worker(rest[0].as_ref()),
        Some("mcp") => match rest {
            [] => mcp::serve(".".into()),
            [flag, root] if flag == "--root" => mcp::serve(root.into()),
            _ => usage("mcp only takes --root FOLDER"),
        },
        Some("--version" | "-V" | "version") => {
            println!("inkbone {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        None | Some("--help" | "-h" | "help") => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Some(c) => usage(&format!("unknown command `{c}`")),
    }
}

fn usage(msg: &str) -> ExitCode {
    eprintln!("error: {msg}. See inkbone --help");
    ExitCode::from(2)
}

fn run(args: &[String], write: bool) -> ExitCode {
    let mut opt = Options::default();
    let (mut file, mut as_json) = (None, false);
    let mut it = args.iter();
    while let Some(a) = it.next() {
        let mut value = || it.next().cloned().ok_or(format!("{a} needs a value"));
        let number = |v: String| v.parse::<f64>().map_err(|_| format!("{a}: `{v}` is not a number"));
        let r = match a.as_str() {
            "--out" | "-o" => value().map(|v| opt.out.push(v)),
            "--time" => value().and_then(number).map(|v| opt.time = v),
            "--scale" => value().and_then(number).map(|v| opt.scale = Some(v)),
            "--jobs" => value().and_then(number).map(|v| opt.jobs = v as usize),
            "--moments" => value().and_then(number).map(|v| opt.moments = Some(v as usize)),
            "--pixel" => value().and_then(number).map(|v| opt.pixel = Some(v)),
            "--colors" => value().and_then(number).map(|v| opt.colors = Some(v as usize)),
            "--guide" => value().map(|v| opt.guide = Some(v)),
            "--trace" => value().map(|v| opt.trace.push(v)),
            "--clip" => value().map(|v| opt.clip = Some(v)),
            "--bones" => {
                opt.bones = true;
                Ok(())
            }
            "--quick" => {
                opt.quick = true;
                Ok(())
            }
            "--json" => {
                as_json = true;
                Ok(())
            }
            f if f.starts_with("--") => Err(format!("unknown option `{f}`")),
            f if file.is_none() => {
                file = Some(f.to_string());
                Ok(())
            }
            f => Err(format!("unexpected `{f}`")),
        };
        if let Err(e) = r {
            return usage(&e);
        }
    }
    let Some(file) = file else {
        return usage("the script file is missing");
    };
    if !write && !opt.out.is_empty() {
        return usage("check writes no files, use eval");
    }
    let mut src = String::new();
    let read = if file == "-" {
        std::io::stdin().read_to_string(&mut src).map(|_| ())
    } else {
        std::fs::read_to_string(&file).map(|s| src = s)
    };
    let fail = |code: u8, e: String| {
        if as_json {
            println!("{}", serde_json::json!({ "ok": false, "error": e }));
        } else {
            eprintln!("error: {e}");
        }
        ExitCode::from(code)
    };
    if let Err(e) = read {
        return fail(3, format!("{file}: {e}"));
    }
    let job = match Job::new(&src, opt) {
        Ok(j) => j,
        Err(e) => return fail(1, e),
    };
    let done = match job.export() {
        Ok(d) => d,
        Err(e) => return fail(3, e),
    };
    let mut report = job.report();
    if as_json {
        report["ok"] = true.into();
        report["files"] = done.into();
        println!("{}", serde_json::to_string_pretty(&report).unwrap());
    } else {
        print!("{}", mcp::text(&report, &done));
    }
    ExitCode::SUCCESS
}
