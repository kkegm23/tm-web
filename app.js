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
  if (window.tmI18n && tmI18n.userTextFrom) window.tmUserText = tmI18n.userTextFrom(() => data);
  function ensure(d) {
    d = d || {};
    for (const k of ['todos', 'memos', 'habits', 'ledger', 'goals', 'bucket', 'timeline']) if (!Array.isArray(d[k])) d[k] = [];
    for (const k of ['diary', 'journals', 'dayEval', 'focusAdd', 'ledgerCats']) if (!d[k] || typeof d[k] !== 'object') d[k] = {};
    d.goals.forEach((g) => { if (!Array.isArray(g.steps)) g.steps = []; });
    d.folders = d.folders || {};
    for (const k of ['todo', 'memo', 'habit', 'goal', 'bucket']) if (!Array.isArray(d.folders[k])) d.folders[k] = [];
    d.settings = d.settings || {};
    d.todos.forEach((t) => { if (!Array.isArray(t.history)) t.history = []; });
    return d;
  }
  const CAT = () => (data && data.mode === 'work' ? 'work' : 'personal');
  const inCat = (x) => !x.category || x.category === CAT();

  // ───────── 구글 로그인 (Google Identity Services) ─────────
  // 로그인 열쇠(1시간짜리)를 이 기기에 보관해서, 새로고침해도 다시 로그인하지 않게
  let token = load('tmw-token');
  if (token && !(token.value && Date.now() < token.until)) token = null;
  const keepToken = () => { if (token) store('tmw-token', token); else localStorage.removeItem('tmw-token'); };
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
          keepToken();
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
    keepToken();
    localStorage.removeItem(LS.signed);
    render();
  }
  async function api(method, url, body, headers) {
    if (!signedIn()) throw new Error('signed-out');
    const r = await fetch(url, { method, body, headers: Object.assign({ Authorization: 'Bearer ' + token.value }, headers || {}) });
    if (r.status === 401) { token = null; keepToken(); throw new Error('signed-out'); }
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
      if (remote) merged = data ? tmSync.syncMerge(base ? tmSync.forSync(base) : undefined, local, tmSync.forSync(remote)) : remote;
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
      if (e.message === 'no-drive-permission') { token = null; keepToken(); localStorage.removeItem(LS.signed); }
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
  // 화면 목록 — 아래 탭 4개는 사용자가 고르고, 나머지는 더보기에
  const ALL = [['todo', '✅', '할 일'], ['calendar', '📅', '캘린더'], ['memo', '📝', '메모'], ['diary', '📔', '일기'], ['habit', '🌱', '습관'], ['journal', '📒', '업무일지'], ['ledger', '💰', '가계부'], ['goal', '🎯', '목표'], ['time', '⏱', '시간 기록']];
  const DEFAULT_TABS = ['todo', 'calendar', 'memo', 'diary'];
  // 이 기기에서만 쓰는 화면 설정 (언어·밝기·색·아래 탭)
  const view = Object.assign({ theme: 'auto', color: '', tabs: DEFAULT_TABS }, load('tmw-view') || {});
  view.tabs = (Array.isArray(view.tabs) ? view.tabs : DEFAULT_TABS).filter((k) => ALL.some(([x]) => x === k)).slice(0, 4);
  if (!view.tabs.length) view.tabs = DEFAULT_TABS.slice();
  const saveView = () => store('tmw-view', view);
  let MORE_KEYS = [];
  const barTabs = () => view.tabs.map((k) => ALL.find(([x]) => x === k));
  const moreTabs = () => ALL.filter(([k]) => !view.tabs.includes(k));
  function go(k) { ui.tab = k; localStorage.setItem('tmw-tab', k); ui.memo = null; render(); $('main').scrollTop = 0; }

  function render() {
    applyView();
    const main = $('main');
    const a = document.activeElement;
    if (a && a.closest && a.closest('#main') && (a.isContentEditable || a.tagName === 'TEXTAREA') && main.dataset.tab === ui.tab) return; // 쓰는 중엔 그대로
    main.dataset.tab = ui.tab;
    main.replaceChildren();
    $('acct').replaceChildren(acctButton());
    const onTab = MORE_KEYS.includes(ui.tab) ? 'more' : ui.tab;
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === onTab));
    if (!data) { main.appendChild(welcome()); return; }
    if (MORE_KEYS.includes(ui.tab)) {
      const back = el('button', 'small back', '‹ 더보기');
      back.addEventListener('click', () => go('more'));
      main.appendChild(back);
    }
    ({ todo: renderTodo, calendar: renderCal, memo: renderMemo, diary: renderDiary, habit: renderHabit, more: renderMore, journal: renderJournal, ledger: renderLedger, goal: renderGoal, time: renderTime }[ui.tab] || renderTodo)(main);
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
    const now = el('button', null, '지금 동기화');
    now.addEventListener('click', () => { bg.remove(); runSync(); });
    const out = el('button', 'danger', '로그아웃');
    out.addEventListener('click', () => { if (confirm('로그아웃할까요? 이 핸드폰에 저장된 기록은 지워지지 않습니다.')) { bg.remove(); signOut(); } });
    const close = el('button', null, '닫기');
    close.addEventListener('click', () => bg.remove());
    s.append(now, out, close);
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
    const pv = el('a', 'small-link', '개인정보처리방침');
    pv.href = 'privacy.html';
    box.appendChild(pv);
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
      r.appendChild(el('span', 'h-name no-tr', h.name));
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

  // ───────── 더보기 ─────────
  function renderMore(main) {
    const g = el('div', 'more-grid');
    for (const [k, icon, label] of moreTabs()) {
      const b = el('button', 'more-tile');
      b.append(el('span', 'ti', icon), el('span', null, label));
      b.addEventListener('click', () => go(k));
      g.appendChild(b);
    }
    main.appendChild(g);
  }
  function dayHead(main, d, onMove) {
    const head = el('div', 'cal-head');
    const prev = el('button', 'icon-btn', '◀');
    prev.addEventListener('click', () => onMove(shiftDate(d, -1)));
    const next = el('button', 'icon-btn', '▶');
    next.addEventListener('click', () => onMove(shiftDate(d, 1)));
    const mid = el('strong', null, `${Number(d.slice(5, 7))}/${Number(d.slice(8))} (${weekdayOf(d)})`);
    head.append(prev, mid, next);
    if (d !== today()) { const t = el('button', 'small', '오늘'); t.addEventListener('click', () => onMove(today())); head.appendChild(t); }
    main.appendChild(head);
  }
  function toast(msg) {
    const n = el('div', 'toast', msg);
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 2200);
  }

  // ───────── 업무일지 ─────────
  const HEADER = '<오늘 업무>';
  const journalTpl = () => data.settings.journalTpl || '';
  function isBlankJournal(text) {
    const s = text.trim();
    const tpl = journalTpl().trim();
    return s === '' || (tpl && s === tpl) || s === HEADER || /^<오늘 업무>\s*\n\s*1\.$/.test(s);
  }
  function renderJournal(main) {
    const d = ui.journal || (ui.journal = today());
    dayHead(main, d, (x) => { ui.journal = x; render(); });
    const ta = el('textarea', 'journal-ta');
    ta.value = data.journals[d] || '';
    ta.placeholder = '오늘 업무를 적으세요.';
    const save = () => { if (isBlankJournal(ta.value)) delete data.journals[d]; else data.journals[d] = ta.value; changed(); };
    ta.addEventListener('focus', () => {
      if (ta.value.trim()) return;
      const tpl = journalTpl();
      ta.value = tpl || (HEADER + '\n1. ');
      ta.selectionStart = ta.selectionEnd = ta.value.length;
    });
    ta.addEventListener('blur', () => { if (isBlankJournal(ta.value)) ta.value = ''; save(); });
    ta.addEventListener('input', save);
    // 번호 줄에서 줄바꿈하면 다음 번호를 자동으로
    ta.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      const pos = ta.selectionStart;
      const lineStart = ta.value.lastIndexOf('\n', pos - 1) + 1;
      const line = ta.value.slice(lineStart, pos);
      const m = line.match(/^(\s*)(\d+)\.\s?(.*)$/);
      if (!m) return;
      e.preventDefault();
      if (!m[3].trim()) { ta.setRangeText('', lineStart, pos, 'end'); save(); return; }
      ta.setRangeText(`\n${m[1]}${Number(m[2]) + 1}. `, pos, ta.selectionEnd, 'end');
      save();
    });
    const done = [];
    for (const t of data.todos) {
      if (t.done && t.doneAt === d) done.push(t.text);
      for (const h of t.history || []) if (h.doneAt === d) done.push(t.text);
    }
    const bar = el('div', 'btn-row');
    const copy = el('button', 'primary', '카톡용 복사');
    copy.addEventListener('click', async () => {
      const lines = ta.value.replace(/\s+$/, '').split('\n');
      while (lines.length && /^\d+\.\s*$/.test(lines[lines.length - 1])) lines.pop();
      const text = lines.join('\n');
      if (isBlankJournal(text)) { toast('복사할 내용이 없습니다.'); return; }
      try { await navigator.clipboard.writeText(text); toast('복사됨'); } catch (err) { ta.select(); document.execCommand('copy'); toast('복사됨'); }
    });
    bar.appendChild(copy);
    if (done.length) {
      const ins = el('button', null, '일지에 넣기');
      ins.addEventListener('click', () => {
        let v = ta.value.trim() ? ta.value.replace(/\n\d+\.\s*$/, '') : HEADER;
        let n = (v.match(/^\s*\d+\./gm) || []).length;
        for (const tx of done) v += `\n${++n}. ${tx}`;
        ta.value = v;
        save();
      });
      bar.appendChild(ins);
    }
    main.append(ta, bar);
    const dates = Object.keys(data.journals).filter((x) => x !== d).sort().reverse().slice(0, 30);
    if (dates.length) {
      main.appendChild(el('h3', 'sec', '작성한 날짜'));
      const ul = el('ul', 'list');
      for (const ds of dates) {
        const li = el('li', 'row click');
        const first = data.journals[ds].split('\n').map((l) => l.trim()).find((l) => l && l !== HEADER) || '';
        li.append(el('span', 'when', shortDate(ds)), el('span', 'tx', first));
        li.addEventListener('click', () => { ui.journal = ds; render(); main.scrollTop = 0; });
        ul.appendChild(li);
      }
      main.appendChild(ul);
    }
  }

  // ───────── 가계부 ─────────
  const LEDGER_CATS = { out: ['식비', '카페·간식', '교통', '쇼핑', '생활', '주거·통신', '의료', '문화·여가', '경조사', '기타'], in: ['월급', '용돈', '부수입', '환급', '기타'] };
  const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
  const toAmount = (v) => Number(String(v).replace(/[^\d]/g, '')) || 0;
  function ledgerCats(type) {
    const extra = (data.ledgerCats && data.ledgerCats[type]) || [];
    return [...LEDGER_CATS[type], ...extra.filter((c) => !LEDGER_CATS[type].includes(c))];
  }
  function moneyInput(v) {
    const i = el('input');
    i.inputMode = 'numeric';
    i.placeholder = '금액';
    if (v) i.value = Number(v).toLocaleString('ko-KR');
    i.addEventListener('input', () => { const n = toAmount(i.value); i.value = n ? n.toLocaleString('ko-KR') : ''; });
    return i;
  }
  function ledgerSheet(item) {
    const bg = el('div', 'sheet-bg');
    const s = el('div', 'sheet');
    let type = item ? item.type : (ui.lgType || 'out');
    const seg = el('div', 'seg');
    const cat = el('select');
    const fillCats = () => { cat.replaceChildren(); ledgerCats(type).forEach((c) => cat.appendChild(new Option(c, c))); if (item && item.type === type) cat.value = item.cat; };
    for (const [k, label] of [['out', '지출'], ['in', '수입']]) {
      const b = el('button', type === k ? 'on' : '', label);
      b.addEventListener('click', () => { type = k; seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); fillCats(); });
      seg.appendChild(b);
    }
    fillCats();
    const amount = moneyInput(item && item.amount);
    const date = el('input');
    date.type = 'date';
    date.value = item ? item.date : (ui.month === today().slice(0, 7) ? today() : ui.month + '-01');
    const memo = el('input');
    memo.placeholder = '내용 (예: 점심 김밥)';
    memo.value = item ? item.memo : '';
    const ok = el('button', 'primary', item ? '고치기' : '추가');
    ok.addEventListener('click', () => {
      const n = toAmount(amount.value);
      if (!n) { amount.focus(); return; }
      const v = { type, date: date.value || today(), cat: cat.value || '기타', amount: n, memo: memo.value.trim() };
      if (item) Object.assign(item, v); else data.ledger.push({ id: newId(), ...v });
      ui.lgType = type;
      changed();
      bg.remove();
      render();
    });
    const btns = el('div', 'btn-row');
    if (item) {
      const del = el('button', 'danger', '삭제');
      del.addEventListener('click', () => { if (!confirm(`${item.cat} ${won(item.amount)} 내역을 지울까요?`)) return; data.ledger = data.ledger.filter((x) => x !== item); changed(); bg.remove(); render(); });
      btns.appendChild(del);
    }
    const close = el('button', null, '닫기');
    close.addEventListener('click', () => bg.remove());
    btns.append(close, ok);
    s.append(seg, amount, cat, memo, date, btns);
    bg.appendChild(s);
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    if (!item) amount.focus();
  }
  function renderLedger(main) {
    const m = ui.month;
    const head = el('div', 'cal-head');
    const moveM = (n) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1); ui.month = fmt(d).slice(0, 7); render(); };
    const prev = el('button', 'icon-btn', '◀');
    prev.addEventListener('click', () => moveM(-1));
    const next = el('button', 'icon-btn', '▶');
    next.addEventListener('click', () => moveM(1));
    head.append(prev, el('strong', null, `${m.slice(0, 4)}. ${Number(m.slice(5, 7))}`), next);
    main.appendChild(head);
    const list = data.ledger.filter((x) => x.date && x.date.startsWith(m));
    const sum = (t) => list.filter((x) => x.type === t).reduce((n, x) => n + x.amount, 0);
    const out = sum('out');
    const inc = sum('in');
    const cards = el('div', 'lg-sum');
    const card = (label, v, cls) => { const c = el('div', 'lg-card ' + (cls || '')); c.append(el('span', 'muted small', label), el('strong', null, v)); return c; };
    cards.append(card('지출', won(out), 'out'), card('수입', won(inc), 'in'));
    const bud = Number(data.settings.budget) || 0;
    if (bud) cards.appendChild(card('남은 예산', won(bud - out), bud - out < 0 ? 'over' : ''));
    main.appendChild(cards);
    const add = el('button', 'primary wide', '+ 추가');
    add.addEventListener('click', () => ledgerSheet(null));
    main.appendChild(add);
    if (!list.length) { main.appendChild(el('p', 'empty', '이 달 내역이 없습니다. 위에서 금액을 넣고 Enter.')); return; }
    const byDate = {};
    for (const x of list) (byDate[x.date] = byDate[x.date] || []).push(x);
    for (const ds of Object.keys(byDate).sort().reverse()) {
      const items = byDate[ds];
      const dayOut = items.filter((x) => x.type === 'out').reduce((n, x) => n + x.amount, 0);
      const h = el('div', 'lg-day');
      h.append(el('span', null, shortDate(ds)), el('span', 'muted', dayOut ? '-' + won(dayOut) : ''));
      main.appendChild(h);
      const ul = el('ul', 'list');
      for (const x of items) {
        const li = el('li', 'row click');
        li.append(el('span', 'lg-cat', x.cat), el('span', 'tx', x.memo || ''), el('span', 'lg-amt ' + x.type, (x.type === 'out' ? '-' : '+') + won(x.amount)));
        li.addEventListener('click', () => ledgerSheet(x));
        ul.appendChild(li);
      }
      main.appendChild(ul);
    }
  }

  // ───────── 목표 · 버킷리스트 ─────────
  function progressBar(p) { const b = el('div', 'prog'); const f = el('div', 'prog-fill'); f.style.width = p + '%'; b.appendChild(f); return b; }
  function renderGoal(main) {
    const tab = ui.goalTab || 'goal';
    const seg = el('div', 'seg');
    for (const [k, label] of [['goal', '목표'], ['bucket', '버킷리스트']]) {
      const b = el('button', tab === k ? 'on' : '', label);
      b.addEventListener('click', () => { ui.goalTab = k; render(); });
      seg.appendChild(b);
    }
    main.appendChild(seg);
    const form = el('form', 'add');
    const input = el('input');
    input.placeholder = tab === 'goal' ? '새 목표 (예: 토익 850점, 상반기 매출 목표)' : '하고 싶은 것 (예: 제주도 한 달 살기)';
    form.append(input, el('button', 'primary', '추가'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      if (tab === 'goal') data.goals.push({ id: newId(), title: v, due: '', steps: [], done: false, doneAt: '', category: CAT(), folder: ui.goalFolder || '' });
      else data.bucket.push({ id: newId(), text: v, done: false, doneAt: '', folder: ui.goalFolder || '' });
      changed();
      render();
    });
    main.append(form, folderChips(tab, ui.goalFolder || '', (id) => { ui.goalFolder = id; render(); }));
    const inF = (x) => !ui.goalFolder || x.folder === ui.goalFolder;
    if (tab === 'bucket') {
      const items = data.bucket.filter(inF);
      if (!items.length) { main.appendChild(el('p', 'empty', '평생 해 보고 싶은 것들을 적어 보세요.')); return; }
      const ul = el('ul', 'list');
      for (const b of [...items].sort((a, c) => a.done - c.done)) {
        const li = el('li', 'row' + (b.done ? ' done' : ''));
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = !!b.done;
        cb.addEventListener('change', () => { b.done = cb.checked; b.doneAt = cb.checked ? today() : ''; changed(); render(); });
        const del = el('button', 'small', '✕');
        del.addEventListener('click', () => { if (!confirm(`"${b.text}"을(를) 지울까요?`)) return; data.bucket = data.bucket.filter((x) => x !== b); changed(); render(); });
        li.append(cb, el('span', 'tx', b.text), el('span', 'when', b.doneAt ? shortDate(b.doneAt) : ''), del);
        ul.appendChild(li);
      }
      main.appendChild(ul);
      return;
    }
    const goals = data.goals.filter((g) => inCat(g) && inF(g)).sort((a, c) => a.done - c.done);
    if (!goals.length) { main.appendChild(el('p', 'empty', '이 폴더에는 목표가 없습니다.')); return; }
    for (const g of goals) {
      const card = el('div', 'goal-card' + (g.done ? ' done' : ''));
      const top = el('div', 'goal-top');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !!g.done;
      cb.addEventListener('change', () => { g.done = cb.checked; g.doneAt = cb.checked ? today() : ''; changed(); render(); });
      const title = el('strong', 'tx', g.title);
      top.append(cb, title);
      if (g.due) top.appendChild(el('span', 'when', shortDate(g.due)));
      const open = el('button', 'small', ui.goalOpen === g.id ? '▾' : '▸');
      open.addEventListener('click', () => { ui.goalOpen = ui.goalOpen === g.id ? null : g.id; render(); });
      top.appendChild(open);
      card.appendChild(top);
      const n = g.steps.length;
      const k = g.steps.filter((s) => s.done).length;
      if (n) {
        const pr = el('div', 'goal-prog');
        pr.append(progressBar(Math.round(k / n * 100)), el('span', 'muted small', `달성 ${k} / ${n}`));
        card.appendChild(pr);
      }
      if (ui.goalOpen === g.id) {
        const ul = el('ul', 'steps');
        for (const st of g.steps) {
          const li = el('li', 'row' + (st.done ? ' done' : ''));
          const c = el('input');
          c.type = 'checkbox';
          c.checked = !!st.done;
          c.addEventListener('change', () => { st.done = c.checked; changed(); render(); });
          const del = el('button', 'small', '✕');
          del.addEventListener('click', () => { g.steps = g.steps.filter((x) => x !== st); changed(); render(); });
          li.append(c, el('span', 'tx', st.text), del);
          ul.appendChild(li);
        }
        card.appendChild(ul);
        const sf = el('form', 'add');
        const si = el('input');
        si.placeholder = '+ 단계 추가 (Enter)';
        sf.appendChild(si);
        sf.addEventListener('submit', (e) => { e.preventDefault(); if (!si.value.trim()) return; g.steps.push({ id: newId(), text: si.value.trim(), done: false }); changed(); render(); });
        const del = el('button', 'small danger', '목표 삭제');
        del.addEventListener('click', () => { if (!confirm(`"${g.title}" 목표를 삭제할까요?`)) return; data.goals = data.goals.filter((x) => x !== g); changed(); render(); });
        card.append(sf, del);
      }
      main.appendChild(card);
    }
  }

  // ───────── 시간 기록 ─────────
  const DAY_MS = 86400000;
  const SEG_DEFAULT = '#e5484d';
  const hm = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const segEnd = (x) => x.end || Date.now();
  function fmtDuration(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h && m) return `${h}시간 ${m}분`;
    if (h) return `${h}시간`;
    if (m) return `${m}분`;
    return '0분';
  }
  function itemsOnDay(ds) {
    const a = toDate(ds).getTime();
    const b = a + DAY_MS;
    return data.timeline.filter((x) => x && x.start < b && segEnd(x) > a)
      .map((x) => ({ x, from: Math.max(x.start, a), to: Math.min(segEnd(x), b) }))
      .sort((p, q) => p.from - q.from);
  }
  function focusMsOn(ds) {
    return itemsOnDay(ds).filter((i) => i.x.kind === 'focus' && !i.x.uncounted).reduce((n, i) => n + (i.to - i.from), 0) + (Number(data.focusAdd[ds]) || 0);
  }
  function segSheet(ds, x) {
    const bg = el('div', 'sheet-bg');
    const s = el('div', 'sheet');
    const a = toDate(ds).getTime();
    const running = x && !x.end;
    const t1 = el('input');
    t1.type = 'time';
    const t2 = el('input');
    t2.type = 'time';
    let def = a + 9 * 3600000;
    if (ds === today()) def = Math.max(a, Math.floor((Date.now() - 3600000) / 60000) * 60000);
    t1.value = hm(x ? x.start : def);
    t2.value = x ? (x.end ? hm(x.end) : '') : hm(Math.min(def + 3600000, a + DAY_MS - 60000));
    t2.disabled = running;
    const memo = el('input');
    memo.placeholder = '무엇을 했는지 (예: 영어 단어, 보고서 작성)';
    memo.value = x ? x.memo || '' : '';
    const row = el('div', 'time-row');
    row.append(t1, el('span', null, '~'), t2);
    const ok = el('button', 'primary', x ? '고치기' : '추가');
    ok.addEventListener('click', () => {
      const toTs = (v) => { const [h, m] = v.split(':').map(Number); return a + (h * 60 + m) * 60000; };
      if (!t1.value || (!running && !t2.value)) return;
      const start = toTs(t1.value);
      let end = running ? null : toTs(t2.value);
      if (end !== null && end <= start) end += DAY_MS;
      if (x) { x.start = start; if (!running) x.end = end; x.memo = memo.value.trim(); x.manual = true; }
      else data.timeline.push({ id: newId(), kind: 'focus', start, end, color: SEG_DEFAULT, memo: memo.value.trim(), manual: true });
      changed();
      bg.remove();
      render();
    });
    const btns = el('div', 'btn-row');
    if (x && !running) {
      const del = el('button', 'danger', '삭제');
      del.addEventListener('click', () => { if (!confirm('이 구간을 시간 기록에서 지울까요?')) return; data.timeline = data.timeline.filter((y) => y !== x); changed(); bg.remove(); render(); });
      btns.appendChild(del);
    }
    const close = el('button', null, '닫기');
    close.addEventListener('click', () => bg.remove());
    btns.append(close, ok);
    s.append(row, memo);
    if (running) s.appendChild(el('p', 'muted small', '스톱워치가 돌아가는 중이라 끝 시간은 아직 고칠 수 없습니다'));
    s.appendChild(btns);
    bg.appendChild(s);
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
  }
  function renderTime(main) {
    const d = ui.time || (ui.time = today());
    dayHead(main, d, (x) => { ui.time = x; render(); });
    const items = itemsOnDay(d);
    const total = el('div', 'lg-sum');
    const c = el('div', 'lg-card');
    c.append(el('span', 'muted small', '집중'), el('strong', null, fmtDuration(Math.round(focusMsOn(d) / 1000))));
    total.appendChild(c);
    main.appendChild(total);
    const add = el('button', 'primary wide', '+ 직접 추가');
    add.addEventListener('click', () => segSheet(d, null));
    main.appendChild(add);
    if (!items.length) main.appendChild(el('p', 'empty', '이날 기록이 없습니다. 스톱워치를 쓰거나, 위의 [+ 직접 추가]로 시간을 넣을 수 있어요.'));
    else {
      const ul = el('ul', 'list');
      for (const i of items) {
        const li = el('li', 'row click');
        const dot = el('span', 'dot');
        dot.style.background = i.x.color || SEG_DEFAULT;
        li.append(dot, el('span', 'when', `${hm(i.from)} ~ ${i.x.end ? hm(i.to) : '…'}`), el('span', 'tx', i.x.memo || ''), el('span', 'when', fmtDuration(Math.round((i.to - i.from) / 1000))));
        li.addEventListener('click', () => segSheet(d, i.x));
        ul.appendChild(li);
      }
      main.appendChild(ul);
    }
    // 하루 정리
    const key = `${CAT()}:${d}`;
    const ev = data.dayEval[key] || {};
    const save = (k, v) => {
      const cur = { ...(data.dayEval[key] || {}), [k]: v };
      const empty = !cur.score && !['line', 'good', 'bad', 'next'].some((x) => (cur[x] || '').trim());
      if (empty) delete data.dayEval[key]; else data.dayEval[key] = cur;
      changed();
    };
    const card = el('div', 'eval-card');
    card.appendChild(el('h3', 'sec', '📝 하루 정리'));
    const line = el('input', 'wide-in');
    line.placeholder = '한 줄 정리';
    line.value = ev.line || '';
    line.addEventListener('input', () => save('line', line.value));
    card.append(line, el('div', 'muted small', '오늘 점수 (선택)'));
    const scores = el('div', 'scores');
    for (let n = 1; n <= 10; n++) {
      const b = el('button', 'score' + (ev.score === n ? ' on' : ''), String(n));
      b.addEventListener('click', () => { save('score', ev.score === n ? 0 : n); render(); });
      scores.appendChild(b);
    }
    card.appendChild(scores);
    for (const [k, label, ph] of [['good', '👍 잘한 점', '잘 된 것, 계속할 것'], ['bad', '🤔 아쉬운 점', '방해된 것, 고칠 것'], ['next', '➡️ 내일은', '내일 할 것 (예: 수학 2단원)']]) {
      const ta = el('textarea', 'eval-ta');
      ta.placeholder = ph;
      ta.value = ev[k] || '';
      ta.addEventListener('input', () => save(k, ta.value));
      card.append(el('div', 'muted small', label), ta);
    }
    main.appendChild(card);
  }

  // ───────── 설정 (이 기기) ─────────
  const PRESETS = ['#3b6fd6', '#2e9e6b', '#7c5cd6', '#e0663f', '#d4922a', '#1f9bb0', '#d64b8a', '#4a5568'];
  const hexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (h, t) => '#' + hexRgb(h).map((v) => Math.round(v * (1 - t)).toString(16).padStart(2, '0')).join('');
  function isDark() { return view.theme === 'dark' || (view.theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); }
  // 테마 (PC와 같은 81개): 'pc' = PC에서 고른 테마 따라가기, '' = 없음
  const THEMES = (window.TM_THEMES && window.TM_THEMES.list) || [];
  const THEME_CATS = (window.TM_THEMES && window.TM_THEMES.cats) || [];
  const pcTheme = () => (data && data.settings && data.settings.theme) || {};
  function curTheme() {
    const k = view.deco === undefined || view.deco === 'pc' ? pcTheme().deco : view.deco;
    return THEMES.find((t) => t.k === k) || null;
  }
  const stickerUrl = (t, i) => `deco/${t.k}/${i}.webp`;
  function stickerLayout(t) {
    const out = [];
    const fit = (i, h, cap) => { const [sw, sh] = (t.sz || [])[i] || [1, 1]; let w = h * sw / sh; if (w > cap) { h = h * cap / w; w = cap; } return { w: Math.round(w), h: Math.round(h) }; };
    const row = (items, side, start) => {
      let x = start;
      for (const [i, h, cap] of items) {
        if (i >= (t.n || 0)) continue;
        const f = fit(i, h, cap);
        out.push({ i, w: f.w, h: f.h, pos: `${side} ${x}px bottom 76px` });
        x += f.w + 10;
      }
    };
    row([[0, 92, 120], [6, 38, 54]], 'right', 10);
    row([[1, 62, 86], [2, 40, 56]], 'left', 10);
    return out;
  }
  function applyView() {
    const root = document.documentElement;
    if (view.theme === 'auto') delete root.dataset.theme; else root.dataset.theme = view.theme;
    const t = curTheme();
    const c = view.color || (t ? t.a1 : pcTheme().personal) || '#2e9e6b';
    const [r, g, b] = hexRgb(c);
    const head = t && !view.color ? (isDark() ? mix(t.head, 0.35) : t.head) : mix(c, 0.33);
    root.style.setProperty('--accent', c);
    root.style.setProperty('--accent-d', head);
    root.style.setProperty('--accent-bg', `rgba(${r}, ${g}, ${b}, ${isDark() ? 0.22 : 0.12})`);
    const follow = view.deco === undefined || view.deco === 'pc';
    const colorOnly = !t && (view.color ? true : follow && pcTheme().colorTheme);
    const toward = (h, to, k) => { const A = hexRgb(h); const B = hexRgb(to); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
    if (t) root.style.setProperty('--bg', isDark() ? t.dbg : t.bg);
    else if (colorOnly) root.style.setProperty('--bg', isDark() ? toward(c, '#17191c', 0.88) : toward(c, '#ffffff', 0.86));
    else root.style.removeProperty('--bg');
    const main = $('main');
    if (main) {
      const L = t ? stickerLayout(t) : [];
      main.style.backgroundImage = L.map((x) => `url("${stickerUrl(t, x.i)}")`).join(', ');
      main.style.backgroundPosition = L.map((x) => x.pos).join(', ');
      main.style.backgroundSize = L.map((x) => `${x.w}px ${x.h}px`).join(', ');
      main.style.backgroundRepeat = 'no-repeat';
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = head;
  }
  function buildTabs() {
    const tabs = $('tabs');
    tabs.replaceChildren();
    for (const [k, icon, label] of [...barTabs(), ['more', '☰', '더보기']]) {
      const b = el('button', null);
      b.dataset.tab = k;
      b.append(el('span', 'ti', icon), el('span', 'tl', label));
      b.addEventListener('click', () => go(k));
      tabs.appendChild(b);
    }
    MORE_KEYS = moreTabs().map(([k]) => k);
  }
  function settingsSheet() {
    const bg = el('div', 'sheet-bg');
    const s = el('div', 'sheet');
    const draw = () => {
      s.replaceChildren();
      const lang = el('select', 'no-tr');
      for (const [c, n] of tmI18n.LANGS) lang.appendChild(new Option(n, c));
      lang.value = tmI18n.lang;
      lang.addEventListener('change', () => { tmI18n.set(lang.value); location.reload(); });
      const lrow = el('label', 'sheet-row');
      lrow.append(el('span', null, '언어'), lang);
      s.appendChild(lrow);
      s.appendChild(el('h3', null, '테마'));
      const ct = curTheme();
      if (!ui.themeCat) ui.themeCat = ct ? ct.cat : (THEME_CATS[0] || [''])[0];
      const cats = el('div', 'chips');
      for (const [ck, cn] of THEME_CATS) {
        const b = el('button', 'chip' + (ui.themeCat === ck ? ' on' : ''), cn);
        b.addEventListener('click', () => { ui.themeCat = ck; draw(); });
        cats.appendChild(b);
      }
      s.appendChild(cats);
      const grid = el('div', 'theme-grid');
      const card = (key, label, t) => {
        const on = (view.deco === undefined ? 'pc' : view.deco) === key;
        const b = el('button', 'theme-card' + (on ? ' on' : ''));
        const pv = el('div', 'tc-prev');
        if (t) {
          pv.style.background = t.bg;
          const hd = el('div', 'tc-head');
          hd.style.background = t.head;
          const im = document.createElement('img');
          im.src = stickerUrl(t, 0);
          im.alt = '';
          im.loading = 'lazy';
          pv.append(hd, im);
        } else pv.appendChild(el('span', 'tc-mark', key === 'pc' ? '🖥' : '✕'));
        b.append(pv, el('span', 'tc-name', label));
        b.addEventListener('click', () => { view.deco = key; view.color = ''; saveView(); applyView(); draw(); });
        grid.appendChild(b);
      };
      card('pc', 'PC와 같게', null);
      card('', '없음', null);
      for (const t of THEMES.filter((x) => x.cat === ui.themeCat)) card(t.k, t.name, t);
      s.appendChild(grid);
      s.appendChild(el('h3', null, '테마 색'));
      const sw = el('div', 'swatches');
      const curC = view.color || (data && data.settings.theme && data.settings.theme.personal) || '#2e9e6b';
      for (const c of PRESETS) {
        const b = el('button', 'swatch' + (!curTheme() && curC.toLowerCase() === c ? ' on' : ''));
        b.style.background = c;
        b.addEventListener('click', () => { view.color = c; view.deco = ''; saveView(); applyView(); draw(); });
        sw.appendChild(b);
      }
      s.appendChild(sw);
      // 밝기 (테마와 별개): 자동 = 핸드폰의 밝게/어둡게 설정을 따름
      const brow = el('label', 'sheet-row');
      const bsel = el('select');
      for (const [k, label] of [['auto', '자동'], ['light', '밝게'], ['dark', '어둡게']]) bsel.appendChild(new Option(label, k));
      bsel.value = view.theme;
      bsel.addEventListener('change', () => { view.theme = bsel.value; saveView(); applyView(); draw(); });
      brow.append(el('span', null, '밝기'), bsel);
      s.appendChild(brow);
      s.appendChild(el('h3', null, '아래 탭'));
      const picks = el('div', 'tab-picks');
      for (const [k, icon, label] of ALL) {
        const i = view.tabs.indexOf(k);
        const b = el('button', 'tab-pick' + (i >= 0 ? ' on' : ''));
        if (i >= 0) b.appendChild(el('span', 'ord', String(i + 1)));
        b.append(icon + ' ', el('span', null, label));
        b.addEventListener('click', () => {
          if (i >= 0) { if (view.tabs.length > 1) view.tabs.splice(i, 1); }
          else if (view.tabs.length < 4) view.tabs.push(k);
          else { toast('4개까지 고를 수 있습니다.'); return; }
          saveView();
          buildTabs();
          render();
          draw();
        });
        picks.appendChild(b);
      }
      s.appendChild(picks);
      const pv = el('a', 'sheet-link', '개인정보처리방침');
      pv.href = 'privacy.html';
      const close = el('button', null, '닫기');
      close.addEventListener('click', () => bg.remove());
      s.append(pv, close);
    };
    draw();
    bg.appendChild(s);
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
  }

  // ───────── 시작 ─────────
  function start() {
    if (data) data = ensure(data);
    applyView();
    buildTabs();
    $('gear').addEventListener('click', settingsSheet);
    $('sync').addEventListener('click', async () => { if (!signedIn()) { if (await signIn(true)) runSync(); } else runSync(); });
    render();
    // 예전에 로그인했으면 조용히 다시 연결 시도
    const tryAuth = () => {
      if (!window.google || !google.accounts) { setTimeout(tryAuth, 300); return; }
      initAuth();
      if (signedIn()) { runSync(); return; }
      // 1시간이 지나 열쇠가 끝났으면 버튼 한 번만 누르면 다시 연결 (계정 고르기 없이 바로 닫힘)
      if (localStorage.getItem(LS.signed)) setSync('out');
    };
    tryAuth();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  start();
})();
