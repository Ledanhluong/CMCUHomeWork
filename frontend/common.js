/* =========================================================
   NHÓM VIỆC · common.js – dùng chung cho mọi trang
   (gọi API, kiểm tra đăng nhập, thanh điều hướng, thông báo, hộp xác nhận, kiểm tra dữ liệu)
   ========================================================= */
const App = (() => {
    'use strict';

    const THEME_KEY = 'nhomviec.theme';
    const ROLE_LABEL = { admin: 'Quản trị viên', member: 'Thành viên' };

    /* ---------- Tiện ích ---------- */
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => [...r.querySelectorAll(s)];

    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const fold = (s) => String(s ?? '').normalize('NFC').toLowerCase()
        .replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    const initials = (name) => {
        const p = String(name).trim().split(/\s+/);
        return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
    };
    const avatar = (u, size) => `<span class="avatar${size ? ' ' + size : ''}" style="--h:${Number(u.hue) || 180}" aria-hidden="true">${esc(initials(u.hoTen || '?'))}</span>`;
    const fmtDateTime = (ms) => new Date(ms).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    /* ---------- Gọi API ---------- */
    // Mọi dữ liệu nằm trong database ở máy chủ. Hết phiên đăng nhập (401) → quay về trang đăng nhập.
    async function api(method, url, body, { noRedirect = false } = {}) {
        let res;
        try {
            res = await fetch(url, {
                method,
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body)
            });
        } catch (_) {
            const e = new Error('Không kết nối được máy chủ. Hãy kiểm tra cửa sổ Terminal xem máy chủ còn chạy không.');
            e.network = true;
            throw e;
        }
        let data = null;
        try { data = await res.json(); } catch (_) { /* phản hồi không có JSON */ }
        if (!res.ok) {
            if (res.status === 401 && !noRedirect) { goLogin(); }
            const e = new Error((data && data.error) || `Lỗi máy chủ (${res.status}).`);
            e.status = res.status;
            e.fields = data && data.fields;
            throw e;
        }
        return data;
    }

    function goLogin() {
        const page = location.pathname.split('/').pop() || 'index.html';
        if (page === 'login.html') return;
        location.replace('login.html?next=' + encodeURIComponent(page));
    }

    /* ---------- Thông báo (toast) ---------- */
    function toast(message, { type = '', action = null, duration } = {}) {
        let area = $('#toastArea');
        if (!area) {
            area = document.createElement('div');
            area.id = 'toastArea'; area.className = 'toast-area';
            area.setAttribute('role', 'status'); area.setAttribute('aria-live', 'polite');
            document.body.appendChild(area);
        }
        const node = document.createElement('div');
        node.className = 'toast ' + type;
        const span = document.createElement('span');
        span.textContent = message;
        node.appendChild(span);
        const remove = () => node.remove();
        if (action) {
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = action.label;
            b.addEventListener('click', () => { action.run(); remove(); });
            node.appendChild(b);
        }
        while (area.children.length >= 3) area.firstElementChild.remove();
        area.appendChild(node);
        setTimeout(remove, duration || (type === 'error' ? 5000 : 3200));
    }

    /* ---------- Hộp thoại ---------- */
    const openDialog = (d) => { if (!d.open) d.showModal(); };
    const closeDialog = (d) => { if (d.open) d.close(); };

    function confirmBox({ title, message, okText = 'Xác nhận', cancelText = 'Giữ lại' }) {
        return new Promise((resolve) => {
            let dlg = $('#confirmDialog');
            if (!dlg) {
                dlg = document.createElement('dialog');
                dlg.id = 'confirmDialog'; dlg.className = 'dialog-small';
                dlg.setAttribute('aria-labelledby', 'confirmTitle');
                dlg.innerHTML = `
                    <header class="dialog-head"><h2 id="confirmTitle">Xác nhận</h2></header>
                    <p id="confirmMessage" class="confirm-message"></p>
                    <footer class="dialog-foot">
                        <span class="spacer"></span>
                        <button type="button" class="btn btn-ghost" id="confirmCancel">Giữ lại</button>
                        <button type="button" class="btn btn-danger" id="confirmOk">Xác nhận</button>
                    </footer>`;
                document.body.appendChild(dlg);
            }
            $('#confirmTitle').textContent = title;
            $('#confirmMessage').textContent = message;
            $('#confirmOk').textContent = okText;
            $('#confirmCancel').textContent = cancelText;
            const done = (r) => {
                $('#confirmOk').onclick = null; $('#confirmCancel').onclick = null; dlg.onclose = null;
                closeDialog(dlg); resolve(r);
            };
            $('#confirmOk').onclick = () => done(true);
            $('#confirmCancel').onclick = () => done(false);
            // Bỏ qua sự kiện 'close' đến muộn của hộp thoại trước (khi hộp thoại đã được mở lại)
            dlg.onclose = () => { if (!dlg.open) done(false); };
            openDialog(dlg);
            $('#confirmCancel').focus();
        });
    }

    // Bấm nút [data-close] hoặc nền mờ để đóng hộp thoại
    function bindDialogs(root = document) {
        $$('dialog', root).forEach((dlg) => {
            if (dlg.dataset.bound) return;
            dlg.dataset.bound = '1';
            dlg.addEventListener('click', (e) => {
                if (e.target.closest('[data-close]')) closeDialog(dlg);
                else if (e.target === dlg && dlg.id !== 'confirmDialog') closeDialog(dlg);
            });
        });
    }

    /* ---------- Kiểm tra dữ liệu (cùng quy tắc với máy chủ) ---------- */
    const V = {
        email: (v) => !v ? 'Vui lòng nhập email.'
            : (v.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) ? 'Email chưa đúng định dạng (VD: ten@example.com).' : '',
        name: (v, label = 'Họ và tên') => !v ? `Vui lòng nhập ${label.toLowerCase()}.`
            : v.length < 2 ? `${label} cần ít nhất 2 ký tự.`
            : v.length > 40 ? `${label} tối đa 40 ký tự.`
            : !/^[\p{L}][\p{L}\s'.-]*$/u.test(v) ? `${label} chỉ chứa chữ cái, không có số hoặc ký tự đặc biệt.` : '',
        password: (v) => !v ? 'Vui lòng nhập mật khẩu.'
            : v.length < 8 ? 'Mật khẩu cần ít nhất 8 ký tự.'
            : v.length > 72 ? 'Mật khẩu tối đa 72 ký tự.'
            : (!/[A-Za-z]/.test(v) || !/\d/.test(v)) ? 'Mật khẩu phải có cả chữ và số.' : '',
        phone: (v) => v && !/^(0|\+84)\d{9,10}$/.test(v.replace(/[\s.-]/g, '')) ? 'Số điện thoại chưa đúng (VD: 0912345678).' : ''
    };

    /* ---------- Lỗi theo từng ô nhập ---------- */
    // Quy ước: ô nhập có name="x", dòng báo lỗi là <p data-error-for="x">
    function showError(form, name, msg) {
        const input = form.elements[name];
        const p = form.querySelector(`[data-error-for="${name}"]`);
        if (p) p.textContent = msg || '';
        if (input) { if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
    }
    function showErrors(form, errors) {
        const names = Object.keys(errors).filter((n) => form.elements[n]);
        names.forEach((n) => showError(form, n, errors[n]));
        if (names.length) form.elements[names[0]].focus();
        return names.length;
    }
    const clearErrors = (form) => $$('[data-error-for]', form).forEach((p) => showError(form, p.dataset.errorFor, ''));

    /* ---------- Giao diện sáng / tối ---------- */
    function applyTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        const b = $('#themeBtn');
        if (b) { b.setAttribute('aria-pressed', String(theme === 'dark')); $('#themeLabel').textContent = theme === 'dark' ? 'Chế độ sáng' : 'Chế độ tối'; }
    }
    function initTheme() {
        let t = null;
        try { t = localStorage.getItem(THEME_KEY); } catch (_) { /* bỏ qua */ }
        if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        applyTheme(t);
    }
    function toggleTheme() {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch (_) { /* bỏ qua */ }
    }
    initTheme();

    /* ---------- Thanh điều hướng dùng chung ---------- */
    function renderHeader(user, active) {
        const host = $('#siteHeader');
        if (!host) return;
        const link = (href, key, text) => `<a href="${href}" ${active === key ? 'aria-current="page"' : ''}>${text}</a>`;
        host.className = 'site-header';
        host.innerHTML = `
            <div class="wrap header-inner">
                <a href="index.html" class="brand" aria-label="Nhóm việc – trang chủ">
                    <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
                    <span>Nhóm việc</span>
                </a>
                <nav class="main-nav" aria-label="Điều hướng chính">
                    ${link('index.html', 'home', 'Công việc')}
                    ${link('users.html', 'users', 'Thành viên')}
                    ${link('profile.html', 'profile', 'Tài khoản')}
                </nav>
                <div class="header-actions">
                    <button type="button" id="themeBtn" class="btn btn-ghost" aria-pressed="false"><span id="themeLabel">Chế độ tối</span></button>
                    <a class="user-chip" href="profile.html" title="Tài khoản của bạn">
                        ${avatar(user)}
                        <span class="user-chip-text"><strong>${esc(user.hoTen)}</strong><small class="role-badge ${esc(user.quyen)}">${esc(ROLE_LABEL[user.quyen] || user.quyen)}</small></span>
                    </a>
                    <button type="button" id="logoutBtn" class="btn btn-ghost">Đăng xuất</button>
                </div>
            </div>`;
        $('#themeBtn').addEventListener('click', toggleTheme);
        $('#logoutBtn').addEventListener('click', logout);
        applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
    }

    async function logout() {
        try { await api('POST', '/api/auth/logout', {}, { noRedirect: true }); } catch (_) { /* vẫn quay về đăng nhập */ }
        location.replace('login.html');
    }

    /**
     * Khởi động trang cần đăng nhập: lấy người dùng hiện tại, vẽ thanh điều hướng.
     * Chưa đăng nhập → chuyển sang login.html. adminOnly → thành viên thường bị đưa về trang chủ.
     */
    async function boot({ active, adminOnly = false }) {
        let user;
        try { ({ user } = await api('GET', '/api/auth/me')); }
        catch (err) { if (err.status !== 401) showFatal(err.message); return null; }
        if (adminOnly && user.quyen !== 'admin') { location.replace('index.html'); return null; }
        renderHeader(user, active);
        bindDialogs();
        return user;
    }

    function showFatal(message) {
        const main = $('main') || document.body;
        main.innerHTML = `<div class="empty-state" style="margin:40px auto;max-width:560px"><p class="empty-title">Không tải được trang</p><p>${esc(message)}</p><button type="button" class="btn btn-primary" onclick="location.reload()">Thử lại</button></div>`;
    }

    return {
        $, $$, esc, fold, initials, avatar, fmtDateTime, ROLE_LABEL,
        api, toast, openDialog, closeDialog, confirmBox, bindDialogs,
        V, showError, showErrors, clearErrors,
        boot, logout, renderHeader, goLogin, applyTheme, initTheme
    };
})();
