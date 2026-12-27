//! Runs a parsed script. The result is a `Scene`.

use crate::builtins;
use crate::parse::{Arg, Def, Expr, For, Kind, Res, Stmt, err, parse};
use crate::scene::*;
use kurbo::Point;
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Clone, Debug)]
pub enum Value {
    None,
    Num(f64),
    Bool(bool),
    Str(String),
    Color(Rgba),
    List(Arc<Vec<Value>>),
    Track(Arc<Track>),
    Paint(Arc<Paint>),
    Shape(Arc<Shape>),
}

impl Value {
    pub fn kind(&self) -> &'static str {
        match self {
            Value::None => "nothing",
            Value::Num(_) => "a number",
            Value::Bool(_) => "true/false",
            Value::Str(_) => "text",
            Value::Color(_) => "a colour",
            Value::List(_) => "a list",
            Value::Track(_) => "an animated value",
            Value::Paint(_) => "a gradient",
            Value::Shape(_) => "a shape",
        }
    }
    pub fn list(v: Vec<Value>) -> Value {
        Value::List(Arc::new(v))
    }
    pub fn point(p: Point) -> Value {
        Value::list(vec![Value::Num(p.x), Value::Num(p.y)])
    }
    fn truthy(&self) -> bool {
        match self {
            Value::Bool(b) => *b,
            Value::Num(n) => *n != 0.0,
            Value::None => false,
            Value::List(l) => !l.is_empty(),
            _ => true,
        }
    }
}

pub struct Interp {
    pub scene: Scene,
    /// The clip that `pose`, `ik` and `chain` currently write to. None: they apply to every clip.
    pub open_clip: bool,
    pub shared: Clip,
    globals: HashMap<String, Value>,
    locals: Vec<(String, Value)>,
    /// Where the locals of the running function begin.
    base: usize,
    defs: HashMap<String, Arc<Def>>,
    depth: usize,
    level: usize,
    steps: usize,
    items: usize,
}

const MAX_STEPS: usize = 5_000_000;

pub fn run(src: &str) -> Result<Scene, String> {
    let program = parse(src)?;
    let mut it = Interp {
        scene: Scene {
            width: 800.0,
            height: 800.0,
            background: None,
            draws: vec![],
            bones: vec![],
            clips: vec![],
            warnings: vec![],
            pixel: None,
        },
        open_clip: false,
        shared: Clip::default(),
        globals: HashMap::from([("pi".into(), Value::Num(std::f64::consts::PI))]),
        locals: vec![],
        base: 0,
        defs: HashMap::new(),
        depth: 0,
        level: 0,
        steps: 0,
        items: 0,
    };
    let mut own = vec![];
    collect_defs(&program, &mut own);
    program.iter().try_for_each(|s| known_calls(s, &own))?;
    for s in &program {
        it.stmt(s, true)?;
    }
    it.finish()
}

impl Interp {
    fn finish(mut self) -> Result<Scene, String> {
        if self.scene.draws.is_empty() {
            return Err("the script draws nothing: end a shape with `| draw()`".into());
        }
        self.scene.draws.sort_by(|a, b| a.z.total_cmp(&b.z));
        if self.scene.clips.is_empty() {
            let c = &self.shared;
            if !(c.poses.is_empty() && c.iks.is_empty() && c.aims.is_empty() && c.chains.is_empty()) {
                self.scene.warnings.push("pose, ik, aim or chain without a clip: add clip(\"idle\", 2)".into());
            }
            self.scene.clips.push(Clip { name: "still".into(), ..Default::default() });
        }
        for c in &mut self.scene.clips {
            c.poses.splice(0..0, self.shared.poses.iter().cloned());
            c.iks.splice(0..0, self.shared.iks.iter().cloned());
            c.aims.splice(0..0, self.shared.aims.iter().cloned());
            c.chains.splice(0..0, self.shared.chains.iter().cloned());
        }
        Ok(self.scene)
    }

    fn stmt(&mut self, s: &Stmt, top: bool) -> Res<Value> {
        match s {
            Stmt::Def(d) => {
                if builtins::exists(&d.name) {
                    return err(d.body.line, format!("`{}` is a built-in function, choose another name", d.name));
                }
                self.defs.insert(d.name.clone(), d.clone());
            }
            Stmt::Set(names, e) => {
                let v = self.eval(e)?;
                for (n, v) in self.unpack(names, v, e.line)? {
                    if top {
                        self.globals.insert(n, v);
                    } else {
                        self.locals.push((n, v));
                    }
                }
            }
            Stmt::Expr(e) => return self.eval(e),
        }
        Ok(Value::None)
    }

