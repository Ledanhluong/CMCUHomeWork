'use strict';
/* =========================================================
   Kiểm thử tự động cho backend:  npm test
   Chạy trên database tạm (không đụng tới database thật).
   ========================================================= */
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const test = require('node:test');
const assert = require('node:assert/strict');

const DB_FILE = path.join(os.tmpdir(), `nhomviec-test-${process.pid}-${Date.now()}.db`);
process.env.DB_FILE = DB_FILE;

const db = require('../backend/db');
const A = require('../backend/auth');
const { createApp } = require('../backend/app');
const { addDays } = require('../backend/validate');

let server, base;

test.before(async () => {
    db.loadSample();
    server = createApp({ log: false });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
    server.close();
    db.close();
    for (const ext of ['', '-journal']) fs.rmSync(DB_FILE + ext, { force: true });
});
test.beforeEach(() => A.resetLimiter());

/* ---------- Trình khách giả lập (giữ cookie như trình duyệt) ---------- */
function client() {
    let cookie = '';
    const call = async (method, url, body, extraHeaders = {}) => {
        const res = await fetch(base + url, {
            method,
            headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extraHeaders },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        const set = res.headers.getSetCookie?.() || [];
        if (set.length) cookie = set[0].split(';')[0].endsWith('=') ? '' : set[0].split(';')[0];
        const text = await res.text();
        let data = null; try { data = JSON.parse(text); } catch { /* không phải JSON */ }
        return { status: res.status, data, text, headers: res.headers, setCookie: set[0] || '' };
    };
    return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b ?? {}), put: (u, b) => call('PUT', u, b),
             patch: (u, b) => call('PATCH', u, b), del: (u) => call('DELETE', u, {}), raw: call, jar: () => cookie };
}

const ADMIN = { email: 'minhanh@example.com', matKhau: 'Admin@123' };
const BAO = { email: 'quocbao@example.com', matKhau: 'Member@123' };      // thành viên
const HA = { email: 'thuha@example.com', matKhau: 'Member@123' };

async function login(acc) {
    const c = client();
    const r = await c.post('/api/auth/login', acc);
    assert.equal(r.status, 200, `đăng nhập ${acc.email}`);
    return c;
}
const newTask = (over = {}) => ({
    tieuDe: 'Việc kiểm thử', monHoc: 'Lập trình Web', nguoi: '', han: addDays(5),
    uuTien: 'Trung bình', trangThai: 'Cần làm', tienDo: 0, ghiChu: '', ...over
});

/* =================== ĐĂNG KÝ / ĐĂNG NHẬP / ĐĂNG XUẤT =================== */
test('chưa đăng nhập thì không gọi được API dữ liệu (401)', async () => {
    const c = client();
    for (const u of ['/api/tasks', '/api/stats', '/api/users', '/api/subjects', '/api/auth/me']) {
        assert.equal((await c.get(u)).status, 401, u);
    }
});

test('đăng ký: kiểm tra dữ liệu ở máy chủ', async () => {
    const c = client();
    const r = await c.post('/api/auth/register', { hoTen: 'A1', email: 'sai-email', matKhau: '123', nhapLai: '456' });
    assert.equal(r.status, 400);
    assert.ok(r.data.fields.hoTen && r.data.fields.email && r.data.fields.matKhau);

    const r2 = await c.post('/api/auth/register', { hoTen: 'Nguyễn Văn Test', email: 'test@example.com', matKhau: 'abcdefgh', nhapLai: 'abcdefgh' });
    assert.match(r2.data.fields.matKhau, /chữ và số/);

    const r3 = await c.post('/api/auth/register', { hoTen: 'Nguyễn Văn Test', email: 'test@example.com', matKhau: 'Abcd1234', nhapLai: 'Abcd12345' });
    assert.ok(r3.data.fields.nhapLai);
});

