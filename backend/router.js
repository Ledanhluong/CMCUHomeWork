'use strict';
/* Bộ định tuyến nhỏ: khai báo đường dẫn kiểu '/api/tasks/:id' và tuỳ chọn quyền truy cập.
     public: true         → không cần đăng nhập
     roles: ['admin']     → chỉ vai trò được liệt kê mới dùng được
   Mặc định mọi API đều yêu cầu đăng nhập. */

function route(method, pattern, opts, handler) {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    const names = [];
    const source = pattern
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/:([a-zA-Z]+)/g, (_, n) => { names.push(n); return '([^/]+)'; });
    return { method, re: new RegExp(`^${source}$`), names, public: !!opts.public, roles: opts.roles || null, handler };
}

module.exports = { route };
