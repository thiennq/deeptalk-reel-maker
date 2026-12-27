# The inkbone language

One text file describes the drawing, the bones and the movement.
Coordinates are pixels, `x` to the right, `y` down. Angles are degrees, clockwise. Times are seconds.

## A complete example

```
canvas(400, 500, linear(90, ["#0c1a2b", "#24405c"]))

skin = "#e8b48c"
blink = keys([(0, 1), (1, 1), (1.08, 0.1), (1.16, 1)])

bone("body", (200, 420), (200, 220))
bone("upper", (240, 240), (310, 280), parent="body")
bone("fore", (310, 280), (350, 200), parent="upper")

curve([(240, 240), (310, 280), (350, 200)])
  | stroke(skin, 26) | bind(["upper", "fore"]) | draw("arm")
rect(150, 200, 100, 240, round=30)
  | fill(linear(0, ["#7a2f3c", "#c4545f"]))
  | shade(linear(90, ["#0000", "#0006"]))
  | bind("body") | draw("coat")
group(
  circle(200, 160, 60) | fill(radial((180, 140), 90, ["#ffd9b8", skin])),
  [ellipse(200 + s * 24, 160, 6, 9) | fill("#222") | scale(1, blink) for s in (-1, 1)]
) | bind("body") | draw("head")

clip("wave", 2)
pose("body", rot=sine(-2, 2))
pose("fore", rot=sine(-25, 25, cycles=2))
```

## Basics

- `name = value`, `a, b = (1, 2)`, `# comment`. A line that starts with `|` continues the one above.
- `x | f(a)` is `f(x, a)`. Values can be given by name: `circle(x=10, y=20, r=5)`.
- Functions: `def eye(x, open=1) = circle(x, 100, 9 * open) | fill("#222")`.
  Several steps: `def eye(x) = { r = 9; circle(x, 100, r) | fill("#222") }`. The last value is the result.
- Lists: `[f(i) for i in range(5) if i != 2]`, `for x, y in points`, several `for` in a row. `list[0]`, `list[-1]`.
- `a if condition else b`, `and or not`, `+ - * / // % **`. Points and lists of equal length: `(1, 2) + (3, 4)`, `(1, 2) * 3`.
- A name must be defined above its first use. Names on the top level cannot be changed from inside a function.

## Page and parts

- `canvas(width, height, background)` Without a background the page is transparent, as needed for sprites.
- `pixel(size=4, colors=24, dither=0, outline)` turns everything into pixel art. `size` page pixels become one grid cell.
  `colors` is a number, or a list of colours as a fixed palette. The palette is the same in all frames, nothing flickers.
  `dither` 0 to 1 mixes neighbouring colours in a pattern. `outline` a colour for a line around the figure.
  Use a lower `fps` such as 12 for the classic look. `--scale 1/size` (for example 0.25) writes one pixel per grid cell.
- `shape | draw(name, z=0)` puts a part on the page. Later parts lie on top, a higher `z` lies above a lower one.
  Nothing appears without `draw`. Name the parts, warnings use the name.

## Shapes

- `rect(x, y, width, height, round=0)` from the top left corner. `circle(x, y, r)`, `ellipse(x, y, rx, ry)`.
- `poly(points, round=0)` straight edges. `curve(points, closed=false)` a smooth line through all points.
- `path("M10 10 C ... Z")` SVG path data.
- `group(a, b, ...)` or a plain list of shapes.
- `strands(inner, outer, count=1500, width=1.6, colors=[...], ...)` hair, fur, grass.
  Fills the space between two guide lines. Each guide is a list of points from the root to the tip, both run the same way.
  - `colors` from dark to light. `locks=9` bundles, `gather=0.95` how far each bundle runs into a point (0 = straight cut).
  - `wave=3` wobble in pixels, `stray=0.04` share of loose hairs, `shine=1` light bands, `root=0.3` shadow at the roots, `seed=1`.
  - `variety=0.5` 0 is a comb, 1 is unruly: thick and thin locks, short and long, leaning over each other.
  - `sway=0` wind inside the hair: how far the tips drift in pixels, 30 to 60 for long hair on a page of 900. Every lock
    gets its own delay and pace. `chain` moves the whole mass, `sway` the single locks, natural hair needs both.
  - Brings its own paint, `fill` does not apply.

