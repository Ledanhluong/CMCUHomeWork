'use strict';
/* =========================================================
   Cấu hình ứng dụng. Giá trị lấy từ biến môi trường hoặc file .env
   (file .env KHÔNG đưa lên GitHub – xem .env.example).
   ========================================================= */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
    try { process.loadEnvFile(envFile); }       // không ghi đè biến môi trường đã có sẵn
    catch (err) { console.warn('Không đọc được file .env:', err.message); }
}

const int = (v, def) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : def);

module.exports = {
    ROOT,
    PORT: int(process.env.PORT, 3000),
    HOST: process.env.HOST || '127.0.0.1',
    DB_FILE: process.env.DB_FILE || path.join(ROOT, 'database', 'nhomviec.db'),
    SCHEMA_FILE: path.join(ROOT, 'database', 'schema.sql'),
    SEED_FILE: path.join(ROOT, 'database', 'seed.sql'),
    FRONTEND_DIR: path.join(ROOT, 'frontend'),
    SESSION_DAYS: int(process.env.SESSION_DAYS, 7),
    COOKIE_SECURE: String(process.env.COOKIE_SECURE).toLowerCase() === 'true',
    MAX_BODY: 100 * 1024,
    COOKIE_NAME: 'sid'
};
