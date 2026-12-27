# paint-craft

Skill giúp AI vẽ tranh 9:16, 16:9 hoặc 1:1 hoàn toàn bằng code, không cần mô hình tạo ảnh và chạy được offline. Bạn mô tả cảnh muốn vẽ; skill chọn phong cách, áp dụng các quy tắc hội họa về ánh sáng, bố cục, màu sắc và chiều sâu, rồi viết code tạo ra bức tranh bằng một trong hai engine (`p5-nocturne` hoặc `inkbone`). Có sẵn 16 phong cách, từ thủy mặc, khắc gỗ Nhật Bản đến nắng trưa Địa Trung Hải và sơn dầu cổ điển. Mỗi tranh đều qua bước kiểm tra chất lượng tự động.

## Cài đặt

- Engine `p5-nocturne` (mặc định): cần Node.js, Google Chrome và `ffmpeg`.
- Engine `inkbone` (Rust CPU, nhanh và tất định): tự tải bản dựng sẵn (đối chiếu SHA-256, lưu cache tại `~/.cache/paint-craft/`) ở lần chạy đầu — không cần cài Rust; khi offline hoặc dùng nền tảng khác có thể đặt `INKBONE_BIN` hoặc để tự biên dịch bằng Rust >= 1.88 (`cargo`).

Không cần cài gói npm. Đứng trong thư mục này rồi chạy:

```bash
mkdir -p ~/.agents/skills
ln -s "$PWD" ~/.agents/skills/paint-craft
```

Agent bắt đầu đọc từ [SKILL.md](SKILL.md).

## Thư viện đi kèm

| Thư viện | Phiên bản | Giấy phép | Nguồn |
| --- | --- | --- | --- |
| p5.js | 2.3.3 | [LGPL-2.1](licenses/p5.js-LGPL-2.1.txt) | https://github.com/processing/p5.js |
| p5.brush | 2.2.3 | [MIT](licenses/p5.brush-MIT.md) | https://github.com/acamposuribe/p5.brush |
| inkbone | 0.1.0 | [MIT](licenses/inkbone-MIT.txt) | https://github.com/Sunnyflames/inkbone |

Các thư viện đi kèm được giữ nguyên giấy phép gốc; thay đổi cục bộ trong `inkbone` được ghi ở `engines/inkbone/crate/UPSTREAM.md`.
