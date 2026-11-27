# Nhóm việc – Quản lý bài tập nhóm

Ứng dụng web quản lý bài tập nhóm: **đăng nhập, phân quyền**, phân công việc, theo dõi tiến độ, hạn nộp, trao đổi và thống kê.
Gồm **3 tầng**: giao diện (frontend) → máy chủ RESTful API (backend Node.js) → cơ sở dữ liệu (SQLite).

> Đề tài: bài tập lớn học phần *Phát triển ứng dụng Web* (PROG2008).
> Báo cáo đầy đủ: [`docs/BAO_CAO.md`](docs/BAO_CAO.md) · Hướng dẫn sử dụng: [`docs/HUONG_DAN_SU_DUNG.md`](docs/HUONG_DAN_SU_DUNG.md)

## Chức năng

| # | Nhóm chức năng | Có trong ứng dụng |
|---|----------------|-------------------|
| 1 | Đăng ký | Tạo tài khoản bằng email + mật khẩu (kiểm tra ở cả trình duyệt và máy chủ) |
| 2 | Đăng nhập | Xác thực email/mật khẩu, phiên đăng nhập bằng cookie `HttpOnly`, khóa tạm khi sai quá 5 lần |
| 3 | Đăng xuất | Xóa phiên ở máy chủ + xóa cookie |
| 4 | Quản lý tài khoản | Xem/cập nhật họ tên, chức danh, số điện thoại; đổi mật khẩu |
| 5 | Quản lý dữ liệu | Thêm, sửa, xóa, xem công việc (+ hoàn tác xóa, bình luận) |
| 6 | Tìm kiếm | Theo từ khóa, **không phân biệt hoa thường và dấu tiếng Việt** |
| 7 | Lọc dữ liệu | Theo người phụ trách, môn học, trạng thái, ưu tiên, hạn nộp (kết hợp được nhiều điều kiện) |
| 8 | Phân trang | Phân trang phía máy chủ, chọn 6/10/12/20/50 việc mỗi trang |
| 9 | Phân quyền | 2 vai trò: **Quản trị viên (admin)** và **Thành viên (member)** – kiểm soát ở backend |
| 10 | Thống kê | Tiến độ chung, theo trạng thái, theo môn học, khối lượng theo thành viên; xuất CSV |

## Cấu trúc thư mục

```
quan-ly-bai-tap-nhom/
├─ frontend/               Giao diện chạy trên trình duyệt
│  ├─ login.html / login.js       Đăng nhập + đăng ký
│  ├─ index.html / script.js      Tổng quan, thống kê, bảng công việc, phân trang
│  ├─ users.html / users.js       Danh sách thành viên + quản trị tài khoản (admin)
│  ├─ profile.html / profile.js   Tài khoản cá nhân, đổi mật khẩu
│  ├─ common.js                   Dùng chung: gọi API, điều hướng, thông báo, kiểm tra dữ liệu
│  └─ style.css                   Giao diện (responsive, sáng/tối)
├─ backend/                Máy chủ Node.js (không cần cài thư viện)
│  ├─ server.js            Điểm khởi động
│  ├─ app.js               HTTP server, kiểm tra đăng nhập/phân quyền, phục vụ frontend
│  ├─ router.js            Định tuyến API
│  ├─ routes/              auth.js · tasks.js · users.js (RESTful API)
│  ├─ auth.js              Băm mật khẩu (scrypt), phiên đăng nhập, chống dò mật khẩu
│  ├─ validate.js          Kiểm tra dữ liệu phía máy chủ
│  ├─ db.js                Truy vấn SQLite (câu lệnh tham số hóa)
│  ├─ config.js            Đọc cấu hình từ .env
│  └─ reset-db.js          Nạp lại dữ liệu mẫu
├─ database/
│  ├─ schema.sql           Tạo CSDL: 5 bảng, khóa chính/ngoại, ràng buộc
│  └─ seed.sql             Dữ liệu mẫu (5 tài khoản, 3 môn, 11 việc, 6 bình luận)
├─ tests/api.test.js       24 bài kiểm thử tự động cho backend
├─ docs/                   BAO_CAO.docx/.pdf, hướng dẫn, slide/, video/, diagrams/, images/
├─ Dockerfile              Đóng gói chạy bằng Docker (xem báo cáo mục 13)
├─ .env.example            Mẫu cấu hình (sao chép thành .env)
└─ package.json
```

