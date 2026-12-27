# inkbone — Compiled Capability Cookbook

## atmosphere-and-weather (`BLEND`)
- Order: `canvas` sky → stars/clouds (`blur(10-18)`) → far ridges → `soft-fog-veil` (`blur(18-40)`, `opacity(0.18-0.36)`) → rain (`35-80`).

```ink
canvas(540, 960, linear(90, ["#091323", "#1b304b", "#0d1624"]))
[circle(rand(i*2,20,520), rand(i*2+1,15,280), 1) | fill("#dce8f8") | opacity(0.6) | draw("star") for i in range(32)]
poly([(0,555),(180,490),(360,525),(540,495),(540,960),(0,960)]) | fill("#16263d") | draw("ridge")
ellipse(270, 520, 340, 46) | fill("#a8bdd4") | blur(26) | opacity(0.28) | draw("fog")
[curve([(x,y),(x-5,y+34)]) | stroke("#9cb7d6", 0.9) | opacity(0.28) | draw("rain") for x,y in [(rand(i*2,0,540), rand(i*2+1,0,580)) for i in range(36)]]
```

## glaze-and-brushwork (`BLEND`)
- `two-tone-glaze`: `fill` + `shade(..., "softlight")` + `grain`; `broken-brushwork`: 18–36 tapered `brush` or rotated horizon dabs.

```ink
poly([(180,260),(218,210),(255,255),(222,305)], round=8) | fill("#a83830") | shade(linear(35, ["#e68b58aa", "#6c1f2488"]), "softlight") | grain(0.06, 1.4) | draw("glaze")
[curve([(40,260+i*3),(185,246+rand(i,-4,4)),(340,268+i*2)]) | brush("#2d343e", 3.5) | opacity(0.65) | draw("bark") for i in range(5)]
[ellipse(270+rand(i*3,-180,180), 535+rand(i*3+1,-22,22), rand(i*3+2,10,24), 3) | fill("#f2be7a") | rot(rand(i,-6,6)) | opacity(0.24) | draw("broken") for i in range(24)]
```

## luminous-lights-and-bokeh (`COMPOSITE`)
- Order: bokeh (8–16 discs, `blur(8-14)`) BEFORE glass/sills; `screen` halo + beam BEFORE brackets and heroes.

```ink
[circle(rand(i*3,45,495), rand(i*3+1,140,480), rand(i*3+2,14,30)) | fill("#f2b05a") | blur(10) | opacity(0.32) | blend("screen") | draw("bokeh") for i in range(10)]
poly([(174,360),(192,360),(305,760),(75,760)]) | fill(linear(90, ["#f5be6b66", "#f0ae5000"])) | blur(14) | blend("screen") | draw("beam")
circle(183, 355, 108) | fill(radial(["#ffe8b088", "#e8a24500"])) | blur(14) | blend("screen") | draw("halo")
ellipse(190, 745, 128, 36) | fill(radial(["#f0b35e78", "#d8923e00"])) | blur(10) | blend("screen") | draw("pool")
circle(183, 355, 8) | fill("#fff7df") | glow(12, "#f4b962", 0.9) | draw("core")
```

## sunlit-planes-and-shadows (`BLEND`)
- Order: sky → ground → ONE `multiply` cast shadow (`opacity(0.68-0.78)`) → opaque lit face → shaded face → recess → optional keyline.

```ink
rect(0, 0, 540, 600) | fill(linear(90, ["#4d96cf", "#d6edf0"])) | draw("sky")
rect(0, 600, 540, 360) | fill("#f2e3c7") | draw("ground")
poly([(90,640),(330,640),(465,718),(245,718)]) | fill("#6e84b4") | opacity(0.72) | blend("multiply") | draw("shadow")
poly([(90,380),(270,380),(270,640),(90,640)]) | fill("#fbf3e2") | draw("lit_wall")
poly([(270,380),(330,400),(330,625),(270,640)]) | fill("#a6b8dc") | draw("shade_wall")
path("M90 640 L90 380 L270 380") | stroke("#213858", 2.2) | draw("keyline")
```

## wet-and-water-reflections (`COMPOSITE`)
- Order: water gradient → blurred bounce → 22–45 `screen` shimmer dashes → 4–7 `brush` waves → 24–48 foam dabs.

```ink
rect(0, 620, 540, 340) | fill(linear(90, ["#1b3148", "#070e18"])) | draw("water")
ellipse(260, 770, 56, 118) | fill("#d89a4c") | blur(24) | opacity(0.28) | blend("screen") | draw("bounce")
[ellipse(260+rand(i*2,-20-i,20+i), 640+i*9, rand(i*2+1,10,30), 1.5) | fill("#ffe09c") | opacity(0.45) | blend("screen") | draw("shimmer") for i in range(26)]
[curve([(x, 710+r*36+sin(x*0.03+r)*6) for x in range(-10,560,60)]) | brush("#8aa8c8", 3) | opacity(0.55) | draw("wave") for r in range(4)]
[ellipse(265+rand(i*3,-85,85), 748+rand(i*3+1,-20,22), rand(i*3+2,3,10), 2.5) | fill("#e6f0fa") | opacity(0.65) | draw("foam") for i in range(26)]
```

## forms-figures-and-foliage (`BLEND`)
- Paint tight contact shadow (`blur(3-5)`) BEFORE resting objects; cluster canopy into 3–6 masses; lamps `2.4x-3.2x` figure height.

```ink
ellipse(240, 814, 28, 6) | fill("#0a0f18") | blur(3) | opacity(0.72) | draw("contact")
group(path("M225 695 Q240 688 255 696 L262 790 L218 790 Z") | fill("#131d2a"), circle(240,676,11) | fill("#172230"), path("M254 697 L260 788") | stroke("#f0b868", 1.8)) | draw("fig")
group(ellipse(395,310,60,44) | fill("#24423b"), ellipse(370,296,44,32) | fill("#3b6456"), ellipse(418,294,38,28) | fill("#669278") | inside(ellipse(408,285,32,24) | fill("#94be9c") | blur(6))) | draw("leaf")
strands([(90,840),(85,760)], [(155,840),(165,755)], count=100, colors=["#162824","#2c4b3f","#5b7f62"], locks=5) | draw("reeds")
```

## paper-and-substrate (`POST`, LAST ONLY)
- Match `*-ground-tooth` at highest `z`: `dark-` `#808080` `grain(0.06,1.4)` `opacity(0.18)` `softlight`; `light-` `#eae4d8` `grain(0.05,1.5)` `opacity(0.16)` `multiply`; `clean-` `#808080` `grain(0.025,1.2)` `opacity(0.08)` `softlight`.

```ink
rect(0, 0, 540, 960) | fill("#808080") | grain(0.06, 1.4, seed=9) | opacity(0.18) | blend("softlight") | draw("tooth", z=99)
```
