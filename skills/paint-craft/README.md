# paint-craft

Skill giúp AI vẽ tranh dọc 9:16 hoàn toàn bằng code, không cần mô hình tạo ảnh và chạy được offline. Bạn mô tả cảnh muốn vẽ; skill chọn phong cách, áp dụng các quy tắc hội họa về ánh sáng, bố cục, màu sắc và chiều sâu, rồi viết code tạo ra bức tranh. Có sẵn 15 phong cách, từ thủy mặc, khắc gỗ Nhật Bản đến nắng trưa Địa Trung Hải và sơn dầu cổ điển. Mỗi tranh đều qua bước kiểm tra chất lượng tự động.

## Cài đặt

Cần Node.js, Google Chrome và `ffmpeg`. Không cần cài gói npm. Đứng trong thư mục này rồi chạy:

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

Hai file thư viện được giữ nguyên bản, có thể thay bằng phiên bản khác tương thích.