## Yêu cầu

**Node.js 22.13 trở lên** (nên dùng bản LTS mới nhất). Tải tại <https://nodejs.org>. Kiểm tra bằng lệnh `node -v`.

Không cần `npm install` – dự án không dùng thư viện ngoài (SQLite có sẵn trong Node.js).

## Cài đặt và chạy

1. Giải nén, mở thư mục `quan-ly-bai-tap-nhom` bằng VS Code (hoặc mở Terminal tại thư mục này).
2. *(Không bắt buộc)* Sao chép `.env.example` thành `.env` nếu muốn đổi cổng/đường dẫn database.
3. Chạy:
   ```
   npm start
   ```
   (hoặc nhấn **F5** trong VS Code). Lần chạy đầu, database được tạo từ `database/schema.sql` và nạp dữ liệu mẫu từ `database/seed.sql`.
4. Mở <http://localhost:3000>.

### Tài khoản dùng thử

| Vai trò | Email | Mật khẩu |
|---------|-------|----------|
| Quản trị viên | `minhanh@example.com` | `Admin@123` |
| Thành viên | `quocbao@example.com` | `Member@123` |
| Thành viên | `thuha@example.com`, `duchuy@example.com`, `khanhlinh@example.com` | `Member@123` |

Hoặc bấm **Đăng ký** để tự tạo tài khoản thành viên mới. (Trang đăng nhập có nút điền sẵn tài khoản demo.)

### Lệnh khác

| Lệnh | Tác dụng |
|------|----------|
| `npm run dev` | Chạy và tự khởi động lại khi sửa code backend |
| `npm test` | Chạy 24 bài kiểm thử tự động (dùng database tạm, không ảnh hưởng dữ liệu thật) |
| `npm run reset-db` | Xóa sạch và nạp lại dữ liệu mẫu (**tắt máy chủ trước**) |

### Đổi cổng

Mặc định cổng 3000. Đặt trong file `.env` (`PORT=3001`) hoặc dùng biến môi trường:
PowerShell `$env:PORT=3001; npm start` · cmd `set PORT=3001 && npm start` · macOS/Linux `PORT=3001 npm start`.

Mặc định chỉ máy bạn truy cập được. Muốn điện thoại cùng Wi-Fi vào xem: `HOST=0.0.0.0` (chỉ nên dùng ở mạng tin cậy).

## Cơ sở dữ liệu

Dữ liệu nằm trong file `database/nhomviec.db` (SQLite), tắt/bật máy chủ vẫn còn. Xem trực tiếp bằng tiện ích *SQLite Viewer* của VS Code.

| Bảng | Vai trò | Khóa ngoại |
|------|---------|-----------|
| `users` | Tài khoản (email, mật khẩu băm, quyền `admin`/`member`) | — |
| `sessions` | Phiên đăng nhập (lưu bản băm token) | `user_id → users` |
| `subjects` | Môn học (không lặp tên) | — |
| `tasks` | Công việc | `subject_id → subjects`, `nguoi → users`, `created_by → users` |
| `comments` | Bình luận theo công việc | `task_id → tasks`, `user_id → users` |

Sơ đồ ERD chi tiết: xem `docs/BAO_CAO.md`. Nếu bạn đang có file `.db` của phiên bản cũ, ứng dụng tự sao lưu thành `nhomviec.db.bak-…` rồi tạo database mới.

## API (RESTful, dữ liệu JSON)

Mọi API (trừ đăng ký/đăng nhập/đăng xuất/health) yêu cầu đăng nhập. Yêu cầu ghi dữ liệu cần header `Content-Type: application/json`.
Lỗi trả về dạng `{ "error": "thông báo", "fields": { "tenTruong": "lỗi" } }` với mã 400/401/403/404/409/415/429.

