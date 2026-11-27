'use strict';
/* Đăng ký, đăng nhập, đăng xuất, hồ sơ cá nhân, đổi mật khẩu */
const db = require('../db');
const cfg = require('../config');
const { route } = require('../router');
const { ApiError, bad } = require('../errors');
const A = require('../auth');
const V = require('../validate');

function startSession(userId) {
    const token = A.newToken();
    const maxAge = cfg.SESSION_DAYS * 86400;
    db.createSession(userId, A.hashToken(token), Date.now() + maxAge * 1000);
    return cookie(token, maxAge);
}

const cookie = (value, maxAge) =>
    `${cfg.COOKIE_NAME}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${cfg.COOKIE_SECURE ? '; Secure' : ''}`;

module.exports = [
    // 1. Đăng ký
    route('POST', '/api/auth/register', { public: true }, async ({ body }) => {
        const d = V.cleanRegister(body);
        const errors = V.validateRegister(d);
        if (!errors.email && db.getUserRowByEmail(d.email)) errors.email = 'Email này đã được đăng ký.';
        if (Object.keys(errors).length) throw bad('Dữ liệu chưa hợp lệ.', errors);

        const user = db.createUser({ email: d.email, hoTen: d.hoTen, matKhauHash: await A.hashPassword(d.matKhau), quyen: 'member' });
        return { status: 201, data: { user }, headers: { 'Set-Cookie': startSession(user.id) } };
    }),

    // 2. Đăng nhập
    route('POST', '/api/auth/login', { public: true }, async ({ body, ip }) => {
        const email = V.asText(body.email).trim().toLowerCase();
        const matKhau = V.asText(body.matKhau);
        const errors = {};
        if (!email) errors.email = 'Vui lòng nhập email.';
        if (!matKhau) errors.matKhau = 'Vui lòng nhập mật khẩu.';
        if (Object.keys(errors).length) throw bad('Vui lòng nhập đủ email và mật khẩu.', errors);

        const wait = A.lockedFor(ip, email);
        if (wait) throw new ApiError(429, `Bạn đã nhập sai quá nhiều lần. Hãy thử lại sau ${wait} phút.`);

        const row = db.getUserRowByEmail(email);
        const ok = await A.verifyPassword(matKhau, row && row.mat_khau_hash);
        if (!row || !ok) {
            A.recordFail(ip, email);
            throw new ApiError(401, 'Email hoặc mật khẩu không đúng.');
        }
        A.clearFails(ip, email);
        return { status: 200, data: { user: db.getUser(row.id) }, headers: { 'Set-Cookie': startSession(row.id) } };
    }),

    // 3. Đăng xuất (kết thúc phiên: xóa trong database + xóa cookie)
    route('POST', '/api/auth/logout', { public: true }, ({ sessionHash }) => {
        if (sessionHash) db.deleteSession(sessionHash);
        return { status: 200, data: { ok: true }, headers: { 'Set-Cookie': cookie('', 0) } };
    }),

    // Ai đang đăng nhập?
    route('GET', '/api/auth/me', ({ user }) => ({ status: 200, data: { user } })),

    // 4. Quản lý tài khoản: cập nhật thông tin cá nhân
    route('PUT', '/api/auth/profile', ({ user, body }) => {
        const d = V.cleanProfile(body);
        const errors = V.validateProfile(d);
        if (Object.keys(errors).length) throw bad('Dữ liệu chưa hợp lệ.', errors);
        return { status: 200, data: { user: db.updateProfile(user.id, d) } };
    }),

    // Đổi mật khẩu (đăng xuất các thiết bị khác)
    route('PUT', '/api/auth/password', async ({ user, body, sessionHash }) => {
        const d = { matKhauCu: V.asText(body.matKhauCu), matKhauMoi: V.asText(body.matKhauMoi), nhapLai: V.asText(body.nhapLai) };
        const errors = V.validatePasswordChange(d);
        if (!errors.matKhauCu) {
            const row = db.getUserRowByEmail(user.email);
            if (!(await A.verifyPassword(d.matKhauCu, row.mat_khau_hash))) errors.matKhauCu = 'Mật khẩu hiện tại không đúng.';
        }
        if (Object.keys(errors).length) throw bad('Dữ liệu chưa hợp lệ.', errors);

        db.updatePassword(user.id, await A.hashPassword(d.matKhauMoi));
        db.deleteOtherSessions(user.id, sessionHash);
        return { status: 200, data: { ok: true } };
    })
];
