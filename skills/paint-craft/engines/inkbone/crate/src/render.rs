//! Turns a scene at one moment into pixels. Outlines are bent first and painted afterwards,
//! so edges, gradients and light stay sharp while the drawing moves.

use crate::rig;
use crate::scene::*;
use kurbo::{Affine, BezPath, ParamCurve, ParamCurveArclen, PathSeg, Point, Rect, Shape as _, Vec2};
use tiny_skia::{
    BlendMode, FillRule, GradientStop, IntRect, LineCap, LineJoin, LinearGradient, PathBuilder, Pixmap, PixmapPaint,
    PremultipliedColorU8, RadialGradient, Shader, SpreadMode, Stroke, Transform,
};

pub struct Frame<'a> {
    pub scene: &'a Scene,
    pub pose: &'a rig::Pose,
    pub t: f64,
    pub dur: f64,
    pub scale: f64,
}

#[derive(Clone)]
enum Map<'a> {
    Fixed(Affine),
    Skin(&'a Bind),
}

/// The first entry moves the page to the layer, the second one scales it, the rest comes from the script.
type Maps<'a> = Vec<Map<'a>>;

/// A picture that covers only a part of the page.
struct Layer {
    p: Pixmap,
    x: i32,
    y: i32,
}

impl Blend {
    fn skia(self) -> BlendMode {
        match self {
            Blend::Normal => BlendMode::SourceOver,
            Blend::Multiply => BlendMode::Multiply,
            Blend::Screen => BlendMode::Screen,
            Blend::Overlay => BlendMode::Overlay,
            Blend::Add => BlendMode::Plus,
            Blend::SoftLight => BlendMode::SoftLight,
        }
    }
}

pub fn pixel_size(scene: &Scene, scale: f64) -> (u32, u32) {
    let s = |v: f64| ((v * scale).round() as u32).max(1);
    (s(scene.width), s(scene.height))
}

impl<'a> Frame<'a> {
    pub fn render(&self) -> Pixmap {
        let mut out = self.page();
        let maps = self.page_maps();
        if let Some(p) = &self.scene.background {
            let page = Rect::new(0.0, 0.0, self.scene.width, self.scene.height);
            let g = Geo { path: page.to_path(0.1), fill: Some(p.clone()), stroke: None, brush: None };
            self.geo(&g, &maps, 1.0, &mut out);
        }
        for d in &self.scene.draws {
            self.draw(&d.shape, &maps, &mut out);
        }
        out.p
    }

    /// One drawn part alone on a transparent page.
    pub fn render_part(&self, part: &'a Draw) -> Pixmap {
        let mut out = self.page();
        self.draw(&part.shape, &self.page_maps(), &mut out);
        out.p
    }