| Phương thức | Đường dẫn | Quyền | Chức năng |
|-------------|-----------|-------|-----------|
| POST | `/api/auth/register` | công khai | Đăng ký (quyền mặc định `member`) |
| POST | `/api/auth/login` | công khai | Đăng nhập |
| POST | `/api/auth/logout` | công khai | Đăng xuất |
| GET | `/api/auth/me` | đăng nhập | Thông tin người đang đăng nhập |
| PUT | `/api/auth/profile` | đăng nhập | Cập nhật hồ sơ |
| PUT | `/api/auth/password` | đăng nhập | Đổi mật khẩu |
| GET | `/api/tasks?q=&nguoi=&monHoc=&uuTien=&trangThai=&han=&sort=&dir=&page=&pageSize=` | đăng nhập | Tìm kiếm + lọc + sắp xếp + phân trang |
| GET | `/api/tasks/export.csv?…` | đăng nhập | Xuất CSV theo bộ lọc |
| GET | `/api/tasks/:id` | đăng nhập | Chi tiết + bình luận |
| POST | `/api/tasks` | đăng nhập | Thêm công việc |
| PUT | `/api/tasks/:id` | admin / người phụ trách / người tạo | Sửa |
| POST | `/api/tasks/:id/move` | admin / người phụ trách / người tạo | Chuyển trạng thái `{ "trangThai": "Đang làm" }` |
| DELETE | `/api/tasks/:id` | admin / người tạo | Xóa |
| POST | `/api/tasks/restore` | đăng nhập | Hoàn tác xóa |
| POST | `/api/tasks/:id/comments` | đăng nhập | Thêm bình luận |
| DELETE | `/api/comments/:id` | admin / chủ bình luận | Xóa bình luận |
| GET | `/api/users` | đăng nhập | Danh sách thành viên (email/SĐT chỉ admin thấy) |
| PATCH | `/api/users/:id` | **admin** | Đổi quyền `{ "quyen": "admin" }` |
| DELETE | `/api/users/:id` | **admin** | Xóa tài khoản (không tự xóa; từ chối nếu còn việc) |
| GET | `/api/stats` | đăng nhập | Thống kê tổng hợp |
| GET | `/api/subjects` | đăng nhập | Danh sách môn học |

## Bảo mật

- **Mật khẩu không lưu dạng văn bản thuần**: băm `scrypt` + salt ngẫu nhiên từng người; so sánh hằng thời gian.
- **Phiên đăng nhập**: token ngẫu nhiên 256 bit trong cookie `HttpOnly; SameSite=Strict` (thêm `Secure` khi `COOKIE_SECURE=true`); database chỉ lưu bản băm SHA-256 của token.
- **Phân quyền ở backend**: mỗi API kiểm tra đăng nhập và vai trò; thao tác vượt quyền trả `403`. Giao diện chỉ ẩn/hiện nút cho tiện.
- **Kiểm tra dữ liệu hai phía** (trình duyệt + máy chủ); máy chủ là nơi quyết định cuối cùng.
- **Chống SQL Injection** (câu lệnh tham số hóa), **XSS** (escape HTML khi hiển thị), **CSRF** (SameSite + kiểm tra Origin + bắt buộc JSON), **CSV injection**, **path traversal**; có header `Content-Security-Policy`, `X-Frame-Options`, `nosniff`.
- **Chống dò mật khẩu**: sai 5 lần thì khóa 15 phút theo (IP, email).
- **Không lộ cấu hình**: cổng, đường dẫn database… đọc từ `.env` (đã nằm trong `.gitignore`), file `.db` cũng không đưa lên Git.

## Đưa lên GitHub

```
git init
git add .
git commit -m "Nhóm việc: quản lý bài tập nhóm"
git branch -M main
git remote add origin https://github.com/<tai-khoan>/quan-ly-bai-tap-nhom.git
git push -u origin main
```

## Gặp lỗi?

| Thông báo | Cách xử lý |
|-----------|-----------|
| `Bạn đang dùng Node.js …` | Cài Node.js 22.13 trở lên. |
| `Cổng 3000 đang được chương trình khác dùng` | Tắt chương trình đó hoặc đổi cổng. |
| Trang báo *Không tải được dữ liệu* | Máy chủ chưa chạy hoặc đã tắt – xem Terminal rồi bấm **Thử lại**. |
| `'node' is not recognized` | Cài Node.js, rồi đóng và mở lại VS Code. |
| Quên mật khẩu admin | Tắt máy chủ, chạy `npm run reset-db` (sẽ nạp lại dữ liệu mẫu). |
