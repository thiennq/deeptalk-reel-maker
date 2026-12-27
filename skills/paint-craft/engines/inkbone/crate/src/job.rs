//! One run: script in, pictures and a short report out. Shared by the command line and the MCP server.

use crate::render::{Frame, painted, pixel_size};
use crate::scene::{Clip, PixelLook, Scene};
use crate::{eval, pixel, rig};
use serde_json::{Value as Json, json};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use tiny_skia::{IntRect, Pixmap, PixmapPaint, Transform};

#[derive(Clone, Default)]
pub struct Options {
    pub out: Vec<String>,
    /// Moment of a single picture in seconds.
    pub time: f64,
    pub scale: Option<f64>,
    pub clip: Option<String>,
    pub bones: bool,
    /// Pixel art for any script: size of a pixel and number of colours.
    pub pixel: Option<f64>,
    pub colors: Option<usize>,
    /// `golden` or `thirds`.
    pub guide: Option<String>,
    pub jobs: usize,
    /// Pictures on a contact sheet.
    pub moments: Option<usize>,
    /// Bones whose tips are listed for every frame.
    pub trace: Vec<String>,
    /// Nothing may be written outside of this folder.
    pub root: Option<PathBuf>,
    /// Leave out the checks that render the scene.
    pub quick: bool,
}

type R<T> = Result<T, String>;

pub struct Job {
    pub scene: Scene,
    palette: std::sync::OnceLock<pixel::Palette>,
    opt: Options,
}

/// All frames of these clips at this size must fit into memory.
const MAX_PIXELS: u64 = 400_000_000;

impl Job {
    pub fn new(src: &str, opt: Options) -> R<Job> {
        let mut scene = eval::run(src)?;
        if opt.pixel.is_some_and(|s| !(1.0..=256.0).contains(&s)) || opt.colors.is_some_and(|n| !(2..=256).contains(&n))
        {
            return Err("pixel must be between 1 and 256, colors between 2 and 256".into());
        }
        if let Some(size) = opt.pixel {
            let plain = PixelLook { size, colors: 24, palette: vec![], dither: 0.0, outline: None };
            scene.pixel.get_or_insert(plain).size = size;
        }
        if let (Some(n), Some(p)) = (opt.colors, &mut scene.pixel) {
            p.colors = n;
            p.palette.clear();
        }
        if let Some(p) = &scene.pixel
            && scene.width.max(scene.height) * pixel::FINER as f64 / p.size > 16384.0
        {
            return Err("pixel: the grid is too fine for a page of this size, use a larger size".into());
        }
        if opt.guide.as_ref().is_some_and(|g| g != "golden" && g != "thirds") {
            return Err("guide must be golden or thirds".into());
        }
        if let Some(c) = &opt.clip
            && !scene.clips.iter().any(|x| x.name == *c)
        {
            let all: Vec<_> = scene.clips.iter().map(|c| &*c.name).collect();
            return Err(format!("there is no clip \"{c}\", the script has: {}", all.join(", ")));
        }
        for b in &opt.trace {
            if !scene.bones.iter().any(|x| x.name == *b) {
                return Err(format!("trace: there is no bone \"{b}\""));
            }
        }
        // Before anything is drawn or written.
        for f in &opt.out {
            let low = f.to_lowercase();
            if !low.ends_with(['/', '\\']) && ![".png", ".gif", ".apng"].iter().any(|e| low.ends_with(e)) {
                return Err(format!(
                    "{f}: unknown kind of file, use .png, .sheet.png, .spritesheet.png, .gif, .apng or a folder/"
                ));
            }
        }
        let s = opt.scale.unwrap_or(1.0);
        if !(0.01..=16.0).contains(&s) {
            return Err("scale must be between 0.01 and 16".into());
        }
        let (w, h) = (scene.width * s, scene.height * s);
        if w > 16384.0 || h > 16384.0 {
            return Err(format!("{w} x {h} pixels are too large, 16384 is the limit"));
        }
        Ok(Job { scene, opt, palette: Default::default() })
    }

    fn clip(&self) -> &Clip {
        let c = self.opt.clip.as_ref().and_then(|n| self.scene.clips.iter().find(|c| c.name == *n));
        c.unwrap_or(&self.scene.clips[0])
    }