    fn page_maps(&self) -> Maps<'a> {
        vec![Map::Fixed(Affine::IDENTITY), Map::Fixed(Affine::scale(self.scale))]
    }

    fn page(&self) -> Layer {
        let (w, h) = pixel_size(self.scene, self.scale);
        Layer { p: Pixmap::new(w, h).expect("canvas size is checked by the script"), x: 0, y: 0 }
    }

    /// The pixels of the page a shape may touch, never too small.
    fn reach(&self, shape: &'a Shape, maps: &Maps<'a>) -> Option<Rect> {
        let with = |m: Map<'a>| {
            let mut v = maps.clone();
            v.push(m);
            v
        };
        match shape {
            Shape::Geo(g) => {
                let b = self.bend(&g.path, maps).bounding_box();
                let line = g.stroke.as_ref().map_or(0.0, |s| s.1).max(g.brush.as_ref().map_or(0.0, |b| b.1));
                let r = line * self.local_scale(maps) * 0.75 + 2.0;
                b.is_finite().then(|| b.inflate(r, r))
            }
            Shape::Strands(h) => {
                let points = (0..=24).flat_map(|k| {
                    let s = k as f64 / 24.0;
                    let (a, b) = (spline(&h.inner, s), spline(&h.outer, s));
                    [-0.4, 0.2, 0.5, 0.8, 1.4].map(|u| self.map(maps, a.lerp(b, u)))
                });
                let b = points.map(|p| Rect::from_points(p, p)).reduce(|a, b| a.union(b))?;
                let r = (h.wave.abs() * 7.0 + h.width + 24.0 + h.sway * 2.0) * self.local_scale(maps) + 2.0;
                b.is_finite().then(|| b.inflate(r, r))
            }
            Shape::Group(v) => v.iter().filter_map(|s| self.reach(s, maps)).reduce(|a, b| a.union(b)),
            Shape::Fx(c, fx) => {
                let largest = (self.scene.width + self.scene.height) * self.scale;
                let far = |r: f64| (r * self.scale).clamp(0.0, largest) * 2.6 + 3.0;
                Some(match fx {
                    Fx::Move(..) | Fx::Rotate(..) | Fx::Scale(..) => {
                        return self.reach(c, &with(Map::Fixed(self.place(fx)?)));
                    }
                    Fx::Bind(b) => return self.reach(c, &bound(maps, b)),
                    Fx::Blur(r) | Fx::Glow(r, ..) => {
                        let r = far(self.val(r));
                        self.reach(c, maps)?.inflate(r, r)
                    }
                    Fx::Shadow(x, y, r, _) => {
                        let b = self.reach(c, maps)?;
                        b.union(b.inflate(far(*r), far(*r)) + Vec2::new(*x, *y) * self.scale)
                    }
                    _ => return self.reach(c, maps),
                })
            }
        }
    }

    /// An empty layer for everything this shape paints. None if that lies outside the page.
    fn blank(&self, shape: &'a Shape, maps: &Maps<'a>, pad: f64) -> Option<Layer> {
        let mut m = maps.clone();
        m[0] = Map::Fixed(Affine::IDENTITY);
        let (w, h) = pixel_size(self.scene, self.scale);
        let r = self.reach(shape, &m)?.inflate(pad, pad).intersect(Rect::new(0.0, 0.0, w as f64, h as f64)).expand();
        if r.width() < 1.0 || r.height() < 1.0 {
            return None;
        }
        Some(Layer { p: Pixmap::new(r.width() as u32, r.height() as u32)?, x: r.x0 as i32, y: r.y0 as i32 })
    }

    /// The transform of `move`, `rot` or `scale` at this moment.
    fn place(&self, fx: &Fx) -> Option<Affine> {
        let around = |c: Point, m: Affine| Affine::translate(c.to_vec2()) * m * Affine::translate(-c.to_vec2());
        match fx {
            Fx::Move(x, y) => Some(Affine::translate((self.val(x), self.val(y)))),
            Fx::Rotate(a, c) => Some(around(*c, Affine::rotate(self.val(a).to_radians()))),
            Fx::Scale(x, y, c) => Some(around(*c, Affine::scale_non_uniform(self.val(x), self.val(y)))),
            _ => None,
        }
    }

    fn val(&self, v: &Val) -> f64 {
        v.at(self.t, self.dur)
    }

    fn map(&self, maps: &Maps, mut p: Point) -> Point {
        for m in maps.iter().rev() {
            p = match m {
                Map::Fixed(a) => *a * p,
                Map::Skin(b) => self.skin(b, p),
            };
        }
        p
    }

    fn skin(&self, b: &Bind, p: Point) -> Point {
        let bone_dist = |i: usize| {
            let bone = &self.scene.bones[i];
            let d = bone.tail - bone.head;
            let u = ((p - bone.head).dot(d) / d.hypot2().max(1e-9)).clamp(0.0, 1.0);
            p.distance(bone.head + d * u) + 1e-3
        };
        let mut stack = [0.0_f64; 16];
        let mut heap = Vec::new();
        let dist: &[f64] = if b.bones.len() <= stack.len() {
            for (slot, &i) in stack.iter_mut().zip(&b.bones) {
                *slot = bone_dist(i);
            }
            &stack[..b.bones.len()]
        } else {
            heap.extend(b.bones.iter().map(|&i| bone_dist(i)));
            &heap
        };
        let near = dist.iter().copied().fold(f64::MAX, f64::min);
        let (mut sum, mut total) = (Vec2::ZERO, 0.0);
        for (&i, d) in b.bones.iter().zip(dist) {
            let w = (near / d).powf(b.sharpness);
            sum += (self.pose[i] * p).to_vec2() * w;
            total += w;
        }
        (sum / total).to_point()
    }

    /// A single transform, when nothing in the stack bends.
    fn rigid(&self, maps: &Maps) -> Option<Affine> {
        let mut m = Affine::IDENTITY;
        for x in maps {
            m *= match x {
                Map::Fixed(a) => *a,
                Map::Skin(b) if b.bones.len() == 1 => self.pose[b.bones[0]],
                Map::Skin(_) => return None,
            };
        }
        Some(m)
    }

    fn bend(&self, path: &BezPath, maps: &Maps) -> BezPath {
        if let Some(m) = self.rigid(maps) {
            return m * path.clone();
        }
        // Cut long pieces first, so that straight lines can bend as well.
        let mut out = BezPath::new();
        let f = |p: Point| self.map(maps, p);
        for sub in subpaths(path) {
            let closed = matches!(sub.elements().last(), Some(kurbo::PathEl::ClosePath));
            let mut first = true;
            for seg in sub.segments() {
                if first {
                    out.move_to(f(seg.start()));
                    first = false;
                }
                let n = (seg.arclen(1.0) / 14.0).ceil().clamp(1.0, 400.0) as usize;
                for i in 0..n {
                    let c = match seg.subsegment(i as f64 / n as f64..(i + 1) as f64 / n as f64) {
                        PathSeg::Line(l) => {
                            out.line_to(f(l.p1));
                            continue;
                        }
                        s => s.to_cubic(),
                    };
                    out.curve_to(f(c.p1), f(c.p2), f(c.p3));
                }
            }
            if closed && !first {
                out.close_path();
            }
        }
        out
    }

    fn shader(&self, paint: &Paint, bounds: Rect, maps: &Maps, alpha: f64) -> Option<Shader<'static>> {
        let stops = |s: &Stops| s.iter().map(|(t, c)| GradientStop::new(*t as f32, c.skia(alpha))).collect::<Vec<_>>();
        let radial = |c: Point, r: f64, s: &Stops| {
            let m = self.map(maps, c);
            let r = r * self.local_scale(maps);
            RadialGradient::new(pt(m), 0.0, pt(m), r.max(1e-3) as f32, stops(s), SpreadMode::Pad, Transform::identity())
        };
        let linear = |a: Point, b: Point, s: &Stops| {
            let (a, b) = (self.map(maps, a), self.map(maps, b));
            LinearGradient::new(pt(a), pt(b), stops(s), SpreadMode::Pad, Transform::identity())
        };
        match paint {
            Paint::Solid(c) => Some(Shader::SolidColor(c.skia(alpha))),
            Paint::Linear(a, b, s) => linear(*a, *b, s),
            Paint::Radial(c, r, s) => radial(*c, *r, s),
            Paint::LinearBox(angle, s) => {
                let d = Vec2::from_angle(angle.to_radians());
                let half = (d.x.abs() * bounds.width() + d.y.abs() * bounds.height()) / 2.0;
                linear(bounds.center() - d * half, bounds.center() + d * half, s)
            }
            Paint::RadialBox(c, r, s) => radial(
                Point::new(bounds.x0 + c.x * bounds.width(), bounds.y0 + c.y * bounds.height()),
                r * bounds.width().max(bounds.height()),
                s,
            ),
        }
    }

    fn paint(&self, p: &Paint, bounds: Rect, maps: &Maps, alpha: f64) -> Option<tiny_skia::Paint<'static>> {
        Some(tiny_skia::Paint { shader: self.shader(p, bounds, maps, alpha)?, anti_alias: true, ..Default::default() })
    }

    fn geo(&self, g: &Geo, maps: &Maps, alpha: f64, out: &mut Layer) {
        let bent = self.bend(&g.path, maps);
        let bounds = g.path.bounding_box();
        let size = self.local_scale(maps);
        let Some(path) = skia_path(&bent) else { return };
        if let Some(p) = g.fill.as_ref().and_then(|p| self.paint(p, bounds, maps, alpha)) {
            out.p.fill_path(&path, &p, FillRule::Winding, Transform::identity(), None);
        }
        if let Some((p, w)) = &g.stroke
            && w * size > 0.0
            && let Some(p) = self.paint(p, bounds, maps, alpha)
        {
            let s = Stroke {
                width: (w * size).min(1e5) as f32,
                line_cap: LineCap::Round,
                line_join: LineJoin::Round,
                ..Default::default()
            };
            out.p.stroke_path(&path, &p, &s, Transform::identity(), None);
        }
        if let Some((p, w, start, end)) = &g.brush
            && let Some(p) = self.paint(p, bounds, maps, alpha)
        {
            for sub in subpaths(&bent) {
                let line = sample(&sub, 3.0);
                let n = line.len().max(2) - 1;
                let width = |i: usize| {
                    let s = i as f64 / n as f64;
                    let a = if *start > 0.0 { (s / (start * 0.5)).min(1.0).sqrt() } else { 1.0 };
                    let b = if *end > 0.0 { ((1.0 - s) / (end * 0.5)).min(1.0).sqrt() } else { 1.0 };
                    w * size * a.min(b)
                };
                if let Some(r) = ribbon(&line, width) {
                    out.p.fill_path(&r, &p, FillRule::Winding, Transform::identity(), None);
                }
            }
        }
    }

    /// How much a line or a radius grows. Bending alone never changes a width.
    fn local_scale(&self, maps: &Maps) -> f64 {
        let size = |a: &Affine| a.determinant().abs().sqrt();
        maps.iter()
            .map(|m| match m {
                Map::Fixed(a) => size(a),
                Map::Skin(b) => b.bones.iter().map(|i| size(&self.pose[*i])).sum::<f64>() / b.bones.len() as f64,
            })
            .product()
    }

    fn draw(&self, shape: &'a Shape, maps: &Maps<'a>, out: &mut Layer) {
        match shape {
            Shape::Geo(g) => self.geo(g, maps, 1.0, out),
            Shape::Strands(s) => self.strands(s, maps, out),
            Shape::Group(items) => items.iter().for_each(|s| self.draw(s, maps, out)),
            Shape::Fx(child, fx) => self.effect(child, fx, maps, out),
        }
    }

    /// The shape on a layer of its own, with `pad` pixels of room around it.
    fn layer(&self, shape: &'a Shape, maps: &Maps<'a>, pad: f64) -> Option<Layer> {
        let mut l = self.blank(shape, maps, pad)?;
        self.draw_onto(shape, maps, &mut l);
        Some(l)
    }

    fn draw_onto(&self, shape: &'a Shape, maps: &Maps<'a>, l: &mut Layer) {
        let mut m = maps.clone();
        m[0] = Map::Fixed(Affine::translate((-l.x as f64, -l.y as f64)));
        self.draw(shape, &m, l);
    }

    fn effect(&self, child: &'a Shape, fx: &'a Fx, maps: &Maps<'a>, out: &mut Layer) {
        if let Some(m) = self.place(fx) {
            let mut v = maps.clone();
            v.push(Map::Fixed(m));
            return self.draw(child, &v, out);
        }
        if let Fx::Bind(b) = fx {
            return self.draw(child, &bound(maps, b), out);
        }
        if let (Fx::Opacity(v), Shape::Geo(g)) = (fx, child)
            && g.fill.is_some() as u8 + g.stroke.is_some() as u8 + g.brush.is_some() as u8 == 1
        {
            // A single painted outline needs no layer of its own.
            return self.geo(g, maps, self.val(v).clamp(0.0, 1.0), out);
        }
        let largest = (self.scene.width + self.scene.height) * self.scale;
        let px = |v: f64| (v * self.scale).clamp(0.0, largest);
        let pad = match fx {
            Fx::Blur(r) | Fx::Glow(r, ..) => px(self.val(r)) * 2.6 + 3.0,
            Fx::Shadow(_, _, r, _) => px(*r) * 2.6 + 3.0,
            _ => 0.0,
        };
        let Some(mut l) = self.layer(child, maps, pad) else { return };
        match fx {
            Fx::Opacity(v) => return put(out, &l, self.val(v).clamp(0.0, 1.0), Blend::Normal),
            Fx::Blend(b) => return put(out, &l, 1.0, *b),
            Fx::Blur(r) => blur(&mut l.p, px(self.val(r))),
            Fx::Glow(r, color, strength) => {
                let mut g = Layer { p: tinted(&l.p, *color), ..l };
                blur(&mut g.p, px(self.val(r)));
                // More than 1 lays the light on several times.
                let mut s = self.val(strength).clamp(0.0, 10.0);
                while s > 0.0 {
                    put(out, &g, s.min(1.0), Blend::Screen);
                    s -= 1.0;
                }
            }
            Fx::Shadow(x, y, r, color) => {
                let mut s = Layer { p: tinted(&l.p, *color), ..l };
                blur(&mut s.p, px(*r));
                s.x += (x * self.scale).round() as i32;
                s.y += (y * self.scale).round() as i32;
                put(out, &s, 1.0, Blend::Normal);
            }
            Fx::Clip(by) => {
                let mut mask = Layer { p: empty(&l.p), ..l };
                self.draw_onto(by, maps, &mut mask);
                keep_inside(&mut l.p, &mask.p);
            }
            Fx::Inside(over, blend) => {
                let mut top = Layer { p: empty(&l.p), ..l };
                self.draw_onto(over, maps, &mut top);
                cover(&mut l.p, top.p, *blend);
            }
            Fx::Shade(p, blend) => {
                let mut top = empty(&l.p);
                let mut m = maps.clone();
                m[0] = Map::Fixed(Affine::translate((-l.x as f64, -l.y as f64)));
                if let Some(paint) = self.paint(p, rest_bounds(child).unwrap_or(Rect::ZERO), &m, 1.0) {
                    let all = tiny_skia::Rect::from_xywh(0.0, 0.0, top.width() as f32, top.height() as f32).unwrap();
                    top.fill_rect(all, &paint, Transform::identity(), None);
                }
                cover(&mut l.p, top, *blend);
            }
            Fx::Grain(amount, size, seed) => grain(&mut l, *amount, (size * self.scale).max(1.0), *seed),
            Fx::Move(..) | Fx::Rotate(..) | Fx::Scale(..) | Fx::Bind(_) => {}
        }
        put(out, &l, 1.0, Blend::Normal);
    }

    fn strands(&self, h: &Strands, maps: &Maps, out: &mut Layer) {
        const STEPS: usize = 18;
        const TUFTS: f64 = 4.0;
        let var = h.variety;
        let soft = |x: f64| x * x * (3.0 - 2.0 * x);
        // Locks: uneven in width and length, each one gathers into a tip.
        let mut edges = vec![0.0];
        for i in 0..h.locks {
            let r = hash(h.seed + i as f64 * 1.7);
            // Few thick ones, many thin ones.
            edges.push(edges[i] + (0.5 + r * 1.3) * (1.0 - var) + (0.3 + 2.4 * r * r) * var);
        }
        let total = edges[h.locks];
        struct Lock {
            a: f64,
            b: f64,
            len: f64,
            light: f64,
            lean: f64,
            curl: f64,
            phase: f64,
        }
        let locks: Vec<Lock> = (0..h.locks)
            .map(|i| {
                let r = |k: f64| hash(h.seed * 3.1 + i as f64 * 5.3 + k);
                Lock {
                    a: edges[i] / total,
                    b: edges[i + 1] / total,
                    len: 1.0 - (0.2 + 0.18 * var) * (1.0 - r(0.1)),
                    light: r(0.2) * 0.3 - 0.15,
                    lean: (r(0.3) - 0.5) * 0.42 * var,
                    curl: (r(0.4) - 0.5) * 0.16 * var,
                    // Steps of the golden ratio: neighbours never move or bend alike, and nothing repeats.
                    phase: (hash(h.seed) + i as f64 * 0.618_033_988_75).fract(),
                }
            })
            .collect();
        let gather = |s: f64| 1.0 - soft(((s - 0.4) / 0.6).clamp(0.0, 1.0)) * h.gather;
        // Where a hair lies at rest. Locks lean and curl on their own, so some cross in front of others.
        let place = |l: &Lock, u: f64, s: f64| {
            let u = u + l.lean * s * s + l.curl * s * (s * 7.0 + l.phase * std::f64::consts::TAU).sin();
            spline(&h.inner, s).lerp(spline(&h.outer, s), u)
        };
        // The wind. A gust reaches the roots first and runs down, light ends answer late and strongest.
        let beats = (self.dur * 0.45).round().max(1.0);
        let blow = |l: &Lock, tuft: f64, s: f64| {
            if h.sway == 0.0 {
                return Vec2::ZERO;
            }
            let n = |late: f64, cycles: f64, seed: f64| loop_noise(self.t - late, self.dur, cycles, seed);
            let mid = (l.a + l.b) / 2.0;
            let breeze = n(s * 0.5 + mid * 0.35, (beats * 0.5).max(1.0), 3.7);
            // Calm between the gusts, lively inside of them.
            let force = 0.45 + 0.55 * soft((breeze * 0.9 + 0.5).clamp(0.0, 1.0));
            let own = n(s * 0.8 + l.phase * 1.5, beats + (l.phase * 3.0).floor(), h.seed + l.phase * 97.0);
            let small = n(s * 0.6, beats * 2.0 + 1.0, h.seed + l.phase * 53.0 + tuft * 3.3);
            let d = breeze * 0.5 + force * (own * 0.7 + small * 0.3 * s);
            let d = d * h.sway * s.powf(1.7) * (0.7 + 0.6 * hash(l.phase * 31.0));
            // What goes sideways also comes up a little, hair does not get longer.
            Vec2::new(d, -d.abs() * 0.18)
        };

        let mut order: Vec<usize> = (0..h.locks).collect();
        if var > 0.0 {
            order.sort_by(|a, b| hash(h.seed + *a as f64 * 9.1).total_cmp(&hash(h.seed + *b as f64 * 9.1)));
        }
        let hair_of = |n: usize, k: f64| hash(h.seed * 17.0 + n as f64 * 13.37 + k * 0.618);
        let mut members = vec![vec![]; h.locks];
        let mut loose = vec![];
        for n in 0..h.count {
            let pick = hair_of(n, 1.0);
            let i = (0..h.locks).find(|i| pick <= edges[i + 1] / total).unwrap_or(h.locks - 1);
            if hair_of(n, 3.0) < h.stray { loose.push((n, i)) } else { members[i].push((n, i)) }
        }

        let size = self.local_scale(maps);
        let draw = |(n, i): (usize, usize), stray: bool, out: &mut Layer| {
            let r = |k: f64| hair_of(n, k);
            let l = &locks[i];
            let u = r(2.0);
            let end = l.len * (0.82 + 0.2 * r(4.0));
            let from = if r(5.0) < 0.3 { 0.5 * r(6.0) * end } else { 0.0 };
            let amp = if stray { h.wave * (2.0 + 4.0 * r(7.0)) + 6.0 } else { h.wave * r(7.0) };
            let phase = r(8.0) * std::f64::consts::TAU;
            // A lock ends in several small tips, not in one.
            let tuft = (u * TUFTS).floor();
            let tip = (tuft + 0.5) / TUFTS;
            let mut line = [Point::ZERO; STEPS + 1];
            let mut ats = [0.0; STEPS + 1];
            for (k, (p, at)) in line.iter_mut().zip(&mut ats).enumerate() {
                let s = from + (end - from) * k as f64 / STEPS as f64;
                let (g, split) =
                    if stray { (1.0, 0.0) } else { (gather(s / l.len), soft(((s - 0.45) / 0.55).max(0.0))) };
                let u = u + (tip - u) * split * 0.7 * var;
                let g = g + (1.0 - g) * split * 0.45 * var;
                let x = (l.a + l.b) / 2.0 + (u - 0.5) * (l.b - l.a) * g * 1.12;
                let w = amp * s * (s * 9.0 + phase).sin();
                let wind = blow(l, if stray { r(11.0) * 40.0 } else { tuft }, s);
                *p = self.map(maps, place(l, x, s) + Vec2::new(w, w * 0.25) + wind);
                *at = s;
            }
            // Light: bright on the bulge of each lock, dark between locks, with bands along the fall.
            let tone = |s: f64| {
                let bulge = (u * std::f64::consts::PI).sin();
                let band = (s * 13.0 + l.a * 19.0 + h.seed).sin();
                let root = h.root * (1.0 - s / 0.14).clamp(0.0, 1.0);
                0.32 + l.light + 0.42 * bulge + 0.22 * h.shine * band + 0.09 * (u * 17.0 + l.a * 40.0).sin() - root
                    + (r(9.0) - 0.5) * 0.18
            };
            let alpha = if stray { 0.55 } else { 0.85 };
            let w = h.width * (0.5 + r(10.0)) * size;
            hair(&mut out.p, &line, |k| {
                let c = ramp(&h.colors, tone(ats[k]));
                (w * (1.0 - 0.75 * (k as f64 / STEPS as f64).powi(3)), c.0.map(|v| v * 255.0), alpha)
            });
        };
        let bed = |i: usize, out: &mut Layer| {
            // A dark bed below each lock closes the gaps and sets it off from the ones behind.
            let l = &locks[i];
            let half = (l.b - l.a) / 2.0 + 0.012;
            let side = |sign: f64| {
                (0..=30).map(move |k| k as f64 / 30.0).map(move |s| {
                    let u = (l.a + l.b) / 2.0 + sign * half * gather(s);
                    let s = s * l.len;
                    place(l, u, s) + blow(l, 0.0, s)
                })
            };
            let mut p = BezPath::new();
            for (k, q) in side(-1.0).chain(side(1.0).collect::<Vec<_>>().into_iter().rev()).enumerate() {
                let q = self.map(maps, q);
                if k == 0 { p.move_to(q) } else { p.line_to(q) }
            }
            p.close_path();
            if let Some(p) = skia_path(&p) {
                let paint = tiny_skia::Paint {
                    shader: Shader::SolidColor(h.colors[0].skia(1.0)),
                    anti_alias: true,
                    ..Default::default()
                };
                out.p.fill_path(&p, &paint, FillRule::Winding, Transform::identity(), None);
            }
        };
        if var == 0.0 {
            order.iter().for_each(|i| bed(*i, out));
        }
        for i in order {
            if var > 0.0 {
                bed(i, out);
            }
            members[i].iter().for_each(|m| draw(*m, false, out));
        }
        loose.iter().for_each(|m| draw(*m, true, out));
    }

    /// Lines that help to place things: thirds, or the golden section with its spiral centres.
    pub fn draw_guide(&self, golden: bool, out: &mut Pixmap) {
        let (w, h) = (out.width() as f32, out.height() as f32);
        let near = if golden { 0.381_966 } else { 1.0 / 3.0 };
        let mut rect = |x: f32, y: f32, w: f32, h: f32, c: [u8; 4]| {
            let mut paint = tiny_skia::Paint::default();
            paint.set_color_rgba8(c[0], c[1], c[2], c[3]);
            if let Some(r) = tiny_skia::Rect::from_xywh(x, y, w, h) {
                out.fill_rect(r, &paint, Transform::identity(), None);
            }
        };
        let t = (w.max(h) / 500.0).max(1.0);
        for f in [near, 1.0 - near] {
            for (d, c) in [(t, [0, 0, 0, 120]), (0.0, [255, 210, 60, 230])] {
                rect(w * f - t / 2.0 + d, 0.0, t, h, c);
                rect(0.0, h * f - t / 2.0 + d, w, t, c);
            }
        }
    }

    /// Bones on top of a finished picture.
    pub fn draw_bones(&self, out: &mut Pixmap) {
        for (b, m) in self.scene.bones.iter().zip(self.pose) {
            let s = Affine::scale(self.scale) * *m;
            let (h, t) = (s * b.head, s * b.tail);
            let d = t - h;
            let side = Vec2::new(-d.y, d.x) * 0.09;
            let mut p = BezPath::new();
            p.move_to(h);
            p.line_to(h + d * 0.18 + side);
            p.line_to(t);
            p.line_to(h + d * 0.18 - side);
            p.close_path();
            let Some(p) = skia_path(&p) else { continue };
            let mut paint = tiny_skia::Paint { anti_alias: true, ..Default::default() };
            paint.set_color_rgba8(255, 200, 40, 170);
            out.fill_path(&p, &paint, FillRule::Winding, Transform::identity(), None);
            paint.set_color_rgba8(20, 20, 20, 255);
            out.stroke_path(&p, &paint, &Stroke { width: 1.2, ..Default::default() }, Transform::identity(), None);
        }
    }
}

