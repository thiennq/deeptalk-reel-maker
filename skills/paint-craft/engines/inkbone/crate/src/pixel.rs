//! Pixel art: a coarse grid, a small fixed palette, clean single pixels and an optional outline.

use crate::scene::{PixelLook, Rgba, hash};
use tiny_skia::{Pixmap, PremultipliedColorU8};

/// The picture is drawn this many times finer than the grid and then gathered.
pub const FINER: usize = 3;

type Lab = [f32; 3];

/// Colours in a space where equal distances look equal (Oklab).
fn lab(c: [f32; 3]) -> Lab {
    let l = c.map(|v| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) });
    let m = [
        0.412_221_46 * l[0] + 0.536_332_55 * l[1] + 0.051_445_995 * l[2],
        0.211_903_5 * l[0] + 0.680_699_5 * l[1] + 0.107_396_96 * l[2],
        0.088_302_46 * l[0] + 0.281_718_85 * l[1] + 0.629_978_7 * l[2],
    ]
    .map(f32::cbrt);
    [
        0.210_454_26 * m[0] + 0.793_617_8 * m[1] - 0.004_072_047 * m[2],
        1.977_998_5 * m[0] - 2.428_592_2 * m[1] + 0.450_593_7 * m[2],
        0.025_904_037 * m[0] + 0.782_771_77 * m[1] - 0.808_675_77 * m[2],
    ]
}

fn gap(a: Lab, b: Lab) -> f32 {
    (0..3).map(|i| (a[i] - b[i]) * (a[i] - b[i])).sum()
}

/// One colour per grid cell, `None` where the page stays empty.
pub struct Grid {
    w: usize,
    h: usize,
    cells: Vec<Option<[f32; 3]>>,
}

impl Grid {
    pub fn gather(p: &Pixmap) -> Grid {
        let (pw, ph) = (p.width() as usize, p.height() as usize);
        let (w, h) = (pw.div_ceil(FINER), ph.div_ceil(FINER));
        let mut cells = Vec::with_capacity(w * h);
        for y in 0..h {
            for x in 0..w {
                let (mut sum, mut n) = ([0.0f32; 4], 0.0);
                for yy in y * FINER..((y + 1) * FINER).min(ph) {
                    for xx in x * FINER..((x + 1) * FINER).min(pw) {
                        let c = p.pixels()[yy * pw + xx];
                        for (s, v) in sum.iter_mut().zip([c.red(), c.green(), c.blue(), c.alpha()]) {
                            *s += v as f32;
                        }
                        n += 255.0;
                    }
                }
                cells.push((sum[3] >= n * 0.5).then(|| [0, 1, 2].map(|i| (sum[i] / sum[3]).min(1.0))));
            }
        }
        Grid { w, h, cells }
    }
}

pub struct Palette {
    colors: Vec<[u8; 3]>,
    labs: Vec<Lab>,
}

impl Palette {
    pub fn fixed(list: &[Rgba]) -> Palette {
        Palette::of(list.iter().map(|c| [c.0[0], c.0[1], c.0[2]]).collect())
    }

