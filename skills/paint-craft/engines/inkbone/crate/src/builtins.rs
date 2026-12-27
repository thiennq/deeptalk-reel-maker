//! Every function a script can call.

use crate::eval::{Interp, Value};
use crate::parse::{Res, err};
use crate::render::rest_bounds;
use crate::scene::*;
use kurbo::{Affine, BezPath, Point, Shape as _};
use std::sync::Arc;

/// Name and parameters. A `?` marks what may be left out.
const TABLE: &[(&str, &str)] = &[
    // page and scene
    ("canvas", "width height background?"),
    ("pixel", "size? colors? dither? outline?"),
    ("draw", "shape name? z?"),
    // shapes
    ("rect", "x y width height round?"),
    ("circle", "x y r"),
    ("ellipse", "x y rx ry"),
    ("poly", "points round?"),
    ("path", "d"),
    ("curve", "points closed?"),
    ("group", "shapes"),
    ("strands", "inner outer count? width? colors? locks? wave? stray? gather? shine? root? seed? sway? variety?"),
    // paint
    ("fill", "shape paint"),
    ("stroke", "shape paint width?"),
    ("brush", "shape paint width? start? end?"),
    ("linear", "from to? colors?"),
    ("radial", "center? r? colors?"),
    ("rgb", "r g b a?"),
    ("hsl", "h s l a?"),
    ("mix", "a b t?"),
    ("fade", "color alpha"),
    // looks
    ("opacity", "shape v"),
    ("blend", "shape mode"),
    ("blur", "shape r"),
    ("glow", "shape r color strength?"),
    ("shadow", "shape x y r color?"),
    ("clip_to", "shape other"),
    ("inside", "shape other mode?"),
    ("shade", "shape paint mode?"),
    ("grain", "shape amount? size? seed?"),
    // place
    ("move", "shape x y?"),
    ("rot", "shape angle at?"),
    ("scale", "shape x y? at?"),
    ("mirror", "shape x"),
    // skeleton
    ("bone", "name head tail parent?"),
    ("bind", "shape bones sharpness?"),
    ("clip", "name duration fps? loop?"),
    ("pose", "bone rot? x? y? scale_x? scale_y?"),
    ("ik", "bones to bend?"),
    ("aim", "bone rot?"),
    ("chain", "bones wind? gust? gusts? stiffness? damping? inertia? soften?"),
    // animated values
    ("keys", "keys ease?"),
    ("sine", "lo hi cycles? phase?"),
    ("noise", "lo hi cycles? seed?"),
    // numbers and lists
    ("sin", "x"),
    ("cos", "x"),
    ("tan", "x"),
    ("atan2", "y x"),
    ("sqrt", "x"),
    ("abs", "x"),
    ("floor", "x"),
    ("round", "x"),
    ("rad", "degrees"),
    ("min", "a b"),
    ("max", "a b"),
    ("clamp", "x lo hi"),
    ("lerp", "a b t"),
    ("rand", "seed lo? hi?"),
    ("range", "a b? step?"),
    ("len", "list"),
    ("join", "a b"),
    ("polar", "center r degrees"),
    ("along", "points t"),
];

pub fn exists(name: &str) -> bool {
    TABLE.iter().any(|t| t.0 == name)
}

pub fn names<'a>() -> impl Iterator<Item = &'a str> {
    TABLE.iter().map(|t| t.0)
}

/// `, did you mean ...?` for a mistyped name.
pub fn hint<'a>(name: &str, known: impl Iterator<Item = &'a str>) -> String {
    let distance = |a: &str, b: &str| {
        let b: Vec<char> = b.chars().collect();
        let mut row: Vec<usize> = (0..=b.len()).collect();
        for (i, ca) in a.chars().enumerate() {
            let mut left = i + 1;
            for (j, cb) in b.iter().enumerate() {
                let v = (row[j] + (ca != *cb) as usize).min(row[j + 1] + 1).min(left + 1);
                row[j] = left;
                left = v;
            }
            row[b.len()] = left;
        }
        row[b.len()]
    };
    if name.len() > 40 {
        return String::new();
    }
    match known.map(|k| (distance(name, k), k)).min() {
        Some((d, k)) if d <= 1 + name.len() / 4 => format!(", did you mean `{k}`?"),
        _ => String::new(),
    }
}

struct Args {
    name: &'static str,
    params: Vec<&'static str>,
    v: Vec<Option<Value>>,
    line: usize,
}

type Points = Vec<Point>;

