//! Lexer and parser for the inkbone language.

pub type Res<T> = Result<T, String>;

pub fn err<T>(line: usize, msg: impl std::fmt::Display) -> Res<T> {
    Err(format!("line {line}: {msg}"))
}

#[derive(Clone, Debug, PartialEq)]
enum Tok {
    Num(f64),
    Str(String),
    Id(String),
    Op(&'static str),
    Newline,
    End,
}

#[derive(Debug)]
pub struct Expr {
    pub kind: Kind,
    pub line: usize,
}

#[derive(Debug)]
pub enum Kind {
    Num(f64),
    Str(String),
    Bool(bool),
    Var(String),
    List(Vec<Expr>),
    /// `[body for vars in list if cond ...]`
    Comp(Box<Expr>, Vec<For>),
    Call(String, Vec<Arg>),
    Bin(&'static str, Box<Expr>, Box<Expr>),
    Neg(Box<Expr>),
    Not(Box<Expr>),
    Index(Box<Expr>, Box<Expr>),
    /// condition, then, else
    If(Box<Expr>, Box<Expr>, Box<Expr>),
    /// `{ a = 1; b = a * 2; a + b }`
    Block(Vec<Stmt>),
}

#[derive(Debug)]
pub struct For {
    pub vars: Vec<String>,
    pub list: Expr,
    pub cond: Option<Expr>,
}

#[derive(Debug)]
pub struct Arg {
    pub name: Option<String>,
    pub value: Expr,
}

#[derive(Debug)]
pub struct Def {
    pub name: String,
    pub params: Vec<(String, Option<Expr>)>,
    pub body: Expr,
}

#[derive(Debug)]
pub enum Stmt {
    Set(Vec<String>, Expr),
    Def(std::sync::Arc<Def>),
    Expr(Expr),
}

const OPS: [&str; 26] = [
    "**", "//", "==", "!=", "<=", ">=", "(", ")", "[", "]", "{", "}", ",", ";", "=", "|", "+", "-", "*", "/", "%", "<",
    ">", ":", ".", "!",
];

fn lex(src: &str) -> Res<Vec<(Tok, usize)>> {
    let src = src.trim_start_matches('\u{feff}');
    let b = src.as_bytes();
    let (mut i, mut line) = (0, 1);
    let mut out: Vec<(Tok, usize)> = vec![];
    let mut open: Vec<(u8, usize)> = vec![];
    while i < b.len() {
        let c = b[i];
        match c {
            b'\n' => {
                if !matches!(open.last(), Some((b'(' | b'[', _))) {
                    out.push((Tok::Newline, line));
                }
                line += 1;
                i += 1;
            }
            b' ' | b'\t' | b'\r' => i += 1,
            b'#' => {
                while i < b.len() && b[i] != b'\n' {
                    i += 1
                }
            }
            b'"' | b'\'' => {
                let start = i + 1;
                i = start;
                while i < b.len() && b[i] != c {
                    i += 1
                }
                if i >= b.len() {
                    return err(line, "text is missing its closing quote");
                }
                out.push((Tok::Str(src[start..i].to_string()), line));
                line += src[start..i].matches('\n').count();
                i += 1;
            }
            b'0'..=b'9' | b'.' if c != b'.' || b.get(i + 1).is_some_and(u8::is_ascii_digit) => {
                let start = i;
                while i < b.len() && (b[i].is_ascii_digit() || b[i] == b'.') {
                    i += 1
                }
                if i < b.len() && (b[i] | 32) == b'e' {
                    let mut j = i + 1;
                    if j < b.len() && (b[j] == b'-' || b[j] == b'+') {
                        j += 1
                    }
                    if j < b.len() && b[j].is_ascii_digit() {
                        while j < b.len() && b[j].is_ascii_digit() {
                            j += 1
                        }
                        i = j;
                    }
                }
                match src[start..i].parse() {
                    Ok(n) if f64::is_finite(n) => out.push((Tok::Num(n), line)),
                    _ => return err(line, format!("`{}` is not a number", &src[start..i])),
                }
            }
            _ if c.is_ascii_alphabetic() || c == b'_' => {
                let start = i;
                while i < b.len() && (b[i].is_ascii_alphanumeric() || b[i] == b'_') {
                    i += 1
                }
                out.push((Tok::Id(src[start..i].to_string()), line));
            }
            _ => {
                let Some(op) = OPS.iter().find(|o| src[i..].starts_with(**o)) else {
                    let ch = src[i..].chars().next().unwrap_or('?');
                    return err(line, format!("unexpected character `{ch}`"));
                };
                match c {
                    b'(' | b'[' | b'{' => open.push((c, line)),
                    b')' | b']' | b'}' => {
                        let want = match c {
                            b')' => b'(',
                            b']' => b'[',
                            _ => b'{',
                        };
                        match open.pop() {
                            Some((o, _)) if o == want => {}
                            Some((o, l)) => {
                                return err(line, format!("`{op}` does not match `{}` from line {l}", o as char));
                            }
                            None => return err(line, format!("`{op}` has no opening bracket")),
                        }
                    }
                    _ => {}
                }
                out.push((Tok::Op(op), line));
                i += op.len();
            }
        }
    }
    if let Some((o, l)) = open.last() {
        return err(*l, format!("`{}` is never closed", *o as char));
    }
    out.push((Tok::Newline, line));
    out.push((Tok::End, line));
    // A line that starts with `|` continues the one before it.
    let mut joined: Vec<(Tok, usize)> = Vec::with_capacity(out.len());
    for t in out {
        if t.0 == Tok::Op("|") {
            while matches!(joined.last(), Some((Tok::Newline, _))) {
                joined.pop();
            }
        }
        joined.push(t);
    }
    Ok(joined)
}

pub fn parse(src: &str) -> Res<Vec<Stmt>> {
    let mut p = Parser { t: lex(src)?, i: 0, depth: 0 };
    p.stmts(&Tok::End)
}

fn chain_limit(n: &mut usize, line: usize) -> Res<()> {
    *n += 1;
    if *n > 500 { err(line, "more than 500 steps in one expression, split it up") } else { Ok(()) }
}

struct Parser {
    t: Vec<(Tok, usize)>,
    i: usize,
    depth: usize,
}

impl Parser {
    fn peek(&self) -> &Tok {
        &self.t[self.i].0
    }
    fn peek2(&self) -> &Tok {
        &self.t[(self.i + 1).min(self.t.len() - 1)].0
    }
    fn line(&self) -> usize {
        self.t[self.i].1
    }
    fn next(&mut self) -> Tok {
        let t = self.t[self.i].0.clone();
        if self.i + 1 < self.t.len() {
            self.i += 1
        }
        t
    }
    fn eat(&mut self, op: &'static str) -> bool {
        let hit = *self.peek() == Tok::Op(op);
        if hit {
            self.next();
        }
        hit
    }
    fn word(&mut self, w: &str) -> bool {
        let hit = matches!(self.peek(), Tok::Id(s) if s == w);
        if hit {
            self.next();
        }
        hit
    }
    fn describe(&self) -> String {
        match self.peek() {
            Tok::Num(n) => format!("`{n}`"),
            Tok::Str(s) => format!("\"{s}\""),
            Tok::Id(s) => format!("`{s}`"),
            Tok::Op(o) => format!("`{o}`"),
            Tok::Newline => "the end of the line".into(),
            Tok::End => "the end of the file".into(),
        }
    }
    fn expect(&mut self, op: &'static str) -> Res<()> {
        if self.eat(op) { Ok(()) } else { err(self.line(), format!("expected `{op}`, found {}", self.describe())) }
    }
    fn ident(&mut self) -> Res<String> {
        match self.peek().clone() {
            Tok::Id(s) => {
                self.next();
                Ok(s)
            }
            _ => err(self.line(), format!("expected a name, found {}", self.describe())),
        }
    }

