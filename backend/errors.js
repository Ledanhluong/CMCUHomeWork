'use strict';

/** Lỗi có mã HTTP + (tuỳ chọn) lỗi theo từng ô nhập: { tenTruong: 'thông báo' } */
class ApiError extends Error {
    constructor(status, message, fields) {
        super(message);
        this.status = status;
        this.fields = fields;
    }
}

const bad = (message, fields) => new ApiError(400, message, fields);
const unauthorized = (message = 'Bạn cần đăng nhập để tiếp tục.') => new ApiError(401, message);
const forbidden = (message = 'Bạn không có quyền thực hiện thao tác này.') => new ApiError(403, message);
const notFound = (message = 'Không tìm thấy dữ liệu.') => new ApiError(404, message);
const conflict = (message) => new ApiError(409, message);

module.exports = { ApiError, bad, unauthorized, forbidden, notFound, conflict };