impl Args {
    fn bind(name: &str, pos: Vec<Value>, named: Vec<(String, Value)>, line: usize) -> Res<Args> {
        let (name, spec) = TABLE.iter().find(|t| t.0 == name).unwrap();
        let params: Vec<&str> = spec.split(' ').map(|p| p.trim_end_matches('?')).collect();
        let usage = || format!("{name}({})", spec.replace(' ', ", "));
        if pos.len() > params.len() {
            return err(line, format!("{name}: too many values. Usage: {}", usage()));
        }
        let mut v: Vec<Option<Value>> = pos.into_iter().map(Some).collect();
        v.resize_with(params.len(), || None);
        for (n, x) in named {
            let n = match (name, &*n) {
                (&"linear", "angle") => "from".to_string(),
                (&"range", "n") => "a".to_string(),
                _ => n,
            };
            let Some(i) = params.iter().position(|p| *p == n) else {
                return err(line, format!("{name} has no `{n}`. Usage: {}", usage()));
            };
            if v[i].is_some() {
                return err(line, format!("{name}: `{n}` is given twice. Usage: {}", usage()));
            }
            v[i] = Some(x);
        }
        for (i, p) in spec.split(' ').enumerate() {
            if !p.ends_with('?') && v[i].is_none() {
                return err(line, format!("{name}: `{p}` is missing. Usage: {}", usage()));
            }
        }
        Ok(Args { name, params, v, line })
    }
    fn fail<T>(&self, i: usize, want: &str) -> Res<T> {
        let found = match &self.v[i] {
            Some(Value::Str(s)) => format!("the text \"{}\"", s.chars().take(40).collect::<String>()),
            v => v.as_ref().map_or("nothing", |v| v.kind()).to_string(),
        };
        err(self.line, format!("{}: `{}` must be {want}, found {found}", self.name, self.params[i]))
    }
    fn say<T>(&self, msg: impl std::fmt::Display) -> Res<T> {
        err(self.line, format!("{}: {msg}", self.name))
    }
    fn num(&self, i: usize, default: f64) -> Res<f64> {
        match &self.v[i] {
            None => Ok(default),
            Some(Value::Num(n)) if n.is_finite() => {
                const FREE: [&str; 17] = [
                    "sin", "cos", "tan", "atan2", "sqrt", "abs", "floor", "round", "rad", "min", "max", "clamp",
                    "lerp", "rand", "mix", "noise", "strands",
                ];
                if n.abs() > LARGEST && !FREE.contains(&self.name) {
                    return self.say(format!("`{}` is far too large: {n}", self.params[i]));
                }
                Ok(*n)
            }
            Some(Value::Track(_)) => self.say(format!("`{}` cannot be animated", self.params[i])),
            _ => self.fail(i, "a finite number"),
        }
    }
    fn at_least(&self, i: usize, default: f64, low: f64) -> Res<f64> {
        let n = self.num(i, default)?;
        if n < low { self.say(format!("`{}` must be at least {low}, found {n}", self.params[i])) } else { Ok(n) }
    }
    fn val(&self, i: usize, default: f64) -> Res<Val> {
        match &self.v[i] {
            Some(Value::Track(t)) if t.dims() == 1 => Ok(Val::T(t.clone(), 0)),
            Some(Value::Track(_)) => self.fail(i, "a number or keys of single numbers"),
            _ => self.num(i, default).map(Val::C),
        }
    }
    fn text(&self, i: usize) -> Res<Option<&str>> {
        match &self.v[i] {
            None => Ok(None),
            Some(Value::Str(s)) => Ok(Some(s)),
            _ => self.fail(i, "text in quotes"),
        }
    }
    fn flag(&self, i: usize, default: bool) -> Res<bool> {
        match &self.v[i] {
            None => Ok(default),
            Some(Value::Bool(b)) => Ok(*b),
            _ => self.fail(i, "true or false"),
        }
    }
    fn point(&self, i: usize) -> Res<Option<Point>> {
        match &self.v[i] {
            None => Ok(None),
            Some(v) => as_point(v).map_or_else(|| self.fail(i, "a point (x, y)"), |p| Ok(Some(p))),
        }
    }
    fn points(&self, i: usize, least: usize) -> Res<Points> {
        let p: Option<Points> = match &self.v[i] {
            Some(Value::List(l)) => l.iter().map(as_point).collect(),
            _ => None,
        };
        match p {
            Some(p) if p.len() >= least => Ok(p),
            Some(p) => self.say(format!("needs at least {least} points, found {}", p.len())),
            None => self.fail(i, "a list of points [(x, y), ...]"),
        }
    }
    fn color(&self, i: usize, default: &str) -> Res<Rgba> {
        match &self.v[i] {
            None => Ok(Rgba::parse(default).unwrap()),
            Some(v) => as_color(v).map_or_else(|| self.fail(i, "a colour like \"#3a7\" or rgb(0.2, 0.5, 0.3)"), Ok),
        }
    }
    fn stops(&self, i: usize) -> Res<Stops> {
        const WANT: &str = "a list of colours, or of (position, colour)";
        let Some(Value::List(l)) = &self.v[i] else {
            return self.fail(i, WANT);
        };
        let n = l.len();
        if n == 0 {
            return self.fail(i, WANT);
        }
        let mut out: Stops = vec![];
        for (k, v) in l.iter().enumerate() {
            out.push(match v {
                Value::List(p) if p.len() == 2 => match (&p[0], as_color(&p[1])) {
                    (Value::Num(t), Some(c)) => (t.clamp(0.0, 1.0), c),
                    _ => {
                        return self.say(format!("colour stop {} must be (position, colour)", k + 1));
                    }
                },
                _ => match as_color(v) {
                    Some(c) => (k as f64 / (n - 1).max(1) as f64, c),
                    None => return self.say(format!("stop {} is not a colour", k + 1)),
                },
            });
        }
        out.sort_by(|a, b| a.0.total_cmp(&b.0));
        Ok(out)
    }
    fn paint(&self, i: usize) -> Res<Paint> {
        match &self.v[i] {
            Some(Value::Paint(p)) => Ok((**p).clone()),
            Some(v) => match as_color(v) {
                Some(c) => Ok(Paint::Solid(c)),
                None => self.fail(i, "a colour like \"#3a7\", linear(...) or radial(...)"),
            },
            None => self.fail(i, "a colour"),
        }
    }
    fn shape(&self, i: usize) -> Res<Arc<Shape>> {
        match &self.v[i] {
            Some(Value::Shape(s)) => Ok(s.clone()),
            Some(Value::List(l)) => Ok(Arc::new(Shape::Group(self.shapes(l)?))),
            _ => self.fail(i, "a shape or a list of shapes"),
        }
    }
    fn shapes(&self, l: &[Value]) -> Res<Vec<Arc<Shape>>> {
        let mut out = vec![];
        for v in l {
            match v {
                Value::Shape(s) => out.push(s.clone()),
                Value::List(l) => out.extend(self.shapes(l)?),
                v => return self.say(format!("expected shapes, found {} in the list", v.kind())),
            }
            if out.len() > MANY {
                return self.say(format!("more than {MANY} shapes"));
            }
        }
        Ok(out)
    }
    fn blend(&self, i: usize) -> Res<Blend> {
        Ok(match self.text(i)? {
            None | Some("normal") => Blend::Normal,
            Some("multiply") => Blend::Multiply,
            Some("screen") => Blend::Screen,
            Some("overlay") => Blend::Overlay,
            Some("add") => Blend::Add,
            Some("softlight") => Blend::SoftLight,
            Some(m) => {
                return self
                    .say(format!("unknown mode \"{m}\", use normal, multiply, screen, overlay, add or softlight"));
            }
        })
    }
    fn bones(&self, i: usize, it: &Interp) -> Res<Vec<usize>> {
        let one = |v: &Value| match v {
            Value::Str(s) => match it.scene.bones.iter().position(|b| b.name == *s) {
                Some(i) => Ok(i),
                None => {
                    let h = hint(s, it.scene.bones.iter().map(|b| &*b.name));
                    self.say(format!("there is no bone \"{s}\" yet{h}"))
                }
            },
            _ => self.fail(i, "the name of a bone or a list of names"),
        };
        match &self.v[i] {
            Some(Value::List(l)) if !l.is_empty() => l.iter().map(one).collect(),
            Some(v) => Ok(vec![one(v)?]),
            None => self.fail(i, "a bone"),
        }
    }
    /// Bones that hang on each other, from the root to the tip.
    fn linked(&self, i: usize, it: &Interp) -> Res<Vec<usize>> {
        let ids = self.bones(i, it)?;
        for w in ids.windows(2) {
            if it.scene.bones[w[1]].parent != Some(w[0]) {
                let (a, b) = (&it.scene.bones[w[0]].name, &it.scene.bones[w[1]].name);
                return self.say(format!("\"{b}\" must have \"{a}\" as its parent"));
            }
        }
        Ok(ids)
    }
}

