//! Bones over time: poses, reaching (IK) and swinging chains.

use crate::scene::{Bone, Chain, Clip, Scene, loop_noise};
use kurbo::{Affine, Point, Vec2};
use std::f64::consts::PI;

/// One transform per bone. Each maps the drawing as it was drawn to where the bone carries it.
pub type Pose = Vec<Affine>;

pub struct Motion {
    pub frames: Vec<Pose>,
    /// Largest distance by which an `ik` missed its target, in pixels.
    pub ik_miss: f64,
}

#[derive(Clone, Copy)]
struct Local {
    rot: f64,
    shift: Vec2,
    sx: f64,
    sy: f64,
}

fn wrap(a: f64) -> f64 {
    (a + PI).rem_euclid(2.0 * PI) - PI
}

fn compose(bones: &[Bone], local: &[Local], out: &mut Pose) {
    out.clear();
    for (b, l) in bones.iter().zip(local) {
        // Scale runs along and across the bone, not along the page.
        let dir = (b.tail - b.head).atan2();
        let m = Affine::translate(b.head.to_vec2() + l.shift)
            * Affine::rotate(l.rot + dir)
            * Affine::scale_non_uniform(l.sx, l.sy)
            * Affine::rotate(-dir)
            * Affine::translate(-b.head.to_vec2());
        out.push(match b.parent {
            Some(p) => out[p] * m,
            None => m,
        });
    }
}

/// Turn of a transform in radians.
fn turn(a: &Affine) -> f64 {
    let c = a.as_coeffs();
    c[1].atan2(c[0])
}

/// Pixels per second.
const GUST_SPEED: f64 = 900.0;

struct State {
    angle: Vec<f64>,
    speed: Vec<f64>,
    head: Point,
    head_speed: Vec2,
}

/// Under a mirrored parent a bone turns the other way.
fn side(bones: &[Bone], pose: &Pose, i: usize) -> f64 {
    if bones[i].parent.is_some_and(|p| pose[p].determinant() < 0.0) { -1.0 } else { 1.0 }
}

pub fn solve(scene: &Scene, clip: &Clip) -> Motion {
    let bones = &scene.bones;
    let mut pose = Vec::with_capacity(bones.len());
    let mut ik_miss: f64 = 0.0;

    // Everything except the chains is a plain function of time.
    let mut base = |t: f64, local: &mut Vec<Local>, pose: &mut Pose| {
        local.clear();
        local.resize(bones.len(), Local { rot: 0.0, shift: Vec2::ZERO, sx: 1.0, sy: 1.0 });
        for p in &clip.poses {
            let l = &mut local[p.bone];
            let v = |x: &crate::scene::Val| x.at(t, clip.duration);
            l.rot += v(&p.rot).to_radians();
            l.shift += Vec2::new(v(&p.x), v(&p.y));
            l.sx *= v(&p.sx);
            l.sy *= v(&p.sy);
        }
        compose(bones, local, pose);
        for ik in &clip.iks {
            let goal = Point::new(ik.x.at(t, clip.duration), ik.y.at(t, clip.duration));
            reach(bones, &ik.bones, goal, ik.bend, local, pose);
            let last = *ik.bones.last().unwrap();
            ik_miss = ik_miss.max((pose[last] * bones[last].tail).distance(goal));
        }
        for a in &clip.aims {
            let above = bones[a.bone].parent.map_or(0.0, |p| turn(&pose[p]));
            local[a.bone].rot = side(bones, pose, a.bone) * wrap(a.rot.at(t, clip.duration).to_radians() - above);
            compose(bones, local, pose);
        }
    };

    let mut local = vec![];
    let count = clip.frames();
    let mut frames = Vec::with_capacity(count + 1);
    if clip.chains.is_empty() || clip.duration <= 0.0 {
        for f in 0..=count {
            base(clip.time(f).min(clip.duration), &mut local, &mut pose);
            frames.push(pose.clone());
        }
        return Motion { frames, ik_miss };
    }

    let per_frame = (240.0 / clip.fps).ceil().max(1.0) as usize;
    let dt = 1.0 / clip.fps / per_frame as f64;
    let mut states: Vec<Option<State>> = clip.chains.iter().map(|_| None).collect();
    // A loop first runs until the swing repeats itself, so that the last frame meets the first.
    let steps = count * per_frame;
    let warmup = if clip.looped { steps * (6.0 / clip.duration).ceil().max(2.0) as usize } else { 0 };
    for step in 0..=(warmup + steps) {
        let in_clip = if step < warmup { step % steps } else { step - warmup };
        let t = in_clip as f64 * dt;
        base(t, &mut local, &mut pose);
        for (c, s) in clip.chains.iter().zip(&mut states) {
            swing(bones, c, s, t, dt, clip.duration, &mut local, &mut pose);
        }
        if step >= warmup && in_clip % per_frame == 0 {
            frames.push(pose.clone());
        }
    }
    Motion { frames, ik_miss }
}