fn pt(p: Point) -> tiny_skia::Point {
    tiny_skia::Point::from_xy(p.x as f32, p.y as f32)
}

fn subpaths(p: &BezPath) -> Vec<BezPath> {
    let mut out: Vec<BezPath> = vec![];
    for e in p.elements() {
        if matches!(e, kurbo::PathEl::MoveTo(_)) || out.is_empty() {
            out.push(BezPath::new());
        }
        out.last_mut().unwrap().push(*e);
    }
    out
}

fn skia_path(p: &BezPath) -> Option<tiny_skia::Path> {
    // The rasterizer cannot work with coordinates that are far too large.
    let b = p.bounding_box();
    if ![b.x0, b.x1, b.y0, b.y1].iter().all(|v| v.abs() <= 2e6) {
        return None;
    }
    let mut b = PathBuilder::new();
    for e in p.elements() {
        use kurbo::PathEl::*;
        let f = |p: &Point| (p.x as f32, p.y as f32);
        match e {
            MoveTo(a) => b.move_to(f(a).0, f(a).1),
            LineTo(a) => b.line_to(f(a).0, f(a).1),
            QuadTo(a, c) => b.quad_to(f(a).0, f(a).1, f(c).0, f(c).1),
            CurveTo(a, c, d) => b.cubic_to(f(a).0, f(a).1, f(c).0, f(c).1, f(d).0, f(d).1),
            ClosePath => b.close(),
        }
    }
    b.finish()
}

