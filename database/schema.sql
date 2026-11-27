-- =========================================================
--  NHÓM VIỆC – Cơ sở dữ liệu SQLite (phiên bản 2)
--  Backend chạy file này tự động mỗi lần khởi động
--  (CREATE ... IF NOT EXISTS nên chạy lại nhiều lần vẫn an toàn).
--
--  Quan hệ giữa các bảng:
--    users 1 ──< tasks      (nguoi: người phụ trách)
--    users 1 ──< tasks      (created_by: người tạo)
--    users 1 ──< comments
--    users 1 ──< sessions
--    subjects 1 ──< tasks
--    tasks 1 ──< comments
-- =========================================================

PRAGMA foreign_keys = ON;

-- 1) Tài khoản người dùng (đồng thời là thành viên nhóm)
CREATE TABLE IF NOT EXISTS users (
    id             TEXT    PRIMARY KEY,
    email          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    ho_ten         TEXT    NOT NULL,
    chuc_danh      TEXT    NOT NULL DEFAULT '',          -- vai trò trong nhóm: Lập trình, Thiết kế…
    so_dien_thoai  TEXT    NOT NULL DEFAULT '',
    mat_khau_hash  TEXT    NOT NULL,                     -- scrypt$salt$hash – KHÔNG lưu mật khẩu gốc
    quyen          TEXT    NOT NULL DEFAULT 'member'
                   CHECK (quyen IN ('admin', 'member')), -- phân quyền
    hue            INTEGER NOT NULL DEFAULT 180,         -- màu avatar (0-359)
    created_at     INTEGER NOT NULL                      -- mili-giây
);

-- 2) Phiên đăng nhập (chỉ lưu bản băm SHA-256 của token)
CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT    PRIMARY KEY,
    user_id     TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- 3) Môn học (tách riêng để không lặp lại tên môn ở từng công việc)
CREATE TABLE IF NOT EXISTS subjects (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    ten  TEXT    NOT NULL UNIQUE COLLATE NOCASE
);

-- 4) Công việc (mỗi việc giao cho đúng 1 thành viên)
CREATE TABLE IF NOT EXISTS tasks (
    id          TEXT    PRIMARY KEY,
    tieu_de     TEXT    NOT NULL,
    subject_id  INTEGER NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
    nguoi       TEXT    NOT NULL REFERENCES users(id)    ON DELETE RESTRICT,
    created_by  TEXT             REFERENCES users(id)    ON DELETE SET NULL,
    han         TEXT    NOT NULL
                CHECK (han GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    uu_tien     TEXT    NOT NULL
                CHECK (uu_tien IN ('Cao', 'Trung bình', 'Thấp')),
    trang_thai  TEXT    NOT NULL
                CHECK (trang_thai IN ('Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành')),
    tien_do     INTEGER NOT NULL
                CHECK (tien_do BETWEEN 0 AND 100),
    ghi_chu     TEXT    NOT NULL DEFAULT '',
    ngay_tao    INTEGER NOT NULL,                        -- mili-giây
    updated_at  INTEGER NOT NULL                         -- mili-giây
);
CREATE INDEX IF NOT EXISTS idx_tasks_nguoi      ON tasks(nguoi);
CREATE INDEX IF NOT EXISTS idx_tasks_subject    ON tasks(subject_id);
CREATE INDEX IF NOT EXISTS idx_tasks_han        ON tasks(han);
CREATE INDEX IF NOT EXISTS idx_tasks_trang_thai ON tasks(trang_thai);

-- 5) Bình luận / trao đổi trong từng công việc
CREATE TABLE IF NOT EXISTS comments (
    id          TEXT    PRIMARY KEY,
    task_id     TEXT    NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id     TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    noi_dung    TEXT    NOT NULL,
    created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_task ON comments(task_id);

-- Đánh dấu phiên bản cấu trúc (backend dùng để nhận ra file .db cũ)
PRAGMA user_version = 2;
