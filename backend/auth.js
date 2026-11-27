'use strict';
/* =========================================================
   Mật khẩu & phiên đăng nhập
   - Mật khẩu được băm bằng scrypt (có salt ngẫu nhiên) → không lưu plain text.
   - Phiên đăng nhập: token ngẫu nhiên gửi qua cookie HttpOnly;
     trong database chỉ lưu bản băm SHA-256 của token.
   ========================================================= */
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const KEYLEN = 64;

async function hashPassword(password, salt = crypto.randomBytes(16)) {
    const hash = await scrypt(password, salt, KEYLEN);
    return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

// Băm sẵn một mật khẩu giả để thời gian phản hồi giống nhau dù email có tồn tại hay không.
const DUMMY_HASH = `scrypt$${'00'.repeat(16)}$${'00'.repeat(KEYLEN)}`;

async function verifyPassword(password, stored) {
    const valid = typeof stored === 'string';
    const parts = (valid ? stored : DUMMY_HASH).split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const expected = Buffer.from(parts[2], 'hex');
    const actual = await scrypt(password, Buffer.from(parts[1], 'hex'), expected.length);
    return valid && crypto.timingSafeEqual(expected, actual);
}

const newToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

/** Đọc một cookie từ header Cookie. */
function readCookie(req, name) {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) {
            try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ''; }
        }
    }
    return '';
}

/* ---------- Giới hạn số lần đăng nhập sai (chống dò mật khẩu) ---------- */
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const fails = new Map();    // key → { count, until }

const lockKey = (ip, email) => `${ip}|${String(email).toLowerCase()}`;

function lockedFor(ip, email) {
    const rec = fails.get(lockKey(ip, email));
    if (!rec || !rec.until) return 0;
    if (rec.until <= Date.now()) { fails.delete(lockKey(ip, email)); return 0; }
    return Math.ceil((rec.until - Date.now()) / 60000);
}
function recordFail(ip, email) {
    const k = lockKey(ip, email);
    const rec = fails.get(k) || { count: 0, until: 0 };
    rec.count += 1;
    if (rec.count >= MAX_FAILS) { rec.until = Date.now() + LOCK_MS; rec.count = 0; }
    fails.set(k, rec);
}
const clearFails = (ip, email) => fails.delete(lockKey(ip, email));
const resetLimiter = () => fails.clear();

module.exports = {
    hashPassword, verifyPassword, newToken, hashToken, readCookie,
    lockedFor, recordFail, clearFails, resetLimiter, MAX_FAILS
};