test('đăng ký thành công: tự đăng nhập, quyền mặc định là member, mật khẩu được băm', async () => {
    const c = client();
    const r = await c.post('/api/auth/register', { hoTen: 'Nguyễn Văn Test', email: 'Test.User@Example.com', matKhau: 'Abcd1234', nhapLai: 'Abcd1234' });
    assert.equal(r.status, 201);
    assert.equal(r.data.user.quyen, 'member');
    assert.equal(r.data.user.email, 'test.user@example.com');
    assert.ok(!('matKhauHash' in r.data.user) && !JSON.stringify(r.data).includes('scrypt'));
    assert.match(r.setCookie, /HttpOnly/);
    assert.match(r.setCookie, /SameSite=Strict/);
    assert.equal((await c.get('/api/auth/me')).data.user.email, 'test.user@example.com');

    // Trong database chỉ có bản băm, không có mật khẩu gốc
    const row = db.getUserRowByEmail('test.user@example.com');
    assert.match(row.mat_khau_hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.ok(!row.mat_khau_hash.includes('Abcd1234'));

    // Email đã tồn tại (không phân biệt hoa thường)
    const dup = await client().post('/api/auth/register', { hoTen: 'Người Khác', email: 'TEST.user@example.com', matKhau: 'Abcd1234', nhapLai: 'Abcd1234' });
    assert.equal(dup.status, 400);
    assert.match(dup.data.fields.email, /đã được đăng ký/);
});

test('hai lần băm cùng một mật khẩu cho kết quả khác nhau (salt) nhưng đều xác minh đúng', async () => {
    const h1 = await A.hashPassword('Abcd1234'), h2 = await A.hashPassword('Abcd1234');
    assert.notEqual(h1, h2);
    assert.ok(await A.verifyPassword('Abcd1234', h1) && await A.verifyPassword('Abcd1234', h2));
    assert.ok(!(await A.verifyPassword('abcd1234', h1)));
    assert.ok(!(await A.verifyPassword('x', undefined)));
});

test('đăng nhập sai / đúng; tài khoản mẫu trong seed.sql đăng nhập được', async () => {
    const c = client();
    assert.equal((await c.post('/api/auth/login', { email: ADMIN.email, matKhau: 'sai-mat-khau1' })).status, 401);
    assert.equal((await c.post('/api/auth/login', { email: 'khong-co@example.com', matKhau: 'Abcd1234' })).status, 401);
    assert.equal((await c.post('/api/auth/login', { email: '', matKhau: '' })).status, 400);

    const a = await c.post('/api/auth/login', ADMIN);
    assert.equal(a.status, 200);
    assert.equal(a.data.user.quyen, 'admin');
    for (const acc of [BAO, HA, { email: 'duchuy@example.com', matKhau: 'Member@123' }, { email: 'khanhlinh@example.com', matKhau: 'Member@123' }]) {
        assert.equal((await client().post('/api/auth/login', acc)).status, 200, acc.email);
    }
});

test('đăng xuất: phiên bị xóa, dùng lại cookie cũ không được', async () => {
    const c = await login(BAO);
    const oldCookie = c.jar();
    assert.equal((await c.get('/api/auth/me')).status, 200);
    const out = await c.post('/api/auth/logout');
    assert.equal(out.status, 200);
    assert.match(out.setCookie, /Max-Age=0/);
    assert.equal((await c.get('/api/auth/me')).status, 401);

    const replay = client();
    const r = await replay.raw('GET', '/api/auth/me', undefined, { Cookie: oldCookie });
    assert.equal(r.status, 401);
});

test('khóa tạm sau 5 lần đăng nhập sai (chống dò mật khẩu)', async () => {
    const c = client();
    for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/login', { email: HA.email, matKhau: 'Sai-mat-khau1' })).status, 401);
    const r = await c.post('/api/auth/login', HA);          // đúng mật khẩu nhưng đang bị khóa
    assert.equal(r.status, 429);
    assert.match(r.data.error, /thử lại sau/);
});

/* =================== QUẢN LÝ TÀI KHOẢN =================== */
test('xem & cập nhật hồ sơ cá nhân', async () => {
    const c = await login(HA);
    const bad = await c.put('/api/auth/profile', { hoTen: '12', chucDanh: '', soDienThoai: 'abc' });
    assert.equal(bad.status, 400);
    assert.ok(bad.data.fields.hoTen && bad.data.fields.soDienThoai);

    const ok = await c.put('/api/auth/profile', { hoTen: '  Lê   Thu Hà ', chucDanh: 'Thiết kế UI', soDienThoai: '0987 654 321' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.user.hoTen, 'Lê Thu Hà');
    assert.equal(ok.data.user.soDienThoai, '0987654321');
    assert.equal(ok.data.user.quyen, 'member', 'không tự nâng quyền qua hồ sơ');

    // Cố tình gửi thêm trường quyen → bị bỏ qua
    await c.put('/api/auth/profile', { hoTen: 'Lê Thu Hà', quyen: 'admin' });
    assert.equal((await c.get('/api/auth/me')).data.user.quyen, 'member');
});

test('đổi mật khẩu: kiểm tra mật khẩu cũ, đăng xuất thiết bị khác', async () => {
    const reg = client();
    await reg.post('/api/auth/register', { hoTen: 'Đổi Mật Khẩu', email: 'doipw@example.com', matKhau: 'Abcd1234', nhapLai: 'Abcd1234' });
    const other = await login({ email: 'doipw@example.com', matKhau: 'Abcd1234' });     // "thiết bị khác"

    const wrong = await reg.put('/api/auth/password', { matKhauCu: 'Saimatkhau1', matKhauMoi: 'Moi12345', nhapLai: 'Moi12345' });
    assert.equal(wrong.status, 400);
    assert.ok(wrong.data.fields.matKhauCu);
    const weak = await reg.put('/api/auth/password', { matKhauCu: 'Abcd1234', matKhauMoi: '123', nhapLai: '123' });
    assert.ok(weak.data.fields.matKhauMoi);

    assert.equal((await reg.put('/api/auth/password', { matKhauCu: 'Abcd1234', matKhauMoi: 'Moi12345', nhapLai: 'Moi12345' })).status, 200);
    assert.equal((await reg.get('/api/auth/me')).status, 200, 'phiên hiện tại vẫn còn');
    assert.equal((await other.get('/api/auth/me')).status, 401, 'thiết bị khác bị đăng xuất');
    assert.equal((await client().post('/api/auth/login', { email: 'doipw@example.com', matKhau: 'Abcd1234' })).status, 401);
    assert.equal((await client().post('/api/auth/login', { email: 'doipw@example.com', matKhau: 'Moi12345' })).status, 200);
});

/* =================== DANH SÁCH: TÌM KIẾM / LỌC / PHÂN TRANG =================== */
test('phân trang: tổng số, số trang, trang cuối, trang vượt quá', async () => {
    const c = await login(BAO);
    const p1 = (await c.get('/api/tasks?pageSize=6&page=1')).data;
    assert.equal(p1.total, 11);
    assert.equal(p1.totalPages, 2);
    assert.equal(p1.items.length, 6);
    const p2 = (await c.get('/api/tasks?pageSize=6&page=2')).data;
    assert.equal(p2.items.length, 5);
    const ids = new Set([...p1.items, ...p2.items].map((t) => t.id));
    assert.equal(ids.size, 11, 'hai trang không trùng nhau');
    const far = (await c.get('/api/tasks?pageSize=6&page=99')).data;
    assert.equal(far.page, 2, 'trang vượt quá → về trang cuối');
    assert.equal((await c.get('/api/tasks?pageSize=abc&page=-3')).data.pageSize, 10, 'tham số sai → giá trị mặc định');
});

test('tìm kiếm không phân biệt hoa thường và dấu tiếng Việt; trả về rỗng khi không có', async () => {
    const c = await login(BAO);
    const r = (await c.get('/api/tasks?q=' + encodeURIComponent('GIAO DIEN'))).data;
    assert.equal(r.total, 1);
    assert.match(r.items[0].tieuDe, /giao diện/);
    assert.equal((await c.get('/api/tasks?q=' + encodeURIComponent('Thu Hà'))).data.total, 1, 'tìm theo tên người phụ trách');
    const none = (await c.get('/api/tasks?q=zzzkhongco')).data;
    assert.equal(none.total, 0);
    assert.deepEqual(none.items, []);
    // ký tự đặc biệt của LIKE không gây lỗi / không khớp tất cả
    assert.equal((await c.get('/api/tasks?q=' + encodeURIComponent("%"))).data.total, 0);
    assert.equal((await c.get('/api/tasks?q=' + encodeURIComponent("' OR 1=1 --"))).status, 200);
});

test('lọc theo môn, ưu tiên, trạng thái, người phụ trách, hạn nộp', async () => {
    const c = await login(BAO);
    const web = (await c.get('/api/tasks?monHoc=' + encodeURIComponent('lap trinh web'))).data;
    assert.equal(web.total, 4);
    assert.ok(web.items.every((t) => t.monHoc === 'Lập trình Web'));
    assert.equal((await c.get('/api/tasks?uuTien=Cao')).data.total, 5);
    assert.equal((await c.get('/api/tasks?trangThai=' + encodeURIComponent('Đang làm'))).data.total, 4);
    const late = (await c.get('/api/tasks?han=late')).data;
    assert.ok(late.total >= 1 && late.items.every((t) => t.han < addDays(0) && t.trangThai !== 'Hoàn thành'));
    const users = (await c.get('/api/users')).data.users;
    const bao = users.find((u) => u.hoTen === 'Trần Quốc Bảo');
    const mine = (await c.get('/api/tasks?nguoi=' + bao.id)).data;
    assert.equal(mine.total, 3);
    // kết hợp nhiều điều kiện
    assert.equal((await c.get(`/api/tasks?nguoi=${bao.id}&uuTien=Cao&trangThai=${encodeURIComponent('Đang làm')}`)).data.total, 1);
});

test('sắp xếp theo hạn nộp tăng / giảm dần', async () => {
    const c = await login(BAO);
    const asc = (await c.get('/api/tasks?sort=han&dir=asc&pageSize=20')).data.items.map((t) => t.han);
    const desc = (await c.get('/api/tasks?sort=han&dir=desc&pageSize=20')).data.items.map((t) => t.han);
    assert.deepEqual(asc, [...asc].sort());
    assert.deepEqual(desc, [...asc].reverse());
    const prio = (await c.get('/api/tasks?sort=uuTien&dir=desc&pageSize=20')).data.items[0];
    assert.equal(prio.uuTien, 'Cao');
});

/* =================== CRUD + PHÂN QUYỀN CÔNG VIỆC =================== */
test('thêm công việc: kiểm tra dữ liệu ở máy chủ', async () => {
    const c = await login(BAO);
    const bao = (await c.get('/api/auth/me')).data.user;
    const bad = await c.post('/api/tasks', newTask({ tieuDe: 'ab', monHoc: '', nguoi: 'khong-ton-tai', han: '2026-02-31', uuTien: 'X', tienDo: '150' }));
    assert.equal(bad.status, 400);
    for (const f of ['tieuDe', 'monHoc', 'nguoi', 'han', 'uuTien', 'tienDo']) assert.ok(bad.data.fields[f], `thiếu lỗi cho ${f}`);

    const past = await c.post('/api/tasks', newTask({ nguoi: bao.id, han: '2020-01-01' }));
    assert.match(past.data.fields.han, /quá khứ/);

    const dup = await c.post('/api/tasks', newTask({ tieuDe: 'vẽ sơ đồ erd', monHoc: 'cơ sở dữ liệu', nguoi: bao.id }));
    assert.equal(dup.status, 400);
    assert.match(dup.data.fields.tieuDe, /trùng tên/);

    const done100 = await c.post('/api/tasks', newTask({ nguoi: bao.id, trangThai: 'Đang làm', tienDo: 100 }));
    assert.ok(done100.data.fields.tienDo);
});

test('vòng đời đầy đủ: thêm → xem → sửa → chuyển cột → xóa (người tạo)', async () => {
    const c = await login(BAO);
    const bao = (await c.get('/api/auth/me')).data.user;

    const created = await c.post('/api/tasks', newTask({ tieuDe: 'Việc của Bảo', monHoc: 'Môn mới tinh', nguoi: bao.id }));
    assert.equal(created.status, 201);
    const t = created.data.task;
    assert.equal(t.nguoiTao, bao.id);
    assert.ok((await c.get('/api/subjects')).data.subjects.some((s) => s.ten === 'Môn mới tinh'));

    assert.equal((await c.get(`/api/tasks/${t.id}`)).data.task.tieuDe, 'Việc của Bảo');

    const upd = await c.put(`/api/tasks/${t.id}`, newTask({ tieuDe: 'Việc của Bảo (đã sửa)', monHoc: 'Môn mới tinh', nguoi: bao.id, trangThai: 'Đang làm', tienDo: 40 }));
    assert.equal(upd.status, 200);
    assert.equal(upd.data.task.tienDo, 40);

    const mv = await c.post(`/api/tasks/${t.id}/move`, { trangThai: 'Hoàn thành' });
    assert.equal(mv.data.task.tienDo, 100, 'chuyển sang Hoàn thành thì tiến độ = 100');
    assert.equal((await c.post(`/api/tasks/${t.id}/move`, { trangThai: 'Linh tinh' })).status, 400);

    assert.equal((await c.del(`/api/tasks/${t.id}`)).status, 200);
    assert.equal((await c.get(`/api/tasks/${t.id}`)).status, 404);
    assert.ok(!(await c.get('/api/subjects')).data.subjects.some((s) => s.ten === 'Môn mới tinh'), 'môn không còn việc nào thì được dọn');
    assert.equal((await c.del(`/api/tasks/${t.id}`)).status, 404, 'xóa lần hai → 404');

    // Hoàn tác xóa
    const back = await c.post('/api/tasks/restore', { ...t, tieuDe: 'Việc của Bảo (đã sửa)', tienDo: 100, trangThai: 'Hoàn thành' });
    assert.equal(back.status, 201);
    assert.equal(back.data.task.id, t.id);
    assert.equal((await c.post('/api/tasks/restore', t)).status, 409, 'không khôi phục trùng id');
    await c.del(`/api/tasks/${t.id}`);
});

test('phân quyền: thành viên không được sửa/xóa việc của người khác; admin thì được', async () => {
    const adminC = await login(ADMIN);
    const bao = await login(BAO);
    const ha = await login(HA);
    const haUser = (await ha.get('/api/auth/me')).data.user;
    const baoUser = (await bao.get('/api/auth/me')).data.user;

    // Hà tạo việc, giao cho chính mình
    const t = (await ha.post('/api/tasks', newTask({ tieuDe: 'Việc riêng của Hà', nguoi: haUser.id }))).data.task;
    const payload = newTask({ tieuDe: 'Bảo cố sửa', nguoi: haUser.id });

    assert.equal((await bao.put(`/api/tasks/${t.id}`, payload)).status, 403);
    assert.equal((await bao.post(`/api/tasks/${t.id}/move`, { trangThai: 'Đang làm' })).status, 403);
    assert.equal((await bao.del(`/api/tasks/${t.id}`)).status, 403);
    assert.equal((await ha.get(`/api/tasks/${t.id}`)).data.task.tieuDe, 'Việc riêng của Hà', 'dữ liệu không bị đổi');

    // Việc do Admin tạo nhưng giao cho Bảo → Bảo sửa/chuyển cột được, nhưng không xóa được
    const adminUser = (await adminC.get('/api/auth/me')).data.user;
    const t2 = (await adminC.post('/api/tasks', newTask({ tieuDe: 'Admin giao cho Bảo', nguoi: baoUser.id }))).data.task;
    assert.equal((await bao.post(`/api/tasks/${t2.id}/move`, { trangThai: 'Đang làm' })).status, 200);
    assert.equal((await bao.put(`/api/tasks/${t2.id}`, newTask({ tieuDe: 'Admin giao cho Bảo', nguoi: baoUser.id, trangThai: 'Đang làm', tienDo: 20 }))).status, 200);
    assert.equal((await bao.del(`/api/tasks/${t2.id}`)).status, 403, 'người phụ trách (không phải người tạo) không được xóa');

    // Admin sửa & xóa việc của bất kỳ ai
    assert.equal((await adminC.put(`/api/tasks/${t.id}`, newTask({ tieuDe: 'Admin sửa', nguoi: haUser.id }))).status, 200);
    assert.equal((await adminC.del(`/api/tasks/${t.id}`)).status, 200);
    assert.equal((await adminC.del(`/api/tasks/${t2.id}`)).status, 200);
    assert.ok(adminUser.quyen === 'admin');
});

/* =================== BÌNH LUẬN =================== */
test('bình luận: thêm, kiểm tra dữ liệu, chỉ chủ bình luận hoặc admin được xóa', async () => {
    const bao = await login(BAO), ha = await login(HA), admin = await login(ADMIN);
    const list = (await bao.get('/api/tasks?q=' + encodeURIComponent('giao diện'))).data.items[0];
    const before = (await bao.get(`/api/tasks/${list.id}`)).data.comments.length;

    assert.equal((await bao.post(`/api/tasks/${list.id}/comments`, { noiDung: '   ' })).status, 400);
    assert.equal((await bao.post(`/api/tasks/${list.id}/comments`, { noiDung: 'x'.repeat(501) })).status, 400);
    const c1 = (await bao.post(`/api/tasks/${list.id}/comments`, { noiDung: 'Mình xem rồi nhé <b>ok</b>' })).data.comment;
    assert.equal(c1.nguoi.hoTen, 'Trần Quốc Bảo');
    assert.equal((await bao.get(`/api/tasks/${list.id}`)).data.comments.length, before + 1);

    assert.equal((await ha.del(`/api/comments/${c1.id}`)).status, 403);
    assert.equal((await bao.del(`/api/comments/${c1.id}`)).status, 200);
    const c2 = (await bao.post(`/api/tasks/${list.id}/comments`, { noiDung: 'Admin xóa được' })).data.comment;
    assert.equal((await admin.del(`/api/comments/${c2.id}`)).status, 200);
    assert.equal((await bao.post('/api/tasks/khong-co/comments', { noiDung: 'x y' })).status, 404);
});

/* =================== QUẢN TRỊ NGƯỜI DÙNG =================== */
test('danh sách thành viên: member không thấy email/số điện thoại, admin thấy', async () => {
    const m = (await (await login(BAO)).get('/api/users')).data.users;
    assert.ok(m.length >= 5);
    assert.ok(m.every((u) => !('email' in u) && !('soDienThoai' in u) && !('matKhauHash' in u)));
    const a = (await (await login(ADMIN)).get('/api/users')).data.users;
    assert.ok(a.every((u) => 'email' in u && !('matKhauHash' in u) && !('mat_khau_hash' in u)));
});

test('đổi quyền & xóa tài khoản: chỉ admin; có các ràng buộc an toàn', async () => {
    const admin = await login(ADMIN), bao = await login(BAO);
    const users = (await admin.get('/api/users')).data.users;
    const adminUser = users.find((u) => u.email === ADMIN.email);
    const ha = users.find((u) => u.email === HA.email);

    assert.equal((await bao.patch(`/api/users/${ha.id}`, { quyen: 'admin' })).status, 403, 'member không đổi được quyền');
    assert.equal((await bao.del(`/api/users/${ha.id}`)).status, 403, 'member không xóa được người dùng');
    assert.equal((await bao.patch(`/api/users/${(await bao.get('/api/auth/me')).data.user.id}`, { quyen: 'admin' })).status, 403, 'không tự nâng quyền');

    assert.equal((await admin.patch(`/api/users/${adminUser.id}`, { quyen: 'member' })).status, 400, 'admin không tự hạ quyền');
    assert.equal((await admin.del(`/api/users/${adminUser.id}`)).status, 400, 'admin không tự xóa');
    assert.equal((await admin.patch(`/api/users/${ha.id}`, { quyen: 'superuser' })).status, 400);
    assert.equal((await admin.del(`/api/users/${ha.id}`)).status, 409, 'còn việc đang phụ trách thì không xóa được');

    // Nâng quyền rồi hạ lại → hiệu lực ngay trên phiên đang mở
    const haC = await login(HA);
    assert.equal((await haC.get('/api/users')).data.users.some((u) => 'email' in u), false);
    assert.equal((await admin.patch(`/api/users/${ha.id}`, { quyen: 'admin' })).data.user.quyen, 'admin');
    assert.equal((await haC.get('/api/users')).data.users.some((u) => 'email' in u), true);
    await admin.patch(`/api/users/${ha.id}`, { quyen: 'member' });

    // Tài khoản mới đăng ký (chưa có việc) xóa được
    const tmp = client();
    const reg = await tmp.post('/api/auth/register', { hoTen: 'Người Tạm', email: 'tam@example.com', matKhau: 'Abcd1234', nhapLai: 'Abcd1234' });
    assert.equal((await admin.del(`/api/users/${reg.data.user.id}`)).status, 200);
    assert.equal((await tmp.get('/api/auth/me')).status, 401, 'tài khoản bị xóa thì phiên cũng mất hiệu lực');
});

/* =================== THỐNG KÊ =================== */
test('thống kê: số liệu khớp với dữ liệu thật', async () => {
    const c = await login(BAO);
    const s = (await c.get('/api/stats')).data;
    const all = (await c.get('/api/tasks?pageSize=50')).data;
    assert.equal(s.total, all.total);
    assert.equal(s.byStatus['Hoàn thành'], all.items.filter((t) => t.trangThai === 'Hoàn thành').length);
    assert.equal(Object.values(s.byStatus).reduce((a, b) => a + b, 0), s.total);
    assert.equal(Object.values(s.byPriority).reduce((a, b) => a + b, 0), s.total);
    assert.equal(s.bySubject.reduce((a, b) => a + b.total, 0), s.total);
    assert.equal(s.byMember.reduce((a, b) => a + b.total, 0), s.total);
    assert.equal(s.avgProgress, Math.round(all.items.reduce((a, t) => a + t.tienDo, 0) / all.total));
    assert.equal(s.late, all.items.filter((t) => t.trangThai !== 'Hoàn thành' && t.han < addDays(0)).length);
});

/* =================== XUẤT CSV =================== */
test('xuất CSV theo bộ lọc, có chống CSV-injection', async () => {
    const c = await login(BAO);
    const bao = (await c.get('/api/auth/me')).data.user;
    const t = (await c.post('/api/tasks', newTask({ tieuDe: '=SUM(A1) độc hại', nguoi: bao.id }))).data.task;
    const r = await c.get('/api/tasks/export.csv?q=' + encodeURIComponent('độc hại'));
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/csv/);
    assert.match(r.headers.get('content-disposition'), /attachment/);
    const bytes = new Uint8Array(await (await fetch(base + '/api/tasks/export.csv?q=zzz', { headers: { Cookie: c.jar() } })).arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'có BOM UTF-8 để Excel đọc đúng tiếng Việt');
    assert.ok(r.text.startsWith('"Công việc"'));
    assert.ok(r.text.includes(`"'=SUM(A1) độc hại"`), 'ô bắt đầu bằng = được thêm dấu nháy');
    assert.equal(r.text.trim().split('\r\n').length, 2);
    await c.del(`/api/tasks/${t.id}`);
    assert.equal((await client().get('/api/tasks/export.csv')).status, 401);
});

/* =================== BẢO MẬT HTTP =================== */
test('chặn yêu cầu từ trang web khác (CSRF) và Content-Type sai', async () => {
    const c = await login(BAO);
    const evil = await c.raw('POST', '/api/tasks/restore', {}, { Origin: 'https://evil.example' });
    assert.equal(evil.status, 403);
    const same = await c.raw('POST', '/api/tasks/restore', {}, { Origin: base });
    assert.notEqual(same.status, 403);

    const res = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: c.jar() }, body: 'x' });
    assert.equal(res.status, 415);
});

