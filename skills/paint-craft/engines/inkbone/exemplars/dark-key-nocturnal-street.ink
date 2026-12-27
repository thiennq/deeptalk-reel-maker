# <!-- @ground_tone: dark -->
# <!-- @archetype: nocturnal-street-lamp -->
# <!-- @summary: Quiet night street with warm iron-bracket lamp, deep cool shadows, glowing window, and crisp depth planes -->

canvas(540, 960, linear(90, [(0, "#060e1c"), (0.36, "#142640"), (0.62, "#243b57"), (1, "#0b1320")]))

# Plane 1: Night sky stars, wispy cloud band, and subtle mist down the receding bend.
[circle(rand(i * 3, 28, 512), rand(i * 3 + 1, 18, 225), rand(i * 3 + 2, 0.7, 1.3))
  | fill("#dce7f5") | opacity(rand(i + 5, 0.35, 0.85)) | draw("star") for i in range(28)]
group(
  ellipse(245, 162, 165, 24) | fill("#2a4464"),
  ellipse(355, 174, 125, 18) | fill("#223854")
) | blur(24) | opacity(0.35) | draw("night_cloud")
ellipse(268, 438, 128, 82) | fill("#4a6684") | blur(36) | opacity(0.30) | draw("bend_haze")

# Plane 2: Far receding townhouses and bend facade.
poly([(165, 290), (224, 320), (248, 348), (248, 518), (165, 560)]) | fill("#1d2c40") | draw("far_house_left")
poly([(374, 282), (322, 318), (294, 348), (294, 514), (374, 556)]) | fill("#1e2d40") | draw("far_house_right")
poly([(236, 354), (264, 338), (296, 346), (312, 368), (312, 504), (236, 508)]) | fill("#26384c") | draw("bend_house")
poly([(230, 355), (264, 333), (298, 341), (317, 366), (308, 370), (293, 350), (264, 343), (238, 362)]) | fill("#101a28") | draw("bend_roof")
rect(263, 386, 18, 28, round=1) | fill("#d29952") | opacity(0.6) | draw("far_window")

# Plane 3: Cobbled street, receding curbs, warm lamp pool, and subtle wet-sheen glints.
path("M0 618 L190 506 Q244 494 272 500 Q294 504 316 496 L540 600 L540 960 L0 960 Z")
  | fill(linear(90, [(0, "#2d3c4e"), (0.45, "#1b2736"), (1, "#0a111c")]))
  | grain(0.075, 1.8, seed=11) | draw("street")
path("M0 656 L192 544 L236 520") | stroke("#4f5b69", 2.0) | draw("left_curb")
path("M540 638 L358 544 L312 522") | stroke("#45505f", 2.0) | draw("right_curb")
ellipse(210, 678, 178, 86) | fill(radial(["#f4be6a82", "#d6923c34", "#c27c2a00"]))
  | blur(15) | blend("screen") | draw("lamp_ground_pool")
ellipse(206, 672, 92, 36) | fill(radial(["#ffe6ab5c", "#f0b45800"]))
  | blur(9) | blend("screen") | draw("lamp_pool_core")
ellipse(346, 568, 64, 22) | fill(radial(["#e0a6524e", "#d8a04f00"]))
  | blur(8) | blend("screen") | draw("shop_spill")
[ellipse(208 + rand(i * 4, -95, 95), 626 + i * 11, rand(i * 4 + 1, 14, 42), 1.1)
  | fill("#f8cf84") | opacity(lerp(0.24, 0.06, i / 16)) | blend("screen") | draw("paving_sheen") for i in range(16)]
path("M14 734 L106 700 M122 694 L198 668 M316 664 L402 694 M26 836 L132 794 M168 776 L248 750 M332 758 L434 798 M18 926 L128 880 M318 846 L450 896")
  | stroke("#7c87942c", 1.1) | draw("paving_joints")

# Plane 4: Flanking left and right townhouses, roofs, eaves, and windows.
poly([(0, 194), (88, 214), (176, 276), (192, 314), (192, 544), (0, 650)])
  | fill(linear(0, ["#0e1724", "#223042"])) | grain(0.06, 1.8, seed=4) | draw("left_wall")
poly([(0, 182), (90, 204), (186, 272), (178, 290), (82, 226), (0, 210)]) | fill("#08101b") | draw("left_eaves")
poly([(0, 610), (192, 520), (192, 546), (0, 662)]) | fill("#0c1420") | draw("left_plinth")
poly([(540, 174), (432, 232), (358, 286), (358, 540), (540, 624)])
  | fill(linear(0, ["#283444", "#101824"])) | grain(0.06, 1.8, seed=8) | draw("right_wall")
poly([(540, 162), (424, 222), (348, 278), (358, 294), (434, 240), (540, 190)]) | fill("#080f1a") | draw("right_eaves")
poly([(358, 524), (540, 606), (540, 640), (358, 546)]) | fill("#0c1420") | draw("right_plinth")

# Left shuttered unlit window.
poly([(26, 304), (104, 332), (104, 452), (26, 434)]) | fill("#09111b") | stroke("#44505e", 2.4) | draw("left_win_recess")
poly([(32, 314), (62, 325), (62, 438), (32, 429)]) | fill("#192534") | draw("left_shutter_a")
poly([(68, 328), (98, 339), (98, 446), (68, 439)]) | fill("#182332") | draw("left_shutter_b")

