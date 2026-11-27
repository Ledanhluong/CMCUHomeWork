'use strict';
/* =========================================================
   Lớp truy cập cơ sở dữ liệu (SQLite có sẵn trong Node.js,
   module `node:sqlite` – không cần cài thêm thư viện).
   Mọi câu lệnh đều dùng tham số (?) nên không bị SQL Injection.
   ========================================================= */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const cfg = require('./config');
const { fold, todayISO, addDays } = require('./validate');

/* ---------- Mở database ---------- */
function open() {
    if (cfg.DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(cfg.DB_FILE), { recursive: true });
    let d = new DatabaseSync(cfg.DB_FILE);

    // File .db của phiên bản cũ (chưa có tài khoản) → sao lưu rồi tạo mới, không làm mất dữ liệu cũ.
    const version = d.prepare('PRAGMA user_version').get().user_version;
    const hasOld = d.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").get();
    if (version < 2 && hasOld && cfg.DB_FILE !== ':memory:') {
        d.close();
        const backup = `${cfg.DB_FILE}.bak-${Date.now()}`;
        fs.renameSync(cfg.DB_FILE, backup);
        console.warn(`⚠ Database cũ đã được sao lưu thành: ${path.basename(backup)}`);
        d = new DatabaseSync(cfg.DB_FILE);
    }

    d.exec('PRAGMA foreign_keys = ON;');
    // Hàm fold(): bỏ dấu tiếng Việt + chữ thường → tìm kiếm "ha" ra được "Hà"
    d.function('fold', { deterministic: true }, (v) => fold(v));
    d.exec(fs.readFileSync(cfg.SCHEMA_FILE, 'utf8'));
    return d;
}

const db = open();

/* ---------- Chuyển dòng DB <-> đối tượng JSON ---------- */
const toUser = (r) => r && ({
    id: r.id, email: r.email, hoTen: r.ho_ten, chucDanh: r.chuc_danh,
    soDienThoai: r.so_dien_thoai, quyen: r.quyen, hue: r.hue, ngayTao: r.created_at,
    ...(r.so_viec !== undefined ? { soViec: r.so_viec } : {})
});

const toTask = (r) => r && ({
    id: r.id, tieuDe: r.tieu_de, monHoc: r.mon_hoc, nguoi: r.nguoi, nguoiTao: r.created_by,
    han: r.han, uuTien: r.uu_tien, trangThai: r.trang_thai, tienDo: r.tien_do,
    ghiChu: r.ghi_chu, ngayTao: r.ngay_tao, capNhat: r.updated_at, soBinhLuan: r.so_binh_luan ?? 0
});

const makeId = () => crypto.randomUUID();
const nextHue = (count) => (count * 67 + 170) % 360;
const escapeLike = (s) => s.replace(/[\\%_]/g, '\\$&');

/** Chạy nhiều câu lệnh trong một giao dịch: hoặc thành công hết, hoặc không đổi gì. */
function transaction(fn) {
    db.exec('BEGIN');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }
}

/* ---------- Câu lệnh SQL dùng lại ---------- */
const TASK_SELECT = `
    SELECT t.*, s.ten AS mon_hoc,
           (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS so_binh_luan
    FROM tasks t JOIN subjects s ON s.id = t.subject_id`;