fn as_point(v: &Value) -> Option<Point> {
    match v {
        Value::List(l) => match l.as_slice() {
            [Value::Num(x), Value::Num(y)] if x.abs() <= LARGEST && y.abs() <= LARGEST => Some(Point::new(*x, *y)),
            _ => None,
        },
        _ => None,
    }
}

fn as_color(v: &Value) -> Option<Rgba> {
    match v {
        Value::Color(c) => Some(*c),
        Value::Str(s) => Rgba::parse(s),
        _ => None,
    }
}

fn geo(path: BezPath) -> Value {
    Value::Shape(Arc::new(Shape::Geo(Geo { path, fill: None, stroke: None, brush: None })))
}

/// Most shapes in one part.
const MANY: usize = 200_000;

/// Shared shapes count every time they appear, because each one is drawn.
fn within(s: &Shape, left: &mut usize) -> bool {
    if *left == 0 {
        return false;
    }
    *left -= 1;
    match s {
        Shape::Geo(_) | Shape::Strands(_) => true,
        Shape::Group(v) => v.iter().all(|s| within(s, left)),
        Shape::Fx(c, Fx::Inside(o, _) | Fx::Clip(o)) => within(c, left) && within(o, left),
        Shape::Fx(c, _) => within(c, left),
    }
}