# Right glowing curtained upstairs window + warm sill and wall spill.
ellipse(462, 396, 66, 54) | fill(radial(["#e6a44e3c", "#e6a44e00"])) | blur(14) | blend("screen") | draw("right_win_spill")
poly([(428, 280), (504, 248), (504, 388), (428, 408)]) | fill("#0b131e") | stroke("#4c5258", 2.5) | draw("right_win_recess")
poly([(436, 288), (496, 264), (496, 380), (436, 397)])
  | fill(linear(90, ["#f6c872", "#cf8f46", "#744b2c"]))
  | glow(18, "#e8a852", 0.48) | draw("right_win_glow")
path("M448 286 Q444 336 452 392 M466 279 Q462 332 470 388 M482 272 Q478 328 486 383")
  | stroke("#ffe5a858", 2.8) | draw("curtain_folds")
path("M466 276 L466 389 M434 344 L498 324") | stroke("#22262c", 3) | draw("window_muntins")
path("M426 408 L506 388") | stroke("#c89858", 2.4) | draw("right_win_sill")
poly([(414, 285), (428, 280), (428, 408), (414, 412)]) | fill("#141e2b") | draw("right_shutter_l")
poly([(504, 248), (520, 242), (520, 385), (504, 389)]) | fill("#121c29") | draw("right_shutter_r")

# Corner shop doorway with warm amber recess.
poly([(324, 408), (352, 396), (352, 526), (324, 514)]) | fill("#101822") | draw("shop_frame")
poly([(329, 414), (346, 407), (346, 518), (329, 512)])
  | fill(linear(0, ["#8e5e32", "#e2ad5e", "#6e4928"])) | draw("shop_glow")
poly([(320, 401), (354, 388), (356, 396), (322, 409)]) | fill("#0d1520") | draw("shop_lintel")

# Plane 5: Optical light-on-surface (wall bounce, volumetric cone, halo BEFORE iron bracket!).
poly([(106, 314), (190, 338), (190, 524), (106, 560)])
  | fill(linear(0, ["#d8984408", "#f0b45856"])) | blend("screen") | draw("wall_bounce")
poly([(176, 366), (198, 366), (332, 686), (74, 686)])
  | fill(linear(90, ["#f6c47058", "#e8a44816", "#e8a44800"]))
  | blur(16) | blend("screen") | draw("lamp_beam")
circle(187, 354, 122) | fill(radial(["#ffebb68e", "#e8a04238", "#e8a04200"]))
  | blur(14) | blend("screen") | draw("lamp_halo")

# Plane 6: Anchored wrought-iron wall plate, scroll bracket, and streetlamp lantern.
rect(147, 286, 8, 46, round=1) | fill("#080f18") | draw("bracket_plate")
path("M153 292 L153 322 Q153 334 170 334 L187 334 L187 340")
  | stroke("#080f18", 5) | draw("iron_bracket")
path("M153 316 Q168 316 168 334 M153 302 L169 302") | stroke("#2e3640", 2) | draw("bracket_scroll")
poly([(174, 346), (200, 346), (195, 370), (179, 370)])
  | fill(radial(["#fff9e4", "#f6c168", "#d88e38"]))
  | glow(16, "#f2b254", 0.85) | draw("lantern_glass")
circle(187, 355, 4.5) | fill("#fffdf2") | draw("lamp_flame")
poly([(170, 346), (178, 337), (196, 337), (204, 346)]) | fill("#09101a") | draw("lantern_cap")
path("M174 346 L179 370 L195 370 L200 346 M187 346 L187 370 M176 359 L198 359")
  | stroke("#1d2024", 2) | draw("lantern_mullions")
poly([(177, 370), (197, 370), (193, 376), (181, 376)]) | fill("#0a111b") | draw("lantern_base")

# Plane 7: Grounded subjects (tight tire & boot contact shadows FIRST, warm rim facing lamp).
ellipse(62, 613, 24, 5) | fill("#050a12") | blur(3) | opacity(0.82) | draw("bike_rear_contact")
ellipse(135, 593, 23, 5) | fill("#050a12") | blur(3) | opacity(0.82) | draw("bike_front_contact")
circle(60, 586, 26) | stroke("#091019", 3.2) | draw("bike_rear_wheel")
circle(134, 567, 25) | stroke("#091019", 3.2) | draw("bike_front_wheel")
circle(60, 586, 22) | stroke("#8d795a", 0.9) | draw("bike_rear_rim")
circle(134, 567, 21) | stroke("#a48c64", 1.0) | draw("bike_front_rim")
path("M60 586 L84 548 L106 579 L60 586 M84 548 L118 545 L106 579 L134 567 L119 530 M113 529 L126 530 M78 544 L92 543")
  | stroke("#0d1520", 3.2) | draw("bike_frame")
path("M84 548 L118 545 M119 530 L134 567") | stroke("#e0ad686e", 1.1) | draw("bike_rim_light")

# Solitary coated walker further along the street; warm left rim facing lamp.
ellipse(274, 616, 19, 4.5) | fill("#060c15") | blur(2.5) | opacity(0.78) | draw("walker_contact")
group(
  path("M268 584 L266 608 L262 615 L267 616 L273 608 L275 586 M276 586 L281 607 L286 613 L282 615 L276 609 L272 590") | fill("#0b131e"),
  path("M263 540 Q274 535 284 541 L287 586 Q274 590 260 585 Z") | fill("#101926"),
  path("M264 541 Q261 563 261 584") | stroke("#eab56a", 1.6),
  circle(273, 528, 7.2) | fill("#131d2b"),
  path("M264 525 Q271 518 282 522 L284 527 Z") | fill("#080f19")
) | draw("walker")

# Plane 8: Adaptive dark-ground paper tooth (LAST ONLY).
rect(0, 0, 540, 960) | fill("#808080") | grain(0.055, 1.4, seed=9)
  | opacity(0.16) | blend("softlight") | draw("paper_tooth", z=99)
