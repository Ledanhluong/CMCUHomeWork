'use strict';
/* CRUD công việc + bình luận. Quy tắc phân quyền nằm ở đây (backend), không chỉ ở giao diện:
     - Xem, thêm công việc, bình luận : mọi người đã đăng nhập
     - Sửa / chuyển cột               : quản trị viên, người phụ trách hoặc người tạo
     - Xóa công việc                  : quản trị viên hoặc người tạo
     - Xóa bình luận                  : quản trị viên hoặc chủ bình luận */
const db = require('../db');
const { route } = require('../router');
const { bad, forbidden, notFound, conflict } = require('../errors');
const V = require('../validate');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const canEdit = (user, task) => user.quyen === 'admin' || task.nguoi === user.id || task.nguoiTao === user.id;
const canDelete = (user, task) => user.quyen === 'admin' || task.nguoiTao === user.id;

function mustFind(id) {
    const task = db.getTask(id);
    if (!task) throw notFound('Công việc này không còn tồn tại.');
    return task;
}

function checked(d, { editingId = '', original = null } = {}) {
    const errors = V.validateTask(d, {
        assigneeExists: !!d.nguoi && !!db.getUser(d.nguoi),
        duplicate: !!d.tieuDe && !!d.monHoc && db.isDuplicateTask(d.tieuDe, d.monHoc, editingId),
        original
    });
    if (Object.keys(errors).length) throw bad('Dữ liệu chưa hợp lệ.', errors);
}

const csvCell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // chống "CSV injection" khi mở bằng Excel
    return '"' + s.replace(/"/g, '""') + '"';
};
const fmtDate = (iso) => iso.split('-').reverse().join('/');

module.exports = [
    // 6, 7, 8. Danh sách có tìm kiếm + lọc + sắp xếp + phân trang
    route('GET', '/api/tasks', ({ query }) => ({ status: 200, data: db.queryTasks(V.parseTaskQuery(query)) })),

    // Xuất CSV theo đúng bộ lọc đang chọn (không phân trang)
    route('GET', '/api/tasks/export.csv', ({ query }) => {
        const rows = db.allTasksFiltered(V.parseTaskQuery(query));
        const head = ['Công việc', 'Môn học', 'Phụ trách', 'Hạn nộp', 'Ưu tiên', 'Trạng thái', 'Tiến độ (%)', 'Ghi chú'];
        const lines = [head, ...rows.map((t) => [t.tieuDe, t.monHoc, t.nguoiTen, fmtDate(t.han), t.uuTien, t.trangThai, t.tienDo, t.ghiChu])]
            .map((r) => r.map(csvCell).join(','));
        return {
            status: 200,
            text: '\uFEFF' + lines.join('\r\n'),
            contentType: 'text/csv; charset=utf-8',
            headers: { 'Content-Disposition': 'attachment; filename="bai-tap-nhom.csv"' }
        };
    }),

    // Hoàn tác xóa: tạo lại công việc với id & ngày tạo cũ
    route('POST', '/api/tasks/restore', ({ body, user }) => {
        const id = typeof body.id === 'string' ? body.id : '';
        const ngayTao = Number(body.ngayTao);
        if (!UUID_RE.test(id) || !Number.isFinite(ngayTao) || ngayTao <= 0) throw bad('Dữ liệu khôi phục không hợp lệ.');
        if (db.getTask(id)) throw conflict('Công việc này đang tồn tại.');
        const d = V.cleanTask(body);
        checked(d, { original: { han: d.han } });                  // giữ nguyên hạn cũ dù đã quá hạn
        return { status: 201, data: { task: db.createTask(d, user.id, { id, ngayTao: Math.round(ngayTao) }) } };
    }),

    // Chi tiết 1 công việc + bình luận
    route('GET', '/api/tasks/:id', ({ params: [id] }) => ({
        status: 200, data: { task: mustFind(id), comments: db.listComments(id) }
    })),

    // 5. Thêm
    route('POST', '/api/tasks', ({ body, user }) => {
        const d = V.cleanTask(body);
        checked(d);
        return { status: 201, data: { task: db.createTask(d, user.id) } };
    }),

    // 5. Sửa
    route('PUT', '/api/tasks/:id', ({ params: [id], body, user }) => {
        const original = mustFind(id);
        if (!canEdit(user, original)) throw forbidden('Bạn chỉ được sửa công việc do mình phụ trách hoặc mình tạo.');
        const d = V.cleanTask(body);
        checked(d, { editingId: id, original });
        return { status: 200, data: { task: db.updateTask(id, d) } };
    }),

    // Chuyển cột (kéo thả hoặc nút Lùi/Tiến)
    route('POST', '/api/tasks/:id/move', ({ params: [id], body, user }) => {
        const task = mustFind(id);
        if (!canEdit(user, task)) throw forbidden('Bạn chỉ được chuyển trạng thái công việc do mình phụ trách hoặc mình tạo.');
        if (!V.STATUSES.includes(body.trangThai)) throw bad('Trạng thái không hợp lệ.');
        return { status: 200, data: { task: db.moveTask(id, body.trangThai) } };
    }),

    // 5. Xóa
    route('DELETE', '/api/tasks/:id', ({ params: [id], user }) => {
        const task = mustFind(id);
        if (!canDelete(user, task)) throw forbidden('Chỉ quản trị viên hoặc người tạo mới được xóa công việc này.');
        db.deleteTask(id);
        return { status: 200, data: { ok: true } };
    }),

    /* ----- Bình luận ----- */
    route('POST', '/api/tasks/:id/comments', ({ params: [id], body, user }) => {
        mustFind(id);
        const d = V.cleanComment(body);
        const errors = V.validateComment(d);
        if (Object.keys(errors).length) throw bad('Dữ liệu chưa hợp lệ.', errors);
        return { status: 201, data: { comment: db.createComment(id, user.id, d.noiDung) } };
    }),

    route('DELETE', '/api/comments/:id', ({ params: [id], user }) => {
        const c = db.getComment(id);
        if (!c) throw notFound('Bình luận này không còn tồn tại.');
        if (user.quyen !== 'admin' && c.user_id !== user.id) throw forbidden('Bạn chỉ được xóa bình luận của mình.');
        db.deleteComment(id);
        return { status: 200, data: { ok: true } };
    })
];