    fn stmts(&mut self, end: &Tok) -> Res<Vec<Stmt>> {
        let mut out = vec![];
        loop {
            while *self.peek() == Tok::Newline || *self.peek() == Tok::Op(";") {
                self.next();
            }
            if self.peek() == end {
                return Ok(out);
            }
            out.push(self.stmt()?);
            if !matches!(self.peek(), Tok::Newline | Tok::Op(";") | Tok::End) && self.peek() != end {
                return err(self.line(), format!("unexpected {} after the statement", self.describe()));
            }
        }
    }

    fn stmt(&mut self) -> Res<Stmt> {
        if matches!(self.peek(), Tok::Id(s) if s == "def") && matches!(self.peek2(), Tok::Id(_)) {
            self.next();
            let name = self.ident()?;
            self.expect("(")?;
            let mut params = vec![];
            while !self.eat(")") {
                let p = self.ident()?;
                let d = if self.eat("=") { Some(self.expr()?) } else { None };
                params.push((p, d));
                if !self.eat(",") && *self.peek() != Tok::Op(")") {
                    return err(self.line(), format!("expected `,` or `)`, found {}", self.describe()));
                }
            }
            if !self.eat("=") && *self.peek() != Tok::Op("{") {
                return err(self.line(), "a function needs `=` and its result: def f(x) = x * 2");
            }
            let body = self.expr()?;
            return Ok(Stmt::Def(std::sync::Arc::new(Def { name, params, body })));
        }
        // `a = ...` or `a, b = ...`
        let start = self.i;
        if let Tok::Id(first) = self.peek().clone() {
            self.next();
            let mut names = vec![first];
            while self.eat(",") {
                match self.ident() {
                    Ok(n) => names.push(n),
                    Err(_) => break,
                }
            }
            if self.eat("=") {
                return Ok(Stmt::Set(names, self.expr()?));
            }
            self.i = start;
        }
        Ok(Stmt::Expr(self.expr()?))
    }

