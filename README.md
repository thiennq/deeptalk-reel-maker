# deeptalk-reel-maker

Bộ công cụ và 3 skill khép kín để sản xuất video dọc `9:16` phong cách *dark philosophy / reflection / quiet healing* bằng **HTML/Canvas + HyperFrames**, kiểm soát dung lượng `< 15 MB` và có **2 trang HTML duyệt nhanh (Gate 1 & Gate 2)** cho từng video.

## Cấu trúc thư mục

- `skills/deeptalk-reel-maker/` — Skill điều phối chính tự chứa 100% (symlink toàn cục tại `~/.agents/skills/deeptalk-reel-maker` và `~/.gemini/config/skills/deeptalk-reel-maker`):
  - `scripts/check_env.mjs`: kiểm tra dependency bằng Node.js (`node`, `npx`, `ffmpeg`, `ffprobe`, `hyperframes`, `seek2mp4`, `vnsay`, `deeptalk-art-gen`, `overlay-kit`).
  - `scripts/review_server.mjs` + `templates/gate1_script.tpl.html` + `templates/gate2_slides.tpl.html`: HTTP server nhẹ phục vụ `http://localhost:4173/projects/:slug/gate1` & `/gate2` (tự tải `gate1.json` / `gate2.json` và hỗ trợ lưu feedback trực tiếp).
  - `assets/overlay-kit/`: engine HTML/Canvas tất định (seek-safe) cho HyperFrames & `seek2mp4`, 8 lớp hiệu ứng, 4 preset (`classic`, `moody-vignette`, `soft-ending`, `full-cinema`), builders & render QA (`< 15 MB` + `4×2` contact sheet). Xem [overlay-kit/README.md](skills/deeptalk-reel-maker/assets/overlay-kit/README.md).
- `skills/deeptalk-art-gen/` — Skill gen bộ ảnh `9:16` nhất quán **2-trong-1**: `image-generator` (agent không có sẵn thì gọi Codex hoặc Antigravity), hoặc vẽ bằng code với `paint-craft` khi user chọn vẽ bằng code hay khi không công cụ gen ảnh nào chạy được. Có 3 preset: `ligne-claire`, `dark-lofi-anime`, `paint-craft` (mở rộng qua `references/styles/_template.md`).
- `skills/paint-craft/` — Skill vẽ tranh dọc `9:16` (hỗ trợ `16:9`, `1:1`) hoàn toàn bằng code, chạy offline, 16 phong cách, 2 engine (`p5-nocturne` và `inkbone`, tự tải binary từ GitHub Releases), có kiểm tra chất lượng tự động. Cách cài và giấy phép thư viện: [skills/paint-craft/README.md](skills/paint-craft/README.md).
- `docs/`:
  - `docs/reference/overlays/` — 9 file đặc tả độc lập bằng tiếng Anh (`*.txt`) cho từng lớp hiệu ứng overlay (`floating-bokeh-fireflies`, `film-grain`, `film-dust-scratches`, `quote-text-overlay`, `watermark`, `vignette`, `fade-to-black`, `hard-cut-transitions`, `smiley-sticker`).
  - `docs/context-and-progress.md` — Ghi chú bối cảnh và tiến độ dự án.
- `projects/` — Nơi đặt từng dự án reel (`projects/<slug>/`). Nội dung bên trong chỉ nằm trên máy, git bỏ qua.

## Cài vnsay (giọng đọc)

