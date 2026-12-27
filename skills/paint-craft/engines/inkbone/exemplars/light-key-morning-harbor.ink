# <!-- @ground_tone: light -->
# <!-- @archetype: morning-mist-harbor -->
# <!-- @summary: Bright morning harbor with sunlit stone quay, moored wooden boat, soft distant hills, and calm reflections -->

canvas(540, 960, linear(90, [(0, "#b8d6ea"), (0.28, "#d9eaf3"), (0.48, "#f3f6f2"), (1, "#dce8ef")]))

# Plane 1: Luminous morning sun glow (upper-left) and layered drifting cirrus clouds.
circle(112, 142, 138) | fill(radial(["#fffdf2d0", "#fff5d866", "#fff5d800"])) | blur(26) | draw("sun_glow")
group(
  ellipse(168, 198, 120, 18) | fill("#ffffff"),
  ellipse(238, 206, 86, 13) | fill("#f8fbfd"),
  ellipse(396, 162, 112, 16) | fill("#ffffff"),
  ellipse(448, 170, 74, 11) | fill("#f4f9fc")
) | blur(14) | opacity(0.68) | draw("morning_clouds")

# Plane 2: Soft curved distant headland ridges fading into bright morning mist veil.
path("M0 444 Q96 392 198 412 Q314 374 432 402 Q492 388 540 392 L540 492 L0 492 Z")
  | fill(linear(90, ["#b5cada", "#d6e4ed"])) | draw("far_hills")
path("M0 468 Q114 422 234 450 Q352 422 472 442 Q512 436 540 434 L540 502 L0 502 Z")
  | fill(linear(90, ["#8faac0", "#bad0de"])) | draw("mid_hills")
ellipse(270, 476, 340, 38) | fill("#f2f6f7") | blur(24) | opacity(0.64) | draw("horizon_mist")
path("M375 470 L379 444 L388 470 Z") | fill("#eef3f5") | opacity(0.85) | draw("distant_sail")
path("M371 471 L391 471 L388 475 L374 475 Z") | fill("#6a8298") | draw("distant_hull")

# Plane 3: Calm bright morning harbor water with sky reflection and delicate sun glints.
rect(0, 476, 540, 484)
  | fill(linear(90, [(0, "#e2edf2"), (0.22, "#c3dae6"), (0.65, "#9ec0d4"), (1, "#82a8c2")]))
  | draw("harbor_water")
path("M0 478 Q114 514 234 494 Q352 516 472 500 L540 506 L540 538 L0 538 Z")
  | fill("#9eb7cb") | blur(12) | opacity(0.32) | draw("hill_reflection")
[ellipse(122 + rand(i * 3, -52, 76), 494 + i * 14, rand(i * 3 + 1, 14, 48), 1.35)
  | fill("#fffef6") | opacity(lerp(0.72, 0.24, i / 22)) | draw("sun_water_glint") for i in range(22)]
[curve([(x, 545 + r * 58 + sin(x * 0.025 + r) * 3) for x in range(-10, 560, 70)])
  | stroke("#f2f7fa", 1.3) | opacity(0.36) | draw("water_ripple") for r in range(6)]

# Distant wooden harbor pilings (right midground, small scale for depth).
[group(
  ellipse(px, 546, 4.5, 13) | fill("#536d84") | blur(4) | opacity(0.32),
  rect(px - 3, 506, 6, 36, round=1) | fill("#5b6d7c"),
  rect(px - 3, 506, 2.5, 36) | fill("#9fb0bd")
) | draw("piling") for px in [462, 484, 504]]

# Plane 4: Soft layered boat reflection & tight waterline contact shadow (BEFORE hull!).
ellipse(342, 718, 122, 20) | fill("#4c657c") | blur(11) | opacity(0.34) | draw("boat_reflection_mass")
[ellipse(342 + rand(i * 2, -78 + i * 3, 74 - i * 3), 710 + i * 7.2, rand(i * 2 + 1, 24, 62), 2.0)
  | fill("#7a5c4a" if i % 3 != 0 else "#eef3f6") | opacity(lerp(0.42, 0.10, i / 10)) | draw("boat_water_streak") for i in range(10)]
path("M238 692 Q344 714 448 686 Q452 698 344 718 Q236 704 238 692 Z")
  | fill("#1f3346") | blur(3.5) | opacity(0.76) | draw("boat_contact_shadow")

# Plane 5: Hero moored wooden harbor boat (sun upper-left -> bright bow/port side, shaded starboard undercurve).
path("M226 636 Q336 608 456 626 Q424 654 252 656 Z") | fill("#463832") | draw("boat_interior")
path("M282 628 L308 625 L312 647 L286 649 Z") | fill("#dfc29c") | draw("thwart_fore")
path("M364 624 L390 625 L391 647 L366 648 Z") | fill("#d2b28a") | draw("thwart_aft")

