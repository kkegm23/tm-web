// T:M 핸드폰 웹앱 — PC 앱과 같은 구글 드라이브 파일(앱 전용 공간)을 읽고 씀
(function () {
  const CFG = window.TM_WEB_CONFIG || {};
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const FILE_NAME = 'tm-data.json';
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => fmt(new Date());
  const shiftDate = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return fmt(d); };
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const weekdayOf = (s) => WD[toDate(s).getDay()];
  const MOODS = ['😄', '🙂', '😐', '😔', '😡'];

  // ───────── 기록 (이 기기에 보관 + 드라이브와 맞춤) ─────────
  const LS = { data: 'tmw-data', base: 'tmw-base', signed: 'tmw-signed' };
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 용량 */ } };
  let data = load(LS.data);
  function ensure(d) {
    d = d || {};
    for (const k of ['todos', 'memos', 'habits']) if (!Array.isArray(d[k])) d[k] = [];
    if (!d.diary || typeof d.diary !== 'object') d.diary = {};
    d.folders = d.folders || {};
    for (const k of ['todo', 'memo', 'habit', 'goal', 'bucket']) if (!Array.isArray(d.folders[k])) d.folders[k] = [];
    d.settings = d.settings || {};
    d.todos.forEach((t) => { if (!Array.isArray(t.history)) t.history = []; });
    return d;
  }
  const CAT = () => (data && data.mode === 'work' ? 'work' : 'personal');
  const inCat = (x) => !x.category || x.category === CAT();

  // ───────── 구글 로그인 (Google Identity Services) ─────────
  let token = null;
  let tokenClient = null;
  function initAuth() {
    if (!window.google || !google.accounts || !CFG.webClientId) return false;
    if (tokenClient) return true;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CFG.webClientId,
      scope: SCOPE,
      callback: (r) => {
        if (r && r.access_token) {
          token = { value: r.access_token, until: Date.now() + (Number(r.expires_in || 3600) - 60) * 1000 };
          localStorage.setItem(LS.signed, '1');
          pendingAuth.forEach((f) => f(true));
        } else pendingAuth.forEach((f) => f(false));
        pendingAuth = [];
        render();
      },
      error_callback: () => { pendingAuth.forEach((f) => f(false)); pendingAuth = []; render(); }
    });
    return true;
  }
  let pendingAuth = [];
  function signIn(silent) {
    return new Promise((resolve) => {
      if (!initAuth()) { resolve(false); return; }
      pendingAuth.push(resolve);
      tokenClient.requestAccessToken({ prompt: silent ? '' : 'consent' });
    });
  }
  const signedIn = () => !!(token && Date.now() < token.until);
  function signOut() {
    if (token && window.google) google.accounts.oauth2.revoke(token.value, () => {});
    token = null;
    localStorage.removeItem(LS.signed);
    render();
  }
  async function api(method, url, body, headers) {
    if (!signedIn()) throw new Error('signed-out');
    const r = await fetch(url, { method, body, headers: Object.assign({ Authorization: 'Bearer ' + token.value }, headers || {}) });
    if (r.status === 401) { token = null; throw new Error('signed-out'); }
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      if (r.status === 403 && /insufficient|scope|PERMISSION/i.test(t)) throw new Error('no-drive-permission');
      if (r.status === 403 && /accessNotConfigured|has not been used|disabled/i.test(t)) throw new Error('drive-api-off');
      throw new Error('drive ' + r.status + ' ' + t.slice(0, 120));
    }
    return r;
  }
  let fileId = null;
  async function findFile() {
    if (fileId) return fileId;
    const q = encodeURIComponent(`name='${FILE_NAME}'`);
    const j = await (await api('GET', `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,createdTime)&orderBy=createdTime`)).json();
    fileId = j.files && j.files.length ? j.files[0].id : null;
    return fileId;
  }
  async function download() {
    const id = await findFile();
    if (!id) return null;
    const t = await (await api('GET', `https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).text();
    try { return JSON.parse(t); } catch (e) { return null; }
  }
  async function upload(d) {
    const body = JSON.stringify(d);
    const id = await findFile();
    if (id) { await api('PATCH', `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, body, { 'Content-Type': 'application/json; charset=utf-8' }); return; }
    const b = 'tm' + Math.random().toString(36).slice(2);
    const multi = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] })}\r\n--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${body}\r\n--${b}--`;
    const j = await (await api('POST', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', multi, { 'Content-Type': 'multipart/related; boundary=' + b })).json();
    fileId = j.id;
  }

  // ───────── 동기화 ─────────
  const sync = { busy: false, again: false, timer: null, state: '' };
  function changed() {
    store(LS.data, data);
    clearTimeout(sync.timer);
    sync.timer = setTimeout(runSync, 1500);
  }
  function editing() { const a = document.activeElement; return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)); }
  async function runSync() {
    if (!signedIn()) { setSync(localStorage.getItem(LS.signed) ? 'out' : ''); return; }
    if (sync.busy) { sync.again = true; return; }
    sync.busy = true;
    setSync('sync');
    try {
      const remote = await download();
      const base = load(LS.base);
      const local = tmSync.forSync(data || {});
      let merged = local;
      if (remote) merged = data ? tmSync.merge3(base ? tmSync.forSync(base) : undefined, local, tmSync.forSync(remote)) : remote;
      const localChanged = !tmSync.eq(merged, local) || !data;
      if (localChanged && editing()) { sync.busy = false; sync.timer = setTimeout(runSync, 2500); setSync('wait'); return; }
      if (localChanged) { data = ensure(tmSync.withLocal(JSON.parse(JSON.stringify(merged)), data)); store(LS.data, data); render(); }
      // 핸드폰에 아직 아무 기록도 없고 드라이브도 비어 있으면 빈 파일을 올리지 않음 (PC가 먼저 올리게)
      const empty = !remote && !(merged.todos && merged.todos.length) && !(merged.memos && merged.memos.length) && !Object.keys(merged.diary || {}).length && !(merged.habits && merged.habits.length);
      if (!empty && (!remote || !tmSync.eq(merged, tmSync.forSync(remote)))) await upload(merged);
      store(LS.base, merged);
      setSync('ok');
    } catch (e) {
      sync.error = e.message;
      if (e.message === 'no-drive-permission') { token = null; localStorage.removeItem(LS.signed); }
      setSync(e.message === 'signed-out' ? 'out' : 'err');
    } finally {
      sync.busy = false;
      if (sync.again) { sync.again = false; runSync(); }
    }
  }
  function setSync(s) {
    sync.state = s;
    const b = $('sync');
    const map = { sync: '☁ 동기화 중...', ok: '☁ 동기화됨', wait: '☁ 입력이 끝나면 동기화', err: '☁ 동기화 실패 (눌러서 다시)', out: '☁ 다시 로그인', '': '' };
    b.textContent = map[s] || '';
    if (s === 'err') {
      const e = sync.error || '';
      b.textContent = '☁ ' + (e === 'no-drive-permission' ? '드라이브 권한이 꺼져 있습니다. 다시 로그인하면서 체크해 주세요.' : e === 'drive-api-off' ? 'Google Drive API가 꺼져 있습니다.' : '동기화 실패: ' + e);
    }
    b.className = 'sync ' + s;
  }
  setInterval(() => { if (signedIn() && !document.hidden) runSync(); }, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && signedIn()) runSync(); });

  // ───────── 서식 있는 글 (PC에서 꾸민 메모·일기를 그대로 보여 줌) ─────────
  const FONTS = { malgun: "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif", gulim: "Gulim, 'Apple SD Gothic Neo', sans-serif", dotum: "Dotum, 'Apple SD Gothic Neo', sans-serif", batang: 'Batang, AppleMyungjo, serif', gungsuh: 'Gungsuh, AppleMyungjo, serif', serif: 'serif', mono: "Consolas, 'D2Coding', monospace" };
  const RICH_DATA = ['fc', 'hl', 'fs', 'ff', 'td'];
  const RICH_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'DIV', 'P', 'BR']);
  function applyStyle(n) {
    const d = n.dataset;
    n.style.color = d.fc || '';
    n.style.backgroundColor = d.hl || '';
    n.style.fontSize = d.fs ? d.fs + 'px' : '';
    n.style.fontFamily = FONTS[d.ff] || '';
    const td = d.td || '';
    n.style.textDecorationLine = [td.includes('u') ? 'underline' : '', td.includes('s') ? 'line-through' : ''].filter(Boolean).join(' ');
  }
  function richFill(box, html) {
    box.replaceChildren();
    const tpl = document.createElement('template');
    tpl.innerHTML = html || '';
    const copy = (src, dst) => {
      for (const n of src.childNodes) {
        if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.nodeValue)); continue; }
        if (n.nodeType !== 1) continue;
        if (!RICH_TAGS.has(n.tagName)) { copy(n, dst); continue; }
        const c = document.createElement(n.tagName === 'STRIKE' ? 's' : n.tagName.toLowerCase());
        for (const k of RICH_DATA) if (n.dataset && n.dataset[k]) c.dataset[k] = String(n.dataset[k]).slice(0, 40);
        applyStyle(c);
        dst.appendChild(c);
        copy(n, c);
      }
    };
    copy(tpl.content, box);
  }
  function plainToHtml(t) { const d = document.createElement('div'); d.textContent = t || ''; return d.innerHTML.replace(/\n/g, '<br>'); }
  function richHtml(box) { const c = box.cloneNode(true); c.querySelectorAll('[style]').forEach((n) => n.removeAttribute('style')); return c.innerHTML; }
  function richText(box) { return box.innerText.replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); }
  function richBox(html, placeholder, onSave) {
    const box = el('div', 'rich');
    box.contentEditable = 'true';
    box.dataset.placeholder = placeholder;
    richFill(box, html);
    box.addEventListener('input', () => {
      if (!box.textContent.trim()) box.replaceChildren();
      onSave(richText(box), box.textContent.trim() ? richHtml(box) : '');
    });
    box.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain')); });
    return box;
  }

  // ───────── 일정 (PC와 같은 반복 규칙) ─────────
  function nextDate(ds, repeat, anchor) {
    const d = toDate(ds);
    if (repeat === 'daily') return shiftDate(ds, 1);
    if (repeat === 'weekly') return shiftDate(ds, 7);
    const day = anchor || d.getDate();
    if (repeat === 'monthly') { const y = d.getFullYear(); const m = d.getMonth() + 1; return fmt(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()))); }
    if (repeat === 'yearly') { const y = d.getFullYear() + 1; const m = d.getMonth(); return fmt(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()))); }
    return ds;
  }
  const spanDays = (t) => (t.start && t.due ? Math.max(0, daysBetween(t.start, t.due)) : 0);
  function occurrences(t, from, to) {
    const out = [];
    if (!t.due) return out;
    for (const h of t.history) { const s = h.start || h.due; if (h.due >= from && s <= to) out.push({ start: s, end: h.due, done: true, hidden: !!h.calHide }); }
    const span = spanDays(t);
    let due = t.due;
    for (let n = 0; n < 500; n++) {
      const s = shiftDate(due, -span);
      if (s > to) break;
      if (due >= from) out.push({ start: s, end: due, done: t.done, hidden: t.done && !!t.calHide });
      if (!t.repeat || t.done) break;
      due = nextDate(due, t.repeat, t.anchor);
    }
    return out;
  }
  const isAllCal = (t) => !!(t.allCal || t.holiday);
  const getFolder = (id) => data.folders.todo.find((f) => f.id === id);
  function todoColor(t) {
    if (t.color) return t.color;
    if (t.holiday) return '#e5484d';
    const f = getFolder(t.folder);
    return f ? (f.color || '#2e9e6b') : (data.settings.noFolderColor || '#8a8f98');
  }
  function calHidden(t) { if (isAllCal(t)) return false; const f = getFolder(t.folder); return f ? !!f.calHidden : !!data.settings.noFolderHidden; }
  function dayMap(from, to) {
    const map = {};
    for (const t of data.todos) {
      if (!inCat(t) || calHidden(t)) continue;
      for (const o of occurrences(t, from, to)) {
        if (o.hidden) continue;
        let d = o.start < from ? from : o.start;
        const end = o.end > to ? to : o.end;
        for (let g = 0; d <= end && g < 400; g++) { (map[d] = map[d] || []).push({ t, done: o.done }); d = shiftDate(d, 1); }
      }
    }
    return map;
  }
  function toggleTodo(t, done) {
    const act = data.settings.doneAction || 'ask';
    const hide = act === 'hide';
    if (done && t.repeat) {
      t.history.push({ start: t.start, due: t.due, doneAt: today(), calHide: hide });
      const span = spanDays(t);
      t.due = nextDate(t.due, t.repeat, t.anchor);
      t.start = span ? shiftDate(t.due, -span) : '';
    } else {
      t.done = done;
      t.doneAt = done ? today() : '';
      t.calHide = done && !!t.due ? hide : false;
    }
    changed();
    render();
  }
  function shortDate(s) { if (!s) return ''; if (s === today()) return '오늘'; if (s === shiftDate(today(), 1)) return '내일'; return `${Number(s.slice(5, 7))}/${Number(s.slice(8))} (${weekdayOf(s)})`; }

  // ───────── 화면 ─────────
  const ui = { tab: localStorage.getItem('tmw-tab') || 'todo', folder: '', month: fmt(new Date()).slice(0, 7), sel: today(), memo: null, diary: today() };
  const TABS = [['todo', '✅', '할 일'], ['calendar', '📅', '캘린더'], ['memo', '📝', '메모'], ['diary', '📔', '일기'], ['habit', '🌱', '습관']];

  function render() {
    const main = $('main');
    const a = document.activeElement;
    if (a && a.closest && a.closest('#main') && (a.isContentEditable || a.tagName === 'TEXTAREA') && main.dataset.tab === ui.tab) return; // 쓰는 중엔 그대로
    main.dataset.tab = ui.tab;
    main.replaceChildren();
    $('acct').replaceChildren(acctButton());
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
    if (!data) { main.appendChild(welcome()); return; }
    ({ todo: renderTodo, calendar: renderCal, memo: renderMemo, diary: renderDiary, habit: renderHabit }[ui.tab] || renderTodo)(main);
  }
  function acctButton() {
    if (signedIn()) {
      const b = el('button', 'icon-btn', '⋯');
      b.addEventListener('click', () => menuSheet());
      return b;
    }
    const b = el('button', 'small primary', '구글로 로그인');
    b.addEventListener('click', async () => { if (await signIn(!!localStorage.getItem(LS.signed))) runSync(); });
    return b;
  }
  function menuSheet() {
    const bg = el('div', 'sheet-bg');
    const s = el('div', 'sheet');
    const lang = el('select', 'no-tr');
    for (const [c, n] of tmI18n.LANGS) lang.appendChild(new Option(n, c));
    lang.value = tmI18n.lang;
    lang.addEventListener('change', () => { tmI18n.set(lang.value); location.reload(); });
    const lrow = el('label', 'sheet-row');
    lrow.append(el('span', null, '언어'), lang);
    const now = el('button', null, '지금 동기화');
    now.addEventListener('click', () => { bg.remove(); runSync(); });
    const out = el('button', 'danger', '로그아웃');
    out.addEventListener('click', () => { if (confirm('로그아웃할까요? 이 핸드폰에 저장된 기록은 지워지지 않습니다.')) { bg.remove(); signOut(); } });
    const close = el('button', null, '닫기');
    close.addEventListener('click', () => bg.remove());
    s.append(lrow, now, out, close);
    bg.appendChild(s);
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
  }
  function welcome() {
    const box = el('div', 'welcome');
    box.append(el('div', 'logo no-tr', 'T:M'), el('h2', null, 'PC의 T:M과 같은 기록을 핸드폰에서'), el('p', 'muted', 'PC 앱에서 로그인한 것과 같은 구글 계정으로 로그인하세요. 기록은 내 구글 드라이브의 T:M 전용 공간에서 불러옵니다.'));
    const b = el('button', 'primary big', 'G  구글로 로그인');
    b.addEventListener('click', async () => { if (await signIn(false)) runSync(); });
    box.appendChild(b);
    if (!CFG.webClientId) box.appendChild(el('p', 'warn', '웹앱 설정(config.js)에 구글 클라이언트 ID가 아직 없습니다.'));
    const lang = el('select', 'no-tr');
    for (const [c, n] of tmI18n.LANGS) lang.appendChild(new Option(n, c));
    lang.value = tmI18n.lang;
    lang.addEventListener('change', () => { tmI18n.set(lang.value); location.reload(); });
    box.appendChild(lang);
    return box;
  }
  function folderChips(kind, cur, onPick) {
    const row = el('div', 'chips');
    const list = [['', '전체'], ...data.folders[kind].filter(inCat).map((f) => [f.id, f.name])];
    for (const [id, name] of list) {
      const c = el('button', 'chip' + (cur === id ? ' on' : ''), name);
      c.addEventListener('click', () => onPick(id));
      row.appendChild(c);
    }
    return row;
  }

  // 할 일
  function renderTodo(main) {
    const form = el('form', 'add');
    const input = el('input');
    input.placeholder = '+ 할 일 추가';
    const due = el('input');
    due.type = 'date';
    form.append(input, due, el('button', 'primary', '추가'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      const t = { id: newId(), text, start: '', due: due.value, repeat: '', category: CAT(), folder: ui.folder, done: false, createdAt: today(), doneAt: '', history: [] };
      if (t.due) t.anchor = Number(t.due.slice(8));
      data.todos.push(t);
      changed();
      render();
      setTimeout(() => $('main').querySelector('.add input').focus(), 0);
    });
    main.append(form, folderChips('todo', ui.folder, (id) => { ui.folder = id; render(); }));
    const items = data.todos.filter((t) => inCat(t) && !isAllCal(t) && (!ui.folder || t.folder === ui.folder))
      .sort((a, b) => (a.done - b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
    if (!items.length) { main.appendChild(el('p', 'empty', '할 일이 없습니다.')); return; }
    const ul = el('ul', 'list');
    for (const t of items) {
      const li = el('li', 'row' + (t.done ? ' done' : ''));
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = t.done;
      cb.addEventListener('change', () => toggleTodo(t, cb.checked));
      const dot = el('span', 'dot');
      dot.style.background = todoColor(t);
      const tx = el('span', 'tx', t.text);
      li.append(cb, dot, tx);
      if (t.due) li.appendChild(el('span', 'when' + (!t.done && t.due < today() ? ' late' : ''), (t.repeat ? '🔁 ' : '') + shortDate(t.due)));
      ul.appendChild(li);
    }
    main.appendChild(ul);
  }

  // 캘린더
  function renderCal(main) {
    const [y, m] = ui.month.split('-').map(Number);
    const head = el('div', 'cal-head');
    const prev = el('button', 'icon-btn', '◀');
    const next = el('button', 'icon-btn', '▶');
    prev.addEventListener('click', () => { const d = new Date(y, m - 2, 1); ui.month = fmt(d).slice(0, 7); render(); });
    next.addEventListener('click', () => { const d = new Date(y, m, 1); ui.month = fmt(d).slice(0, 7); render(); });
    const todayB = el('button', 'small', '오늘');
    todayB.addEventListener('click', () => { ui.month = today().slice(0, 7); ui.sel = today(); render(); });
    head.append(prev, el('strong', null, `${y}년 ${m}월`), next, todayB);
    main.appendChild(head);
    const first = new Date(y, m - 1, 1);
    const from = shiftDate(fmt(first), -first.getDay());
    const to = shiftDate(from, 41);
    const map = dayMap(from, to);
    const hol = new Set();
    for (const t of data.todos) if (t.holiday && inCat(t)) for (const o of occurrences(t, from, to)) { let d = o.start; for (let g = 0; d <= o.end && g < 60; g++) { hol.add(d); d = shiftDate(d, 1); } }
    const grid = el('div', 'cal');
    WD.forEach((w, i) => grid.appendChild(el('div', 'wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : ''), w)));
    for (let i = 0; i < 42; i++) {
      const ds = shiftDate(from, i);
      const d = toDate(ds);
      const c = el('button', 'cell' + (d.getMonth() !== m - 1 ? ' other' : '') + (ds === today() ? ' today' : '') + (ds === ui.sel ? ' sel' : '') + (d.getDay() === 0 || hol.has(ds) ? ' sun' : d.getDay() === 6 ? ' sat' : ''));
      c.appendChild(el('span', 'num', String(d.getDate())));
      const dots = el('span', 'dots');
      (map[ds] || []).slice(0, 4).forEach((x) => { const s = el('i'); s.style.background = todoColor(x.t); if (x.done) s.className = 'd'; dots.appendChild(s); });
      c.appendChild(dots);
      c.addEventListener('click', () => { ui.sel = ds; render(); });
      grid.appendChild(c);
    }
    main.appendChild(grid);
    // 고른 날
    main.appendChild(el('h3', 'day-title', `${Number(ui.sel.slice(5, 7))}/${Number(ui.sel.slice(8))} (${weekdayOf(ui.sel)})`));
    const form = el('form', 'add');
    const input = el('input');
    input.placeholder = '이날 할 일 추가';
    const fsel = el('select');
    fsel.appendChild(new Option('폴더 없음', ''));
    data.folders.todo.filter(inCat).forEach((f) => fsel.appendChild(new Option(f.name, f.id)));
    form.append(input, fsel, el('button', 'primary', '추가'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      data.todos.push({ id: newId(), text, start: '', due: ui.sel, anchor: Number(ui.sel.slice(8)), repeat: '', category: CAT(), folder: fsel.value, done: false, createdAt: today(), doneAt: '', history: [] });
      changed();
      render();
    });
    main.appendChild(form);
    const list = (dayMap(ui.sel, ui.sel)[ui.sel] || []);
    if (!list.length) { main.appendChild(el('p', 'empty', '이날 할 일이 없습니다.')); return; }
    const ul = el('ul', 'list');
    for (const x of list) {
      const li = el('li', 'row' + (x.done ? ' done' : ''));
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = x.done;
      cb.disabled = x.done && !x.t.done; // 지난 반복 회차
      cb.addEventListener('change', () => toggleTodo(x.t, cb.checked));
      const dot = el('span', 'dot');
      dot.style.background = todoColor(x.t);
      li.append(cb, dot, el('span', 'tx', x.t.text));
      ul.appendChild(li);
    }
    main.appendChild(ul);
  }

  // 메모
  const memoTitle = (m) => (m.text || '').split('\n')[0].trim() || '(빈 메모)';
  function renderMemo(main) {
    const m = ui.memo && data.memos.find((x) => x.id === ui.memo);
    if (m) {
      const bar = el('div', 'bar');
      const back = el('button', 'small', '← 목록');
      back.addEventListener('click', () => { ui.memo = null; render(); });
      const del = el('button', 'small danger', '삭제');
      del.addEventListener('click', () => { if (!confirm(`"${memoTitle(m)}" 메모를 삭제할까요?`)) return; data.memos = data.memos.filter((x) => x !== m); ui.memo = null; changed(); render(); });
      bar.append(back, el('span', 'grow'), del);
      const box = richBox(m.html || plainToHtml(m.text), '첫 줄이 제목이 됩니다.', (text, html) => { m.text = text; if (html) m.html = html; else delete m.html; m.updatedAt = Date.now(); changed(); });
      if (m.bg) box.style.background = m.bg;
      main.append(bar, box);
      return;
    }
    const add = el('button', 'primary wide', '+ 새 메모');
    add.addEventListener('click', () => {
      const n = { id: newId(), text: '', updatedAt: Date.now(), category: CAT(), folder: ui.memoFolder || '' };
      data.memos.push(n);
      ui.memo = n.id;
      changed();
      render();
      setTimeout(() => { const r = $('main').querySelector('.rich'); if (r) r.focus(); }, 0);
    });
    main.append(add, folderChips('memo', ui.memoFolder || '', (id) => { ui.memoFolder = id; render(); }));
    const items = data.memos.filter((x) => inCat(x) && (!ui.memoFolder || x.folder === ui.memoFolder)).sort((a, b) => b.updatedAt - a.updatedAt);
    if (!items.length) { main.appendChild(el('p', 'empty', '메모가 없습니다.')); return; }
    const ul = el('ul', 'list');
    for (const x of items) {
      const li = el('li', 'row click');
      const d = new Date(x.updatedAt || 0);
      li.append(el('span', 'tx', memoTitle(x)), el('span', 'when', `${d.getMonth() + 1}/${d.getDate()}`));
      li.addEventListener('click', () => { ui.memo = x.id; render(); });
      ul.appendChild(li);
    }
    main.appendChild(ul);
  }

  // 일기
  function setDiary(date, patch) {
    const e = Object.assign({ text: '', mood: '' }, data.diary[date], patch);
    if (!e.html) delete e.html;
    const empty = !e.text.trim() && !e.mood && !e.bg && !(e.stickers && e.stickers.length);
    if (empty) delete data.diary[date]; else data.diary[date] = e;
    changed();
  }
  function renderDiary(main) {
    const d = ui.diary;
    const head = el('div', 'cal-head');
    const prev = el('button', 'icon-btn', '◀');
    prev.addEventListener('click', () => { ui.diary = shiftDate(d, -1); render(); });
    const next = el('button', 'icon-btn', '▶');
    next.addEventListener('click', () => { ui.diary = shiftDate(d, 1); render(); });
    head.append(prev, el('strong', null, `${Number(d.slice(5, 7))}/${Number(d.slice(8))} (${weekdayOf(d)})`), next);
    const e = data.diary[d] || { text: '', mood: '' };
    const moods = el('div', 'moods');
    for (const mo of MOODS) {
      const b = el('button', 'mood' + (e.mood === mo ? ' on' : ''), mo);
      b.addEventListener('click', () => { setDiary(d, { mood: e.mood === mo ? '' : mo }); render(); });
      moods.appendChild(b);
    }
    const box = richBox(e.html || plainToHtml(e.text), '오늘 하루를 적어 보세요.', (text, html) => setDiary(d, { text, html }));
    if (e.bg) box.style.background = e.bg;
    main.append(head, moods, box);
    if (e.stickers && e.stickers.length) main.appendChild(el('p', 'muted small', '스티커는 PC 앱에서 볼 수 있습니다.'));
  }

  // 습관
  function streak(h) { let n = 0; let d = h.log[today()] ? today() : shiftDate(today(), -1); while (h.log[d]) { n++; d = shiftDate(d, -1); } return n; }
  function renderHabit(main) {
    const form = el('form', 'add');
    const input = el('input');
    input.placeholder = '+ 새 습관';
    form.append(input, el('button', 'primary', '추가'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      data.habits.push({ id: newId(), name, log: {}, created: today(), folder: ui.habitFolder || '' });
      changed();
      render();
    });
    main.append(form, folderChips('habit', ui.habitFolder || '', (id) => { ui.habitFolder = id; render(); }));
    const list = data.habits.filter((h) => !ui.habitFolder || h.folder === ui.habitFolder);
    if (!list.length) { main.appendChild(el('p', 'empty', '습관이 없습니다.')); return; }
    const t = today();
    const days = [...Array(7)].map((_, i) => shiftDate(t, i - 6));
    const tbl = el('div', 'habits');
    const hr = el('div', 'h-row head');
    hr.appendChild(el('span', 'h-name', ''));
    days.forEach((ds) => hr.appendChild(el('span', 'h-day' + (ds === t ? ' today' : ''), weekdayOf(ds))));
    hr.appendChild(el('span', 'h-st', '🔥'));
    tbl.appendChild(hr);
    for (const h of list) {
      if (!h.log || typeof h.log !== 'object') h.log = {};
      const r = el('div', 'h-row');
      r.appendChild(el('span', 'h-name', h.name));
      for (const ds of days) {
        const c = el('button', 'h-cell' + (h.log[ds] ? ' on' : ''), h.log[ds] ? '✓' : '');
        c.addEventListener('click', () => { if (h.log[ds]) delete h.log[ds]; else h.log[ds] = true; changed(); render(); });
        r.appendChild(c);
      }
      r.appendChild(el('span', 'h-st', String(streak(h))));
      tbl.appendChild(r);
    }
    main.appendChild(tbl);
  }

  // ───────── 시작 ─────────
  function start() {
    if (data) data = ensure(data);
    const tabs = $('tabs');
    for (const [k, icon, label] of TABS) {
      const b = el('button', null);
      b.dataset.tab = k;
      b.append(el('span', 'ti', icon), el('span', 'tl', label));
      b.addEventListener('click', () => { ui.tab = k; localStorage.setItem('tmw-tab', k); ui.memo = null; render(); });
      tabs.appendChild(b);
    }
    $('sync').addEventListener('click', async () => { if (!signedIn()) { if (await signIn(true)) runSync(); } else runSync(); });
    render();
    // 예전에 로그인했으면 조용히 다시 연결 시도
    const tryAuth = () => {
      if (!window.google || !google.accounts) { setTimeout(tryAuth, 300); return; }
      if (localStorage.getItem(LS.signed)) signIn(true).then((ok) => { if (ok) runSync(); else setSync('out'); });
    };
    tryAuth();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  start();
})();
