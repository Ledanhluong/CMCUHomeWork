'use strict';
/* Danh sách thành viên + quản trị tài khoản (chỉ admin) + thống kê */
const db = require('../db');
const { route } = require('../router');
const { ApiError, bad, notFound, conflict } = require('../errors');
const V = require('../validate');

// Thành viên thường chỉ thấy thông tin công khai; email & số điện thoại chỉ dành cho admin.
const publicView = (u) => ({ id: u.id, hoTen: u.hoTen, chucDanh: u.chucDanh, quyen: u.quyen, hue: u.hue, soViec: u.soViec });

module.exports = [
    route('GET', '/api/users', ({ user }) => {
        const list = db.listUsers();
        return { status: 200, data: { users: user.quyen === 'admin' ? list : list.map(publicView) } };
    }),

    // Đổi quyền (chỉ admin; không tự đổi quyền của chính mình)
    route('PATCH', '/api/users/:id', { roles: ['admin'] }, ({ params: [id], body, user }) => {
        const target = db.getUser(id);
        if (!target) throw notFound('Tài khoản này không còn tồn tại.');
        if (target.id === user.id) throw new ApiError(400, 'Bạn không thể tự đổi quyền của chính mình.');
        if (!V.ROLES.includes(body.quyen)) throw bad('Quyền không hợp lệ.', { quyen: 'Chọn quản trị viên hoặc thành viên.' });
        return { status: 200, data: { user: db.setRole(id, body.quyen) } };
    }),

    // Xóa tài khoản (chỉ admin)
    route('DELETE', '/api/users/:id', { roles: ['admin'] }, ({ params: [id], user }) => {
        const target = db.getUser(id);
        if (!target) throw notFound('Tài khoản này không còn tồn tại.');
        if (target.id === user.id) throw new ApiError(400, 'Bạn không thể tự xóa tài khoản của chính mình.');
        const n = db.countTasksOf(id);
        if (n > 0) throw conflict(`${target.hoTen} đang phụ trách ${n} việc. Hãy chuyển các việc đó cho người khác trước khi xóa.`);
        db.deleteUser(id);
        return { status: 200, data: { ok: true } };
    }),

    /* ----- Thống kê & danh mục ----- */
    route('GET', '/api/stats', () => ({ status: 200, data: db.getStats() })),
    route('GET', '/api/subjects', () => ({ status: 200, data: { subjects: db.listSubjects() } })),
    route('GET', '/api/health', { public: true }, () => ({ status: 200, data: { ok: true } }))
];