    fn frame<'a>(&'a self, clip: &'a Clip, m: &'a rig::Motion, i: usize, scale: f64) -> Frame<'a> {
        Frame { scene: &self.scene, pose: &m.frames[i], t: clip.time(i), dur: clip.duration, scale }
    }

    fn frames(&self, clip: &Clip, m: &rig::Motion, which: &[usize], scale: f64) -> Vec<Pixmap> {
        let scale = self.real_scale(scale);
        let palette = self.scene.pixel.as_ref().map(|l| self.palette(l));
        parallel(which.len(), self.opt.jobs, |i| {
            let f = self.frame(clip, m, which[i], scale);
            let mut p = match (&self.scene.pixel, palette) {
                (Some(l), Some(pal)) => {
                    pixel::paint(&self.grid(clip, m, which[i], l), l, pal, (scale * l.size).round() as u32)
                }
                _ => f.render(),
            };
            if let Some(g) = &self.opt.guide {
                f.draw_guide(g == "golden", &mut p);
            }
            if self.opt.bones {
                f.draw_bones(&mut p);
            }
            p
        })
    }

    /// Pixel art only grows in whole steps, otherwise its pixels would differ in size.
    fn real_scale(&self, scale: f64) -> f64 {
        self.scene.pixel.as_ref().map_or(scale, |l| (scale * l.size).round().max(1.0) / l.size)
    }

    fn grid(&self, clip: &Clip, m: &rig::Motion, i: usize, l: &PixelLook) -> pixel::Grid {
        pixel::Grid::gather(&self.frame(clip, m, i, pixel::FINER as f64 / l.size).render())
    }

    /// One palette for all frames of all clips.
    fn palette(&self, l: &PixelLook) -> &pixel::Palette {
        self.palette.get_or_init(|| {
            if !l.palette.is_empty() {
                return pixel::Palette::fixed(&l.palette);
            }
            let mut grids = vec![];
            for c in self.scene.clips.iter().take(12) {
                let m = rig::solve(&self.scene, c);
                let which = pixel::moments(c.frames());
                grids.extend(parallel(which.len(), self.opt.jobs, |i| self.grid(c, &m, which[i], l)));
            }
            pixel::Palette::choose(&grids, l.colors)
        })
    }

    fn guard(&self, frames: usize, scale: f64) -> R<()> {
        let (w, h) = pixel_size(&self.scene, self.real_scale(scale));
        let need = w as u64 * h as u64 * frames as u64;
        if need > MAX_PIXELS {
            let fit = scale * (MAX_PIXELS as f64 / need as f64).sqrt();
            return Err(format!("{frames} frames of {w} x {h} are too much at once, use --scale {fit:.2} or less"));
        }
        Ok(())
    }

    /// A single picture at the chosen time.
    pub fn still(&self, scale: f64) -> Pixmap {
        let clip = self.clip();
        let m = rig::solve(&self.scene, clip);
        let last = m.frames.len() - 1;
        let i = ((self.opt.time * clip.fps).round().max(0.0) as usize).min(last);
        self.frames(clip, &m, &[i], scale).remove(0)
    }

    /// Several moments of the clip next to each other, each with its time.
    pub fn sheet(&self, cell: f64) -> R<Pixmap> {
        let clip = self.clip();
        let m = rig::solve(&self.scene, clip);
        let n = clip.frames().min(self.opt.moments.unwrap_or(8).clamp(1, 60));
        let last = if clip.looped { clip.frames() } else { clip.frames() - 1 };
        let which: Vec<usize> = (0..n).map(|i| i * last / if clip.looped { n } else { (n - 1).max(1) }).collect();
        let scale = cell / self.scene.width.max(self.scene.height);
        self.guard(n, scale)?;
        let pics = self.frames(clip, &m, &which, scale);
        let (w, h) = (pics[0].width(), pics[0].height());
        let cols = n.min(if n > 16 { 8 } else { 4 }) as u32;
        let rows = (n as u32).div_ceil(cols);
        let gap = 6;
        let mut out = Pixmap::new(cols * (w + gap) + gap, rows * (h + gap) + gap).ok_or("the sheet is too large")?;
        out.fill(tiny_skia::Color::from_rgba8(70, 70, 76, 255));
        for (i, p) in pics.iter().enumerate() {
            let (x, y) = (gap + i as u32 % cols * (w + gap), gap + i as u32 / cols * (h + gap));
            stamp(&mut out, p, x, y);
            label(&mut out, &format!("{:.2}s", clip.time(which[i])), x + 5, y + 5);
        }
        Ok(out)
    }

    fn all(&self, clip: &Clip) -> R<Vec<Pixmap>> {
        let scale = self.opt.scale.unwrap_or(1.0);
        self.guard(clip.frames(), scale)?;
        let m = rig::solve(&self.scene, clip);
        Ok(self.frames(clip, &m, &(0..clip.frames()).collect::<Vec<_>>(), scale))
    }

    /// The last check before writing: links must not lead out of the root folder.
    fn allowed(&self, p: &Path) -> R<()> {
        let Some(root) = &self.opt.root else { return Ok(()) };
        let link = p.symlink_metadata().is_ok_and(|m| m.is_symlink());
        let dir = p.parent().and_then(|d| d.canonicalize().ok());
        let root = root.canonicalize().map_err(|e| e.to_string())?;
        if link || !dir.is_some_and(|d| d.starts_with(root)) {
            return Err(format!("{}: leads out of the root folder", p.display()));
        }
        Ok(())
    }

    /// Writes every requested file.
    pub fn export(&self) -> R<Vec<String>> {
        let mut done = vec![];
        for path in &self.opt.out {
            let p = Path::new(path);
            let to_dir = path.ends_with(['/', '\\']);
            let dir = if to_dir { Some(p) } else { p.parent() };
            if let Some(d) = dir.filter(|d| !d.as_os_str().is_empty()) {
                std::fs::create_dir_all(d).map_err(|e| format!("{}: {e}", d.display()))?;
            }
            let write = |p: &str, data: Vec<u8>| {
                self.allowed(Path::new(p))?;
                std::fs::write(p, data).map_err(|e| format!("{p}: {e}"))
            };
            let png = |p: &Pixmap| p.encode_png().map_err(|e| e.to_string());
            let low = path.to_lowercase();
            if to_dir {
                // Frame by frame, so that long clips do not have to fit into memory.
                let clip = self.clip();
                let m = rig::solve(&self.scene, clip);
                let scale = self.opt.scale.unwrap_or(1.0);
                parallel(clip.frames(), self.opt.jobs, |i| {
                    let f = &self.frames(clip, &m, &[i], scale)[0];
                    write(&p.join(format!("frame_{i:04}.png")).to_string_lossy(), png(f)?)
                })
                .into_iter()
                .collect::<R<()>>()?;
            } else if low.ends_with(".spritesheet.png") {
                let (sheet, atlas) = self.sprites(&p.file_name().unwrap_or_default().to_string_lossy())?;
                write(path, png(&sheet)?)?;
                let side = format!("{}.json", &path[..path.len() - 4]);
                write(&side, serde_json::to_vec_pretty(&atlas).unwrap())?;
                done.push(path.clone());
                done.push(side);
                continue;
            } else if low.ends_with(".sheet.png") {
                write(path, png(&self.sheet(480.0 * self.opt.scale.unwrap_or(1.0))?)?)?;
            } else if low.ends_with(".gif") {
                write(path, gif(self.clip(), self.all(self.clip())?, self.opt.jobs)?)?;
            } else if low.ends_with(".apng") {
                write(path, apng(self.clip(), self.all(self.clip())?)?)?;
            } else {
                write(path, png(&self.still(self.opt.scale.unwrap_or(1.0)))?)?;
            }
            done.push(path.clone());
        }
        Ok(done)
    }

    /// All clips in one picture. Every cell has the same size, cut to what is painted in any frame.
    fn sprites(&self, image: &str) -> R<(Pixmap, Json)> {
        let scale = self.real_scale(self.opt.scale.unwrap_or(1.0));
        let clips: Vec<&Clip> = match &self.opt.clip {
            Some(_) => vec![self.clip()],
            None => self.scene.clips.iter().collect(),
        };
        self.guard(clips.iter().map(|c| c.frames()).sum(), scale)?;
        let mut pics = vec![];
        let mut list = vec![];
        for c in clips {
            let first = pics.len();
            pics.extend(self.all(c)?);
            list.push(json!({ "name": c.name, "first": first, "count": c.frames(), "fps": c.fps, "loop": c.looped }));
        }
        let area = pics.iter().filter_map(painted).reduce(|a, b| {
            let (x, y) = (a.x().min(b.x()), a.y().min(b.y()));
            let (r, d) = (a.right().max(b.right()), a.bottom().max(b.bottom()));
            IntRect::from_xywh(x, y, (r - x) as u32, (d - y) as u32).unwrap()
        });
        let area = area.unwrap_or(IntRect::from_xywh(0, 0, 1, 1).unwrap());
        let (w, h) = (area.width() + 2, area.height() + 2);
        // Close to a square.
        let n = pics.len() as u32;
        let cols = (((n * h) as f64 / w as f64).sqrt().ceil() as u32).clamp(1, n);
        let rows = n.div_ceil(cols);
        if cols * w > 16384 || rows * h > 16384 {
            return Err(format!("the sprite sheet would be {} x {} pixels, use a smaller --scale", cols * w, rows * h));
        }
        let mut out = Pixmap::new(cols * w, rows * h).ok_or("the sprite sheet is too large")?;
        for (i, p) in pics.iter().enumerate() {
            let cut = p.clone_rect(area).ok_or("empty frame")?;
            stamp(&mut out, &cut, i as u32 % cols * w + 1, i as u32 / cols * h + 1);
        }
        let atlas = json!({
            "image": image, "width": out.width(), "height": out.height(),
            "cell": { "width": w, "height": h }, "columns": cols, "rows": rows, "frames": n,
            // Where the canvas origin lies inside a cell, to place the sprite in a game.
            "origin": { "x": 1 - area.x(), "y": 1 - area.y() }, "scale": scale, "clips": list,
        });
        Ok((out, atlas))
    }

    /// Numbers and warnings, measured on a small version of the scene.
    pub fn report(&self) -> Json {
        let mut warn = self.scene.warnings.clone();
        let small = (200.0 / self.scene.width.max(self.scene.height)).min(1.0);
        let mut clips = vec![];
        let mut seen = vec![false; self.scene.draws.len()];
        for c in &self.scene.clips {
            let n = c.frames();
            let mut info =
                json!({ "name": c.name, "seconds": c.duration, "fps": c.fps, "frames": n, "loop": c.looped });
            if self.opt.quick {
                clips.push(info);
                continue;
            }
            let m = rig::solve(&self.scene, c);
            if m.ik_miss > 2.0 {
                warn.push(format!(
                    "clip \"{}\": ik misses its target by up to {:.0} px, it is out of reach",
                    c.name, m.ik_miss
                ));
            }
            for i in 0..seen.len() {
                if !seen[i] {
                    let d = &self.scene.draws[i];
                    let moments = (0..n).step_by(n.div_ceil(12));
                    seen[i] =
                        moments.into_iter().any(|f| painted(&self.frame(c, &m, f, small).render_part(d)).is_some());
                }
            }
            if n > 1 {
                // Always two neighbouring frames, also when a long clip is only sampled.
                let which: Vec<usize> = (0..n - 1).step_by(n.div_ceil(120)).collect();
                let small_frame = |i: usize| self.frame(c, &m, i, small).render();
                let moves: Vec<f64> = if n <= 120 {
                    let pics = parallel(n, self.opt.jobs, small_frame);
                    pics.windows(2).map(|w| difference(&w[0], &w[1])).collect()
                } else {
                    parallel(which.len(), self.opt.jobs, |i| {
                        difference(&small_frame(which[i]), &small_frame(which[i] + 1))
                    })
                };
                let top = moves.iter().copied().fold(0.0, f64::max);
                info["motion"] = json!((moves.iter().sum::<f64>() / moves.len().max(1) as f64 * 100.0).round() / 100.0);
                if top < 0.02 {
                    warn.push(format!("clip \"{}\": nothing visible moves", c.name));
                }
                let mut sorted = moves.clone();
                sorted.sort_by(f64::total_cmp);
                let usual = sorted[sorted.len() / 2].max(0.05);
                if c.looped {
                    // The step from the last frame back to the first must look like any other step.
                    let seam = difference(&small_frame(n), &small_frame(0));
                    info["loop_seam"] = json!((seam * 100.0).round() / 100.0);
                    if seam > usual * 1.5 {
                        warn.push(format!(
                            "clip \"{}\": the loop jumps, the end differs from the start by {seam:.2} (a usual step is {usual:.2}). \
                             Let every keys() end on its first value at {} s, and use whole cycles",
                            c.name, c.duration
                        ));
                    }
                }
                if let Some(i) = moves.iter().position(|v| *v == top)
                    && top > usual * 12.0
                    && top > 1.0
                {
                    warn.push(format!("clip \"{}\": sudden jump at {:.2} s", c.name, c.time(which[i] + 1)));
                }
            }
            clips.push(info);
        }
        for (d, _) in self.scene.draws.iter().zip(&seen).filter(|(_, s)| !**s && !self.opt.quick) {
            let place = match crate::render::rest_bounds(&d.shape) {
                Some(b) => format!("It lies at x {:.0} to {:.0}, y {:.0} to {:.0}", b.x0, b.x1, b.y0, b.y1),
                None => "It is empty".into(),
            };
            warn.push(format!("\"{}\" is never visible. {place}. Does it have a fill, stroke or brush?", d.name));
        }
        let c = self.clip();
        if self.opt.time > c.duration {
            warn.push(format!(
                "time {} lies behind the end of clip \"{}\", showing its last frame",
                self.opt.time, c.name
            ));
        }
        let s = &self.scene;
        json!({
            "tips": self.trace(),
            "canvas": [s.width as u32, s.height as u32],
            "parts": s.draws.iter().map(|d| &d.name).collect::<Vec<_>>(),
            "bones": s.bones.iter().map(|b| &b.name).collect::<Vec<_>>(),
            "clips": clips,
            "warnings": warn,
        })
    }

    /// Where the tips of the chosen bones are, frame by frame.
    fn trace(&self) -> Json {
        let clip = self.clip();
        let m = rig::solve(&self.scene, clip);
        let round = |v: f64| (v * 10.0).round() / 10.0;
        let bones = self.scene.bones.iter().enumerate().filter(|(_, b)| self.opt.trace.contains(&b.name));
        let rows = bones.map(|(i, b)| {
            let tips = m.frames[..clip.frames()].iter().map(|f| {
                let p = f[i] * b.tail;
                json!([round(p.x), round(p.y)])
            });
            (b.name.clone(), Json::Array(tips.collect()))
        });
        Json::Object(rows.collect())
    }
}