/// Changes the paint of a shape. Inside a group only parts without any paint change.
fn repaint(s: &Arc<Shape>, direct: bool, f: &dyn Fn(&mut Geo)) -> Arc<Shape> {
    Arc::new(match &**s {
        Shape::Geo(g) => {
            let mut g = g.clone();
            if direct || (g.fill.is_none() && g.stroke.is_none() && g.brush.is_none()) {
                f(&mut g);
            }
            Shape::Geo(g)
        }
        Shape::Group(v) => Shape::Group(v.iter().map(|s| repaint(s, false, f)).collect()),
        Shape::Fx(c, fx) => match fx {
            Fx::Move(x, y) => Shape::Fx(repaint(c, direct, f), Fx::Move(x.clone(), y.clone())),
            Fx::Rotate(a, p) => Shape::Fx(repaint(c, direct, f), Fx::Rotate(a.clone(), *p)),
            Fx::Scale(x, y, p) => Shape::Fx(repaint(c, direct, f), Fx::Scale(x.clone(), y.clone(), *p)),
            Fx::Bind(b) => Shape::Fx(repaint(c, direct, f), Fx::Bind(b.clone())),
            _ => return s.clone(),
        },
        Shape::Strands(_) => return s.clone(),
    })
}

/// The shape under any `move`, `rot`, `scale` and `bind`.
fn core(s: &Shape) -> &Shape {
    match s {
        Shape::Fx(c, Fx::Move(..) | Fx::Rotate(..) | Fx::Scale(..) | Fx::Bind(_)) => core(c),
        s => s,
    }
}

fn finished(s: &Shape) -> bool {
    matches!(core(s), Shape::Fx(..) | Shape::Strands(_))
}

fn unpainted(s: &Shape) -> usize {
    match s {
        Shape::Geo(g) => (g.fill.is_none() && g.stroke.is_none() && g.brush.is_none()) as usize,
        Shape::Strands(_) => 0,
        Shape::Group(v) => v.iter().map(|s| unpainted(s)).sum(),
        Shape::Fx(c, Fx::Inside(o, _)) => unpainted(c) + unpainted(o),
        Shape::Fx(c, _) => unpainted(c),
    }
}

fn rounded(p: &[Point], r: f64) -> BezPath {
    let mut out = BezPath::new();
    let n = p.len();
    for i in 0..n {
        let (a, b, c) = (p[(i + n - 1) % n], p[i], p[(i + 1) % n]);
        let cut = |q: Point| {
            let d = q - b;
            b + d * (r / d.hypot().max(1e-9)).min(0.5)
        };
        if r <= 0.0 {
            if i == 0 {
                out.move_to(b)
            } else {
                out.line_to(b)
            }
            continue;
        }
        if i == 0 {
            out.move_to(cut(a))
        } else {
            out.line_to(cut(a))
        }
        out.quad_to(b, cut(c));
    }
    out.close_path();
    out
}

fn smooth(p: &[Point], closed: bool) -> BezPath {
    let n = p.len() as isize;
    let g = |i: isize| {
        if closed { p[i.rem_euclid(n) as usize] } else { p[i.clamp(0, n - 1) as usize] }
    };
    let mut out = BezPath::new();
    out.move_to(p[0]);
    for i in 0..(if closed { n } else { n - 1 }) {
        let (a, b, c, d) = (g(i - 1), g(i), g(i + 1), g(i + 2));
        out.curve_to(b + (c - a) / 6.0, c - (d - b) / 6.0, c);
    }
    if closed {
        out.close_path();
    }
    out
}

