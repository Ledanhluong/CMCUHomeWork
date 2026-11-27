/* =========================================================
   NHÓM VIỆC · login.js – Đăng nhập & đăng ký
   ========================================================= */
(() => {
    'use strict';
    const { $, $$, api, V, showError, showErrors, clearErrors } = App;

    const ALLOWED_NEXT = ['index.html', 'users.html', 'profile.html'];
    const nextPage = () => {
        const n = new URLSearchParams(location.search).get('next');
        return ALLOWED_NEXT.includes(n) ? n : 'index.html';       // chỉ cho phép trang nội bộ (tránh chuyển hướng lạ)
    };

    /* ---------- Chuyển tab ---------- */
    function selectTab(which) {
        const isLogin = which === 'login';
        $('#tabLogin').classList.toggle('active', isLogin);
        $('#tabRegister').classList.toggle('active', !isLogin);
        $('#tabLogin').setAttribute('aria-selected', String(isLogin));
        $('#tabRegister').setAttribute('aria-selected', String(!isLogin));
        $('#tabLogin').tabIndex = isLogin ? 0 : -1;
        $('#tabRegister').tabIndex = isLogin ? -1 : 0;
        $('#panelLogin').hidden = !isLogin;
        $('#panelRegister').hidden = isLogin;
        document.title = (isLogin ? 'Đăng nhập' : 'Đăng ký') + ' – Nhóm việc';
        (isLogin ? $('#l-email') : $('#r-name')).focus();
    }

    function setBusy(btn, busy, text, busyText) {
        btn.disabled = busy;
        btn.textContent = busy ? busyText : text;
    }

    function formError(id, msg) {
        const p = $(id);
        p.textContent = msg || '';
        p.hidden = !msg;
    }

    /* ---------- Đăng nhập ---------- */
    async function onLogin(e) {
        e.preventDefault();
        const f = e.currentTarget;
        clearErrors(f); formError('#loginError', '');
        const d = { email: f.elements.email.value.trim(), matKhau: f.elements.matKhau.value };

        const errors = {};
        const eErr = V.email(d.email); if (eErr) errors.email = eErr;
        if (!d.matKhau) errors.matKhau = 'Vui lòng nhập mật khẩu.';
        if (showErrors(f, errors)) return;

        setBusy($('#loginBtn'), true, 'Đăng nhập', 'Đang đăng nhập…');
        try {
            await api('POST', '/api/auth/login', d, { noRedirect: true });
            location.replace(nextPage());
        } catch (err) {
            if (err.fields && showErrors(f, err.fields)) { /* đã hiện lỗi ở ô */ }
            else formError('#loginError', err.message);
            setBusy($('#loginBtn'), false, 'Đăng nhập');
        }
    }

    /* ---------- Đăng ký ---------- */
    function validateRegister(d) {
        const err = {};
        const n = V.name(d.hoTen); if (n) err.hoTen = n;
        const m = V.email(d.email); if (m) err.email = m;
        const p = V.password(d.matKhau); if (p) err.matKhau = p;
        else if (d.matKhau !== d.nhapLai) err.nhapLai = 'Mật khẩu nhập lại không khớp.';
        return err;
    }

    async function onRegister(e) {
        e.preventDefault();
        const f = e.currentTarget;
        clearErrors(f); formError('#registerError', '');
        const d = {
            hoTen: f.elements.hoTen.value.trim().replace(/\s+/g, ' '),
            email: f.elements.email.value.trim().toLowerCase(),
            matKhau: f.elements.matKhau.value,
            nhapLai: f.elements.nhapLai.value
        };
        if (showErrors(f, validateRegister(d))) return;

        setBusy($('#registerBtn'), true, 'Tạo tài khoản', 'Đang tạo tài khoản…');
        try {
            await api('POST', '/api/auth/register', d, { noRedirect: true });
            location.replace(nextPage());
        } catch (err) {
            if (!(err.fields && showErrors(f, err.fields))) formError('#registerError', err.message);
            setBusy($('#registerBtn'), false, 'Tạo tài khoản');
        }
    }

    /* ---------- Khởi tạo ---------- */
    async function init() {
        // Đã đăng nhập rồi thì vào thẳng trang chính
        try { await api('GET', '/api/auth/me', undefined, { noRedirect: true }); location.replace(nextPage()); return; }
        catch (_) { /* chưa đăng nhập → ở lại */ }

        $('#tabLogin').addEventListener('click', () => selectTab('login'));
        $('#tabRegister').addEventListener('click', () => selectTab('register'));
        $$('[role="tab"]').forEach((t) => t.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') selectTab(t.id === 'tabLogin' ? 'register' : 'login');
        }));
        $('#loginForm').addEventListener('submit', onLogin);
        $('#registerForm').addEventListener('submit', onRegister);

        // Kiểm tra ngay khi rời khỏi ô (báo lỗi sớm)
        const live = (form, validator) => $$('input', form).forEach((inp) => {
            if (!inp.name || inp.type === 'checkbox') return;
            inp.addEventListener('blur', () => {
                if (!inp.value) return;
                const d = {
                    hoTen: form.elements.hoTen?.value.trim() || '', email: form.elements.email.value.trim(),
                    matKhau: form.elements.matKhau.value, nhapLai: form.elements.nhapLai?.value || ''
                };
                if (inp.name === 'nhapLai' && !d.nhapLai) return;
                showError(form, inp.name, validator(d)[inp.name] || '');
            });
        });
        live($('#registerForm'), validateRegister);

        $$('[data-toggle-password]').forEach((c) => c.addEventListener('change', () => {
            $$('input[type="password"], input[data-pw]', c.closest('form')).forEach((i) => {
                i.type = c.checked ? 'text' : 'password'; i.dataset.pw = '1';
            });
        }));

        $$('[data-demo]').forEach((b) => b.addEventListener('click', () => {
            const [email, pass] = b.dataset.demo.split('|');
            $('#l-email').value = email; $('#l-pass').value = pass;
            clearErrors($('#loginForm')); formError('#loginError', '');
            $('#loginBtn').focus();
        }));

        $('#l-email').focus();
    }

    init();
})();