fn sample(p: &BezPath, step: f64) -> Vec<Point> {
    let mut out = vec![];
    for seg in p.segments() {
        let n = (seg.arclen(0.5) / step).ceil().clamp(1.0, 400.0) as usize;
        if out.is_empty() {
            out.push(seg.start());
        }
        out.extend((1..=n).map(|i| seg.eval(i as f64 / n as f64)));
    }
    out
}

/// Draws one thin strand straight into the picture. Thousands of these are far quicker than filled outlines.
/// `at` gives width, colour (0 to 255) and opacity for every point of the line.
fn hair(out: &mut Pixmap, line: &[Point], at: impl Fn(usize) -> (f64, [f32; 4], f32)) {
    let (w, h) = (out.width() as i32, out.height() as i32);
    let data = out.data_mut();
    let mut from = at(0);
    for i in 1..line.len() {
        let to = at(i);
        let (p, q) = (line[i - 1], line[i]);
        let d = q - p;
        let len2 = d.hypot2();
        if len2 < 1e-9 {
            continue;
        }
        let n = Vec2::new(-d.y, d.x) / len2.sqrt();
        let reach = from.0.max(to.0) * 0.5 + 0.5;
        let y0 = ((p.y.min(q.y) - reach).floor() as i32).max(0);
        let y1 = ((p.y.max(q.y) + reach).ceil() as i32).min(h);
        let (bx0, bx1) = (p.x.min(q.x) - reach, p.x.max(q.x) + reach);
        for y in y0..y1 {
            let fy = y as f64 + 0.5 - p.y;
            let (mut x0, mut x1) = (bx0, bx1);
            if n.x.abs() > 1e-6 {
                let mid = p.x - fy * n.y / n.x;
                let half = reach / n.x.abs();
                x0 = x0.max(mid - half);
                x1 = x1.min(mid + half);
            }
            for x in (x0.floor() as i32).max(0)..(x1.ceil() as i32).min(w) {
                let v = Vec2::new(x as f64 + 0.5 - p.x, fy);
                // Every pixel belongs to exactly one piece of the line.
                let u = v.dot(d) / len2;
                if !(0.0..1.0).contains(&u) {
                    continue;
                }
                let width = from.0 + (to.0 - from.0) * u;
                let mut cover = (width * 0.5 + 0.5 - v.dot(n).abs()).clamp(0.0, 1.0);
                if width < 1.0 {
                    cover *= width / (width * 0.5 + 0.5);
                }
                let u = u as f32;
                let a = cover as f32 * (from.2 + (to.2 - from.2) * u) * (from.1[3] + (to.1[3] - from.1[3]) * u) / 255.0;
                if a < 0.002 {
                    continue;
                }
                let o = (y * w + x) as usize * 4;
                let alpha = (255.0 * a + data[o + 3] as f32 * (1.0 - a) + 0.5) as u8;
                for k in 0..3 {
                    let c = from.1[k] + (to.1[k] - from.1[k]) * u;
                    data[o + k] = ((c * a + data[o + k] as f32 * (1.0 - a) + 0.5) as u8).min(alpha);
                }
                data[o + 3] = alpha;
            }
        }
        from = to;
    }
}