Voiceover luôn dùng `vnsay`, công cụ đọc tiếng Việt chạy trên máy, không cần Python. Tải tại [vnsay-releases](https://github.com/thiennq/vnsay-releases/releases).

**macOS** (13 trở lên, Apple Silicon và Intel):

```bash
V=0.3.2
curl -fsSLO "https://github.com/thiennq/vnsay-releases/releases/download/v$V/vnsay-$V-macos-universal2.tar.gz"
tar -xzf "vnsay-$V-macos-universal2.tar.gz"
cd "vnsay-$V-macos-universal2"
sudo mkdir -p /usr/local && sudo cp -R bin lib share /usr/local/
```

Đổi `V` khi có bản mới hơn, hoặc tải file `.pkg` ở trang phát hành. Chương trình chưa ký số; nếu macOS chặn bản tải bằng trình duyệt, chạy `xattr -dr com.apple.quarantine <thư-mục-vừa-giải-nén>` trước khi chép.

**Linux** (x86_64, aarch64), cài vào `~/.local`, không cần sudo:

```bash
curl -fsSL https://github.com/thiennq/vnsay-releases/releases/latest/download/install.sh | sh
```

Có sẵn gói `.deb` ở trang phát hành.

**Windows:** tải và chạy file `windows-amd64-setup.exe` ở trang phát hành.

Sau khi cài, tải model `assistant` (khoảng 204 MB, chỉ một lần) rồi đọc thử:

```bash
vnsay model install assistant
vnsay voices --model assistant
vnsay speak --no-server --model assistant -v giahuy -o thu-giong.wav "Xin chào"
```

Bản cài mới có 5 giọng nam: `giahuy`, `huuduc`, `manhdung`, `quangminh`, `tiendat`.

## Chạy nhanh

```bash
# 1) Kiểm tra môi trường (chỉ cần Node.js, không cần Python)
node skills/deeptalk-reel-maker/scripts/check_env.mjs

# 2) Mở review server cho Gate 1 & Gate 2
node skills/deeptalk-reel-maker/scripts/review_server.mjs --port 4173 --projects-dir projects
# -> http://127.0.0.1:4173/projects/<slug>/gate1
# -> http://127.0.0.1:4173/projects/<slug>/gate2

# 3) Chạy toàn bộ unit tests (overlay-kit + skill server/scripts)
node --test skills/deeptalk-reel-maker/assets/overlay-kit/tests/*.test.mjs skills/deeptalk-reel-maker/tests/*.test.mjs

# 4) Build & render 1 video từ config JSON (< 15 MB + contact sheet)
KIT=skills/deeptalk-reel-maker/assets/overlay-kit
node "$KIT/scripts/build_composition.mjs" \
  --config projects/<slug>/config.json \
  --out projects/<slug>/dist

node "$KIT/scripts/render_video.mjs" \
  --dir projects/<slug>/dist \
  --output projects/<slug>/<slug>.mp4 \
  --renderer auto \
  --deliver \
  --max-size-mb 15 \
  --contact-sheet projects/<slug>/<slug>-contact-sheet.jpg
```

## Trạng thái hiện tại

- **Unit tests (Node.js):** 37/37 tests PASS (`overlay-kit` + `deeptalk-reel-maker` review server & `check_env.mjs`, không cần Python).
- **`overlay-kit`:** 4/4 bản build pass `npx hyperframes check` (0 error); render MP4 đạt chuẩn `< 15 MB` (`1080×1920`, `yuv420p`, `30 fps`, `+faststart`, hỗ trợ `seek2mp4` & `hyperframes`).
- **Skills:** `deeptalk-reel-maker`, `deeptalk-art-gen` và `paint-craft` dùng qua symlink trong `~/.agents/skills/`; kiểm tra môi trường bằng `node skills/deeptalk-reel-maker/scripts/check_env.mjs`.

## Giấy phép

Mã nguồn dùng giấy phép [MIT](LICENSE). Các thành phần đi kèm giữ giấy phép riêng:

| Thành phần | Giấy phép |
| --- | --- |
| Patrick Hand, Dancing Script (`overlay-kit/assets/fonts/`) | SIL OFL 1.1, bản giấy phép nằm cạnh font |
| GSAP (`overlay-kit/assets/vendor/gsap.min.js`) | [GSAP Standard License](https://gsap.com/standard-license) |
| Nhạc nền mặc định (`skills/deeptalk-reel-maker/assets/default_bgm.m4a`) | Tác giả repo tự tạo bằng Suno, áp dụng [điều khoản của Suno](https://suno.com/terms) |
| p5.js, p5.brush, inkbone (`skills/paint-craft/`) | LGPL-2.1 và MIT, xem `skills/paint-craft/licenses/` |