/// Runs `f` for every index on a few threads and keeps the order.
fn parallel<T: Send>(n: usize, jobs: usize, f: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let auto = std::thread::available_parallelism().map_or(1, |c| c.get().div_ceil(2));
    let jobs = if jobs == 0 { auto } else { jobs }.min(n).max(1);
    if jobs == 1 {
        return (0..n).map(f).collect();
    }
    let next = AtomicUsize::new(0);
    let mut all: Vec<(usize, T)> = std::thread::scope(|s| {
        let work = || {
            let mut mine = vec![];
            loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= n {
                    return mine;
                }
                mine.push((i, f(i)));
            }
        };
        let start = |_| std::thread::Builder::new().stack_size(64 << 20).spawn_scoped(s, work).expect("no thread left");
        let threads: Vec<_> = (0..jobs).map(start).collect();
        threads.into_iter().flat_map(|t| t.join().expect("a drawing thread stopped")).collect()
    });
    all.sort_by_key(|x| x.0);
    all.into_iter().map(|x| x.1).collect()
}

/// Mean difference of two pictures, 0 to 255.
fn difference(a: &Pixmap, b: &Pixmap) -> f64 {
    let sum: u64 = a.data().iter().zip(b.data()).map(|(x, y)| x.abs_diff(*y) as u64).sum();
    sum as f64 / a.data().len() as f64
}