const sql = {
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    allUsers: db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM tasks t WHERE t.nguoi = u.id) AS so_viec
                          FROM users u ORDER BY u.created_at, u.rowid`),
    countUsers: db.prepare('SELECT COUNT(*) AS n FROM users'),
    countAdmins: db.prepare("SELECT COUNT(*) AS n FROM users WHERE quyen = 'admin'"),
    countTasksOf: db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE nguoi = ?'),
    insertUser: db.prepare(`INSERT INTO users (id, email, ho_ten, chuc_danh, so_dien_thoai, mat_khau_hash, quyen, hue, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    updateProfile: db.prepare('UPDATE users SET ho_ten = ?, chuc_danh = ?, so_dien_thoai = ? WHERE id = ?'),
    updatePassword: db.prepare('UPDATE users SET mat_khau_hash = ? WHERE id = ?'),
    updateRole: db.prepare('UPDATE users SET quyen = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),

    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
    sessionUser: db.prepare(`SELECT u.*, s.expires_at AS expires_at FROM sessions s
                             JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteSessionsOf: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),

    allSubjects: db.prepare(`SELECT s.id, s.ten, COUNT(t.id) AS so_viec FROM subjects s
                             LEFT JOIN tasks t ON t.subject_id = s.id GROUP BY s.id ORDER BY s.ten`),
    subjectByFold: db.prepare('SELECT id FROM subjects WHERE fold(ten) = ?'),
    insertSubject: db.prepare('INSERT INTO subjects (ten) VALUES (?)'),
    purgeSubjects: db.prepare('DELETE FROM subjects WHERE id NOT IN (SELECT DISTINCT subject_id FROM tasks)'),

    taskById: db.prepare(`${TASK_SELECT} WHERE t.id = ?`),
    insertTask: db.prepare(`INSERT INTO tasks
        (id, tieu_de, subject_id, nguoi, created_by, han, uu_tien, trang_thai, tien_do, ghi_chu, ngay_tao, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    updateTask: db.prepare(`UPDATE tasks SET tieu_de = ?, subject_id = ?, nguoi = ?, han = ?, uu_tien = ?,
        trang_thai = ?, tien_do = ?, ghi_chu = ?, updated_at = ? WHERE id = ?`),
    setStatus: db.prepare('UPDATE tasks SET trang_thai = ?, tien_do = ?, updated_at = ? WHERE id = ?'),
    deleteTask: db.prepare('DELETE FROM tasks WHERE id = ?'),
    duplicate: db.prepare(`SELECT 1 AS x FROM tasks t JOIN subjects s ON s.id = t.subject_id
                           WHERE fold(t.tieu_de) = ? AND fold(s.ten) = ? AND t.id != ? LIMIT 1`),

    commentsOf: db.prepare(`SELECT c.id, c.noi_dung, c.created_at, c.user_id, u.ho_ten, u.hue
                            FROM comments c JOIN users u ON u.id = c.user_id
                            WHERE c.task_id = ? ORDER BY c.created_at, c.rowid`),
    commentById: db.prepare('SELECT * FROM comments WHERE id = ?'),
    insertComment: db.prepare('INSERT INTO comments (id, task_id, user_id, noi_dung, created_at) VALUES (?, ?, ?, ?, ?)'),
    deleteComment: db.prepare('DELETE FROM comments WHERE id = ?'),

    getMeta: null
};

/* =============== NGƯỜI DÙNG ================= */
const getUser = (id) => toUser(sql.userById.get(id));
const getUserRowByEmail = (email) => sql.userByEmail.get(String(email).toLowerCase()) || null;   // gồm mat_khau_hash
const listUsers = () => sql.allUsers.all().map(toUser);
const countAdmins = () => sql.countAdmins.get().n;
const countTasksOf = (id) => sql.countTasksOf.get(id).n;

function createUser({ email, hoTen, matKhauHash, quyen = 'member', chucDanh = '', soDienThoai = '' }) {
    const id = makeId();
    const hue = nextHue(sql.countUsers.get().n);
    sql.insertUser.run(id, email.toLowerCase(), hoTen, chucDanh, soDienThoai, matKhauHash, quyen, hue, Date.now());
    return getUser(id);
}

function updateProfile(id, { hoTen, chucDanh, soDienThoai }) {
    sql.updateProfile.run(hoTen, chucDanh, soDienThoai, id);
    return getUser(id);
}
const updatePassword = (id, hash) => sql.updatePassword.run(hash, id);
function setRole(id, quyen) { sql.updateRole.run(quyen, id); return getUser(id); }
const deleteUser = (id) => sql.deleteUser.run(id).changes > 0;

/* =============== PHIÊN ĐĂNG NHẬP ================= */
const createSession = (userId, tokenHash, expiresAt) => sql.insertSession.run(tokenHash, userId, Date.now(), expiresAt);
function findSessionUser(tokenHash) {
    const r = sql.sessionUser.get(tokenHash);
    if (!r) return null;
    if (r.expires_at <= Date.now()) { sql.deleteSession.run(tokenHash); return null; }
    return toUser(r);
}
const deleteSession = (tokenHash) => sql.deleteSession.run(tokenHash);
const deleteOtherSessions = (userId, keepHash) => sql.deleteSessionsOf.run(userId, keepHash);
const purgeExpiredSessions = () => sql.purgeSessions.run(Date.now()).changes;

/* =============== MÔN HỌC ================= */
const listSubjects = () => sql.allSubjects.all().map((r) => ({ id: r.id, ten: r.ten, soViec: r.so_viec }));

/** Tìm môn theo tên (không phân biệt hoa thường/dấu); chưa có thì tạo mới. */
function findOrCreateSubject(ten) {
    const found = sql.subjectByFold.get(fold(ten));
    if (found) return found.id;
    return Number(sql.insertSubject.run(ten).lastInsertRowid);
}

/* =============== CÔNG VIỆC ================= */
const getTask = (id) => toTask(sql.taskById.get(id));
const isDuplicateTask = (tieuDe, monHoc, excludeId = '') => !!sql.duplicate.get(fold(tieuDe), fold(monHoc), excludeId);

function createTask(d, createdBy, { id = makeId(), ngayTao = Date.now() } = {}) {
    transaction(() => {
        const sid = findOrCreateSubject(d.monHoc);
        sql.insertTask.run(id, d.tieuDe, sid, d.nguoi, createdBy, d.han, d.uuTien, d.trangThai, Number(d.tienDo), d.ghiChu, ngayTao, Date.now());
    });
    return getTask(id);
}

function updateTask(id, d) {
    transaction(() => {
        const sid = findOrCreateSubject(d.monHoc);
        sql.updateTask.run(d.tieuDe, sid, d.nguoi, d.han, d.uuTien, d.trangThai, Number(d.tienDo), d.ghiChu, Date.now(), id);
        sql.purgeSubjects.run();
    });
    return getTask(id);
}

/** Chuyển cột; tự chỉnh tiến độ cho khớp trạng thái mới. */
function moveTask(id, status) {
    const t = getTask(id);
    if (!t) return null;
    let tienDo = t.tienDo;
    if (status === 'Hoàn thành') tienDo = 100;
    else if (tienDo === 100 && status === 'Cần làm') tienDo = 0;
    else if (tienDo === 100 && status === 'Đang làm') tienDo = 90;
    sql.setStatus.run(status, tienDo, Date.now(), id);
    return getTask(id);
}

function deleteTask(id) {
    return transaction(() => {
        const ok = sql.deleteTask.run(id).changes > 0;
        sql.purgeSubjects.run();
        return ok;
    });
}

const PRIO_SQL = "CASE t.uu_tien WHEN 'Cao' THEN 3 WHEN 'Trung bình' THEN 2 ELSE 1 END";
const ORDER_SQL = {
    han: 't.han', uuTien: PRIO_SQL, tienDo: 't.tien_do', tieuDe: 'fold(t.tieu_de)', ngayTao: 't.ngay_tao'
};

/** Dựng mệnh đề WHERE từ các bộ lọc (chỉ ghép tham số, không ghép chuỗi người dùng nhập). */
function buildWhere(f, today) {
    const where = [], args = [];
    if (f.q) {
        where.push("fold(t.tieu_de || ' ' || s.ten || ' ' || t.ghi_chu || ' ' || u.ho_ten) LIKE ? ESCAPE '\\'");
        args.push('%' + escapeLike(fold(f.q).trim()) + '%');
    }
    if (f.nguoi) { where.push('t.nguoi = ?'); args.push(f.nguoi); }
    if (f.monHoc) { where.push('fold(s.ten) = ?'); args.push(fold(f.monHoc)); }
    if (f.uuTien) { where.push('t.uu_tien = ?'); args.push(f.uuTien); }
    if (f.trangThai) { where.push('t.trang_thai = ?'); args.push(f.trangThai); }
    if (f.han === 'late') { where.push("t.trang_thai != 'Hoàn thành' AND t.han < ?"); args.push(today); }
    if (f.han === 'soon') { where.push("t.trang_thai != 'Hoàn thành' AND t.han >= ? AND t.han <= ?"); args.push(today, addDays(3)); }
    if (f.han === 'week') { where.push("t.trang_thai != 'Hoàn thành' AND t.han >= ? AND t.han <= ?"); args.push(today, addDays(7)); }
    return { clause: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
}

const FROM_SQL = 'FROM tasks t JOIN subjects s ON s.id = t.subject_id JOIN users u ON u.id = t.nguoi';

/** Tìm kiếm + lọc + sắp xếp + phân trang. */
function queryTasks(f, today = todayISO()) {
    const { clause, args } = buildWhere(f, today);
    const total = db.prepare(`SELECT COUNT(*) AS n ${FROM_SQL} ${clause}`).get(...args).n;
    const totalPages = Math.max(1, Math.ceil(total / f.pageSize));
    const page = Math.min(f.page, totalPages);
    const order = `${ORDER_SQL[f.sort] || ORDER_SQL.han} ${f.dir === 'desc' ? 'DESC' : 'ASC'}, ${PRIO_SQL} DESC, fold(t.tieu_de), t.id`;
    const rows = db.prepare(`
        SELECT t.*, s.ten AS mon_hoc,
               (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS so_binh_luan
        ${FROM_SQL} ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`)
        .all(...args, f.pageSize, (page - 1) * f.pageSize);
    return { items: rows.map(toTask), total, page, pageSize: f.pageSize, totalPages };
}

/** Toàn bộ kết quả theo bộ lọc (không phân trang) – dùng để xuất CSV. */
function allTasksFiltered(f, today = todayISO()) {
    const { clause, args } = buildWhere(f, today);
    const order = `${ORDER_SQL[f.sort] || ORDER_SQL.han} ${f.dir === 'desc' ? 'DESC' : 'ASC'}, fold(t.tieu_de), t.id`;
    return db.prepare(`
        SELECT t.*, s.ten AS mon_hoc, u.ho_ten AS nguoi_ten ${FROM_SQL} ${clause} ORDER BY ${order}`)
        .all(...args).map((r) => ({ ...toTask(r), nguoiTen: r.nguoi_ten }));
}

/* =============== BÌNH LUẬN ================= */
const toComment = (r) => ({
    id: r.id, noiDung: r.noi_dung, ngayTao: r.created_at,
    nguoi: { id: r.user_id, hoTen: r.ho_ten, hue: r.hue }
});
const listComments = (taskId) => sql.commentsOf.all(taskId).map(toComment);
const getComment = (id) => sql.commentById.get(id) || null;
function createComment(taskId, userId, noiDung) {
    const id = makeId();
    sql.insertComment.run(id, taskId, userId, noiDung, Date.now());
    return listComments(taskId).find((c) => c.id === id);
}
const deleteComment = (id) => sql.deleteComment.run(id).changes > 0;

/* =============== THỐNG KÊ ================= */
function getStats(today = todayISO()) {
    const one = (q, ...a) => db.prepare(q).get(...a);
    const soon = addDays(3);
    const total = one('SELECT COUNT(*) AS n FROM tasks').n;

    const byStatus = { 'Cần làm': 0, 'Đang làm': 0, 'Chờ duyệt': 0, 'Hoàn thành': 0 };
    db.prepare('SELECT trang_thai AS k, COUNT(*) AS n FROM tasks GROUP BY trang_thai').all().forEach((r) => { byStatus[r.k] = r.n; });

    const byPriority = { 'Cao': 0, 'Trung bình': 0, 'Thấp': 0 };
    db.prepare('SELECT uu_tien AS k, COUNT(*) AS n FROM tasks GROUP BY uu_tien').all().forEach((r) => { byPriority[r.k] = r.n; });

    return {
        total,
        done: byStatus['Hoàn thành'],
        doing: byStatus['Đang làm'],
        late: one("SELECT COUNT(*) AS n FROM tasks WHERE trang_thai != 'Hoàn thành' AND han < ?", today).n,
        soon: one("SELECT COUNT(*) AS n FROM tasks WHERE trang_thai != 'Hoàn thành' AND han >= ? AND han <= ?", today, soon).n,
        avgProgress: Math.round(one('SELECT COALESCE(AVG(tien_do), 0) AS a FROM tasks').a),
        byStatus,
        byPriority,
        bySubject: db.prepare(`
            SELECT s.ten AS mon_hoc, COUNT(t.id) AS total,
                   SUM(CASE WHEN t.trang_thai = 'Hoàn thành' THEN 1 ELSE 0 END) AS done,
                   COALESCE(ROUND(AVG(t.tien_do)), 0) AS avg
            FROM subjects s LEFT JOIN tasks t ON t.subject_id = s.id
            GROUP BY s.id ORDER BY s.ten`).all()
            .map((r) => ({ monHoc: r.mon_hoc, total: r.total, done: r.done || 0, avgProgress: r.avg })),
        byMember: db.prepare(`
            SELECT u.id, u.ho_ten, u.hue, COUNT(t.id) AS total,
                   SUM(CASE WHEN t.trang_thai = 'Hoàn thành' THEN 1 ELSE 0 END) AS done
            FROM users u LEFT JOIN tasks t ON t.nguoi = u.id
            GROUP BY u.id ORDER BY u.created_at, u.rowid`).all()
            .map((r) => ({ id: r.id, hoTen: r.ho_ten, hue: r.hue, total: r.total, done: r.done || 0, open: r.total - (r.done || 0) }))
    };
}

/* =============== DỮ LIỆU MẪU ================= */
/** Xóa sạch và nạp lại dữ liệu mẫu từ database/seed.sql (dùng cho `npm run reset-db`). */
function loadSample() {
    transaction(() => {
        ['comments', 'tasks', 'subjects', 'sessions', 'users'].forEach((t) => db.exec(`DELETE FROM ${t}`));
        db.exec(fs.readFileSync(cfg.SEED_FILE, 'utf8'));
    });
}

/** Lần chạy đầu tiên (database trống) → nạp dữ liệu mẫu để có cái xem ngay. */
function seedIfEmpty() {
    if (sql.countUsers.get().n === 0) { loadSample(); return true; }
    return false;
}

function close() { try { db.close(); } catch { /* đã đóng */ } }

module.exports = {
    db, transaction, seedIfEmpty, loadSample, close,
    getUser, getUserRowByEmail, listUsers, createUser, updateProfile, updatePassword, setRole, deleteUser, countAdmins, countTasksOf,
    createSession, findSessionUser, deleteSession, deleteOtherSessions, purgeExpiredSessions,
    listSubjects,
    getTask, createTask, updateTask, moveTask, deleteTask, isDuplicateTask, queryTasks, allTasksFiltered,
    listComments, getComment, createComment, deleteComment,
    getStats
};
