/* NHÓM VIỆC · profile.js – Quản lý tài khoản cá nhân */
(() => {
    'use strict';
    const { $, api, toast, V, showErrors, clearErrors, esc, avatar, ROLE_LABEL } = App;
    let me;

    function fill(user) {
        me = user;
        $('#profileAvatar').innerHTML = avatar(user, 'avatar-lg');
        $('#roleBadge').textContent = ROLE_LABEL[user.quyen] || user.quyen;
        $('#roleBadge').className = 'role-badge ' + user.quyen;
        $('#joinedAt').textContent = new Date(user.ngayTao).toLocaleDateString('vi-VN');
        $('#p-email').value = user.email;
        $('#p-name').value = user.hoTen;
        $('#p-title').value = user.chucDanh || '';
        $('#p-phone').value = user.soDienThoai || '';
    }

    async function saveProfile(e) {
        e.preventDefault();
        const f = e.currentTarget;
        clearErrors(f);
        const d = {
            hoTen: f.elements.hoTen.value.trim().replace(/\s+/g, ' '),
            chucDanh: f.elements.chucDanh.value.trim(),
            soDienThoai: f.elements.soDienThoai.value.trim()
        };
        const err = {};
        const n = V.name(d.hoTen); if (n) err.hoTen = n;
        if (d.chucDanh.length > 30) err.chucDanh = 'Chức danh tối đa 30 ký tự.';
        const p = V.phone(d.soDienThoai); if (p) err.soDienThoai = p;
        if (showErrors(f, err)) return;

        $('#profileBtn').disabled = true;
        try {
            const { user } = await api('PUT', '/api/auth/profile', d);
            fill(user);
            App.renderHeader(user, 'profile');
            toast('Đã cập nhật thông tin cá nhân.', { type: 'success' });
        } catch (er) {
            if (!(er.fields && showErrors(f, er.fields))) toast(er.message, { type: 'error' });
        } finally { $('#profileBtn').disabled = false; }
    }

    async function changePassword(e) {
        e.preventDefault();
        const f = e.currentTarget;
        clearErrors(f);
        const d = { matKhauCu: f.elements.matKhauCu.value, matKhauMoi: f.elements.matKhauMoi.value, nhapLai: f.elements.nhapLai.value };
        const err = {};
        if (!d.matKhauCu) err.matKhauCu = 'Vui lòng nhập mật khẩu hiện tại.';
        const p = V.password(d.matKhauMoi);
        if (p) err.matKhauMoi = p;
        else if (d.matKhauMoi === d.matKhauCu) err.matKhauMoi = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
        else if (d.matKhauMoi !== d.nhapLai) err.nhapLai = 'Mật khẩu nhập lại không khớp.';
        if (showErrors(f, err)) return;

        $('#passwordBtn').disabled = true;
        try {
            await api('PUT', '/api/auth/password', d);
            f.reset();
            toast('Đã đổi mật khẩu.', { type: 'success' });
        } catch (er) {
            if (!(er.fields && showErrors(f, er.fields))) toast(er.message, { type: 'error' });
        } finally { $('#passwordBtn').disabled = false; }
    }

    async function init() {
        const user = await App.boot({ active: 'profile' });
        if (!user) return;
        fill(user);
        $('#profileForm').addEventListener('submit', saveProfile);
        $('#passwordForm').addEventListener('submit', changePassword);
    }
    init();
})();