fn stamp(out: &mut Pixmap, p: &Pixmap, x: u32, y: u32) {
    out.draw_pixmap(x as i32, y as i32, p.as_ref(), &PixmapPaint::default(), Transform::identity(), None);
}

/// Tiny digits for the contact sheet, three by five dots each.
fn label(out: &mut Pixmap, text: &str, x: u32, y: u32) {
    const DIGITS: [u16; 10] = [
        0b111101101101111,
        0b010110010010111,
        0b111001111100111,
        0b111001111001111,
        0b101101111001001,
        0b111100111001111,
        0b111100111101111,
        0b111001001001001,
        0b111101111101111,
        0b111101111001111,
    ];
    let dot = 2;
    let mut rect = |x: u32, y: u32, w: u32, h: u32, c: u8| {
        let mut p = tiny_skia::Paint::default();
        p.set_color_rgba8(c, c, c, 255);
        if let Some(r) = tiny_skia::Rect::from_xywh(x as f32, y as f32, w as f32, h as f32) {
            out.fill_rect(r, &p, Transform::identity(), None);
        }
    };
    rect(x, y, text.len() as u32 * 4 * dot + 2 * dot, 9 * dot, 20);
    for (i, ch) in text.chars().enumerate() {
        let bits = match ch {
            '0'..='9' => DIGITS[ch as usize - '0' as usize],
            '.' => 0b000000000000010,
            's' => 0b000011110011110,
            _ => 0,
        };
        for b in 0..15 {
            if bits >> (14 - b) & 1 == 1 {
                rect(x + (i as u32 * 4 + b % 3 + 1) * dot + dot / 2, y + (b / 3 + 2) * dot, dot, dot, 255);
            }
        }
    }
}