    fn unpack(&self, names: &[String], v: Value, line: usize) -> Res<Vec<(String, Value)>> {
        if let [n] = names {
            return Ok(vec![(n.clone(), v)]);
        }
        match v {
            Value::List(l) if l.len() == names.len() => Ok(names.iter().cloned().zip(l.iter().cloned()).collect()),
            Value::List(l) => err(line, format!("{} names for a list of {} values", names.len(), l.len())),
            v => err(line, format!("{} names need a list, found {}", names.len(), v.kind())),
        }
    }

    fn eval(&mut self, e: &Expr) -> Res<Value> {
        self.level += 1;
        let r = if self.level > 2000 { err(e.line, "the script is nested too deeply") } else { self.value(e) };
        self.level -= 1;
        r
    }

    fn value(&mut self, e: &Expr) -> Res<Value> {
        self.steps += 1;
        if self.steps > MAX_STEPS {
            return err(e.line, "the script takes too many steps");
        }
        let line = e.line;
        Ok(match &e.kind {
            Kind::Num(n) => Value::Num(*n),
            Kind::Str(s) => Value::Str(s.clone()),
            Kind::Bool(b) => Value::Bool(*b),
            Kind::Var(n) => {
                let local = self.locals[self.base..].iter().rev().find(|(k, _)| k == n);
                match local.map(|(_, v)| v).or_else(|| self.globals.get(n)) {
                    Some(v) => v.clone(),
                    None if self.defs.contains_key(n) || builtins::exists(n) => {
                        return err(line, format!("`{n}` is a function, call it with `{n}(...)`"));
                    }
                    None => {
                        let known =
                            self.locals.iter().map(|(k, _)| k.as_str()).chain(self.globals.keys().map(|k| &**k));
                        return err(line, format!("`{n}` is not defined{}", builtins::hint(n, known)));
                    }
                }
            }
            Kind::List(v) => Value::list(v.iter().map(|x| self.eval(x)).collect::<Res<_>>()?),
            Kind::Comp(body, fors) => {
                let mut out = vec![];
                let mark = self.locals.len();
                let r = self.comp(body, fors, &mut out);
                self.locals.truncate(mark);
                r?;
                Value::list(out)
            }
            Kind::Block(stmts) => {
                let mark = self.locals.len();
                let mut last = Ok(Value::None);
                for s in stmts {
                    last = self.stmt(s, false);
                    if last.is_err() {
                        break;
                    }
                }
                self.locals.truncate(mark);
                last?
            }
            Kind::If(c, a, b) => {
                if self.eval(c)?.truthy() {
                    self.eval(a)?
                } else {
                    self.eval(b)?
                }
            }
            Kind::Not(a) => Value::Bool(!self.eval(a)?.truthy()),
            Kind::Neg(a) => {
                let v = self.eval(a)?;
                arith("*", v, Value::Num(-1.0), line)?
            }
            Kind::Index(a, i) => {
                let (a, i) = (self.eval(a)?, self.eval(i)?);
                match (&a, &i) {
                    (Value::List(l), Value::Num(n)) => {
                        let k = if *n < 0.0 { *n + l.len() as f64 } else { *n };
                        match l.get(k as usize) {
                            Some(v) if k >= 0.0 => v.clone(),
                            _ => {
                                return err(line, format!("index {n} is outside a list of {} values", l.len()));
                            }
                        }
                    }
                    _ => {
                        return err(line, format!("cannot take item {} of {}", i.kind(), a.kind()));
                    }
                }
            }
            Kind::Bin(op @ ("and" | "or"), a, b) => {
                let a = self.eval(a)?;
                if a.truthy() == (*op == "or") { a } else { self.eval(b)? }
            }
            Kind::Bin(op, a, b) => {
                let (a, b) = (self.eval(a)?, self.eval(b)?);
                let v = arith(op, a, b, line)?;
                if let Value::List(l) = &v {
                    self.count(l.len(), line)?;
                }
                v
            }
            Kind::Call(name, args) => self.call(name, args, line)?,
        })
    }

