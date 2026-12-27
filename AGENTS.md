# Hướng dẫn làm việc trong deeptalk-reel-maker

Đọc `README.md` để nắm mục tiêu, cấu trúc thư mục và quy trình sản xuất reel 9:16. Tra cứu bằng `rg` hoặc `rg --files`. Chỉ dùng `grep` khi thiếu `rg` hoặc lọc dữ liệu qua pipe.

## Phạm vi và kiến trúc

- Repo này chứa trọn bộ quy trình **deeptalk vertical reels**:
  - `skills/deeptalk-reel-maker/` (symlink tới `~/.agents/skills/` và `~/.gemini/config/skills/`): điều phối Preflight (`check_env.mjs`) + **Review Server** (`review_server.mjs` phục vụ `/projects/:slug/gate1` & `/projects/:slug/gate2` đọc `gate1.json` / `gate2.json`) + `assets/overlay-kit/` (engine HTML/Canvas tất định seek-safe cho HyperFrames & `seek2mp4`, 4 preset `classic`, `moody-vignette`, `soft-ending`, `full-cinema`).
  - `skills/deeptalk-art-gen/` (symlink toàn cục): gen bộ ảnh dọc `9:16` **2-trong-1** (`image-generator` hoặc vẽ bằng code với `paint-craft`), gồm preset `ligne-claire`, `dark-lofi-anime`, `paint-craft` (mở rộng qua `_template.md`).
  - `skills/paint-craft/`: skill vẽ bằng code, là bản đóng gói sẵn. Không sửa trực tiếp trong repo này; chỉ thay cả thư mục bằng bản đóng gói mới.
  - `docs/`: gồm `docs/reference/overlays/` (9 file đặc tả độc lập bằng tiếng Anh cho các hiệu ứng overlay), và `docs/context-and-progress.md`.
- Giữ `skills/deeptalk-reel-maker/assets/overlay-kit/` **100% deterministic & seek-safe**: không `Math.random()`, không `Date.now()` / `performance.now()`, không `requestAnimationFrame`, không fetch mạng hay CDN bên ngoài.
- Giữ riêng dự án này với `../youtube-niche-research`. Không commit video render (`*.mp4`), audio lớn (`*.wav`, `*.m4a`; ngoại lệ: `skills/deeptalk-reel-maker/assets/default_bgm.m4a`), `dist/`, `.hyperframes/`, khóa hay cookie.
- Thư mục dự án reel mới đặt dưới `projects/<slug>/`. Git bỏ qua toàn bộ nội dung trong `projects/`; không ép thêm vào commit.

## Quy tắc Gate & Sản xuất

- **Phase 0:** Chạy `node skills/deeptalk-reel-maker/scripts/check_env.mjs` để kiểm tra công cụ (`node`, `npx`, `ffmpeg`, `ffprobe`, `hyperframes`, `seek2mp4`, `vnsay`). Không yêu cầu Python. Giọng đọc luôn dùng `vnsay`.
- **Gate 1 (`http://127.0.0.1:4173/projects/<slug>/gate1` + `gate1.json`):** Luôn dừng chờ duyệt kịch bản (5–8 câu, ALL CAPS, 2–9 từ/cảnh, `scene_prompt` 9:16 chừa khoảng tối 1/3 giữa) trước khi gen ảnh, trừ khi user yêu cầu chạy thẳng.
- **Gate 2 (`http://127.0.0.1:4173/projects/<slug>/gate2` + `gate2.json`):** Luôn phục vụ giao diện preview text trên từng ảnh `9:16` + ô feedback + nghe thử câu 1 chọn giọng đọc trước khi tạo full voiceover và render.
- **Ngân sách dung lượng:** Video dọc `1080×1920@30fps` (20–30s) phải qua gate `< 15 MB` (`yuv420p`, `aac 128k`, `+faststart`) bằng `skills/deeptalk-reel-maker/assets/overlay-kit/scripts/render_video.mjs` (`--renderer auto` ưu tiên `seek2mp4`).

## Gen ảnh

- Agent không có sẵn công cụ gen ảnh (ví dụ Claude Code) thì gọi **Codex** hoặc **Antigravity** để gen, với preset `dark-lofi-anime` hoặc `ligne-claire`. Chỉ dùng `paint-craft` khi user chọn vẽ bằng code hoặc cả hai công cụ trên đều không chạy được.
- **Codex** (đã chạy được, dùng `image_gen` có sẵn, không cần API key): mỗi lần gọi gen một ảnh, prompt đưa qua stdin và yêu cầu rõ "Use the built-in image_gen tool ... copy it to ./NN.png. Do not draw it with code":
  - `codex exec -i <ảnh cảnh 01> --skip-git-repo-check -s workspace-write -C projects/<slug>/scenes/src - < prompt.txt`
  - Gen cảnh 01 trước (bỏ `-i`), rồi đính kèm cảnh 01 cho các cảnh sau để giữ nhân vật và style. Có thể chạy khoảng 3 luồng song song.
  - Ảnh ra nhỏ hơn chuẩn (khoảng `941×1672`), dùng `ffmpeg` đưa về `1080×1920` thành `scenes/NN.jpg`.
- **Antigravity** (`agy -p "<prompt>"`): chế độ `-p` tự từ chối công cụ cần xin quyền, nên user phải cho phép trước trong `permissions.allow` của settings hoặc gen trong app. Không tự thêm `--dangerously-skip-permissions` khi user chưa đồng ý.

## Trước khi bàn giao

- Khi sửa `skills/deeptalk-reel-maker/` (bao gồm `assets/overlay-kit/`), bắt buộc chạy pass toàn bộ test Node.js:
  - `node --test skills/deeptalk-reel-maker/assets/overlay-kit/tests/*.test.mjs skills/deeptalk-reel-maker/tests/*.test.mjs`
- Khi sửa template/composition/preset, chạy `npx hyperframes check <dist_dir> --json --no-cache` (0 lỗi lint/runtime/layout/safe-zone) và kiểm tra `snapshot` hoặc `contact-sheet` bằng mắt trước khi kết luận.
- Khi thay đổi quy trình hoặc CLI flags, cập nhật `README.md` và `SKILL.md` tương ứng. Ghi rõ kiểm thử đã chạy và phần chưa xác minh.