/// A closed outline around a line whose width changes along the way.
fn ribbon(line: &[Point], width: impl Fn(usize) -> f64) -> Option<tiny_skia::Path> {
    let n = line.len();
    if n < 2 {
        return None;
    }
    let edge = |i: usize, sign: f64| {
        let d = line[(i + 1).min(n - 1)] - line[i.saturating_sub(1)];
        let l = d.hypot();
        let nrm = if l > 1e-9 { Vec2::new(-d.y, d.x) / l } else { Vec2::ZERO };
        pt(line[i] + nrm * (sign * width(i) * 0.5))
    };
    let mut b = PathBuilder::new();
    let s = edge(0, 1.0);
    b.move_to(s.x, s.y);
    for i in 1..n {
        let p = edge(i, 1.0);
        b.line_to(p.x, p.y);
    }
    for i in (0..n).rev() {
        let p = edge(i, -1.0);
        b.line_to(p.x, p.y);
    }
    b.close();
    b.finish()
}

pub fn rest_bounds(s: &Shape) -> Option<Rect> {
    match s {
        Shape::Geo(g) => (!g.path.elements().is_empty()).then(|| g.path.bounding_box()),
        Shape::Strands(h) => {
            let mut it = h.inner.iter().chain(&h.outer);
            let f = *it.next()?;
            Some(it.fold(Rect::from_points(f, f), |r, p| r.union_pt(*p)))
        }
        Shape::Group(v) => v.iter().filter_map(|s| rest_bounds(s)).reduce(|a, b| a.union(b)),
        Shape::Fx(c, fx) => {
            let b = rest_bounds(c)?;
            let at = |c: &Point, m: Affine| {
                (Affine::translate(c.to_vec2()) * m * Affine::translate(-c.to_vec2())).transform_rect_bbox(b)
            };
            Some(match fx {
                Fx::Move(x, y) => b + Vec2::new(x.at(0.0, 0.0), y.at(0.0, 0.0)),
                Fx::Rotate(a, c) => at(c, Affine::rotate(a.at(0.0, 0.0).to_radians())),
                Fx::Scale(x, y, c) => at(c, Affine::scale_non_uniform(x.at(0.0, 0.0), y.at(0.0, 0.0))),
                _ => b,
            })
        }
    }
}

