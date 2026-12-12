# RPG Maker MV Dialogue Translator Tool

Công cụ web hỗ trợ trích xuất, quản lý và dịch nội dung hội thoại, lựa chọn, menu và dữ liệu của game **RPG Maker MV** (`www/data/*.json` và `www/js/plugins.js`) sang tiếng Việt.

## Tính năng chính

- **Tách & giữ nguyên cấu trúc hội thoại**:
  - Tự động nhận diện tên nhân vật (`\nc<...>`, `\npc<...>`, `\n<...>`, `\dac Name:`, `\dac【...】`,...) tách riêng khỏi nội dung thoại.
  - Hỗ trợ câu lựa chọn (`102/402`, giữ nguyên điều kiện `if(...)`, `\dDCOG[...]`), chữ cuộn (`105/405`), biến chuỗi (`122`), chữ nổi (`356`), Database (`Actors`, `Items`, `Skills`,...), `System.json` và menu `Drill_SceneSelfplateA/B/K/L` trong `plugins.js`.
  - Bảo vệ các mã điều khiển đặc biệt (`\c[...]`, `\v[...]`, `\i[...]`, `\dac`, `\{`, `\}`,...) khi chỉnh sửa và khi áp lại vào game.
- **Giao diện Web 2 cột (`http://localhost:3456`)**:
  - Cột trái: Danh sách file đã nạp, trạng thái & thanh tiến độ `%`, lọc theo trạng thái và tìm kiếm từ khóa trên toàn bộ file.
  - Cột phải: So sánh song song **Bản gốc (trái)** và **Bản dịch tiếng Việt (phải)**.
  - Thanh tiến trình trực tiếp khi bấm **🚀 Áp tất cả vào Game** (tự động sao lưu file gốc vào `translator-tool/workspace/backups/` trước khi ghi).
- **Xuất / Nhập tài liệu Google Dịch**:
  - Hỗ trợ xuất và nhập định dạng `.docx` (Word), `.xlsx` (Excel) và `.txt` (từng file hoặc gộp hàng loạt theo lô), tự động khôi phục thẻ `[@...]` nếu bị công cụ dịch làm biến dạng.
- **Đồng bộ bản dịch cũ & Từ điển nhân vật**:
  - Hỗ trợ khớp bản dịch từ thư mục cũ theo nội dung tiếng Anh gốc + Event ID và thay thế tên nhân vật hàng loạt.

## Cách sử dụng

1. Sao chép thư mục `translator-tool/` và file `start-translator.bat` vào thư mục gốc của game RPG Maker MV (cùng cấp với thư mục `www/`), **hoặc** chạy tool rồi chọn/nhập đường dẫn tới thư mục `www/data` của game trên giao diện web.
2. Yêu cầu cài đặt sẵn **Node.js** (không cần cài thêm thư viện ngoài — chỉ dùng module chuẩn của Node.js).
3. Chạy `start-translator.bat` hoặc mở terminal tại thư mục chứa tool và chạy:
   ```bash
   node translator-tool/server.js
   ```
4. Mở trình duyệt tại **http://localhost:3456**.