pub fn call(it: &mut Interp, name: &str, pos: Vec<Value>, named: Vec<(String, Value)>, line: usize) -> Res<Value> {
    // group(a, b, c) and group([a, b, c]) both work.
    let pos = if name == "group" && pos.len() != 1 { vec![Value::list(pos)] } else { pos };
    let a = Args::bind(name, pos, named, line)?;
    let fx = |f: Fx| -> Res<Value> {
        if !matches!(f, Fx::Move(..) | Fx::Rotate(..) | Fx::Scale(..) | Fx::Bind(_))
            && matches!(core(&*a.shape(0)?), Shape::Fx(_, Fx::Blend(_)))
        {
            return a.say("put blend(...) after the other looks, here it would have no effect");
        }
        Ok(Value::Shape(Arc::new(Shape::Fx(a.shape(0)?, f))))
    };
    let center = |i: usize| -> Res<Point> {
        Ok(match a.point(i)? {
            Some(p) => p,
            None => rest_bounds(&*a.shape(0)?).map_or(Point::ZERO, |b| b.center()),
        })
    };
    let one = |f: fn(f64) -> f64| -> Res<Value> { Ok(Value::Num(f(a.num(0, 0.0)?))) };
    Ok(match name {
        "canvas" => {
            let (w, h) = (a.num(0, 0.0)?, a.num(1, 0.0)?);
            if !(1.0..=8192.0).contains(&w) || !(1.0..=8192.0).contains(&h) {
                return a.say("width and height must be between 1 and 8192");
            }
            it.scene.width = w.round();
            it.scene.height = h.round();
            it.scene.background = if a.v[2].is_some() { Some(a.paint(2)?) } else { None };
            Value::None
        }
        "pixel" => {
            let size = a.num(0, 4.0)?;
            if !(1.0..=256.0).contains(&size) {
                return a.say("`size` must be between 1 and 256");
            }
            let palette: Vec<Rgba> = match &a.v[1] {
                Some(Value::List(_)) => a.stops(1)?.into_iter().map(|s| s.1).collect(),
                _ => vec![],
            };
            let colors = if palette.is_empty() { a.num(1, 24.0)? } else { palette.len() as f64 };
            if !(2.0..=256.0).contains(&colors) {
                return a.say("use 2 to 256 colours");
            }
            let outline = if a.v[3].is_some() { Some(a.color(3, "#000")?) } else { None };
            let dither = a.num(2, 0.0)?.clamp(0.0, 1.0);
            it.scene.pixel = Some(PixelLook { size, colors: colors as usize, palette, dither, outline });
            Value::None
        }
        "draw" => {
            let shape = a.shape(0)?;
            let n = it.scene.draws.len() + 1;
            let name = a.text(1)?.map_or_else(|| format!("part {n} (line {line})"), str::to_string);
            if !within(&shape, &mut { MANY }) {
                return a.say(format!("more than {MANY} shapes"));
            }
            let bare = unpainted(&shape);
            if bare > 0 {
                it.scene.warnings.push(format!(
                    "\"{name}\" contains {bare} shape{} without fill, stroke or brush, nothing appears there",
                    if bare == 1 { "" } else { "s" }
                ));
            }
            it.scene.draws.push(Draw { shape, name, z: a.num(2, 0.0)? });
            Value::None
        }

        "rect" => {
            let (x, y, w, h) = (a.num(0, 0.0)?, a.num(1, 0.0)?, a.num(2, 0.0)?, a.num(3, 0.0)?);
            let r = kurbo::Rect::new(x, y, x + w, y + h).abs();
            let round = a.at_least(4, 0.0, 0.0)?;
            geo(if round > 0.0 { r.to_rounded_rect(round).to_path(0.05) } else { r.to_path(0.05) })
        }
        "circle" => geo(kurbo::Circle::new((a.num(0, 0.0)?, a.num(1, 0.0)?), a.at_least(2, 0.0, 0.0)?).to_path(0.05)),
        "ellipse" => {
            let r = (a.at_least(2, 0.0, 0.0)?, a.at_least(3, 0.0, 0.0)?);
            geo(kurbo::Ellipse::new((a.num(0, 0.0)?, a.num(1, 0.0)?), r, 0.0).to_path(0.05))
        }
        "poly" => geo(rounded(&a.points(0, 3)?, a.at_least(1, 0.0, 0.0)?)),
        "path" => match BezPath::from_svg(a.text(0)?.unwrap_or("")) {
            Ok(p) if p.is_finite() && !p.elements().is_empty() => {
                let b = p.bounding_box();
                if b.x0.min(b.y0) < -LARGEST || b.x1.max(b.y1) > LARGEST {
                    return a.say("the path is far too large");
                }
                geo(p)
            }
            Ok(_) => return a.say("the path is empty"),
            Err(e) => return a.say(format!("not a valid SVG path: {e}")),
        },
        "curve" => geo(smooth(&a.points(0, 2)?, a.flag(1, false)?)),
        "group" => Value::Shape(a.shape(0)?),
        "strands" => {
            let count = a.at_least(2, 1500.0, 1.0)?;
            if count > 100_000.0 {
                return a.say("too many strands, use at most 100000");
            }
            it.count(count as usize, line)?;
            let colors = if a.v[4].is_some() {
                a.stops(4)?.into_iter().map(|s| s.1).collect()
            } else {
                vec![Rgba::parse("#3a2618").unwrap(), Rgba::parse("#d9a066").unwrap()]
            };
            let locks = a.at_least(5, 9.0, 1.0)?;
            if locks > 200.0 {
                return a.say("use at most 200 locks");
            }
            Value::Shape(Arc::new(Shape::Strands(Strands {
                inner: a.points(0, 2)?,
                outer: a.points(1, 2)?,
                count: count as usize,
                width: a.at_least(3, 1.6, 0.0)?,
                colors,
                locks: locks as usize,
                wave: a.num(6, 3.0)?,
                stray: a.num(7, 0.04)?.clamp(0.0, 1.0),
                gather: a.num(8, 0.95)?.clamp(0.0, 1.0),
                shine: a.num(9, 1.0)?,
                root: a.num(10, 0.3)?,
                seed: a.num(11, 1.0)?,
                sway: a.at_least(12, 0.0, 0.0)?.min(2000.0),
                variety: a.num(13, 0.5)?.clamp(0.0, 1.0),
            })))
        }

        "fill" | "stroke" | "brush" | "clip_to" if !within(&*a.shape(0)?, &mut { MANY }) => {
            return a.say(format!("more than {MANY} shapes"));
        }
        // Paint belongs on the bare shape. After a blur or a glow it would silently do nothing.
        "fill" | "stroke" | "brush" if finished(&*a.shape(0)?) => {
            return a.say("must come before blur, glow, shade, opacity and the like, and does not work on strands");
        }
        "fill" => {
            let p = a.paint(1)?;
            Value::Shape(repaint(&a.shape(0)?, true, &|g| g.fill = Some(p.clone())))
        }
        "stroke" => {
            let (p, w) = (a.paint(1)?, a.at_least(2, 2.0, 0.0)?);
            Value::Shape(repaint(&a.shape(0)?, true, &|g| g.stroke = Some((p.clone(), w))))
        }
        "brush" => {
            let (p, w) = (a.paint(1)?, a.at_least(2, 6.0, 0.0)?);
            let (s, e) = (a.num(3, 1.0)?.clamp(0.0, 1.0), a.num(4, 1.0)?.clamp(0.0, 1.0));
            Value::Shape(repaint(&a.shape(0)?, true, &|g| g.brush = Some((p.clone(), w, s, e))))
        }
        "linear" => Value::Paint(Arc::new(match (&a.v[0], &a.v[1], &a.v[2]) {
            (Some(Value::Num(_)), Some(_), None) => Paint::LinearBox(a.num(0, 0.0)?, a.stops(1)?),
            (Some(Value::Num(_)), None, Some(_)) => Paint::LinearBox(a.num(0, 0.0)?, a.stops(2)?),
            (Some(Value::List(_)), Some(_), Some(_)) => {
                Paint::Linear(a.point(0)?.unwrap(), a.point(1)?.unwrap(), a.stops(2)?)
            }
            _ => return a.say("use linear(angle, colors) or linear((x0, y0), (x1, y1), colors)"),
        })),
        "radial" => Value::Paint(Arc::new(match (&a.v[0], &a.v[1], &a.v[2]) {
            (Some(_), None, None) => Paint::RadialBox(Point::new(0.5, 0.5), 0.5, a.stops(0)?),
            (None, None, Some(_)) => Paint::RadialBox(Point::new(0.5, 0.5), 0.5, a.stops(2)?),
            (Some(_), Some(_), Some(_)) => Paint::Radial(a.point(0)?.unwrap(), a.at_least(1, 0.0, 0.0)?, a.stops(2)?),
            _ => return a.say("use radial(colors) or radial((x, y), r, colors)"),
        })),
        "rgb" => {
            let c = |i, d| a.num(i, d).map(|v| v.clamp(0.0, 1.0) as f32);
            Value::Color(Rgba([c(0, 0.0)?, c(1, 0.0)?, c(2, 0.0)?, c(3, 1.0)?]))
        }
        "hsl" => {
            let (h, s, l) = (a.num(0, 0.0)? / 30.0, a.num(1, 0.0)?.clamp(0.0, 1.0), a.num(2, 0.0)?.clamp(0.0, 1.0));
            let f = |n: f64| {
                let k = (n + h).rem_euclid(12.0);
                (l - s * l.min(1.0 - l) * (k - 3.0).min(9.0 - k).clamp(-1.0, 1.0)) as f32
            };
            Value::Color(Rgba([f(0.0), f(8.0), f(4.0), a.num(3, 1.0)?.clamp(0.0, 1.0) as f32]))
        }
        "mix" => Value::Color(a.color(0, "")?.mix(a.color(1, "")?, a.num(2, 0.5)?)),
        "fade" => {
            let mut c = a.color(0, "")?;
            c.0[3] *= a.num(1, 1.0)?.clamp(0.0, 1.0) as f32;
            Value::Color(c)
        }

        "opacity" => return fx(Fx::Opacity(a.val(1, 1.0)?)),
        "blend" => return fx(Fx::Blend(a.blend(1)?)),
        "blur" => return fx(Fx::Blur(a.val(1, 0.0)?)),
        "glow" => return fx(Fx::Glow(a.val(1, 0.0)?, a.color(2, "")?, a.val(3, 1.0)?)),
        "shadow" => {
            return fx(Fx::Shadow(a.num(1, 0.0)?, a.num(2, 0.0)?, a.at_least(3, 0.0, 0.0)?, a.color(4, "#0008")?));
        }
        // The stencil only gives its outline, so it needs no paint of its own.
        "clip_to" => {
            let solid = Paint::Solid(Rgba([1.0; 4]));
            return fx(Fx::Clip(repaint(&a.shape(1)?, false, &|g| g.fill = Some(solid.clone()))));
        }
        "inside" => return fx(Fx::Inside(a.shape(1)?, a.blend(2)?)),
        "shade" => return fx(Fx::Shade(a.paint(1)?, a.blend(2)?)),
        "grain" => {
            return fx(Fx::Grain(a.num(1, 0.08)?, a.at_least(2, 1.0, 0.0)?, a.num(3, 1.0)?));
        }

        "move" => {
            if let (Some(Value::Track(t)), None) = (&a.v[1], &a.v[2])
                && t.dims() == 2
            {
                return fx(Fx::Move(Val::T(t.clone(), 0), Val::T(t.clone(), 1)));
            }
            return fx(Fx::Move(a.val(1, 0.0)?, a.val(2, 0.0)?));
        }
        "rot" => return fx(Fx::Rotate(a.val(1, 0.0)?, center(2)?)),
        "scale" => {
            let x = a.val(1, 1.0)?;
            let y = if a.v[2].is_some() { a.val(2, 1.0)? } else { x.clone() };
            return fx(Fx::Scale(x, y, center(3)?));
        }
        "mirror" => {
            return fx(Fx::Scale(Val::C(-1.0), Val::C(1.0), Point::new(a.num(1, 0.0)?, 0.0)));
        }

        "bone" => {
            let name = a.text(0)?.unwrap().to_string();
            if it.scene.bones.iter().any(|b| b.name == name) {
                return a.say(format!("there already is a bone \"{name}\""));
            }
            let parent = if a.v[3].is_some() { Some(a.bones(3, it)?[0]) } else { None };
            let (head, tail) = (a.point(1)?.unwrap(), a.point(2)?.unwrap());
            if head.distance(tail) < 0.5 {
                return a.say(format!("\"{name}\" has no length, head and tail are the same point"));
            }
            if it.scene.bones.len() >= 1000 {
                return a.say("more than 1000 bones");
            }
            it.scene.bones.push(Bone { name, parent, head, tail });
            Value::None
        }
        "bind" => {
            let bones = a.bones(1, it)?;
            return fx(Fx::Bind(Bind { bones, sharpness: a.num(2, 4.0)?.clamp(0.5, 40.0) }));
        }
        "clip" => {
            if let Some(Value::Shape(_)) = a.v[0] {
                return a.say("starts an animation. To cut a shape use clip_to(shape, by)");
            }
            let name = a.text(0)?.unwrap().to_string();
            if it.scene.clips.iter().any(|c| c.name == name) {
                return a.say(format!("there already is a clip \"{name}\""));
            }
            let (duration, fps) = (a.num(1, 1.0)?, a.num(2, 24.0)?);
            if !(0.01..=60.0).contains(&duration) || !(1.0..=120.0).contains(&fps) {
                return a.say("duration must be 0.01 to 60 seconds and fps 1 to 120");
            }
            it.open_clip = true;
            // A whole number of frames fills the clip exactly.
            let fps = (duration * fps).round().max(1.0) / duration;
            it.scene.clips.push(Clip { name, duration, fps, looped: a.flag(3, true)?, ..Default::default() });
            Value::None
        }
        "pose" => {
            let bones = a.bones(0, it)?;
            for bone in bones {
                let p = Pose {
                    bone,
                    rot: a.val(1, 0.0)?,
                    x: a.val(2, 0.0)?,
                    y: a.val(3, 0.0)?,
                    sx: a.val(4, 1.0)?,
                    sy: a.val(5, 1.0)?,
                };
                it.clip().poses.push(p);
            }
            Value::None
        }
        "ik" => {
            let bones = a.linked(0, it)?;
            if bones.len() < 2 {
                return a.say("needs at least two bones, for example [\"upper\", \"fore\"]");
            }
            let (x, y) = match &a.v[1] {
                Some(Value::Track(t)) if t.dims() == 2 => (Val::T(t.clone(), 0), Val::T(t.clone(), 1)),
                Some(v) if as_point(v).is_some() => {
                    let p = as_point(v).unwrap();
                    (Val::C(p.x), Val::C(p.y))
                }
                _ => {
                    return a.fail(1, "a point or keys of points: keys([(0, (10, 20)), (1, (30, 40))])");
                }
            };
            // Without a wish the joint keeps bending the way it was drawn.
            let (p, q) = (&it.scene.bones[bones[0]], &it.scene.bones[bones[1]]);
            let drawn = (p.tail - p.head).cross(q.tail - q.head);
            let bend = if a.num(2, drawn)? < 0.0 { -1.0 } else { 1.0 };
            if it.clip().iks.iter().any(|i| i.bones == bones) {
                it.scene.warnings.push(format!("line {line}: a second ik for the same bones, the last one wins"));
            }
            it.clip().iks.push(Ik { bones, x, y, bend });
            Value::None
        }
        "aim" => {
            for bone in a.bones(0, it)? {
                let rot = a.val(1, 0.0)?;
                it.clip().aims.push(Aim { bone, rot });
            }
            Value::None
        }
        "chain" => {
            let bones = a.linked(0, it)?;
            let c = Chain {
                bones,
                wind: a.point(1)?.unwrap_or(Point::ZERO),
                gust: a.num(2, 0.8)?,
                gusts: a.at_least(3, 1.0, 1.0)?,
                stiffness: a.at_least(4, 40.0, 0.0)?.min(2000.0),
                damping: a.at_least(5, 5.0, 0.2)?.min(100.0),
                inertia: a.num(6, 1.0)?,
                soften: a.num(7, 0.8)?.clamp(0.05, 2.0),
            };
            it.clip().chains.push(c);
            Value::None
        }

        "keys" => {
            let Some(Value::List(l)) = &a.v[0] else {
                return a.fail(0, "a list of (time, value)");
            };
            let mut out: Vec<(f64, Vec<f64>)> = vec![];
            for (i, k) in l.iter().enumerate() {
                let pair = match k {
                    Value::List(p) if p.len() == 2 => match (&p[0], &p[1]) {
                        (Value::Num(t), Value::Num(v)) => Some((*t, vec![*v])),
                        (Value::Num(t), v) => as_point(v).map(|p| (*t, vec![p.x, p.y])),
                        _ => None,
                    },
                    _ => None,
                };
                let Some(p) = pair else {
                    return a.say(format!("key {} must be (seconds, number) or (seconds, (x, y))", i + 1));
                };
                if p.1.iter().chain([&p.0]).any(|v| v.abs() > LARGEST || v.is_nan()) {
                    return a.say(format!("key {} is far too large", i + 1));
                }
                if let Some(l) = out.last() {
                    if l.0 >= p.0 {
                        return a.say(format!("the times must rise, but {} follows {}", p.0, l.0));
                    }
                    if l.1.len() != p.1.len() {
                        return a.say("all keys must be numbers, or all must be points");
                    }
                }
                out.push(p);
            }
            if out.is_empty() {
                return a.say("needs at least one key");
            }
            let ease = match a.text(1)? {
                None | Some("smooth") => Ease::Smooth,
                Some("linear") => Ease::Linear,
                Some("in") => Ease::In,
                Some("out") => Ease::Out,
                Some("step") => Ease::Step,
                Some("back") => Ease::Back,
                Some("flow") => Ease::Flow,
                Some(e) => {
                    return a.say(format!("unknown ease \"{e}\", use smooth, linear, in, out, step, back or flow"));
                }
            };
            Value::Track(Arc::new(Track::Keys(out, ease)))
        }
        "sine" | "noise" => {
            let (lo, hi, cycles, last) = (a.num(0, 0.0)?, a.num(1, 0.0)?, a.num(2, 1.0)?, a.num(3, 0.0)?);
            Value::Track(Arc::new(if name == "sine" {
                Track::Sine { lo, hi, cycles, phase: last }
            } else {
                Track::Noise { lo, hi, cycles, seed: last }
            }))
        }

        "sin" => return one(f64::sin),
        "cos" => return one(f64::cos),
        "tan" => return one(f64::tan),
        "sqrt" => return one(|x| x.max(0.0).sqrt()),
        "abs" => return one(f64::abs),
        "floor" => return one(f64::floor),
        "round" => return one(f64::round),
        "rad" => return one(f64::to_radians),
        "atan2" => Value::Num(a.num(0, 0.0)?.atan2(a.num(1, 0.0)?)),
        "min" => Value::Num(a.num(0, 0.0)?.min(a.num(1, 0.0)?)),
        "max" => Value::Num(a.num(0, 0.0)?.max(a.num(1, 0.0)?)),
        "clamp" => Value::Num(a.num(0, 0.0)?.min(a.num(2, 0.0)?).max(a.num(1, 0.0)?)),
        "lerp" => {
            let t = a.num(2, 0.0)?;
            match (a.v[0].as_ref().and_then(as_point), a.v[1].as_ref().and_then(as_point)) {
                (Some(p), Some(q)) => Value::point(p.lerp(q, t)),
                _ => Value::Num(a.num(0, 0.0)? + (a.num(1, 0.0)? - a.num(0, 0.0)?) * t),
            }
        }
        "rand" => {
            let (lo, hi) = (a.num(1, 0.0)?, a.num(2, 1.0)?);
            Value::Num(lo + (hi - lo) * hash(a.num(0, 0.0)?))
        }
        "range" => {
            let (from, to) = if a.v[1].is_some() { (a.num(0, 0.0)?, a.num(1, 0.0)?) } else { (0.0, a.num(0, 0.0)?) };
            let step = a.num(2, 1.0)?;
            let n = ((to - from) / step - 1e-9).ceil().max(0.0);
            if step == 0.0 || n > 200_000.0 {
                return a.say("the list would be endless or too long");
            }
            it.count(n as usize, line)?;
            Value::list((0..n as usize).map(|i| Value::Num(from + i as f64 * step)).collect())
        }
        "len" => match &a.v[0] {
            Some(Value::List(l)) => Value::Num(l.len() as f64),
            _ => return a.fail(0, "a list"),
        },
        "join" => match (&a.v[0], &a.v[1]) {
            (Some(Value::List(x)), Some(Value::List(y))) => {
                it.count(x.len() + y.len(), line)?;
                Value::list(x.iter().chain(y.iter()).cloned().collect())
            }
            _ => return a.say("needs two lists"),
        },
        "polar" => {
            let p = a.point(0)?.unwrap();
            let (r, d) = (a.num(1, 0.0)?, a.num(2, 0.0)?.to_radians());
            Value::point((Affine::rotate(d) * Point::new(r, 0.0)) + p.to_vec2())
        }
        "along" => Value::point(spline(&a.points(0, 2)?, a.num(1, 0.0)?)),
        _ => return err(line, format!("`{name}` is not available")),
    })
}