    fn comp(&mut self, body: &Expr, fors: &[For], out: &mut Vec<Value>) -> Res<()> {
        let Some((f, rest)) = fors.split_first() else {
            self.count(1, body.line)?;
            out.push(self.eval(body)?);
            return Ok(());
        };
        let list = match self.eval(&f.list)? {
            Value::List(l) => l,
            v => {
                return err(f.list.line, format!("`for` needs a list, found {}", v.kind()));
            }
        };
        for v in list.iter() {
            let mark = self.locals.len();
            let pairs = self.unpack(&f.vars, v.clone(), f.list.line)?;
            self.locals.extend(pairs);
            let go = match &f.cond {
                Some(c) => self.eval(c)?.truthy(),
                None => true,
            };
            if go {
                self.comp(body, rest, out)?;
            }
            self.locals.truncate(mark);
        }
        Ok(())
    }

    fn call(&mut self, name: &str, args: &[Arg], line: usize) -> Res<Value> {
        let mut pos = vec![];
        let mut named = vec![];
        for a in args {
            let v = self.eval(&a.value)?;
            match &a.name {
                Some(n) => named.push((n.clone(), v)),
                None if named.is_empty() => pos.push(v),
                None => {
                    return err(line, format!("{name}: put values without a name before `{}=`", named[0].0));
                }
            }
        }
        let Some(d) = self.defs.get(name).cloned() else {
            if !builtins::exists(name) {
                return err(line, unknown(name, self.defs.keys().map(|k| k.as_str())));
            }
            return builtins::call(self, name, pos, named, line);
        };
        if pos.len() > d.params.len() {
            return err(line, format!("{name} takes {} values, found {}", d.params.len(), pos.len()));
        }
        self.depth += 1;
        if self.depth > 60 {
            return err(line, format!("{name} calls itself too often"));
        }
        let (old, mark) = (self.base, self.locals.len());
        self.base = mark;
        let mut pos = pos.into_iter();
        for (p, default) in &d.params {
            let given = named.iter().position(|(n, _)| n == p).map(|i| named.remove(i).1);
            let v = match (pos.next(), given, default) {
                (Some(_), Some(_), _) => return err(line, format!("{name}: `{p}` is given twice")),
                (Some(v), None, _) | (None, Some(v), _) => v,
                (None, None, Some(e)) => self.eval(e)?,
                (None, None, None) => return err(line, format!("{name}: `{p}` is missing")),
            };
            self.locals.push((p.clone(), v));
        }
        if let Some((n, _)) = named.first() {
            let list: Vec<_> = d.params.iter().map(|p| &*p.0).collect();
            return err(line, format!("{name} has no `{n}`, it takes: {}", list.join(", ")));
        }
        let r = self.eval(&d.body);
        self.locals.truncate(mark);
        self.base = old;
        self.depth -= 1;
        // Shows the way from the call to the mistake inside the function.
        r.map_err(
            |e| {
                if e.matches("\n").count() < 4 { format!("{e}\n  in {name}(), called on line {line}") } else { e }
            },
        )
    }

    /// Keeps runaway scripts from filling the memory.
    pub fn count(&mut self, n: usize, line: usize) -> Res<()> {
        self.items += n;
        if self.items > 2_000_000 { err(line, "the lists of this script are too long") } else { Ok(()) }
    }

    /// Where `pose`, `ik` and `chain` go.
    pub fn clip(&mut self) -> &mut Clip {
        if self.open_clip { self.scene.clips.last_mut().unwrap() } else { &mut self.shared }
    }
}

fn collect_defs<'a>(stmts: &'a [Stmt], out: &mut Vec<&'a str>) {
    for s in stmts {
        if let Stmt::Def(d) = s {
            out.push(&d.name);
            if let Kind::Block(b) = &d.body.kind {
                collect_defs(b, out);
            }
        }
    }
}

/// Finds misspelled functions before the script runs, also in branches that are not taken.
fn known_calls(s: &Stmt, own: &[&str]) -> Res<()> {
    match s {
        Stmt::Set(_, e) | Stmt::Expr(e) => known_in(e, own),
        Stmt::Def(d) => {
            d.params.iter().filter_map(|p| p.1.as_ref()).try_for_each(|e| known_in(e, own))?;
            known_in(&d.body, own)
        }
    }
}

