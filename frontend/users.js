/* NHÓM VIỆC · users.js – Danh sách thành viên + quản trị tài khoản (admin) */
(() => {
    'use strict';
    const { $, $$, api, toast, confirmBox, esc, fold, avatar, ROLE_LABEL } = App;
    let me, users = [], query = '';

    const isAdmin = () => me.quyen === 'admin';

    function render() {
        const q = fold(query).trim();
        const list = users.filter((u) => !q || fold(`${u.hoTen} ${u.email || ''} ${u.chucDanh || ''}`).includes(q));
        $('#usersInfo').textContent = q ? `Tìm thấy ${list.length}/${users.length} thành viên.` : `${users.length} thành viên.`;
        $('#usersEmpty').hidden = list.length > 0;
        $('#usersTable').hidden = list.length === 0;

        $('#userBody').innerHTML = list.map((u) => {
            const self = u.id === me.id;
            return `
            <tr data-id="${esc(u.id)}">
                <td data-label="Thành viên"><span class="who">${avatar(u)}<span><strong>${esc(u.hoTen)}</strong>${self ? ' <span class="muted small">(bạn)</span>' : ''}</span></span></td>
                ${isAdmin() ? `<td data-label="Email">${esc(u.email)}</td>` : ''}
                <td data-label="Chức danh">${u.chucDanh ? esc(u.chucDanh) : '<span class="muted">—</span>'}</td>
                <td data-label="Quyền"><span class="role-badge ${esc(u.quyen)}">${esc(ROLE_LABEL[u.quyen])}</span></td>
                <td data-label="Việc phụ trách">${u.soViec}</td>
                ${isAdmin() ? `
                <td class="col-actions">
                    ${self ? '<span class="muted small">—</span>' : `
                    <label class="sr-only" for="role-${esc(u.id)}">Quyền của ${esc(u.hoTen)}</label>
                    <select id="role-${esc(u.id)}" class="mini-select" data-action="role">
                        <option value="member" ${u.quyen === 'member' ? 'selected' : ''}>Thành viên</option>
                        <option value="admin" ${u.quyen === 'admin' ? 'selected' : ''}>Quản trị viên</option>
                    </select>
                    <button type="button" class="link-btn danger" data-action="delete" aria-label="Xóa tài khoản ${esc(u.hoTen)}">Xóa</button>`}
                </td>` : ''}
            </tr>`;
        }).join('');
    }

    async function load() {
        try { users = (await api('GET', '/api/users')).users; }
        catch (err) { $('#usersInfo').textContent = err.message; return; }
        render();
    }

    async function changeRole(id, quyen, select) {
        const u = users.find((x) => x.id === id);
        const ok = await confirmBox({
            title: 'Đổi quyền?',
            message: `${u.hoTen} sẽ trở thành ${ROLE_LABEL[quyen].toLowerCase()}.`,
            okText: 'Đổi quyền', cancelText: 'Hủy'
        });
        if (!ok) { select.value = u.quyen; return; }
        try {
            await api('PATCH', `/api/users/${encodeURIComponent(id)}`, { quyen });
            toast(`Đã đổi quyền của ${u.hoTen}.`, { type: 'success' });
        } catch (err) { toast(err.message, { type: 'error' }); }
        await load();
    }

    async function removeUser(id) {
        const u = users.find((x) => x.id === id);
        if (u.soViec > 0) { toast(`${u.hoTen} đang phụ trách ${u.soViec} việc. Hãy chuyển các việc đó cho người khác trước khi xóa.`, { type: 'error' }); return; }
        const ok = await confirmBox({ title: 'Xóa tài khoản?', message: `Tài khoản của ${u.hoTen} sẽ bị xóa vĩnh viễn.`, okText: 'Xóa tài khoản' });
        if (!ok) return;
        try {
            await api('DELETE', `/api/users/${encodeURIComponent(id)}`);
            toast(`Đã xóa ${u.hoTen}.`, { type: 'success' });
        } catch (err) { toast(err.message, { type: 'error' }); }
        await load();
    }

    async function init() {
        me = await App.boot({ active: 'users' });
        if (!me) return;
        if (isAdmin()) { $('#adminNote').hidden = false; $$('.adm-col').forEach((c) => { c.hidden = false; }); }

        let t;
        $('#userSearch').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { query = e.target.value; render(); }, 150); });
        $('#userBody').addEventListener('change', (e) => {
            const s = e.target.closest('[data-action="role"]');
            if (s) changeRole(s.closest('tr').dataset.id, s.value, s);
        });
        $('#userBody').addEventListener('click', (e) => {
            const b = e.target.closest('[data-action="delete"]');
            if (b) removeUser(b.closest('tr').dataset.id);
        });
        await load();
    }
    init();
})();
