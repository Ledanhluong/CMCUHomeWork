'use strict';
/* Xóa sạch database và nạp lại dữ liệu mẫu:  npm run reset-db
   (Tắt máy chủ trước khi chạy.) */
const db = require('./db');
db.loadSample();
console.log('✔ Đã nạp lại dữ liệu mẫu (5 tài khoản, 3 môn học, 11 công việc, 6 bình luận).');
console.log('  Quản trị : minhanh@example.com / Admin@123');
console.log('  Thành viên: quocbao@example.com / Member@123');
db.close();