# Slender mast, boom, furled cream sail, and stern tiller.
path("M314 636 L316 410") | stroke("#5c4538", 4.5) | draw("mast")
path("M313 636 L315 410") | stroke("#dec09a", 1.6) | draw("mast_highlight")
path("M316 420 L234 624 M316 424 L438 620") | stroke("#425669", 1.1) | opacity(0.68) | draw("rigging")
path("M317 596 L432 582 Q442 588 430 597 L317 610 Z") | fill("#f7f0e2") | draw("furled_sail")
path("M317 605 L430 593 L430 597 L317 610 Z") | fill("#b8c2cc") | draw("furled_sail_shade")
path("M454 624 L470 616 L468 621 L452 629 Z") | fill("#6e4e3d") | draw("tiller")

# Outer wooden hull with directional sun modeling, white gunwale, and crisp water-kiss glint.
path("M218 634 Q336 654 462 624 L448 686 Q344 714 238 692 Z")
  | fill(linear((220, 635), (445, 705), [(0, "#e2a46e"), (0.48, "#c27c4e"), (0.82, "#784c3c"), (1, "#4e352e")]))
  | grain(0.045, 1.5, seed=7) | draw("boat_hull")
path("M226 654 Q338 672 456 644") | stroke("#f5ecd9", 4.2) | draw("hull_stripe")
path("M232 674 Q342 694 452 666") | stroke("#5c3a2e", 2.0) | opacity(0.55) | draw("hull_plank_line")
path("M216 632 Q336 652 464 622 L462 631 Q336 660 219 640 Z") | fill("#faf6ec") | draw("boat_gunwale")
path("M218 632 Q336 652 464 622") | stroke("#ffffff", 1.6) | draw("gunwale_specular")
path("M236 692 Q310 707 386 700") | stroke("#eef6fa", 1.6) | opacity(0.8) | draw("waterline_kiss")

# Plane 6: Sunlit foreground stone quay (left/bottom-left), substantial shaded masonry wall, bollard & rope.
poly([(0, 622), (218, 682), (186, 960), (0, 960)])
  | fill(linear(25, ["#f8efe0", "#e8d9be"])) | grain(0.05, 1.6, seed=14) | draw("quay_top")
poly([(218, 682), (244, 694), (218, 960), (186, 960)])
  | fill(linear(90, ["#8ea4ba", "#637b94", "#3d556e"])) | draw("quay_shaded_wall")
path("M244 694 L218 960") | stroke("#2e445a", 2.2) | opacity(0.6) | draw("quay_waterline")
path("M0 622 L218 682 L186 960") | stroke("#fffaf0", 2.6) | draw("quay_lit_edge")
path("M0 688 L206 742 M0 762 L198 814 M0 842 L191 890 M92 648 L66 960 M154 665 L128 960")
  | stroke("#bfa98c", 1.4) | opacity(0.62) | draw("quay_stone_joints")

# Cast shadow of iron bollard falling toward lower-right (consistent with upper-left sun).
poly([(144, 738), (168, 738), (214, 764), (190, 770)])
  | fill("#7a92b2") | opacity(0.66) | blend("multiply") | draw("bollard_cast_shadow")
ellipse(154, 740, 18, 6) | fill("#2c3c4e") | blur(3) | opacity(0.65) | draw("bollard_contact")
path("M142 738 L144 706 Q154 700 164 706 L166 738 Z") | fill(linear(0, ["#5e7286", "#273748"])) | draw("bollard_body")
ellipse(154, 706, 15, 6) | fill(linear(0, ["#8094a8", "#314356"])) | draw("bollard_cap")

# Mooring rope wrapped cleanly around bollard neck and anchored to bow cleat.
curve([(143, 718), (154, 722), (165, 718)]) | stroke("#cbb494", 3.2) | draw("bollard_rope_wrap")
curve([(158, 720), (184, 712), (208, 680), (221, 638)]) | stroke("#4a3a2d", 3.4) | draw("mooring_rope_shadow")
curve([(158, 719), (184, 711), (208, 679), (221, 637)]) | stroke("#cbb494", 2.0) | draw("mooring_rope")

# Quiet seabirds high in the bright morning negative space.
path("M358 242 Q368 232 378 240 Q388 230 398 238") | stroke("#5e768e", 1.8) | draw("bird_a")
path("M416 268 Q423 261 430 267 Q437 260 444 266") | stroke("#6e869c", 1.5) | draw("bird_b")

# Plane 7: Adaptive light-ground warm paper tooth (LAST ONLY).
rect(0, 0, 540, 960) | fill("#ebe5d9") | grain(0.045, 1.5, seed=9)
  | opacity(0.14) | blend("multiply") | draw("paper_tooth", z=99)