#[allow(clippy::too_many_arguments)]
fn swing(
    bones: &[Bone],
    c: &Chain,
    state: &mut Option<State>,
    t: f64,
    dt: f64,
    dur: f64,
    local: &mut [Local],
    pose: &mut Pose,
) {
    let parent_of = |i: usize| bones[c.bones[i]].parent;
    let first = c.bones[0];
    let start = pose[first] * bones[first].head;
    let s = state.get_or_insert_with(|| State {
        angle: c.bones.iter().map(|b| turn(&pose[*b])).collect(),
        speed: vec![0.0; c.bones.len()],
        head: start,
        head_speed: Vec2::ZERO,
    });
    let v = (start - s.head) / dt;
    let acc = (v - s.head_speed) / dt;
    let acc = if acc.hypot() > 1e5 { acc * (1e5 / acc.hypot()) } else { acc };
    s.head = start;
    s.head_speed = v;
    let mut above = parent_of(0).map_or(0.0, |p| turn(&pose[p]));
    for (i, &b) in c.bones.iter().enumerate() {
        let len = (bones[b].tail - bones[b].head).hypot().max(1.0);
        let rest = (bones[b].tail - bones[b].head).atan2();
        // Gusts travel down the chain, so the tips follow the roots.
        // They also cross the page, and every chain has a little weather of its own.
        let late = t - i as f64 * 0.12 - c.wind.x.signum() * bones[first].head.x / GUST_SPEED;
        let own = loop_noise(late, dur, c.gusts + 1.0, 11.0 + first as f64);
        let gust = 1.0 + c.gust * (0.75 * loop_noise(late, dur, c.gusts, 3.7) + 0.45 * own);
        let push = c.wind.to_vec2() * gust;
        let dir = Vec2::from_angle(rest + s.angle[i]);
        let force = push - acc * (c.inertia / len);
        let k = c.stiffness * c.soften.powi(i as i32);
        let goal = above + local[b].rot;
        let a = k * wrap(goal - s.angle[i]) - c.damping * s.speed[i] + dir.cross(force);
        s.speed[i] = (s.speed[i] + a * dt).clamp(-60.0, 60.0);
        s.angle[i] += s.speed[i] * dt;
        local[b].rot = s.angle[i] - above;
        above = s.angle[i];
    }
    compose(bones, local, pose);
}

/// Turns the bones so that the tip of the last one meets `goal`.
fn reach(bones: &[Bone], ids: &[usize], goal: Point, bend: f64, local: &mut [Local], pose: &mut Pose) {
    let joint = |pose: &Pose, i: usize| pose[ids[i]] * bones[ids[i]].head;
    let tip = |pose: &Pose| pose[ids[ids.len() - 1]] * bones[ids[ids.len() - 1]].tail;
    if let [a, b] = *ids {
        let (p0, p1, p2) = (joint(pose, 0), joint(pose, 1), tip(pose));
        let (l1, l2) = (p0.distance(p1), p1.distance(p2));
        let d = p0.distance(goal).min(l1 + l2 - 1e-6).max((l1 - l2).abs() + 1e-6);
        if l1 < 1e-3 || !(l1 + l2 + d).is_finite() {
            return;
        }
        let inner = ((l1 * l1 + d * d - l2 * l2) / (2.0 * l1 * d)).clamp(-1.0, 1.0).acos();
        let want = (goal - p0).atan2() - inner * bend;
        local[a].rot += side(bones, pose, a) * wrap(want - (p1 - p0).atan2());
        compose(bones, local, pose);
        let (p1, p2) = (joint(pose, 1), tip(pose));
        local[b].rot += side(bones, pose, b) * wrap((goal - p1).atan2() - (p2 - p1).atan2());
        compose(bones, local, pose);
        return;
    }
    for _ in 0..24 {
        for i in (0..ids.len()).rev() {
            let j = joint(pose, i);
            let d = wrap((goal - j).atan2() - (tip(pose) - j).atan2());
            local[ids[i]].rot += side(bones, pose, ids[i]) * d.clamp(-0.4, 0.4);
            compose(bones, local, pose);
        }
        if tip(pose).distance(goal) < 0.05 {
            break;
        }
    }
}