test('JSON hỏng → 400; thân yêu cầu quá lớn → 413; API không tồn tại → 404; sai phương thức → 405', async () => {
    const c = await login(BAO);
    const bad = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c.jar() }, body: '{"a":' });
    assert.equal(bad.status, 400);
    assert.equal((await c.post('/api/tasks', { ghiChu: 'x'.repeat(200 * 1024) })).status, 413);
    assert.equal((await c.get('/api/khong-co')).status, 404);
    assert.equal((await c.del('/api/tasks')).status, 405);
});

test('không đọc được file ngoài thư mục frontend; có header bảo mật; trang chủ phục vụ được', async () => {
    const raw = (p) => new Promise((resolve) => {
        const u = new URL(base);
        http.get({ host: u.hostname, port: u.port, path: p }, (res) => { res.resume(); resolve(res); });
    });
    for (const p of ['/..%2f..%2fbackend/db.js', '/%2e%2e/backend/config.js', '/..%2f..%2f.env', '/..%2fdatabase%2fnhomviec.db']) {
        const res = await raw(p);
        assert.ok([403, 404].includes(res.statusCode), `${p} → ${res.statusCode}`);
    }
    const home = await raw('/');
    assert.equal(home.statusCode, 200);
    assert.equal(home.headers['x-frame-options'], 'DENY');
    assert.match(home.headers['content-security-policy'], /script-src 'self'/);
});
