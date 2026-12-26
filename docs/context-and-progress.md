# Context & Progress — `deeptalk-reel-maker`

> Cập nhật: `2026-12-26` (UTC+7)
> Phạm vi: Bộ công cụ và 3 skill tự chứa để sản xuất video dọc `9:16` phong cách *dark philosophy / reflection / quiet healing* bằng **HTML/Canvas + HyperFrames / `seek2mp4`**.

---

## 1. Định hướng hình ảnh, overlay & âm thanh

- **Format chung:** Slideshow dọc `9:16`, **5–8 ảnh tĩnh/video** (hard cut, không zoom/pan mặc định), nhân vật đơn độc quay lưng/nghiêng đặt ở **1/3 dưới**, chừa khoảng tối **1/3 giữa** để đặt chữ trắng ALL CAPS nghiêng (2–9 từ/cảnh, không karaoke).
- **Artstyle (3 preset trong `deeptalk-art-gen`):**
  1. **`ligne-claire`** — *Indie Comic / Ligne-Claire*: nét mực đen mảnh đều, mây cách điệu, áo măng-tô be, ánh sáng vàng/cam ấm cổ điển.
  2. **`dark-lofi-anime`** — *90s Dark Lo-Fi Anime*: tối sâu navy-black, sương mù/mưa đêm, cảm giác OVA thập niên 90.
  3. **`paint-craft`** — vẽ hoàn toàn bằng code, 15 phong cách; dùng khi không có công cụ gen ảnh hoặc khi user chọn vẽ bằng code.
- **Đặc tả lớp phủ độc lập ([`docs/reference/overlays/`](reference/overlays/)):**
  - 9 file mô tả kỹ thuật độc lập bằng tiếng Anh (`*.txt`): `floating-bokeh-fireflies.txt`, `film-grain.txt`, `film-dust-scratches.txt`, `quote-text-overlay.txt`, `watermark.txt` (placeholder `@YourChannel`), `vignette.txt`, `fade-to-black.txt`, `hard-cut-transitions.txt`, `smiley-sticker.txt`.
- **Âm thanh & Nhạc nền:**
  - **Beatless ambient / cinematic lo-fi** (không trống/percussion): *felt piano / Rhodes* + *ambient synth pad* + *sub-bass trầm nhẹ* + *wordless vocal hum* khẽ, kết hợp voiceover nam trầm chậm.

### Prompt Suno tái tạo vibe nhạc nền (Custom Mode, Instrumental: ON)
- **Style:**
  ```text
  beatless ambient cinematic lo-fi underscore, soft felt piano and warm vintage Rhodes electric piano playing sparse melancholic chords, lush warm sustained synth pad, subtle deep sub-bass drone, faint distant ethereal wordless vocal hum, heavy soft hall reverb, nostalgic nocturnal solitude, calm introspective dark philosophy mood, slow 62 BPM, minor key, no drums, no percussion, warm analog tape texture
  ```
- **Exclude Styles:**
  ```text
  drums, percussion, kick, snare, hi-hat, beat, trap, hip hop, lyrics, lead vocals, singing, rap, guitar solo, bright, upbeat, fast
  ```

---

## 2. Công cụ & 3 skill

### Ba skill (symlink toàn cục tại `~/.agents/skills/` & `~/.gemini/config/skills/`)
1. **[`skills/deeptalk-art-gen/`](../skills/deeptalk-art-gen/SKILL.md)** (`deeptalk-art-gen`)
   - Gen bộ ảnh dọc `9:16` nhất quán **2-trong-1**: `image-generator` hoặc vẽ bằng code với `paint-craft`.
   - Preset mở rộng được: `ligne-claire`, `dark-lofi-anime`, `paint-craft`, và `references/styles/_template.md`.
2. **[`skills/deeptalk-reel-maker/`](../skills/deeptalk-reel-maker/SKILL.md)** (`deeptalk-reel-maker`) — **100% Node.js (không cần Python)**
   - **Phase 0:** `scripts/check_env.mjs` kiểm tra `node`, `npx`, `ffmpeg`, `ffprobe`, `hyperframes`, `seek2mp4`, `vnsay`, `vieneu`, `deeptalk-art-gen`, `overlay-kit`.
   - **Review Server (Gate 1 & Gate 2):** `scripts/review_server.mjs` + `templates/gate1_script.tpl.html` + `templates/gate2_slides.tpl.html` phục vụ `http://127.0.0.1:4173/projects/:slug/gate1` và `/gate2`, đọc `gate1.json` / `gate2.json` và lưu feedback trực tiếp.
   - **Phase 3:** Áp feedback → gen full VO → build & render qua `assets/overlay-kit/` (`< 15 MB` + contact-sheet `4×2`).
3. **[`skills/paint-craft/`](../skills/paint-craft/README.md)** (`paint-craft`)
   - Vẽ tranh dọc `9:16` hoàn toàn bằng code, offline, 15 phong cách, có kiểm tra chất lượng tự động.

### TTS Local đã cài
- **`vnsay 0.3.2`**: 6 giọng nam (`giahuy`, `huuduc`, `manhdung`, `quangminh`, `quangthien`, `tiendat`). Lưu ý daemon `vnsay serve` mặc định chạy `tiendat-mini`; dùng `--no-server --model assistant` để gọi đủ cả 6 giọng.
- **`VieNeu-TTS-Rust v0.2.7`** (`~/.local/share/vieneu/`, wrapper `~/.local/bin/vieneu` cố định `VIENEU_HOME`): model **`q8`** (`179.2 MB` GGUF, `48 kHz`), `sea_g2p.bin` (`59.9 MB`), **33 giọng preset (18 giọng nam)**, hỗ trợ `--gpu` (Apple Metal).

### `skills/deeptalk-reel-maker/assets/overlay-kit/` (deterministic & seek-safe)
- Kiến trúc tách rõ: `src/prng.js` (`Mulberry32`, `Math.imul` hash, `triNoise`), `src/fx-engine.js`, `src/overlay.css`, `src/timeline-driver.js`, `presets.json` (4 preset: `classic`, `moody-vignette`, `soft-ending`, `full-cinema`), `schema.json`, `scripts/build_composition.mjs`, `scripts/render_video.mjs` (`--renderer auto` ưu tiên `seek2mp4`, fallback `hyperframes`).
- **Unit tests:** **35/35 Node.js tests PASS** (`overlay-kit` + `deeptalk-reel-maker` review server & `check_env.mjs`).
- **Tối ưu dung lượng (`163.25 MiB` → `< 5 MB`, giảm ~97%):**
  - Grain `2×2` tam giác (`spread: 55`, `alpha: 12`, `cadenceFps: 8`) + encode `--crf 22 --max-bitrate 6M --buffer-size 12M --keyframe-interval 2` và pass `--deliver` (`libx264 -preset slow -crf 22 -tune film -maxrate 5M -bufsize 10M -movflags +faststart -b:a 128k`).

---

## 3. Trạng thái

- Quy trình chạy trọn từ kịch bản tới video: đã làm xong một reel hoàn chỉnh qua cả Gate 1 và Gate 2, render bằng `hyperframes` và `seek2mp4`.
- Dự án reel nằm trong `projects/<slug>/` trên máy, git bỏ qua nội dung.

## 4. Việc còn lại

- Gắn nhạc nền, voiceover và render bản cuối cho hai kịch bản mẫu còn dở (`script2`, `script3`).
- Nghe so sánh `vieneu` (48 kHz, 18 giọng nam) với `vnsay` trên cùng một câu thoại.
