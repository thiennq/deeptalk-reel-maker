//! The data a script produces: shapes, paints, animated values, bones and clips.

use kurbo::{BezPath, Point};
use std::f64::consts::TAU;
use std::sync::Arc;

/// Straight (not premultiplied) RGBA, 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rgba(pub [f32; 4]);

impl Rgba {
    pub fn parse(s: &str) -> Option<Rgba> {
        let named = match s {
            "white" => "#fff",
            "black" => "#000",
            "none" | "transparent" => "#0000",
            _ => s,
        };
        let h = named.strip_prefix('#')?;
        if !h.is_ascii() {
            return None;
        }
        let d: Vec<u32> = h.chars().map(|c| c.to_digit(16)).collect::<Option<_>>()?;
        let v: Vec<u32> = match d.len() {
            3 | 4 => d.iter().map(|x| x * 17).collect(),
            6 | 8 => d.chunks(2).map(|p| p[0] * 16 + p[1]).collect(),
            _ => return None,
        };
        let f = |i: usize| v.get(i).map_or(1.0, |x| *x as f32 / 255.0);
        Some(Rgba([f(0), f(1), f(2), f(3)]))
    }
    pub fn mix(self, o: Rgba, t: f64) -> Rgba {
        let t = t.clamp(0.0, 1.0) as f32;
        Rgba(std::array::from_fn(|i| self.0[i] + (o.0[i] - self.0[i]) * t))
    }
    pub fn skia(self, alpha: f64) -> tiny_skia::Color {
        let c = |i: usize| self.0[i].clamp(0.0, 1.0);
        tiny_skia::Color::from_rgba(c(0), c(1), c(2), (c(3) * alpha as f32).clamp(0.0, 1.0)).unwrap()
    }
}

/// Colour at `t` on an evenly spaced ramp.
pub fn ramp(colors: &[Rgba], t: f64) -> Rgba {
    let x = t.clamp(0.0, 1.0) * (colors.len() - 1) as f64;
    let i = (x as usize).min(colors.len().saturating_sub(2));
    colors[i].mix(colors[(i + 1).min(colors.len() - 1)], x - i as f64)
}

pub type Stops = Vec<(f64, Rgba)>;