    fn expr(&mut self) -> Res<Expr> {
        self.deeper(|p| p.pipe())
    }

    /// Runs a part that may call itself, but not endlessly.
    fn deeper(&mut self, f: impl FnOnce(&mut Self) -> Res<Expr>) -> Res<Expr> {
        self.depth += 1;
        if self.depth > 100 {
            return err(self.line(), "the expression is nested too deeply");
        }
        let r = f(self);
        self.depth -= 1;
        r
    }

    fn pipe(&mut self) -> Res<Expr> {
        let mut left = self.ternary()?;
        let mut n = 0;
        while self.eat("|") {
            let line = self.line();
            chain_limit(&mut n, line)?;
            let name = self.ident()?;
            let mut args = vec![Arg { name: None, value: left }];
            if self.eat("(") {
                args.extend(self.args()?);
            }
            left = Expr { kind: Kind::Call(name, args), line };
        }
        Ok(left)
    }

    fn ternary(&mut self) -> Res<Expr> {
        let line = self.line();
        let a = self.binary(0)?;
        if self.word("if") {
            let c = self.binary(0)?;
            if !self.word("else") {
                return err(self.line(), "`a if condition else b` is missing its `else`");
            }
            let b = self.deeper(|p| p.ternary())?;
            return Ok(Expr { kind: Kind::If(Box::new(c), Box::new(a), Box::new(b)), line });
        }
        Ok(a)
    }

    fn binary(&mut self, level: usize) -> Res<Expr> {
        const LEVELS: [&[&str]; 5] =
            [&["or"], &["and"], &["==", "!=", "<=", ">=", "<", ">"], &["+", "-"], &["*", "//", "/", "%"]];
        if level == LEVELS.len() {
            return self.unary();
        }
        if level == 2 && matches!(self.peek(), Tok::Id(s) if s == "not") {
            let line = self.line();
            self.next();
            return Ok(Expr { kind: Kind::Not(Box::new(self.deeper(|p| p.binary(2))?)), line });
        }
        let mut left = self.binary(level + 1)?;
        let mut n = 0;
        loop {
            let hit = LEVELS[level].iter().find(|o| match self.peek() {
                Tok::Op(p) => p == *o,
                Tok::Id(s) => level < 2 && s == *o,
                _ => false,
            });
            let Some(op) = hit else { return Ok(left) };
            let line = self.line();
            chain_limit(&mut n, line)?;
            self.next();
            let right = self.binary(level + 1)?;
            left = Expr { kind: Kind::Bin(op, Box::new(left), Box::new(right)), line };
        }
    }

