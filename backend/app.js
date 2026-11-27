'use strict';
/* =========================================================
   NHÓM VIỆC – Máy chủ HTTP
   - Phục vụ giao diện trong thư mục /frontend
   - Cung cấp RESTful API dưới đường dẫn /api/...
   - Kiểm tra đăng nhập + phân quyền cho từng API
   Không cần cài thư viện ngoài: chỉ dùng module có sẵn của Node.js.
   ========================================================= */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const cfg = require('./config');
const db = require('./db');
const A = require('./auth');
const { ApiError, unauthorized, forbidden } = require('./errors');

const routes = [
    ...require('./routes/auth'),
    ...require('./routes/tasks'),
    ...require('./routes/users')
];

/* ---------- Tiện ích HTTP ---------- */
const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'"
    ].join('; ')
};

function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Length': Buffer.byteLength(body), ...headers });
    res.end(body);
}

const sendJson = (res, status, data, headers = {}) =>
    send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0, tooBig = false;
        req.on('data', (c) => {
            if (tooBig) return;                       // vẫn đọc bỏ phần còn lại để trả lời 413 được gọn gàng
            size += c.length;
            if (size > cfg.MAX_BODY) { tooBig = true; chunks.length = 0; reject(new ApiError(413, 'Dữ liệu gửi lên quá lớn.')); return; }
            chunks.push(c);
        });
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8').trim();
            if (!text) return resolve({});
            try {
                const obj = JSON.parse(text);
                resolve(obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {});
            } catch { reject(new ApiError(400, 'Dữ liệu gửi lên không phải JSON hợp lệ.')); }
        });
        req.on('error', reject);
    });
}

/* ---------- API ---------- */
async function handleApi(req, res, url) {
    const method = req.method;
    let found = null, params = [], pathMatched = false;

    for (const r of routes) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        pathMatched = true;
        if (r.method === method) { found = r; params = m.slice(1).map(decodeURIComponent); break; }
    }
    if (!found) throw new ApiError(pathMatched ? 405 : 404, pathMatched ? 'Phương thức không được hỗ trợ.' : 'Không tìm thấy API.');

    const writes = method !== 'GET' && method !== 'HEAD';
    if (writes) {
        // Chặn yêu cầu chéo trang (CSRF): Origin, nếu có, phải trùng với địa chỉ máy chủ.
        const origin = req.headers.origin;
        if (origin && origin !== 'null') {
            let host = '';
            try { host = new URL(origin).host; } catch { /* để trống → bị chặn */ }
            if (host !== req.headers.host) throw forbidden('Yêu cầu bị từ chối vì đến từ trang web khác.');
        }
        // Bắt buộc Content-Type JSON: form của trang lạ không thể gửi kiểu này.
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
            throw new ApiError(415, 'Yêu cầu phải có Content-Type: application/json.');
        }
    }

    // Xác thực: đọc cookie phiên → tìm người dùng trong database
    const token = A.readCookie(req, cfg.COOKIE_NAME);
    const sessionHash = token ? A.hashToken(token) : '';
    const user = sessionHash ? db.findSessionUser(sessionHash) : null;
    if (!found.public) {
        if (!user) throw unauthorized();
        if (found.roles && !found.roles.includes(user.quyen)) throw forbidden('Chức năng này chỉ dành cho quản trị viên.');
    }

    const body = writes ? await readBody(req) : {};
    const query = url.searchParams;
    const ip = req.socket.remoteAddress || '';
    const out = await found.handler({ req, params, query, body, user, sessionHash, ip });

    if (out.text !== undefined) send(res, out.status, out.text, { 'Content-Type': out.contentType || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...out.headers });
    else sendJson(res, out.status, out.data, out.headers);
}

/* ---------- File tĩnh (frontend) ---------- */
const MIME = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '', { Allow: 'GET, HEAD' });

    let rel;
    try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, 'Bad request', { 'Content-Type': 'text/plain' }); }
    if (rel.includes('\0')) return send(res, 400, 'Bad request', { 'Content-Type': 'text/plain' });
    if (rel === '/' || rel === '') rel = '/index.html';

    const file = path.normalize(path.join(cfg.FRONTEND_DIR, rel));
    // Chặn kiểu tấn công "../" đọc file ngoài thư mục frontend
    if (file !== cfg.FRONTEND_DIR && !file.startsWith(cfg.FRONTEND_DIR + path.sep)) return send(res, 403, 'Forbidden', { 'Content-Type': 'text/plain' });

    fs.stat(file, (err, st) => {
        if (err || !st.isFile()) return send(res, 404, 'Không tìm thấy trang này.', { 'Content-Type': 'text/plain; charset=utf-8' });
        res.writeHead(200, {
            ...SECURITY_HEADERS,
            'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': st.size,
            'Cache-Control': 'no-cache'
        });
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(file).pipe(res);
    });
}

/* ---------- Máy chủ ---------- */
function createApp({ log = true } = {}) {
    return http.createServer(async (req, res) => {
        const started = Date.now();
        const url = new URL(req.url, 'http://localhost');
        const isApi = url.pathname.startsWith('/api/');

        try {
            if (isApi) await handleApi(req, res, url);
            else serveStatic(req, res, url.pathname);
        } catch (err) {
            let status = 500, message = 'Lỗi máy chủ. Hãy xem cửa sổ Terminal để biết chi tiết.', fields;
            if (err instanceof ApiError) { status = err.status; message = err.message; fields = err.fields; }
            else if (err && /constraint/i.test(String(err.message))) { status = 409; message = 'Dữ liệu xung đột với dữ liệu hiện có. Hãy tải lại trang.'; }
            else console.error(err);
            if (!res.headersSent) sendJson(res, status, { error: message, ...(fields ? { fields } : {}) });
            else res.end();
        }

        if (isApi && log) console.log(`${req.method.padEnd(6)} ${url.pathname}  →  ${res.statusCode}  (${Date.now() - started} ms)`);
    });
}

module.exports = { createApp };
