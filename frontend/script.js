/* =========================================================
   NHÓM VIỆC – Quản lý bài tập nhóm  ·  script.js (trang chính)
   Mục lục:
   1. Hằng số                     6. Thống kê, vòng tiến độ, khối lượng
   2. Tiện ích                    7. Form, kiểm tra dữ liệu, chi tiết, bình luận
   3. Gọi API & tải dữ liệu       8. Thêm / Sửa / Xóa / Chuyển cột / Hoàn tác
   4. Trạng thái, phân quyền      9. Xuất CSV, sự kiện, khởi tạo
   5. Hiển thị (bảng cột, list, phân trang)
   Tìm kiếm / lọc / sắp xếp / phân trang đều do MÁY CHỦ xử lý (API /api/tasks).
   ========================================================= */
(() => {
    'use strict';
    const { $, $$, esc, fold, avatar, api, toast, confirmBox, openDialog, closeDialog, showError, showErrors, clearErrors, fmtDateTime } = App;

    /* ---------- 1. HẰNG SỐ ---------- */
    const VIEW_KEY = 'nhomviec.view';
    const STATUSES = ['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành'];
    const PRIORITIES = ['Cao', 'Trung bình', 'Thấp'];
    const PRIO_CLASS = { 'Cao': 'cao', 'Trung bình': 'tb', 'Thấp': 'thap' };
    const SOON_DAYS = 3;
    const FIELDS = ['tieuDe', 'monHoc', 'nguoi', 'han', 'uuTien', 'trangThai', 'tienDo', 'ghiChu'];

    /* ---------- 2. TIỆN ÍCH ---------- */
    const foldChar = (ch) => fold(ch).charAt(0) || ch;
    const pad = (n) => String(n).padStart(2, '0');
    const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const todayISO = () => toISO(new Date());
    const dayNum = (iso) => {
        const [y, m, d] = String(iso).split('-').map(Number);
        return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / 86400000);
    };
    const daysFromToday = (iso) => dayNum(iso) - dayNum(todayISO());
    const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return toISO(d); };
    const fmtDate = (iso) => { const [y, m, d] = String(iso).split('-'); return y && m && d ? `${d}/${m}/${y}` : ''; };
    const fmtShort = (iso) => { const [, m, d] = String(iso).split('-'); return `${d}/${m}`; };

    // Tô sáng từ khóa tìm kiếm (không phân biệt hoa thường và dấu)
    function highlight(text, query) {
        const chars = [...String(text ?? '').normalize('NFC')];
        const q = fold(query).trim();
        if (!q) return esc(chars.join(''));
        const folded = chars.map(foldChar).join('');
        let out = '', i = 0;
        while (i < chars.length) {
            if (folded.startsWith(q, i)) {
                out += '<mark class="hit">' + esc(chars.slice(i, i + q.length).join('')) + '</mark>';
                i += q.length;
            } else { out += esc(chars[i]); i++; }
        }
        return out;
    }

    /* ---------- 4. TRẠNG THÁI ---------- */
    const state = {
        me: null, users: [], subjects: [], stats: null,
        tasks: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
        query: '',
        filters: { nguoi: '', monHoc: '', uuTien: '', trangThai: '', han: '' },
        sort: { key: 'han', dir: 'asc' },
        view: 'board',
        editingId: null, detailId: null, lastDeleted: null,
        loaded: false, loadError: '', saving: false, seq: 0
    };

    const el = {
        board: $('#boardView'), list: $('#listView'), tbody: $('#taskBody'),
        empty: $('#emptyState'), emptyTitle: $('#emptyTitle'), emptyText: $('#emptyText'), emptyAction: $('#emptyAction'),
        info: $('#resultInfo'), search: $('#searchInput'),
        fMember: $('#filterMember'), fSubject: $('#filterSubject'), fStatus: $('#filterStatus'), fPrio: $('#filterPriority'), fDue: $('#filterDue'),
        sortSel: $('#sortSelect'), clearBtn: $('#clearFilterBtn'),
        pager: $('#pager'), pagerInfo: $('#pagerInfo'), pagerButtons: $('#pagerButtons'), pageSize: $('#pageSize'),
        taskDialog: $('#taskDialog'), form: $('#taskForm'),
        detailDialog: $('#detailDialog'), commentForm: $('#commentForm')
    };

    /* ----- Phân quyền (giao diện chỉ ẩn/hiện nút; máy chủ mới là nơi chặn thật sự) ----- */
    const isAdmin = () => state.me.quyen === 'admin';
    const canEdit = (t) => isAdmin() || t.nguoi === state.me.id || t.nguoiTao === state.me.id;
    const canDelete = (t) => isAdmin() || t.nguoiTao === state.me.id;

    const userOf = (id) => state.users.find((m) => m.id === id) || { id: '', hoTen: 'Chưa phân công', hue: 200 };
    const isDone = (t) => t.trangThai === 'Hoàn thành';
    const hasFilter = () => state.query.trim() !== '' || Object.values(state.filters).some(Boolean);

    function dueInfo(t) {
        if (isDone(t)) return { cls: 'done', text: 'Đã xong', level: 'ok' };
        const n = daysFromToday(t.han);
        if (n < 0) return { cls: 'late', text: `Quá hạn ${-n} ngày`, level: 'late' };
        if (n === 0) return { cls: 'soon', text: 'Hạn hôm nay', level: 'soon' };
        if (n <= SOON_DAYS) return { cls: 'soon', text: `Còn ${n} ngày`, level: 'soon' };
        return { cls: '', text: `Hạn ${fmtShort(t.han)}`, level: 'ok' };
    }

    /* ---------- 3. GỌI API & TẢI DỮ LIỆU ---------- */
    function taskParams(withPaging = true) {
        const p = new URLSearchParams();
        if (state.query.trim()) p.set('q', state.query.trim());
        Object.entries(state.filters).forEach(([k, v]) => { if (v) p.set(k, v); });
        p.set('sort', state.sort.key);
        p.set('dir', state.sort.dir);
        if (withPaging) { p.set('page', state.page); p.set('pageSize', state.pageSize); }
        return p;
    }

    async function loadTasks() {
        const seq = ++state.seq;                       // bỏ qua kết quả cũ nếu đã có yêu cầu mới hơn
        const d = await api('GET', '/api/tasks?' + taskParams());
        if (seq !== state.seq) return;
        state.tasks = d.items; state.total = d.total; state.page = d.page; state.totalPages = d.totalPages;
    }
    const loadStats = async () => { state.stats = await api('GET', '/api/stats'); };
    const loadSubjects = async () => { state.subjects = (await api('GET', '/api/subjects')).subjects; };
    const loadUsers = async () => { state.users = (await api('GET', '/api/users')).users; };

    // Tải lại sau khi có thay đổi (thêm/sửa/xóa/chuyển cột…) để giao diện luôn khớp database.
    async function reload({ users = false } = {}) {
        try {
            await Promise.all([loadTasks(), loadStats(), loadSubjects(), ...(users ? [loadUsers()] : [])]);
            state.loaded = true; state.loadError = '';
        } catch (err) { if (!state.loaded) state.loadError = err.message; else toast(err.message, { type: 'error' }); }
        refreshOptions(); render();
    }

    // Báo lỗi cho người dùng; nếu dữ liệu đã lỗi thời hoặc bị từ chối thì tải lại cho khớp.
    async function fail(err) {
        toast(err.message || 'Có lỗi xảy ra.', { type: 'error' });
        if ([403, 404, 409].includes(err.status)) await reload({ users: true });
    }

    const ready = () => {
        if (state.loaded) return true;
        toast('Dữ liệu chưa tải xong. Vui lòng chờ một chút.', { type: 'error' });
        return false;
    };

    // Đổi từ khóa / bộ lọc / sắp xếp → về trang 1 rồi hỏi lại máy chủ
    async function applyQuery() {
        state.page = 1;
        try { await loadTasks(); } catch (err) { toast(err.message, { type: 'error' }); }
        render();
    }

    function refreshOptions() {
        const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
        const clamp = (key, list, get) => { if (state.filters[key] && !list.some((x) => get(x) === state.filters[key])) state.filters[key] = ''; };

        clamp('nguoi', state.users, (u) => u.id);
        el.fMember.innerHTML = '<option value="">Tất cả</option>' + state.users.map((u) => opt(u.id, u.hoTen)).join('');
        el.fMember.value = state.filters.nguoi;

        clamp('monHoc', state.subjects, (s) => s.ten);
        el.fSubject.innerHTML = '<option value="">Tất cả</option>' + state.subjects.map((s) => opt(s.ten, s.ten)).join('');
        el.fSubject.value = state.filters.monHoc;
        $('#subjectList').innerHTML = state.subjects.map((s) => `<option value="${esc(s.ten)}"></option>`).join('');

        const cur = $('#f-nguoi').value;
        $('#f-nguoi').innerHTML = state.users.length
            ? '<option value="">— Chọn người phụ trách —</option>' + state.users.map((u) => opt(u.id, u.hoTen)).join('')
            : '<option value="">Chưa có thành viên</option>';
        $('#f-nguoi').value = cur;

        el.fStatus.value = state.filters.trangThai;
    }

    /* ---------- 5. HIỂN THỊ ---------- */
    function render() {
        el.info.textContent = !state.loaded
            ? (state.loadError ? 'Không tải được dữ liệu.' : 'Đang tải dữ liệu…')
            : state.total === 0 ? (hasFilter() ? 'Không tìm thấy công việc nào.' : 'Chưa có công việc nào.')
            : (hasFilter() ? `Tìm thấy ${state.total} công việc.` : `${state.total} công việc.`) + (state.totalPages > 1 ? ` Trang ${state.page}/${state.totalPages}.` : '');

        el.clearBtn.hidden = !hasFilter();
        const none = state.tasks.length === 0;
        el.board.hidden = none || state.view !== 'board';
        el.list.hidden = none || state.view !== 'list';
        el.empty.hidden = !none;

        if (none) renderEmpty();
        else if (state.view === 'board') renderBoard();
        else renderList();

        renderPager();
        renderSortState();
        renderStats();
    }

    function renderEmpty() {
        el.emptyAction.hidden = false;
        if (!state.loaded) {
            if (state.loadError) {
                el.emptyTitle.textContent = 'Không tải được dữ liệu';
                el.emptyText.textContent = state.loadError;
                el.emptyAction.textContent = 'Thử lại';
                el.emptyAction.dataset.mode = 'retry';
            } else {
                el.emptyTitle.textContent = 'Đang tải dữ liệu…';
                el.emptyText.textContent = '';
                el.emptyAction.hidden = true;
            }
        } else if (!hasFilter()) {
            el.emptyTitle.textContent = 'Nhóm chưa có công việc nào';
            el.emptyText.textContent = 'Thêm công việc đầu tiên và giao cho một thành viên.';
            el.emptyAction.textContent = '+ Thêm công việc';
            el.emptyAction.dataset.mode = 'add';
        } else {
            el.emptyTitle.textContent = 'Không có công việc phù hợp';
            el.emptyText.textContent = 'Thử đổi từ khóa hoặc bỏ bớt bộ lọc để thấy nhiều kết quả hơn.';
            el.emptyAction.textContent = 'Xóa bộ lọc';
            el.emptyAction.dataset.mode = 'clear';
        }
    }

    function renderBoard() {
        el.board.innerHTML = STATUSES.map((st, idx) => {
            const items = state.tasks.filter((t) => t.trangThai === st);
            return `
            <section class="column" data-status="${esc(st)}" aria-label="Cột ${esc(st)}">
                <div class="column-head">
                    <h3>${esc(st)}</h3>
                    <span class="column-count" aria-label="${items.length} công việc">${items.length}</span>
                </div>
                <div class="column-body">
                    ${items.length ? items.map((t) => cardHtml(t, idx)).join('') : '<p class="column-empty">Không có công việc</p>'}
                </div>
            </section>`;
        }).join('');
    }

    function cardHtml(t, idx) {
        const m = userOf(t.nguoi);
        const due = dueInfo(t);
        const q = state.query;
        const edit = canEdit(t);
        return `
        <article class="card ${due.level === 'late' ? 'is-late' : due.level === 'soon' ? 'is-soon' : ''}" ${edit ? 'draggable="true"' : ''} data-id="${esc(t.id)}">
            <div class="card-top">
                <span class="subject">${highlight(t.monHoc, q)}</span>
                <span class="prio ${PRIO_CLASS[t.uuTien]}">${esc(t.uuTien)}</span>
            </div>
            <button type="button" class="card-title" data-action="view">${highlight(t.tieuDe, q)}</button>
            <div class="progress" title="Tiến độ ${t.tienDo}%">
                <span class="progress-track"><span class="progress-bar" style="width:${t.tienDo}%"></span></span>
                <span class="progress-num">${t.tienDo}%</span>
            </div>
            <div class="card-meta">
                <span class="who">${avatar(m)}<span>${esc(m.hoTen)}</span></span>
                <span class="due ${due.cls}">${esc(due.text)}</span>
            </div>
            <div class="card-actions">
                ${edit ? `
                <button type="button" class="link-btn" data-action="prev" ${idx === 0 ? 'disabled' : ''} aria-label="Chuyển ${esc(t.tieuDe)} về cột ${esc(STATUSES[idx - 1] || '')}">← Lùi</button>
                <button type="button" class="link-btn" data-action="next" ${idx === STATUSES.length - 1 ? 'disabled' : ''} aria-label="Chuyển ${esc(t.tieuDe)} sang cột ${esc(STATUSES[idx + 1] || '')}">Tiến →</button>` : ''}
                <span class="spacer"></span>
                ${t.soBinhLuan ? `<span class="cmt-count" title="${t.soBinhLuan} bình luận" aria-label="${t.soBinhLuan} bình luận">💬 ${t.soBinhLuan}</span>` : ''}
                ${edit ? `<button type="button" class="link-btn" data-action="edit" aria-label="Sửa ${esc(t.tieuDe)}">Sửa</button>` : ''}
                ${canDelete(t) ? `<button type="button" class="link-btn danger" data-action="delete" aria-label="Xóa ${esc(t.tieuDe)}">Xóa</button>` : ''}
            </div>
        </article>`;
    }

    function renderList() {
        const q = state.query;
        el.tbody.innerHTML = state.tasks.map((t) => {
            const m = userOf(t.nguoi);
            const due = dueInfo(t);
            return `
            <tr data-id="${esc(t.id)}">
                <td data-label="Công việc"><span class="cell-title">${highlight(t.tieuDe, q)}</span>${t.soBinhLuan ? ` <span class="cmt-count" aria-label="${t.soBinhLuan} bình luận">💬 ${t.soBinhLuan}</span>` : ''}</td>
                <td data-label="Môn học">${highlight(t.monHoc, q)}</td>
                <td data-label="Phụ trách"><span class="who">${avatar(m)}<span>${esc(m.hoTen)}</span></span></td>
                <td data-label="Hạn nộp"><span class="due ${due.cls}">${esc(due.text)}</span></td>
                <td data-label="Ưu tiên"><span class="prio ${PRIO_CLASS[t.uuTien]}">${esc(t.uuTien)}</span></td>
                <td data-label="Tiến độ"><span class="mini-progress"><span class="progress-track"><span class="progress-bar" style="width:${t.tienDo}%"></span></span><span class="progress-num">${t.tienDo}%</span></span></td>
                <td data-label="Trạng thái"><span class="status-chip" data-status="${esc(t.trangThai)}">${esc(t.trangThai)}</span></td>
                <td class="col-actions">
                    <button type="button" class="link-btn" data-action="view">Xem</button>
                    ${canEdit(t) ? '<button type="button" class="link-btn" data-action="edit">Sửa</button>' : ''}
                    ${canDelete(t) ? '<button type="button" class="link-btn danger" data-action="delete">Xóa</button>' : ''}
                </td>
            </tr>`;
        }).join('');
    }

    function renderSortState() {
        $$('thead th').forEach((th) => {
            const b = $('.sort-btn', th);
            if (!b) return;
            th.setAttribute('aria-sort', b.dataset.sort === state.sort.key ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
        });
        const val = `${state.sort.key}:${state.sort.dir}`;
        el.sortSel.value = [...el.sortSel.options].some((o) => o.value === val) ? val : '';
    }

    /* ----- Phân trang ----- */
    function pageList(cur, total) {
        const set = new Set([1, total, cur - 1, cur, cur + 1]);
        const nums = [...set].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
        const out = [];
        nums.forEach((n, i) => { if (i && n - nums[i - 1] > 1) out.push('…'); out.push(n); });
        return out;
    }

    function renderPager() {
        el.pager.hidden = !state.loaded || state.total === 0;
        if (el.pager.hidden) return;
        const from = (state.page - 1) * state.pageSize + 1;
        const to = Math.min(state.total, state.page * state.pageSize);
        el.pagerInfo.textContent = `Hiển thị ${from}–${to} / ${state.total} công việc`;
        el.pageSize.value = String(state.pageSize);

        const btn = (label, page, { active = false, disabled = false, aria = '' } = {}) =>
            `<button type="button" class="pg-btn${active ? ' active' : ''}" data-page="${page}" ${disabled ? 'disabled' : ''} ${active ? 'aria-current="page"' : ''} ${aria ? `aria-label="${aria}"` : ''}>${label}</button>`;
        el.pagerButtons.innerHTML =
            btn('‹ Trước', state.page - 1, { disabled: state.page <= 1, aria: 'Trang trước' }) +
            pageList(state.page, state.totalPages).map((n) => n === '…'
                ? '<span class="pg-gap" aria-hidden="true">…</span>'
                : btn(n, n, { active: n === state.page, aria: `Trang ${n}` })).join('') +
            btn('Sau ›', state.page + 1, { disabled: state.page >= state.totalPages, aria: 'Trang sau' });
    }

    async function goToPage(p) {
        if (p < 1 || p > state.totalPages || p === state.page) return;
        state.page = p;
        try { await loadTasks(); } catch (err) { toast(err.message, { type: 'error' }); }
        render();
        $('#bang-viec').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    /* ---------- 6. THỐNG KÊ (số liệu do máy chủ tính bằng SQL) ---------- */
    function renderStats() {
        const s = state.stats || { total: 0, done: 0, doing: 0, soon: 0, late: 0, avgProgress: 0, byStatus: {}, bySubject: [], byMember: [] };
        $('#statTotal').textContent = s.total;
        $('#statDoing').textContent = s.doing;
        $('#statSoon').textContent = s.soon;
        $('#statLate').textContent = s.late;
        $('#ringValue').textContent = s.avgProgress + '%';
        $('#ring').style.setProperty('--pct', s.avgProgress);
        $('#ring').setAttribute('aria-label', `Tiến độ chung ${s.avgProgress} phần trăm`);
        $('#ringText').textContent = s.total ? `${s.done}/${s.total} việc đã xong` : 'Chưa có công việc';
        $('#todayText').textContent = 'Hôm nay là ' + new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }) + '.';

        const max = Math.max(1, ...s.byMember.map((m) => m.open));
        $('#workload').innerHTML = s.byMember.length ? s.byMember.map((m) => `
            <li>
                <button type="button" class="wl-row" data-member="${esc(m.id)}" aria-pressed="${state.filters.nguoi === m.id}" aria-label="${esc(m.hoTen)}: ${m.open} việc chưa xong. Bấm để lọc.">
                    ${avatar(m)}
                    <span class="wl-main"><span class="wl-name">${esc(m.hoTen)}</span><span class="wl-track"><span class="wl-bar" style="width:${(m.open / max) * 100}%"></span></span></span>
                    <span class="wl-count">${m.open}</span>
                </button>
            </li>`).join('') : '<li class="muted small">Chưa có thành viên.</li>';

        const maxSt = Math.max(1, ...STATUSES.map((st) => s.byStatus[st] || 0));
        $('#statusStats').innerHTML = STATUSES.map((st) => `
            <li><button type="button" class="bar-row" data-status="${esc(st)}" aria-pressed="${state.filters.trangThai === st}">
                <span class="bar-top"><span class="bar-name">${esc(st)}</span><span class="bar-val">${s.byStatus[st] || 0}</span></span>
                <span class="wl-track"><span class="wl-bar" style="width:${((s.byStatus[st] || 0) / maxSt) * 100}%"></span></span>
            </button></li>`).join('');

        $('#subjectStats').innerHTML = s.bySubject.length ? s.bySubject.map((x) => `
            <li><button type="button" class="bar-row" data-subject="${esc(x.monHoc)}" aria-pressed="${state.filters.monHoc === x.monHoc}">
                <span class="bar-top"><span class="bar-name">${esc(x.monHoc)}</span><span class="bar-val">${x.avgProgress}% · ${x.done}/${x.total} xong</span></span>
                <span class="wl-track"><span class="wl-bar" style="width:${x.avgProgress}%"></span></span>
            </button></li>`).join('') : '<li class="muted small">Chưa có môn học nào.</li>';
    }

    /* ---------- 7. FORM, KIỂM TRA, CHI TIẾT, BÌNH LUẬN ---------- */
    function readForm() {
        const d = {};
        FIELDS.forEach((n) => { d[n] = el.form.elements[n].value.trim(); });
        d.tieuDe = d.tieuDe.replace(/\s+/g, ' ');
        d.monHoc = d.monHoc.replace(/\s+/g, ' ');
        d.tienDo = d.tienDo.replace(/[%\s]/g, '');
        return d;
    }

    // Kiểm tra nhanh ở trình duyệt (máy chủ kiểm tra lại đầy đủ, gồm cả trùng tên công việc)
    function validate(d, editingId) {
        const err = {};
        const original = editingId ? (state.tasks.find((t) => t.id === editingId) || null) : null;

        if (!d.tieuDe) err.tieuDe = 'Vui lòng nhập tên công việc.';
        else if (d.tieuDe.length < 3) err.tieuDe = 'Tên công việc cần ít nhất 3 ký tự.';
        else if (!/[\p{L}\p{N}]/u.test(d.tieuDe)) err.tieuDe = 'Tên công việc phải có chữ hoặc số.';

        if (!d.monHoc) err.monHoc = 'Vui lòng nhập môn học.';
        else if (d.monHoc.length < 2) err.monHoc = 'Tên môn học cần ít nhất 2 ký tự.';

        if (!state.users.length) err.nguoi = 'Nhóm chưa có thành viên.';
        else if (!d.nguoi) err.nguoi = 'Hãy chọn người phụ trách.';
        else if (!state.users.some((m) => m.id === d.nguoi)) err.nguoi = 'Người phụ trách không còn trong nhóm.';

        if (!d.han) err.han = 'Vui lòng chọn hạn nộp.';
        else if (Number.isNaN(new Date(d.han + 'T00:00:00').getTime())) err.han = 'Ngày không hợp lệ.';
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
        else if ((d.trangThai === 'Cần làm' || d.trangThai === 'Đang làm') && Number(d.tienDo) === 100) err.tienDo = 'Tiến độ 100% thì hãy chuyển sang "Chờ duyệt" hoặc "Hoàn thành".';

        if (d.ghiChu.length > 300) err.ghiChu = 'Ghi chú tối đa 300 ký tự.';
        return err;
    }

    function updateNoteCount() { $('#noteCount').textContent = `${el.form.elements.ghiChu.value.length}/300`; }

    function openForm(task) {
        if (!ready()) return;
        state.editingId = task ? task.id : null;
        el.form.reset();
        clearErrors(el.form);
        $('#taskDialogTitle').textContent = task ? 'Sửa công việc' : 'Thêm công việc';
        $('#saveBtn').textContent = task ? 'Lưu thay đổi' : 'Lưu công việc';

        if (task) {
            FIELDS.forEach((n) => { el.form.elements[n].value = String(task[n] ?? ''); });
        } else {
            el.form.elements.han.value = addDays(7);
            el.form.elements.tienDo.value = '0';
            // gợi ý nhanh: mặc định giao cho chính mình, hoặc giữ bộ lọc đang chọn
            el.form.elements.nguoi.value = state.filters.nguoi || state.me.id;
            if (state.filters.monHoc) el.form.elements.monHoc.value = state.filters.monHoc;
        }
        updateNoteCount();
        openDialog(el.taskDialog);
        $('#f-tieuDe').focus();
    }

    async function openDetail(id) {
        try {
            const { task, comments } = await api('GET', `/api/tasks/${encodeURIComponent(id)}`);
            state.detailId = task.id;
            renderDetail(task);
            renderComments(comments);
            clearErrors(el.commentForm);
            el.commentForm.reset();
            openDialog(el.detailDialog);
        } catch (err) { await fail(err); }
    }

    function renderDetail(t) {
        const m = userOf(t.nguoi);
        const creator = t.nguoiTao ? userOf(t.nguoiTao) : null;
        const due = dueInfo(t);
        $('#detailTitle').textContent = 'Chi tiết công việc';
        $('#detailBody').innerHTML = `
            <div class="detail-hero">
                <strong>${esc(t.tieuDe)}</strong>
                <span><span class="status-chip" data-status="${esc(t.trangThai)}">${esc(t.trangThai)}</span>
                &nbsp; <span class="due ${due.cls}">${esc(due.text)}</span></span>
            </div>
            <dl class="detail-list">
                <dt>Môn học</dt><dd>${esc(t.monHoc)}</dd>
                <dt>Phụ trách</dt><dd class="who">${avatar(m)}<span>${esc(m.hoTen)}${m.chucDanh ? ' · ' + esc(m.chucDanh) : ''}</span></dd>
                <dt>Người tạo</dt><dd>${creator ? esc(creator.hoTen) : '<span class="muted">Không rõ</span>'}</dd>
                <dt>Hạn nộp</dt><dd>${esc(fmtDate(t.han))}</dd>
                <dt>Ưu tiên</dt><dd><span class="prio ${PRIO_CLASS[t.uuTien]}">${esc(t.uuTien)}</span></dd>
                <dt>Tiến độ</dt><dd><span class="mini-progress"><span class="progress-track"><span class="progress-bar" style="width:${t.tienDo}%"></span></span><span class="progress-num">${t.tienDo}%</span></span></dd>
                <dt>Ghi chú</dt><dd class="detail-note">${t.ghiChu ? esc(t.ghiChu) : '<span class="muted">Không có ghi chú</span>'}</dd>
            </dl>`;
        const editBtn = $('#detailEditBtn');
        editBtn.hidden = !canEdit(t);
        editBtn.dataset.id = t.id;
    }

    function renderComments(list) {
        $('#commentsTitle').textContent = `Trao đổi (${list.length})`;
        $('#commentList').innerHTML = list.length ? list.map((c) => `
            <li class="comment" data-comment-id="${esc(c.id)}">
                ${avatar(c.nguoi)}
                <div class="comment-main">
                    <div class="comment-head">
                        <strong>${esc(c.nguoi.hoTen)}</strong>
                        <time class="muted small">${esc(fmtDateTime(c.ngayTao))}</time>
                        <span class="spacer"></span>
                        ${isAdmin() || c.nguoi.id === state.me.id ? '<button type="button" class="link-btn danger" data-action="del-comment">Xóa</button>' : ''}
                    </div>
                    <p class="comment-text">${esc(c.noiDung)}</p>
                </div>
            </li>`).join('') : '<li class="muted small comment-empty">Chưa có bình luận nào. Hãy là người đầu tiên.</li>';
    }

    async function submitComment(e) {
        e.preventDefault();
        const f = el.commentForm;
        const text = f.elements.noiDung.value.trim();
        clearErrors(f);
        if (!text) { showErrors(f, { noiDung: 'Vui lòng nhập nội dung bình luận.' }); return; }
        if (text.length > 500) { showErrors(f, { noiDung: 'Bình luận tối đa 500 ký tự.' }); return; }
        $('#commentBtn').disabled = true;
        try {
            await api('POST', `/api/tasks/${encodeURIComponent(state.detailId)}/comments`, { noiDung: text });
            const { comments } = await api('GET', `/api/tasks/${encodeURIComponent(state.detailId)}`);
            renderComments(comments);
            f.reset();
            toast('Đã gửi bình luận.', { type: 'success' });
            loadTasks().then(render).catch(() => {});           // cập nhật số bình luận trên thẻ
        } catch (err) {
            if (!(err.fields && showErrors(f, err.fields))) await fail(err);
        } finally { $('#commentBtn').disabled = false; }
    }

    async function deleteComment(id) {
        const ok = await confirmBox({ title: 'Xóa bình luận?', message: 'Bình luận này sẽ bị xóa khỏi công việc.', okText: 'Xóa bình luận' });
        if (!ok) return;
        try {
            await api('DELETE', `/api/comments/${encodeURIComponent(id)}`);
            const { comments } = await api('GET', `/api/tasks/${encodeURIComponent(state.detailId)}`);
            renderComments(comments);
            toast('Đã xóa bình luận.', { type: 'success' });
            loadTasks().then(render).catch(() => {});
        } catch (err) { await fail(err); }
    }

    /* ---------- 8. THÊM / SỬA / XÓA / CHUYỂN CỘT ---------- */
    function setSaving(on) {
        state.saving = on;
        const btn = $('#saveBtn');
        btn.disabled = on;
        btn.textContent = on ? 'Đang lưu…' : (state.editingId ? 'Lưu thay đổi' : 'Lưu công việc');
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (state.saving) return;
        const d = readForm();
        const errors = validate(d, state.editingId);
        clearErrors(el.form);
        const count = showErrors(el.form, errors);
        if (count) { toast(`Còn ${count} trường chưa hợp lệ. Hãy kiểm tra các ô báo đỏ.`, { type: 'error' }); return; }
        d.tienDo = Number(d.tienDo);

        setSaving(true);
        try {
            if (state.editingId) {
                const { task } = await api('PUT', `/api/tasks/${encodeURIComponent(state.editingId)}`, d);
                toast(`Đã cập nhật “${task.tieuDe}”.`, { type: 'success' });
            } else {
                const { task } = await api('POST', '/api/tasks', d);
                toast(`Đã thêm “${task.tieuDe}”.`, { type: 'success' });
            }
            closeDialog(el.taskDialog);
            await reload();
        } catch (err) {
            // Máy chủ từ chối (VD: trùng tên) → hiện lỗi ngay tại ô
            if (err.fields && showErrors(el.form, err.fields)) toast(err.message, { type: 'error' });
            else { if ([403, 404].includes(err.status)) closeDialog(el.taskDialog); await fail(err); }
        } finally { setSaving(false); }
    }

    async function moveTask(id, status) {
        const t = state.tasks.find((x) => x.id === id);
        if (!t || t.trangThai === status || !STATUSES.includes(status)) return;
        try {
            // Máy chủ tự chỉnh tiến độ cho khớp trạng thái mới (VD: Hoàn thành → 100%)
            const { task } = await api('POST', `/api/tasks/${encodeURIComponent(id)}/move`, { trangThai: status });
            toast(`Đã chuyển “${task.tieuDe}” sang ${status}.`, { type: 'success' });
            await reload();
        } catch (err) { await fail(err); }
    }

    async function deleteTask(id) {
        const t = state.tasks.find((x) => x.id === id);
        if (!t) return;
        const ok = await confirmBox({
            title: 'Xóa công việc?',
            message: `“${t.tieuDe}” sẽ bị xóa khỏi bảng (kèm các bình luận). Bạn có thể hoàn tác ngay sau đó.`,
            okText: 'Xóa công việc'
        });
        if (!ok) return;
        try { await api('DELETE', `/api/tasks/${encodeURIComponent(id)}`); }
        catch (err) { await fail(err); return; }
        state.lastDeleted = t;
        await reload();
        toast(`Đã xóa “${t.tieuDe}”.`, { action: { label: 'Hoàn tác', run: undoDelete }, duration: 7000 });
    }

    async function undoDelete() {
        const t = state.lastDeleted;
        if (!t) return;
        try {
            const { task } = await api('POST', '/api/tasks/restore', t);
            state.lastDeleted = null;
            toast(`Đã khôi phục “${task.tieuDe}”.`, { type: 'success' });
            await reload();
        } catch (err) { await fail(err); }
    }

    /* ---------- 9. XUẤT CSV, SỰ KIỆN, KHỞI TẠO ---------- */
    async function exportCsv() {
        if (!state.total) { toast('Không có dữ liệu để xuất.', { type: 'error' }); return; }
        try {
            const res = await fetch('/api/tasks/export.csv?' + taskParams(false), { credentials: 'same-origin' });
            if (res.status === 401) { App.goLogin(); return; }
            if (!res.ok) throw new Error('Không xuất được file CSV.');
            const url = URL.createObjectURL(await res.blob());
            const a = document.createElement('a');
            a.href = url; a.download = 'bai-tap-nhom.csv';
            document.body.appendChild(a); a.click(); a.remove();
            URL.revokeObjectURL(url);
            toast(`Đã xuất ${state.total} công việc ra file CSV.`, { type: 'success' });
        } catch (err) { toast(err.message || 'Không xuất được file CSV.', { type: 'error' }); }
    }

    function clearFilters(doReload = true) {
        state.query = '';
        state.filters = { nguoi: '', monHoc: '', uuTien: '', trangThai: '', han: '' };
        el.search.value = '';
        el.fMember.value = el.fSubject.value = el.fStatus.value = el.fPrio.value = el.fDue.value = '';
        if (doReload) applyQuery();
    }

    // Bấm vào thống kê để lọc (bấm lần nữa để bỏ lọc)
    function toggleFilter(key, value) {
        state.filters[key] = state.filters[key] === value ? '' : value;
        refreshOptions();
        applyQuery();
        if (state.filters[key]) $('#bang-viec').scrollIntoView({ behavior: 'smooth' });
    }

    function setView(v, doRender = true) {
        state.view = v;
        $('#viewBoard').classList.toggle('active', v === 'board');
        $('#viewList').classList.toggle('active', v === 'list');
        $('#viewBoard').setAttribute('aria-pressed', String(v === 'board'));
        $('#viewList').setAttribute('aria-pressed', String(v === 'list'));
        try { localStorage.setItem(VIEW_KEY, v); } catch (_) { /* bỏ qua */ }
        if (doRender) render();
    }

    function handleRowAction(e) {
        const btn = e.target.closest('[data-action]');
        if (!btn || btn.disabled) return;
        const holder = btn.closest('[data-id]');
        if (!holder) return;
        const id = holder.dataset.id;
        const t = state.tasks.find((x) => x.id === id);
        if (!t) return;
        const idx = STATUSES.indexOf(t.trangThai);
        switch (btn.dataset.action) {
            case 'view': openDetail(id); break;
            case 'edit': openForm(t); break;
            case 'delete': deleteTask(id); break;
            case 'prev': moveTask(id, STATUSES[idx - 1]); break;
            case 'next': moveTask(id, STATUSES[idx + 1]); break;
        }
    }

    function bindEvents() {
        let timer;
        el.search.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => { state.query = el.search.value; applyQuery(); }, 250);
        });
        const bindFilter = (node, key) => node.addEventListener('change', () => { state.filters[key] = node.value; applyQuery(); });
        bindFilter(el.fMember, 'nguoi'); bindFilter(el.fSubject, 'monHoc'); bindFilter(el.fStatus, 'trangThai');
        bindFilter(el.fPrio, 'uuTien'); bindFilter(el.fDue, 'han');
        el.clearBtn.addEventListener('click', () => clearFilters());

        el.sortSel.addEventListener('change', () => {
            const [key, dir] = el.sortSel.value.split(':');
            if (key) { state.sort = { key, dir }; applyQuery(); }
        });
        $$('.sort-btn').forEach((b) => b.addEventListener('click', () => {
            const key = b.dataset.sort;
            const same = state.sort.key === key;
            const firstDir = (key === 'uuTien' || key === 'tienDo') ? 'desc' : 'asc';
            state.sort = { key, dir: same ? (state.sort.dir === 'asc' ? 'desc' : 'asc') : firstDir };
            applyQuery();
        }));

        $('#viewBoard').addEventListener('click', () => setView('board'));
        $('#viewList').addEventListener('click', () => setView('list'));

        el.board.addEventListener('click', handleRowAction);
        el.tbody.addEventListener('click', handleRowAction);

        // Phân trang
        el.pagerButtons.addEventListener('click', (e) => {
            const b = e.target.closest('[data-page]');
            if (b && !b.disabled) goToPage(Number(b.dataset.page));
        });
        el.pageSize.addEventListener('change', () => { state.pageSize = Number(el.pageSize.value); applyQuery(); });

        // Kéo thả giữa các cột (chỉ với việc mình được phép sửa)
        let dragId = null;
        el.board.addEventListener('dragstart', (e) => {
            const card = e.target.closest('.card');
            if (!card) return;
            dragId = card.dataset.id;
            card.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', dragId);
        });
        el.board.addEventListener('dragend', () => {
            dragId = null;
            $$('.dragging', el.board).forEach((c) => c.classList.remove('dragging'));
            $$('.drag-over', el.board).forEach((c) => c.classList.remove('drag-over'));
        });
        el.board.addEventListener('dragover', (e) => {
            const col = e.target.closest('.column');
            if (!col || !dragId) return;
            e.preventDefault();
            $$('.drag-over', el.board).forEach((c) => { if (c !== col) c.classList.remove('drag-over'); });
            col.classList.add('drag-over');
        });
        el.board.addEventListener('drop', (e) => {
            const col = e.target.closest('.column');
            if (!col || !dragId) return;
            e.preventDefault();
            const id = dragId;
            dragId = null;
            moveTask(id, col.dataset.status);
        });

        // Thống kê: bấm để lọc
        $('#workload').addEventListener('click', (e) => { const b = e.target.closest('[data-member]'); if (b) toggleFilter('nguoi', b.dataset.member); });
        $('#statusStats').addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) toggleFilter('trangThai', b.dataset.status); });
        $('#subjectStats').addEventListener('click', (e) => { const b = e.target.closest('[data-subject]'); if (b) toggleFilter('monHoc', b.dataset.subject); });

        $('#addBtn').addEventListener('click', () => openForm(null));
        $('#exportBtn').addEventListener('click', exportCsv);
        el.emptyAction.addEventListener('click', () => {
            const mode = el.emptyAction.dataset.mode;
            if (mode === 'retry') start();
            else if (mode === 'add') openForm(null);
            else clearFilters();
        });

        // Quay lại tab sau một lúc → tải lại cho khớp với database (VD: bạn mở 2 tab, hoặc người khác vừa sửa)
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || !state.loaded || document.querySelector('dialog[open]')) return;
            reload({ users: true });
        });

        // Form công việc
        el.form.addEventListener('submit', handleSubmit);
        FIELDS.forEach((n) => {
            const input = el.form.elements[n];
            input.addEventListener('blur', () => {
                if (!el.taskDialog.open) return;
                showError(el.form, n, validate(readForm(), state.editingId)[n] || '');
            });
            input.addEventListener('input', () => {
                if (input.getAttribute('aria-invalid') === 'true' && !validate(readForm(), state.editingId)[n]) showError(el.form, n, '');
            });
        });
        el.form.elements.ghiChu.addEventListener('input', updateNoteCount);
        // Đổi trạng thái → tự điền tiến độ hợp lý
        el.form.elements.trangThai.addEventListener('change', () => {
            const st = el.form.elements.trangThai.value;
            const pg = el.form.elements.tienDo;
            if (st === 'Hoàn thành') pg.value = '100';
            else if (st === 'Cần làm' && (pg.value === '' || pg.value === '100')) pg.value = '0';
            else if (st === 'Đang làm' && pg.value === '100') pg.value = '90';
            showError(el.form, 'tienDo', '');
        });

        // Chi tiết & bình luận
        $('#detailEditBtn').addEventListener('click', (e) => {
            const t = state.tasks.find((x) => x.id === e.currentTarget.dataset.id);
            closeDialog(el.detailDialog);
            if (t) openForm(t);
        });
        el.commentForm.addEventListener('submit', submitComment);
        $('#commentList').addEventListener('click', (e) => {
            const b = e.target.closest('[data-action="del-comment"]');
            if (b) deleteComment(b.closest('[data-comment-id]').dataset.commentId);
        });

        document.addEventListener('keydown', (e) => {
            const tag = (e.target.tagName || '').toLowerCase();
            if (e.key === '/' && !['input', 'select', 'textarea'].includes(tag) && !document.querySelector('dialog[open]')) {
                e.preventDefault(); el.search.focus();
            }
        });
    }

    async function start() {
        state.loaded = false; state.loadError = '';
        render();                                   // hiện "Đang tải dữ liệu…"
        try {
            await Promise.all([loadUsers(), loadSubjects(), loadStats(), loadTasks()]);
            state.loaded = true;
        } catch (err) {
            state.loadError = err.message;
        }
        refreshOptions();
        render();
    }

    async function init() {
        state.me = await App.boot({ active: 'home' });
        if (!state.me) return;                      // chưa đăng nhập → đã chuyển sang trang đăng nhập
        try { const v = localStorage.getItem(VIEW_KEY); if (v === 'list' || v === 'board') state.view = v; } catch (_) { /* bỏ qua */ }
        bindEvents();
        setView(state.view, false);
        start();
    }

    init();
})();