## Paint

A paint is a colour or a gradient.

- Colours: `"#rgb"`, `"#rgba"`, `"#rrggbb"`, `"#rrggbbaa"`, `"white"`, `"black"`, `rgb(r, g, b, a=1)` from 0 to 1,
  `hsl(hue, s, l, a=1)`, `mix(a, b, t=0.5)`, `fade(color, alpha)`.
- `linear(angle, colors)` across the shape itself: 0 left to right, 90 top to bottom.
  `linear((x0, y0), (x1, y1), colors)` between two points of the page.
- `radial(colors)` inside the shape. `radial((x, y), r, colors)` on the page.
- `colors` is a list of colours, or of `(position, colour)` with positions from 0 to 1.

Painting a shape. All three can be combined on one shape:

- `| fill(paint)`
- `| stroke(paint, width=2)` even line
- `| brush(paint, width=6, start=1, end=1)` line that swells and tapers. `0` blunt, `1` pointed.
  For lashes, branches, folds, ink lines.

On a group these paint only the members that have no paint yet.

## Looks

Order matters, each step works on the result so far. Paint first, looks after that.

- `| opacity(v)`, `| blur(r)`, `| blend(mode)` against everything below, as the last look.
- `| glow(r, color, strength=1)` light around the shape. `| shadow(x, y, r, color="#0008")`.
- `| shade(paint, mode="normal")` paints over the shape and keeps its outline. The quickest way to form and light.
- `| inside(other, mode="normal")` shows the painted shape `other` only where the shape is: folds, patterns, blurred shadows on a face.
- `| clip_to(other)` keeps only what lies inside the outline of `other`, which needs no paint. A see-through or blurred `other` cuts softly.
- `| grain(amount=0.08, size=1, seed=1)` texture for cloth, paper, skin.

Modes: `normal multiply screen overlay add softlight`.

Soft light and shadow: `face | inside(ellipse(...) | fill("#000") | blur(20) | opacity(0.4), "multiply")`.

## Place

- `| move(x, y)`, `| rot(angle, at=(x, y))`, `| scale(x, y, at=(x, y))`, `| mirror(x)` flips at a vertical line.
  Without `at` they use the middle of the shape.

## Bones

- `bone(name, head, tail, parent)` Place it on the finished drawing, in the resting position. Parents come first.
  Without a parent it stands on its own, there may be several of these.
- `shape | bind("arm")` moves with one bone and stays stiff.
- `shape | bind(["upper", "fore"], sharpness=4)` bends. The nearest bones pull the most, a higher value bends more sharply.
  Gradients move along with the shape and stay straight. Hair: bind to the head and to its chain, so the roots stay in place.
- The binding closest to the shape wins. So `group(a | bind("hand"), b) | bind("arm")` works.

## Movement

`clip(name, duration, fps=24, loop=true)` starts a clip. The movements below it belong to it, until the next `clip`.
Movements above the first clip apply to all clips.

- `pose(bone, rot=0, x=0, y=0, scale_x=1, scale_y=1)` relative to the resting position. `x` and `y` run along the page and turn with the parent, `scale_x` runs along the bone.
  `bone` may be a list. Several poses for one bone add up.
- `ik(bones, to, bend)` turns two or more bones, listed from the root to the tip, so that the tip of the last one meets
  the point `to`. For feet and reaching hands. The joint bends the way it was drawn. `bend` forces a side: for a leg that
  points down, `1` moves the knee to the right and `-1` to the left.
- `aim(bone, rot=0)` keeps a bone at an angle to the page, whatever its parents do. `0` is the resting angle.
  Keeps a foot level at the end of a leg, or a head upright. Works after `pose` and `ik`.
