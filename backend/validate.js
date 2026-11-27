'use strict';
/* =========================================================
   Kiểm tra dữ liệu phía máy chủ.
   Giao diện cũng có kiểm tra để báo lỗi nhanh, nhưng máy chủ
   mới là nơi quyết định cuối cùng (không tin dữ liệu từ trình duyệt).
   ========================================================= */

const STATUSES = ['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành'];
const PRIORITIES = ['Cao', 'Trung bình', 'Thấp'];
const ROLES = ['admin', 'member'];

/* ---------- Tiện ích ngày & chuỗi ---------- */
const fold = (s) => String(s ?? '').normalize('NFC').toLowerCase()
    .replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => toISO(new Date());
const addDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return toISO(d); };

const dayNum = (iso) => {
    const [y, m, d] = String(iso).split('-').map(Number);
    return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / 86400000);
};
const daysFromToday = (iso) => dayNum(iso) - dayNum(todayISO());

/** Ngày có thật trong lịch không? (loại 2026-02-31, 2026-13-01 …) */
function isRealDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    const [y, m, d] = iso.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

const asText = (v) => (typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : ''));
const oneLine = (v) => asText(v).trim().replace(/\s+/g, ' ');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^(0|\+84)\d{9,10}$/;
const NAME_RE = /^[\p{L}][\p{L}\s'.-]*$/u;

/* ---------- Tài khoản ---------- */
function cleanRegister(input = {}) {
    return {
        hoTen: oneLine(input.hoTen),
        email: asText(input.email).trim().toLowerCase(),
        matKhau: asText(input.matKhau),
        nhapLai: asText(input.nhapLai)
    };
}

/** Mật khẩu: ≥ 8 ký tự, có chữ và số. Trả về thông báo lỗi hoặc ''. */
function passwordError(pw) {
    if (!pw) return 'Vui lòng nhập mật khẩu.';
    if (pw.length < 8) return 'Mật khẩu cần ít nhất 8 ký tự.';
    if (pw.length > 72) return 'Mật khẩu tối đa 72 ký tự.';
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Mật khẩu phải có cả chữ và số.';
    return '';
}

function validateName(name, label = 'Họ và tên') {
    if (!name) return `Vui lòng nhập ${label.toLowerCase()}.`;
    if (name.length < 2) return `${label} cần ít nhất 2 ký tự.`;
    if (name.length > 40) return `${label} tối đa 40 ký tự.`;
    if (!NAME_RE.test(name)) return `${label} chỉ chứa chữ cái, không có số hoặc ký tự đặc biệt.`;
    return '';
}

function validateRegister(d) {
    const err = {};
    const n = validateName(d.hoTen); if (n) err.hoTen = n;

    if (!d.email) err.email = 'Vui lòng nhập email.';
    else if (d.email.length > 120 || !EMAIL_RE.test(d.email)) err.email = 'Email chưa đúng định dạng (VD: ten@example.com).';

    const p = passwordError(d.matKhau); if (p) err.matKhau = p;
    if (!err.matKhau && d.matKhau !== d.nhapLai) err.nhapLai = 'Mật khẩu nhập lại không khớp.';
    return err;
}

function cleanProfile(input = {}) {
    return {
        hoTen: oneLine(input.hoTen),
        chucDanh: oneLine(input.chucDanh),
        soDienThoai: asText(input.soDienThoai).replace(/[\s.-]/g, '')
    };
}

function validateProfile(d) {
    const err = {};
    const n = validateName(d.hoTen); if (n) err.hoTen = n;
    if (d.chucDanh.length > 30) err.chucDanh = 'Chức danh tối đa 30 ký tự.';
    if (d.soDienThoai && !PHONE_RE.test(d.soDienThoai)) err.soDienThoai = 'Số điện thoại chưa đúng (VD: 0912345678).';
    return err;
}

function validatePasswordChange({ matKhauCu, matKhauMoi, nhapLai }) {
    const err = {};
    if (!matKhauCu) err.matKhauCu = 'Vui lòng nhập mật khẩu hiện tại.';
    const p = passwordError(matKhauMoi); if (p) err.matKhauMoi = p;
    else if (matKhauMoi === matKhauCu) err.matKhauMoi = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
    else if (matKhauMoi !== nhapLai) err.nhapLai = 'Mật khẩu nhập lại không khớp.';
    return err;
}

/* ---------- Công việc ---------- */
/** Làm sạch dữ liệu thô gửi lên thành các chuỗi đã trim. */
function cleanTask(input = {}) {
    return {
        tieuDe: oneLine(input.tieuDe),
        monHoc: oneLine(input.monHoc),
        nguoi: asText(input.nguoi).trim(),
        han: asText(input.han).trim(),
        uuTien: asText(input.uuTien).trim(),
        trangThai: asText(input.trangThai).trim(),
        tienDo: asText(input.tienDo).replace(/[%\s]/g, ''),
        ghiChu: asText(input.ghiChu).trim()
    };
}

/**
 * @param d    dữ liệu đã qua cleanTask
 * @param ctx  { assigneeExists: boolean, duplicate: boolean, original: task|null }
 * @returns object { tenTruong: 'thông báo lỗi' } – rỗng nếu hợp lệ
 */
function validateTask(d, { assigneeExists = true, duplicate = false, original = null } = {}) {
    const err = {};

    if (!d.tieuDe) err.tieuDe = 'Vui lòng nhập tên công việc.';
    else if (d.tieuDe.length < 3) err.tieuDe = 'Tên công việc cần ít nhất 3 ký tự.';
    else if (d.tieuDe.length > 80) err.tieuDe = 'Tên công việc tối đa 80 ký tự.';
    else if (!/[\p{L}\p{N}]/u.test(d.tieuDe)) err.tieuDe = 'Tên công việc phải có chữ hoặc số.';
    else if (duplicate) err.tieuDe = 'Môn này đã có công việc trùng tên. Hãy đổi tên cho dễ phân biệt.';

    if (!d.monHoc) err.monHoc = 'Vui lòng nhập môn học.';
    else if (d.monHoc.length < 2) err.monHoc = 'Tên môn học cần ít nhất 2 ký tự.';
    else if (d.monHoc.length > 30) err.monHoc = 'Tên môn học tối đa 30 ký tự.';

    if (!d.nguoi) err.nguoi = 'Hãy chọn người phụ trách.';
    else if (!assigneeExists) err.nguoi = 'Người phụ trách không còn trong nhóm.';

    if (!d.han) err.han = 'Vui lòng chọn hạn nộp.';
    else if (!isRealDate(d.han)) err.han = 'Ngày không hợp lệ.';
    else {
        const n = daysFromToday(d.han);
        const changed = !original || original.han !== d.han;
        if (n < 0 && d.trangThai !== 'Hoàn thành' && changed) err.han = 'Hạn nộp không được ở quá khứ (trừ khi việc đã hoàn thành).';
        else if (n > 730) err.han = 'Hạn nộp quá xa (tối đa 2 năm kể từ hôm nay).';
    }

    if (!PRIORITIES.includes(d.uuTien)) err.uuTien = 'Chọn mức ưu tiên.';
    if (!STATUSES.includes(d.trangThai)) err.trangThai = 'Chọn trạng thái.';

    if (d.tienDo === '') err.tienDo = 'Vui lòng nhập tiến độ.';
    else if (!/^\d{1,3}$/.test(d.tienDo)) err.tienDo = 'Tiến độ phải là số nguyên, ví dụ 40.';
    else if (Number(d.tienDo) > 100) err.tienDo = 'Tiến độ nằm trong khoảng 0 đến 100.';
    else if (d.trangThai === 'Hoàn thành' && Number(d.tienDo) !== 100) err.tienDo = 'Việc đã hoàn thành thì tiến độ phải là 100%.';
    else if ((d.trangThai === 'Cần làm' || d.trangThai === 'Đang làm') && Number(d.tienDo) === 100) {
        err.tienDo = 'Tiến độ 100% thì hãy chuyển sang "Chờ duyệt" hoặc "Hoàn thành".';
    }

    if (d.ghiChu.length > 300) err.ghiChu = 'Ghi chú tối đa 300 ký tự.';
    return err;
}

/* ---------- Bình luận ---------- */
const cleanComment = (input = {}) => ({ noiDung: asText(input.noiDung).trim() });
function validateComment(d) {
    const err = {};
    if (!d.noiDung) err.noiDung = 'Vui lòng nhập nội dung bình luận.';
    else if (d.noiDung.length > 500) err.noiDung = 'Bình luận tối đa 500 ký tự.';
    return err;
}

/* ---------- Tham số truy vấn danh sách ---------- */
const SORT_KEYS = ['han', 'uuTien', 'tienDo', 'tieuDe', 'ngayTao'];
const PAGE_SIZES = [6, 10, 12, 20, 50];

function parseTaskQuery(sp) {
    const get = (k) => (sp.get(k) || '').trim();
    const intOr = (v, def) => (/^\d+$/.test(v) ? Number(v) : def);
    const sort = SORT_KEYS.includes(get('sort')) ? get('sort') : 'han';
    const pageSize = PAGE_SIZES.includes(intOr(get('pageSize'), 0)) ? intOr(get('pageSize'), 10) : 10;
    return {
        q: get('q').slice(0, 100),
        nguoi: get('nguoi'),
        monHoc: get('monHoc'),
        uuTien: PRIORITIES.includes(get('uuTien')) ? get('uuTien') : '',
        trangThai: STATUSES.includes(get('trangThai')) ? get('trangThai') : '',
        han: ['late', 'soon', 'week'].includes(get('han')) ? get('han') : '',
        sort,
        dir: get('dir') === 'desc' ? 'desc' : 'asc',
        page: Math.max(1, intOr(get('page'), 1)),
        pageSize
    };
}

module.exports = {
    STATUSES, PRIORITIES, ROLES, PAGE_SIZES, asText, fold, addDays, todayISO, isRealDate,
    cleanRegister, validateRegister, cleanProfile, validateProfile, validatePasswordChange, passwordError,
    cleanTask, validateTask, cleanComment, validateComment, parseTaskQuery
};