fn known_in(e: &Expr, own: &[&str]) -> Res<()> {
    let go = |e: &Expr| known_in(e, own);
    match &e.kind {
        Kind::Num(_) | Kind::Str(_) | Kind::Bool(_) | Kind::Var(_) => Ok(()),
        Kind::List(v) => v.iter().try_for_each(go),
        Kind::Comp(b, fors) => {
            for f in fors {
                go(&f.list)?;
                f.cond.as_ref().map_or(Ok(()), go)?;
            }
            go(b)
        }
        Kind::Call(n, args) => {
            if !builtins::exists(n) && !own.contains(&n.as_str()) {
                return err(e.line, unknown(n, own.iter().copied()));
            }
            args.iter().try_for_each(|a| go(&a.value))
        }
        Kind::Bin(_, a, b) | Kind::Index(a, b) => go(a).and_then(|_| go(b)),
        Kind::Neg(a) | Kind::Not(a) => go(a),
        Kind::If(a, b, c) => go(a).and_then(|_| go(b)).and_then(|_| go(c)),
        Kind::Block(v) => v.iter().try_for_each(|s| known_calls(s, own)),
    }
}

fn unknown<'a>(name: &'a str, own: impl Iterator<Item = &'a str>) -> String {
    format!("unknown function `{name}`{}", builtins::hint(name, own.chain(builtins::names())))
}

/// A number, point or animated value as an animated value.
fn as_track(v: &Value) -> Option<Arc<Track>> {
    Some(match v {
        Value::Track(t) => t.clone(),
        Value::Num(n) => Arc::new(Track::Const(vec![*n])),
        Value::List(l) => match l.as_slice() {
            [Value::Num(x), Value::Num(y)] => Arc::new(Track::Const(vec![*x, *y])),
            _ => return None,
        },
        _ => return None,
    })
}

fn arith(op: &str, a: Value, b: Value, line: usize) -> Res<Value> {
    use Value::*;
    if op == "==" || op == "!=" {
        let same = equal(&a, &b);
        return Ok(Bool(same == (op == "==")));
    }
    Ok(match (&a, &b) {
        (Num(x), Num(y)) => {
            let (x, y) = (*x, *y);
            match op {
                "+" => Num(x + y),
                "-" => Num(x - y),
                "*" => Num(x * y),
                "/" | "//" | "%" if y == 0.0 => return err(line, "division by zero"),
                "/" => Num(x / y),
                "//" => Num((x / y).floor()),
                "%" => Num(x.rem_euclid(y)),
                "**" => Num(x.powf(y)),
                "<" => Bool(x < y),
                ">" => Bool(x > y),
                "<=" => Bool(x <= y),
                _ => Bool(x >= y),
            }
        }
        (Track(_), _) | (_, Track(_)) if matches!(op, "+" | "-" | "*" | "/") => match (as_track(&a), as_track(&b)) {
            (Some(x), Some(y)) => Track(Arc::new(crate::scene::Track::Calc(op.chars().next().unwrap(), x, y))),
            _ => return err(line, format!("`{op}` does not work with {} and {}", a.kind(), b.kind())),
        },
        (Str(x), Str(y)) if op == "+" && x.len() + y.len() > 1_000_000 => {
            return err(line, "the text is too long");
        }
        (Str(x), Str(y)) if op == "+" => Str(format!("{x}{y}")),
        (Str(x), Num(y)) if op == "+" => Str(format!("{x}{y}")),
        (Num(x), Str(y)) if op == "+" => Str(format!("{x}{y}")),
        // Points: (1, 2) + (3, 4), (1, 2) * 3
        (List(x), List(y)) if x.len() == y.len() && matches!(op, "+" | "-" | "*" | "/") => {
            Value::list(x.iter().zip(y.iter()).map(|(p, q)| arith(op, p.clone(), q.clone(), line)).collect::<Res<_>>()?)
        }
        (List(x), Num(_)) if matches!(op, "*" | "/") => {
            Value::list(x.iter().map(|p| arith(op, p.clone(), b.clone(), line)).collect::<Res<_>>()?)
        }
        (Num(_), List(y)) if op == "*" => {
            Value::list(y.iter().map(|p| arith(op, a.clone(), p.clone(), line)).collect::<Res<_>>()?)
        }
        (List(x), List(y)) if op == "+" => {
            return err(line, format!("lists of {} and {} values cannot be added, use join(a, b)", x.len(), y.len()));
        }
        _ => {
            return err(line, format!("`{op}` does not work with {} and {}", a.kind(), b.kind()));
        }
    })
}

fn equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Num(x), Value::Num(y)) => x == y,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::Str(x), Value::Str(y)) => x == y,
        (Value::Color(x), Value::Color(y)) => x == y,
        (Value::List(x), Value::List(y)) => {
            Arc::ptr_eq(x, y) || x.len() == y.len() && x.iter().zip(y.iter()).all(|(p, q)| equal(p, q))
        }
        (Value::None, Value::None) => true,
        _ => false,
    }
}