- `chain(bones, wind=(0, 0), gust=0.8, gusts=1, stiffness=40, damping=5, inertia=1, soften=0.8)` swings by itself:
  hair, capes, tails, ears. Follows the movement of its parent and the wind.
  - `wind` 2 is a breeze, 10 lifts a cape far up. `gust` how much it varies, `gusts` waves per clip, whole numbers.
  - `stiffness` higher is tighter and also quicker. A loose chain does not follow fast waves. For a walk of one second
    `stiffness=130, damping=4, inertia=4, gusts=2` works well. `soften` below 1 makes the tip looser than the root. `inertia` how much it lags.

Animated values work in `pose`, `ik`, `move`, `rot`, `scale`, `opacity`, `blur` and `glow`:

- `keys([(0, 0), (0.5, 30), (1, 0)], ease="smooth")` value at a time. Values may be points for `ik` and `move`.
  Eases: `smooth linear in out step back flow`. `flow` passes through all keys without stopping, good for paths.
- `sine(lo, hi, cycles=1, phase=0)` starts at `lo`, reaches `hi` half a cycle later. `cycles` per clip, `phase` 0 to 1.
- `noise(lo, hi, cycles=1, seed=0)` calm random movement that repeats with the clip.
- They can be calculated with: `sine(0, 10) + sine(0, 3, cycles=2)`, `(200, 400) + keys(...)`, `-step * 2`.

A walk on the spot. The planted foot moves back at an even speed, the free one swings forward. `start` shifts the other leg:

```
def foot(home, start) = home + keys([(i / 12, { p = (i / 12 + start) % 1
    (lerp(34, -34, p / 0.6), 0) if p < 0.6 else (lerp(-34, 34, (p - 0.6) / 0.4), -20 * sin(pi * (p - 0.6) / 0.4)) })
    for i in range(13)], ease="linear")
clip("walk", 1)
ik(["thigh_near", "shin_near"], foot((200, 400), 0))
ik(["thigh_far", "shin_far"], foot((208, 398), 0.5))
aim(["foot_near", "foot_far"])
pose("body", y=sine(6, 0, cycles=2))   # lowest when both feet touch the ground
```

Loops: use whole `cycles`, and let `keys` end on the first value at the end of the clip.

## Numbers and lists

`sin cos tan atan2 rad sqrt abs floor round min max clamp(x, lo, hi) lerp(a, b, t) pi`. `sin` and `cos` take radians, `rad(90)` converts.
`rand(seed, lo=0, hi=1)` always gives the same number for the same seed. `range(n)`, `range(a, b, step)`, `len`, `join(a, b)`.
`polar((x, y), r, degrees)` a point on a circle. `along(points, t)` a point on a smooth line, `t` from 0 to 1.

## Way of working

1. Large shapes first, look at the picture, then details. Block in, shade, then light.
2. `inkbone eval hero.ink --out hero.png`, and `--out hero.sheet.png` to judge a movement. `--bones` shows the skeleton.
3. Read the warnings. `motion` is how much the picture changes from frame to frame (0 to 255, on average), `loop_seam`
   is how much the end differs from the start, 0 is perfect.
4. Eight pictures do not show everything. `--moments 24` shows more, `--trace foot` lists the position of a bone in every
   frame. A planted foot must move by the same distance each time.

## Looking natural

Even spacing, equal sizes and equal timing look mechanical. What helps:

- Sizes in groups: one large, a few medium, many small. Not five equal ones.
- S-curves instead of straight or evenly bent lines. Shapes overlap.
- Break the symmetry: tilt the head by a degree or two, let the wind come from one side.
- Different timing: root first, tip last. `noise` for calm movement, `sine` only for breathing or machines.
  Never the same `phase` and `cycles` for two parts side by side, give each its own `seed`.
- Steps of the golden ratio never repeat: `phase=(i * 0.618) % 1`, leaves around a stem with `rot(i * 137.5)`.
- The golden section is a good place for what matters, for example the eyes at 0.382 of the height.
  `--guide golden` or `--guide thirds` draws the lines.