#[derive(Clone, Debug)]
pub enum Paint {
    Solid(Rgba),
    Linear(Point, Point, Stops),
    Radial(Point, f64, Stops),
    /// Linear across the shape's own box, angle in degrees (90 = top to bottom).
    LinearBox(f64, Stops),
    /// Radial inside the shape's own box: centre as fractions, radius as a fraction of the longer side.
    RadialBox(Point, f64, Stops),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ease {
    Linear,
    Smooth,
    In,
    Out,
    Step,
    Back,
    /// Passes through every key without stopping.
    Flow,
}

#[derive(Debug)]
pub enum Track {
    Keys(Vec<(f64, Vec<f64>)>, Ease),
    Sine {
        lo: f64,
        hi: f64,
        cycles: f64,
        phase: f64,
    },
    Noise {
        lo: f64,
        hi: f64,
        cycles: f64,
        seed: f64,
    },
    Const(Vec<f64>),
    /// Two animated values added, subtracted, multiplied or divided.
    Calc(char, Arc<Track>, Arc<Track>),
}

/// Smooth noise from -1 to 1 that repeats after `dur`.
pub fn loop_noise(t: f64, dur: f64, cycles: f64, seed: f64) -> f64 {
    let p = if dur > 0.0 { t / dur } else { 0.0 };
    let n = cycles.max(1.0).round();
    [(1.0, 0.5), (2.0, 0.3), (3.0, 0.2)]
        .iter()
        .enumerate()
        .map(|(i, (m, a))| a * ((p * n * m + hash(seed + i as f64 * 7.31)) * TAU).sin())
        .sum()
}

/// Repeatable random number from 0 to 1.
pub fn hash(x: f64) -> f64 {
    let mut h = x.to_bits() ^ 0x9e37_79b9_7f4a_7c15;
    h = (h ^ (h >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    h = (h ^ (h >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    ((h ^ (h >> 31)) >> 11) as f64 / (1u64 << 53) as f64
}

impl Track {
    pub fn dims(&self) -> usize {
        match self {
            Track::Keys(k, _) => k[0].1.len(),
            Track::Const(v) => v.len(),
            Track::Calc(_, a, b) => a.dims().max(b.dims()),
            _ => 1,
        }
    }
    pub fn at(&self, t: f64, dur: f64, dim: usize) -> f64 {
        match self {
            Track::Const(v) => v[dim.min(v.len() - 1)],
            Track::Calc(op, a, b) => {
                let (a, b) = (a.at(t, dur, dim), b.at(t, dur, dim));
                match op {
                    '+' => a + b,
                    '-' => a - b,
                    '*' => a * b,
                    // An animated divisor may pass zero for a moment.
                    _ if b == 0.0 => 0.0,
                    _ => a / b,
                }
            }
            Track::Sine { lo, hi, cycles, phase } => {
                let p = if dur > 0.0 { t / dur * cycles } else { 0.0 };
                lo + (hi - lo) * (0.5 - 0.5 * ((p + phase) * TAU).cos())
            }
            Track::Noise { lo, hi, cycles, seed } => lo + (hi - lo) * (0.5 + 0.5 * loop_noise(t, dur, *cycles, *seed)),
            Track::Keys(k, ease) => {
                let v = |i: usize| k[i].1[dim.min(k[i].1.len() - 1)];
                let n = k.len();
                if t <= k[0].0 {
                    return v(0);
                }
                if t >= k[n - 1].0 {
                    return v(n - 1);
                }
                let i = k.partition_point(|x| x.0 <= t) - 1;
                let span = k[i + 1].0 - k[i].0;
                let x = (t - k[i].0) / span;
                let (a, b) = (v(i), v(i + 1));
                if *ease == Ease::Flow {
                    let closed = k[0].1 == k[n - 1].1 && n > 2;
                    let slope = |j: usize| {
                        let wrap = closed && (j == 0 || j == n - 1);
                        let (va, ta, vb, tb) = if wrap {
                            (v(n - 2), k[n - 2].0 - k[n - 1].0, v(1), k[1].0 - k[0].0)
                        } else {
                            let (p, q) = (j.saturating_sub(1), (j + 1).min(n - 1));
                            (v(p), k[p].0, v(q), k[q].0)
                        };
                        (vb - va) / (tb - ta)
                    };
                    let (x2, x3) = (x * x, x * x * x);
                    return a * (2.0 * x3 - 3.0 * x2 + 1.0)
                        + slope(i) * span * (x3 - 2.0 * x2 + x)
                        + b * (3.0 * x2 - 2.0 * x3)
                        + slope(i + 1) * span * (x3 - x2);
                }
                let e = match ease {
                    Ease::Linear | Ease::Flow => x,
                    Ease::Smooth => x * x * (3.0 - 2.0 * x),
                    Ease::In => x * x,
                    Ease::Out => 1.0 - (1.0 - x) * (1.0 - x),
                    Ease::Step => 0.0,
                    Ease::Back => {
                        let y = x - 1.0;
                        1.0 + 2.70158 * y * y * y + 1.70158 * y * y
                    }
                };
                a + (b - a) * e
            }
        }
    }
}

/// No coordinate, size or angle may be larger.
pub const LARGEST: f64 = 1e6;

/// A number that may change over time.
#[derive(Clone, Debug)]
pub enum Val {
    C(f64),
    T(Arc<Track>, usize),
}

impl Val {
    pub fn at(&self, t: f64, dur: f64) -> f64 {
        let v = match self {
            Val::C(v) => *v,
            Val::T(k, dim) => k.at(t, dur, *dim),
        };
        if v.is_finite() { v.clamp(-LARGEST, LARGEST) } else { 0.0 }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Blend {
    Normal,
    Multiply,
    Screen,
    Overlay,
    Add,
    SoftLight,
}

#[derive(Clone, Debug)]
pub struct Bind {
    /// Bone indices. One bone moves the art rigidly, several bend it.
    pub bones: Vec<usize>,
    pub sharpness: f64,
}

#[derive(Debug)]
pub enum Fx {
    Move(Val, Val),
    Rotate(Val, Point),
    Scale(Val, Val, Point),
    Bind(Bind),
    Opacity(Val),
    Blend(Blend),
    Blur(Val),
    Glow(Val, Rgba, Val),
    Shadow(f64, f64, f64, Rgba),
    Clip(Arc<Shape>),
    /// Another shape, visible only where the child is.
    Inside(Arc<Shape>, Blend),
    /// A paint over the child, keeping its outline.
    Shade(Paint, Blend),
    Grain(f64, f64, f64),
}

#[derive(Clone, Debug)]
pub struct Geo {
    pub path: BezPath,
    pub fill: Option<Paint>,
    pub stroke: Option<(Paint, f64)>,
    /// Paint, width, taper at the start and at the end (0 = full width, 1 = pointed).
    pub brush: Option<(Paint, f64, f64, f64)>,
}

#[derive(Clone, Debug)]
pub struct PixelLook {
    /// Page pixels per grid cell.
    pub size: f64,
    pub colors: usize,
    /// A fixed palette instead of an automatic one.
    pub palette: Vec<Rgba>,
    pub dither: f64,
    pub outline: Option<Rgba>,
}

#[derive(Clone, Debug)]
pub struct Strands {
    pub inner: Vec<Point>,
    pub outer: Vec<Point>,
    pub count: usize,
    pub width: f64,
    pub colors: Vec<Rgba>,
    pub locks: usize,
    pub wave: f64,
    pub stray: f64,
    pub gather: f64,
    pub shine: f64,
    pub root: f64,
    pub seed: f64,
    /// How far the tips drift in the wind, in pixels.
    pub sway: f64,
    /// 0: all locks alike, 1: thick and thin, short and long, crossing each other.
    pub variety: f64,
}

#[derive(Debug)]
pub enum Shape {
    Geo(Geo),
    Strands(Strands),
    Group(Vec<Arc<Shape>>),
    Fx(Arc<Shape>, Fx),
}

#[derive(Debug)]
pub struct Bone {
    pub name: String,
    pub parent: Option<usize>,
    pub head: Point,
    pub tail: Point,
}

#[derive(Clone, Debug)]
pub struct Pose {
    pub bone: usize,
    pub rot: Val,
    pub x: Val,
    pub y: Val,
    pub sx: Val,
    pub sy: Val,
}

#[derive(Clone, Debug)]
pub struct Ik {
    pub bones: Vec<usize>,
    pub x: Val,
    pub y: Val,
    pub bend: f64,
}

/// Holds a bone at an angle to the page, whatever its parents do.
#[derive(Clone, Debug)]
pub struct Aim {
    pub bone: usize,
    pub rot: Val,
}

#[derive(Clone, Debug)]
pub struct Chain {
    pub bones: Vec<usize>,
    pub wind: Point,
    pub gust: f64,
    pub gusts: f64,
    pub stiffness: f64,
    pub damping: f64,
    pub inertia: f64,
    pub soften: f64,
}

#[derive(Debug, Default)]
pub struct Clip {
    pub name: String,
    pub duration: f64,
    pub fps: f64,
    pub looped: bool,
    pub poses: Vec<Pose>,
    pub iks: Vec<Ik>,
    pub aims: Vec<Aim>,
    pub chains: Vec<Chain>,
}

impl Clip {
    /// A loop leaves out its last frame, because it equals the first one.
    pub fn frames(&self) -> usize {
        ((self.duration * self.fps).round() as usize + !self.looped as usize).max(1)
    }
    pub fn time(&self, frame: usize) -> f64 {
        if self.fps > 0.0 { frame as f64 / self.fps } else { 0.0 }
    }
}

#[derive(Debug)]
pub struct Draw {
    pub shape: Arc<Shape>,
    pub name: String,
    pub z: f64,
}

#[derive(Debug)]
pub struct Scene {
    pub width: f64,
    pub height: f64,
    pub background: Option<Paint>,
    pub draws: Vec<Draw>,
    pub bones: Vec<Bone>,
    pub clips: Vec<Clip>,
    pub warnings: Vec<String>,
    pub pixel: Option<PixelLook>,
}

/// Point on a smooth curve through all points, `s` from 0 to 1.
pub fn spline(p: &[Point], s: f64) -> Point {
    let n = p.len() - 1;
    let x = s.clamp(0.0, 1.0) * n as f64;
    let i = (x as usize).min(n - 1);
    let t = x - i as f64;
    let g = |k: isize| p[k.clamp(0, n as isize) as usize].to_vec2();
    let i = i as isize;
    let (a, b, c, d) = (g(i - 1), g(i), g(i + 1), g(i + 2));
    (0.5 * (2.0 * b
        + (c - a) * t
        + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t
        + (3.0 * b - a - 3.0 * c + d) * t * t * t))
        .to_point()
}