    fn of(list: Vec<[f32; 3]>) -> Palette {
        Palette {
            colors: list.iter().map(|c| c.map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)).collect(),
            labs: list.into_iter().map(lab).collect(),
        }
    }

    /// The best `n` colours for several moments, so that nothing flickers between frames.
    pub fn choose(grids: &[Grid], n: usize) -> Palette {
        // Similar colours together. Small bright details count more than their area.
        let mut found = std::collections::BTreeMap::<[u8; 3], ([f32; 3], f32)>::new();
        for c in grids.iter().flat_map(|g| g.cells.iter().flatten()) {
            let e = found.entry(c.map(|v| (v * 31.0) as u8)).or_default();
            (0..3).for_each(|i| e.0[i] += c[i]);
            e.1 += 1.0;
        }
        let points: Vec<([f32; 3], Lab, f32)> = found
            .values()
            .map(|(s, k)| {
                let c = s.map(|v| v / k);
                (c, lab(c), k.sqrt())
            })
            .collect();
        let Some(first) = points.iter().max_by(|a, b| a.2.total_cmp(&b.2)) else {
            return Palette::of(vec![[0.0; 3]]);
        };
        let mut mid = vec![(first.0, first.1)];
        while mid.len() < n.min(points.len()) {
            let far = |p: &([f32; 3], Lab, f32)| p.2 * mid.iter().map(|m| gap(m.1, p.1)).fold(f32::MAX, f32::min);
            let p = points.iter().max_by(|a, b| far(a).total_cmp(&far(b))).unwrap();
            mid.push((p.0, p.1));
        }
        for _ in 0..16 {
            let mut sums = vec![([0.0f32; 3], 0.0f32); mid.len()];
            for p in &points {
                let i = (0..mid.len()).min_by(|a, b| gap(mid[*a].1, p.1).total_cmp(&gap(mid[*b].1, p.1))).unwrap();
                (0..3).for_each(|k| sums[i].0[k] += p.0[k] * p.2);
                sums[i].1 += p.2;
            }
            for (m, s) in mid.iter_mut().zip(&sums).filter(|(_, s)| s.1 > 0.0) {
                m.0 = s.0.map(|v| v / s.1);
                m.1 = lab(m.0);
            }
        }
        Palette::of(mid.into_iter().map(|m| m.0).collect())
    }

    fn nearest(&self, c: Lab) -> usize {
        (0..self.labs.len()).min_by(|a, b| gap(self.labs[*a], c).total_cmp(&gap(self.labs[*b], c))).unwrap_or(0)
    }
}

/// The finished picture, every grid cell `cell` pixels wide.
pub fn paint(g: &Grid, look: &PixelLook, pal: &Palette, cell: u32) -> Pixmap {
    const BAYER: [f32; 16] = [0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.];
    let (w, h) = (g.w, g.h);
    let mut ids: Vec<Option<usize>> = Vec::with_capacity(w * h);
    for (i, c) in g.cells.iter().enumerate() {
        ids.push(c.map(|c| {
            let mut l = lab(c);
            l[0] += (BAYER[i / w % 4 * 4 + i % w % 4] / 16.0 - 0.47) * 0.12 * look.dither as f32;
            pal.nearest(l)
        }));
    }
    let around = |i: usize, ids: &[Option<usize>]| {
        let (x, y) = ((i % w) as i32, (i / w) as i32);
        let near = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1)];
        near.map(|(dx, dy)| {
            let (x, y) = (x + dx, y + dy);
            if x < 0 || y < 0 || x >= w as i32 || y >= h as i32 { None } else { ids[y as usize * w + x as usize] }
        })
    };
    // A lonely pixel in almost the colour of its surroundings is only noise.
    if look.dither <= 0.0 {
        let before = ids.clone();
        for (i, id) in ids.iter_mut().enumerate() {
            let Some(me) = *id else { continue };
            let near = around(i, &before);
            if near.contains(&Some(me)) {
                continue;
            }
            let count = |c: usize| near.iter().filter(|n| **n == Some(c)).count();
            if let Some(best) = near.iter().flatten().copied().max_by_key(|c| (count(*c), usize::MAX - c))
                && gap(pal.labs[best], pal.labs[me]) < 0.012
            {
                *id = Some(best);
            }
        }
    }
    let line = look.outline.map(|c| [0, 1, 2].map(|i| (c.0[i].clamp(0.0, 1.0) * 255.0).round() as u8));
    let mut out = Pixmap::new(w as u32 * cell, h as u32 * cell).expect("the size was checked before");
    let (cell, row) = (cell as usize, w * cell as usize);
    let pixels = out.pixels_mut();
    for i in 0..w * h {
        let c = match ids[i] {
            Some(id) => pal.colors[id],
            None if line.is_some() && around(i, &ids)[..4].iter().any(Option::is_some) => line.unwrap(),
            None => continue,
        };
        let c = PremultipliedColorU8::from_rgba(c[0], c[1], c[2], 255).unwrap();
        for y in 0..cell {
            let from = (i / w * cell + y) * row + i % w * cell;
            pixels[from..from + cell].fill(c);
        }
    }
    out
}

/// Which moments decide about the palette.
pub fn moments(frames: usize) -> Vec<usize> {
    let n = frames.min(5);
    (0..n).map(|i| ((i as f64 + hash(i as f64) * 0.9) / n as f64 * frames as f64) as usize).collect()
}