/// Smallest box around everything that is not fully transparent.
pub fn painted(p: &Pixmap) -> Option<IntRect> {
    let w = p.width() as usize;
    let (mut x0, mut x1, mut y0, mut y1) = (usize::MAX, 0, usize::MAX, 0);
    for (y, row) in p.pixels().chunks_exact(w).enumerate() {
        if let Some(a) = row.iter().position(|c| c.alpha() > 0) {
            let b = row.iter().rposition(|c| c.alpha() > 0).unwrap();
            x0 = x0.min(a);
            x1 = x1.max(b);
            y0 = y0.min(y);
            y1 = y;
        }
    }
    (x0 != usize::MAX)
        .then(|| IntRect::from_xywh(x0 as i32, y0 as i32, (x1 - x0 + 1) as u32, (y1 - y0 + 1) as u32))
        .flatten()
}

fn put(out: &mut Layer, layer: &Layer, opacity: f64, blend: Blend) {
    let p = PixmapPaint { opacity: opacity as f32, blend_mode: blend.skia(), ..Default::default() };
    lay(&mut out.p, &layer.p, layer.x - out.x, layer.y - out.y, &p);
}

/// Lays the painted part of one picture on another.
fn lay(out: &mut Pixmap, top: &Pixmap, x: i32, y: i32, p: &PixmapPaint) {
    if let Some(r) = painted(top)
        && let Some(cut) = top.clone_rect(r)
    {
        out.draw_pixmap(r.x() + x, r.y() + y, cut.as_ref(), p, Transform::identity(), None);
    }
}