fn gif(clip: &Clip, pics: Vec<Pixmap>, jobs: usize) -> R<Vec<u8>> {
    let (w, h) = (pics[0].width(), pics[0].height());
    let (Ok(gw), Ok(gh)) = (u16::try_from(w), u16::try_from(h)) else {
        return Err("too large for a GIF".into());
    };
    let e = |e: gif::EncodingError| e.to_string();
    // GIF counts in hundredths of a second, so the rounding is spread over the frames.
    // Viewers slow down anything above 50 frames per second, so faster clips leave frames out.
    let skip = (clip.fps / 50.0).ceil().max(1.0) as usize;
    let count = pics.len().div_ceil(skip);
    let at = |i: usize| ((i * skip).min(pics.len()) as f64 * 100.0 / clip.fps.max(1.0)).round() as u32;
    let frames = parallel(count, jobs, |i| {
        let mut data = pics[i * skip].clone().take_demultiplied();
        for p in data.as_chunks_mut::<4>().0 {
            p[3] = if p[3] < 128 { 0 } else { 255 };
        }
        let mut f = gif::Frame::from_rgba_speed(gw, gh, &mut data, 10);
        f.delay = (at(i + 1) - at(i)) as u16;
        f.dispose = gif::DisposalMethod::Background;
        f
    });
    let mut out = vec![];
    let mut enc = gif::Encoder::new(&mut out, gw, gh, &[]).map_err(e)?;
    if clip.looped {
        enc.set_repeat(gif::Repeat::Infinite).map_err(e)?;
    }
    for f in &frames {
        enc.write_frame(f).map_err(e)?;
    }
    drop(enc);
    Ok(out)
}

fn apng(clip: &Clip, pics: Vec<Pixmap>) -> R<Vec<u8>> {
    let e = |e: png::EncodingError| e.to_string();
    let mut out = vec![];
    let mut enc = png::Encoder::new(&mut out, pics[0].width(), pics[0].height());
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_animated(pics.len() as u32, if clip.looped { 0 } else { 1 }).map_err(e)?;
    enc.set_frame_delay(100, (clip.fps.max(1.0) * 100.0).round() as u16).map_err(e)?;
    let mut w = enc.write_header().map_err(e)?;
    for p in pics {
        w.write_image_data(&p.take_demultiplied()).map_err(e)?;
    }
    w.finish().map_err(e)?;
    Ok(out)
}
