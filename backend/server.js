'use strict';
/* Điểm khởi động: node backend/server.js  (hoặc npm start) */

// --- Kiểm tra phiên bản Node (node:sqlite cần >= 22.13) ---
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
    console.error(`\n✖ Bạn đang dùng Node.js ${process.versions.node}.`);
    console.error('  Dự án cần Node.js 22.13 trở lên (khuyên dùng bản LTS mới nhất).');
    console.error('  Tải tại: https://nodejs.org\n');
    process.exit(1);
}

const path = require('node:path');
const cfg = require('./config');
const db = require('./db');
const { createApp } = require('./app');

const server = createApp();

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`\n✖ Cổng ${cfg.PORT} đang được chương trình khác dùng.`);
        console.error('  Tắt chương trình đó, hoặc đổi sang cổng khác (xem mục "Đổi cổng" trong README.md).\n');
    } else console.error(err);
    process.exit(1);
});

const seeded = db.seedIfEmpty();
db.purgeExpiredSessions();
setInterval(() => db.purgeExpiredSessions(), 60 * 60 * 1000).unref();   // dọn phiên hết hạn mỗi giờ

server.listen(cfg.PORT, cfg.HOST, () => {
    console.log('\n  ✔ Nhóm việc đang chạy');
    console.log(`  → Mở trình duyệt:  http://localhost:${cfg.PORT}`);
    console.log(`  → Database:        ${path.relative(process.cwd(), cfg.DB_FILE) || cfg.DB_FILE}`);
    if (seeded) {
        console.log('  → Đã nạp dữ liệu mẫu. Tài khoản thử:');
        console.log('      Quản trị : minhanh@example.com  / Admin@123');
        console.log('      Thành viên: quocbao@example.com  / Member@123');
    }
    console.log('  (Nhấn Ctrl + C để dừng)\n');
});

function shutdown() {
    console.log('\nĐang tắt máy chủ…');
    server.close(() => { db.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
app.get('/ping', (req, res) => res.status(200).send('OK'));