fn empty(like: &Pixmap) -> Pixmap {
    Pixmap::new(like.width(), like.height()).unwrap()
}

/// The binding closest to the shape wins, so this one replaces those outside of it.
fn bound<'a>(maps: &Maps<'a>, b: &'a Bind) -> Maps<'a> {
    let mut v: Maps = maps.iter().filter(|m| matches!(m, Map::Fixed(_))).cloned().collect();
    v.push(Map::Skin(b));
    v
}

fn mul(a: u8, b: u8) -> u8 {
    ((a as u32 * b as u32 + 127) / 255) as u8
}

fn keep_inside(l: &mut Pixmap, mask: &Pixmap) {
    for (p, m) in l.data_mut().as_chunks_mut::<4>().0.iter_mut().zip(mask.pixels()) {
        for v in p {
            *v = mul(*v, m.alpha());
        }
    }
}

/// Lays `top` over `base` without changing the outline of `base`.
fn cover(base: &mut Pixmap, mut top: Pixmap, blend: Blend) {
    let alpha: Vec<u8> = base.pixels().iter().map(|p| p.alpha()).collect();
    keep_inside(&mut top, base);
    lay(base, &top, 0, 0, &PixmapPaint { blend_mode: blend.skia(), ..Default::default() });
    for (p, a) in base.data_mut().as_chunks_mut::<4>().0.iter_mut().zip(alpha) {
        p[3] = a;
        for v in &mut p[..3] {
            *v = (*v).min(a);
        }
    }
}

fn tinted(l: &Pixmap, c: Rgba) -> Pixmap {
    let mut out = l.clone();
    for p in out.pixels_mut() {
        let a = p.alpha() as f32 / 255.0 * c.0[3];
        let f = |i: usize| (c.0[i] * a * 255.0 + 0.5) as u8;
        let alpha = (a * 255.0 + 0.5) as u8;
        *p = PremultipliedColorU8::from_rgba(f(0).min(alpha), f(1).min(alpha), f(2).min(alpha), alpha).unwrap();
    }
    out
}