    fn unary(&mut self) -> Res<Expr> {
        let line = self.line();
        if self.eat("-") {
            let e = self.deeper(|p| p.unary());
            return Ok(Expr { kind: Kind::Neg(Box::new(e?)), line });
        }
        let base = self.postfix()?;
        if self.eat("**") {
            let p = self.deeper(|p| p.unary())?;
            return Ok(Expr { kind: Kind::Bin("**", Box::new(base), Box::new(p)), line });
        }
        Ok(base)
    }

    fn postfix(&mut self) -> Res<Expr> {
        let mut e = self.atom()?;
        let mut n = 0;
        while *self.peek() == Tok::Op("[") {
            let line = self.line();
            chain_limit(&mut n, line)?;
            self.next();
            let i = self.expr()?;
            self.expect("]")?;
            e = Expr { kind: Kind::Index(Box::new(e), Box::new(i)), line };
        }
        Ok(e)
    }

    fn atom(&mut self) -> Res<Expr> {
        let line = self.line();
        let found = self.describe();
        let kind = match self.next() {
            Tok::Num(n) => Kind::Num(n),
            Tok::Str(s) => Kind::Str(s),
            Tok::Id(s) if s == "true" => Kind::Bool(true),
            Tok::Id(s) if s == "false" => Kind::Bool(false),
            Tok::Id(s) => {
                if self.eat("(") {
                    Kind::Call(s, self.args()?)
                } else {
                    Kind::Var(s)
                }
            }
            Tok::Op("(") => {
                if self.eat(")") {
                    return Ok(Expr { kind: Kind::List(vec![]), line });
                }
                let first = self.expr()?;
                if self.eat(")") {
                    return Ok(first);
                }
                self.expect(",")?;
                let mut items = vec![first];
                while !self.eat(")") {
                    items.push(self.expr()?);
                    if !self.eat(",") && *self.peek() != Tok::Op(")") {
                        return err(self.line(), format!("expected `,` or `)`, found {}", self.describe()));
                    }
                }
                Kind::List(items)
            }
            Tok::Op("[") => {
                if self.eat("]") {
                    return Ok(Expr { kind: Kind::List(vec![]), line });
                }
                let first = self.expr()?;
                if matches!(self.peek(), Tok::Id(s) if s == "for") {
                    let mut fors = vec![];
                    while self.word("for") {
                        let paren = self.eat("(");
                        let mut vars = vec![self.ident()?];
                        while self.eat(",") {
                            vars.push(self.ident()?);
                        }
                        if paren {
                            self.expect(")")?;
                        }
                        if !self.word("in") {
                            return err(self.line(), format!("expected `in`, found {}", self.describe()));
                        }
                        let list = self.binary(0)?;
                        let cond = if self.word("if") { Some(self.binary(0)?) } else { None };
                        fors.push(For { vars, list, cond });
                    }
                    self.expect("]")?;
                    Kind::Comp(Box::new(first), fors)
                } else {
                    let mut items = vec![first];
                    while !self.eat("]") {
                        self.expect(",")?;
                        if *self.peek() != Tok::Op("]") {
                            items.push(self.expr()?);
                        }
                    }
                    Kind::List(items)
                }
            }
            Tok::Op("{") => {
                let body = self.stmts(&Tok::Op("}"))?;
                self.expect("}")?;
                if !matches!(body.last(), Some(Stmt::Expr(_))) {
                    return err(line, "a block `{ ... }` must end with the value it returns");
                }
                Kind::Block(body)
            }
            _ => return err(line, format!("expected a value, found {found}")),
        };
        Ok(Expr { kind, line })
    }

    fn args(&mut self) -> Res<Vec<Arg>> {
        let mut out = vec![];
        while !self.eat(")") {
            let named = matches!(self.peek(), Tok::Id(_)) && *self.peek2() == Tok::Op("=");
            let name = if named {
                let n = self.ident()?;
                self.next();
                Some(n)
            } else {
                None
            };
            out.push(Arg { name, value: self.expr()? });
            if !self.eat(",") && *self.peek() != Tok::Op(")") {
                return err(self.line(), format!("expected `,` or `)`, found {}", self.describe()));
            }
        }
        Ok(out)
    }
}