fn noise(x: u32, y: u32, seed: u32) -> f32 {
    let mut h = x.wrapping_mul(0x9E37_79B1) ^ y.wrapping_mul(0x85EB_CA77) ^ seed.wrapping_mul(0xC2B2_AE3D);
    h = (h ^ (h >> 15)).wrapping_mul(0x2C1B_3C6D);
    h = (h ^ (h >> 12)).wrapping_mul(0x297A_2D39);
    ((h ^ (h >> 15)) & 0xffff) as f32 / 65535.0
}

fn grain(l: &mut Layer, amount: f64, size: f64, seed: f64) {
    let seed = (hash(seed) * u32::MAX as f64) as u32;
    let w = l.p.width();
    let (ox, oy) = (l.x as u32, l.y as u32);
    for (i, p) in l.p.data_mut().as_chunks_mut::<4>().0.iter_mut().enumerate() {
        if p[3] == 0 {
            continue;
        }
        let (x, y) = (i as u32 % w + ox, i as u32 / w + oy);
        let n = noise((x as f64 / size) as u32, (y as f64 / size) as u32, seed);
        let k = 1.0 + (n - 0.5) * 2.0 * amount as f32;
        let a = p[3] as f32;
        for v in &mut p[..3] {
            *v = (*v as f32 * k + 0.5).clamp(0.0, a) as u8;
        }
    }
}

/// Soft blur. Large radii work on a smaller copy, and a little noise hides colour steps.
fn blur(l: &mut Pixmap, radius: f64) {
    if radius < 0.3 {
        return;
    }
    let Some(r) = painted(l) else { return };
    let (w, h) = (l.width() as i32, l.height() as i32);
    let pad = (radius * 2.6).ceil() as i32 + 2;
    let (x0, y0) = ((r.x() - pad).max(0), (r.y() - pad).max(0));
    let (x1, y1) = ((r.right() + pad).min(w), (r.bottom() + pad).min(h));
    let f = ((radius / 5.0).floor() as i32).max(1);
    let (cw, ch) = (((x1 - x0 + f - 1) / f) as usize, ((y1 - y0 + f - 1) / f) as usize);
    let mut a = vec![[0f32; 4]; cw * ch];
    let src = l.data();
    for cy in 0..ch {
        for cx in 0..cw {
            let (mut s, mut n) = ([0f32; 4], 0f32);
            for y in (y0 + cy as i32 * f)..(y0 + (cy as i32 + 1) * f).min(y1) {
                for x in (x0 + cx as i32 * f)..(x0 + (cx as i32 + 1) * f).min(x1) {
                    let o = (y * w + x) as usize * 4;
                    for k in 0..4 {
                        s[k] += src[o + k] as f32;
                    }
                    n += 1.0;
                }
            }
            a[cy * cw + cx] = s.map(|v| v / n);
        }
    }
    // Three box passes come close to a Gaussian with sigma = radius / 2.
    let half = ((radius / f as f64 / 2.0).powi(2) + 1.0 / 12.0).sqrt() - 1.0 / 12f64.sqrt();
    let mut b = vec![[0f32; 4]; a.len()];
    for _ in 0..3 {
        box_pass(&a, &mut b, cw, ch, half as f32);
        box_pass(&b, &mut a, ch, cw, half as f32);
    }
    let data = l.data_mut();
    for y in y0..y1 {
        for x in x0..x1 {
            let g = |v: i32, o: i32, n: usize| {
                let c = ((v - o) as f32 + 0.5) / f as f32 - 0.5;
                let c = c.clamp(0.0, (n - 1) as f32);
                let i = (c as usize).min(n.saturating_sub(2));
                (i, (i + 1).min(n - 1), c - i as f32)
            };
            let (ax, bx, tx) = g(x, x0, cw);
            let (ay, by, ty) = g(y, y0, ch);
            let d = noise(x as u32, y as u32, 7);
            let mut v = [0f32; 4];
            for (k, v) in v.iter_mut().enumerate() {
                let top = a[ay * cw + ax][k] * (1.0 - tx) + a[ay * cw + bx][k] * tx;
                let low = a[by * cw + ax][k] * (1.0 - tx) + a[by * cw + bx][k] * tx;
                *v = top * (1.0 - ty) + low * ty;
            }
            let o = (y * w + x) as usize * 4;
            let alpha = (v[3] + d).floor().min(255.0);
            for k in 0..3 {
                data[o + k] = (v[k] + d).floor().min(alpha) as u8;
            }
            data[o + 3] = alpha as u8;
        }
    }
}

/// Averages along rows and writes the result turned by 90 degrees.
fn box_pass(src: &[[f32; 4]], dst: &mut [[f32; 4]], w: usize, h: usize, half: f32) {
    let whole = half.floor() as i32;
    let part = half - whole as f32;
    let size = 2.0 * half + 1.0;
    for y in 0..h {
        let row = &src[y * w..(y + 1) * w];
        let at = |i: i32| row[i.clamp(0, w as i32 - 1) as usize];
        let mut sum = [0f32; 4];
        for i in -whole..=whole {
            let p = at(i);
            for k in 0..4 {
                sum[k] += p[k];
            }
        }
        for x in 0..w as i32 {
            let (l, r) = (at(x - whole - 1), at(x + whole + 1));
            dst[x as usize * h + y] = std::array::from_fn(|k| (sum[k] + part * (l[k] + r[k])) / size);
            let out = at(x - whole);
            for k in 0..4 {
                sum[k] += r[k] - out[k];
            }
        }
    }
}
