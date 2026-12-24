// T:M 언어 설정 — 화면에 그려진 한국어 문구를 고른 언어로 바꿔 보여 줌
// 사전: i18n/<언어>.js 가 TM_I18N[언어] = { '한국어 문구': '번역', ... } 을 채움 ({0},{1} 은 바뀌는 값)
(function (g) {
  const LANGS = [
    ['ko', '한국어'], ['en', 'English'], ['ja', '日本語'], ['zh', '中文(简体)'],
    ['es', 'Español'], ['de', 'Deutsch'], ['ru', 'Русский']
  ];
  const HANGUL = /[\uac00-\ud7a3]/;
  let lang = 'ko';
  let exact = {};
  let patterns = [];

  function pickDefault() {
    const n = ((g.navigator && g.navigator.language) || 'ko').toLowerCase();
    const hit = LANGS.find(([c]) => n.startsWith(c));
    return hit ? hit[0] : 'en';
  }
  function compile(code) {
    lang = LANGS.some(([c]) => c === code) ? code : 'ko';
    exact = (g.TM_I18N && g.TM_I18N[lang]) || {};
    patterns = [];
    if (lang === 'ko') return;
    // 앞뒤 공백을 뗀 문구로도 찾을 수 있게
    exact = Object.assign({}, exact);
    for (const [k, v] of Object.entries(exact)) { const t = k.trim(); if (t && t !== k && exact[t] === undefined) exact[t] = String(v).trim(); }
    // '저장 위치: ' 처럼 끝이 ':' 인 문구는 ':' 없이도
    for (const [k, v] of Object.entries(exact)) { const t = k.trim(); if (/[:：]$/.test(t)) { const u = t.replace(/\s*[:：]$/, ''); if (u && exact[u] === undefined) exact[u] = String(v).trim().replace(/\s*[:：]$/, ''); } }
    for (const [k, v] of Object.entries(exact)) {
      if (!/\{\d\}/.test(k)) continue;
      const order = [];
      const src = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{(\d)\\\}/g, (m, d) => { order.push(Number(d)); return '([\\s\\S]+?)'; });
      patterns.push({ re: new RegExp('^' + src + '$'), order, to: v, len: k.length });
    }
    patterns.sort((a, b) => b.len - a.len);
  }
  // 바뀌는 값(이름·숫자 등)은 사전에 그대로 있을 때만 바꿈 (요일 등)
  function arg(s) { return exact[s] !== undefined && exact[s] !== '' ? exact[s] : (exact[s.trim()] ? s.replace(s.trim(), exact[s.trim()]) : s); }
  function byPattern(s) {
    for (const p of patterns) {
      const m = p.re.exec(s);
      if (!m) continue;
      const vals = {};
      p.order.forEach((d, i) => { vals[d] = arg(m[i + 1]); });
      return p.to.replace(/\{(\d)\}/g, (x, d) => (vals[d] !== undefined ? vals[d] : x));
    }
    return null;
  }
  // 앞뒤 공백은 그대로 두고 가운데만 찾기
  function exactOf(s) {
    if (exact[s] !== undefined) return exact[s];
    const t = s.trim();
    if (t !== s && exact[t] !== undefined) return s.replace(t, exact[t]);
    return null;
  }
  function tr(s) {
    if (lang === 'ko' || s == null) return s;
    s = String(s);
    if (!HANGUL.test(s)) return s;
    let r = exactOf(s);
    if (r !== null) return r;
    // 앞뒤 기호(이모지·숫자 등)를 뗀 가운데 글자
    const m = /^([^\p{L}]*)([\s\S]*?)([^\p{L}]*)$/u.exec(s);
    const mid = m && m[2] && (m[1] || m[3]) ? m[2] : null;
    if (mid) { r = exactOf(mid); if (r !== null) return m[1] + r + m[3]; }
    r = byPattern(s.trim());
    if (r !== null) return s.replace(s.trim(), r);
    if (mid) { r = byPattern(mid); if (r !== null) return m[1] + r + m[3]; }
    // " · " 등으로 이어 붙인 문장은 조각마다
    const parts = s.split(/( · |\n|: | \/ | — | - |, | ~ |\(|\))/);
    if (parts.length > 1) {
      let changed = false;
      const out = parts.map((p, i) => {
        if (i % 2 || !HANGUL.test(p)) return p;
        const t = tr(p);
        if (t !== p) changed = true;
        return t;
      });
      if (changed) return out.join('');
    }
    return s;
  }

  // ── 화면 글자 바꾸기 ──
  const SKIP = 'textarea, input, script, style, [contenteditable="true"], .no-tr';
  const ATTRS = ['title', 'placeholder', 'data-placeholder', 'aria-label'];
  const done = new WeakMap();
  function trText(n) {
    const v = n.nodeValue;
    if (!v || !HANGUL.test(v) || done.get(n) === v) return;
    const p = n.parentElement;
    if (p && p.closest(SKIP)) return;
    const t = tr(v);
    if (t !== v) { done.set(n, t); n.nodeValue = t; }
  }
  function trAttrs(elx) {
    for (const a of ATTRS) {
      const v = elx.getAttribute && elx.getAttribute(a);
      if (v && HANGUL.test(v)) { const t = tr(v); if (t !== v) elx.setAttribute(a, t); }
    }
  }
  function trTree(root) {
    if (lang === 'ko' || !root) return;
    if (root.nodeType === 3) { trText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) trAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) trText(n); else trAttrs(n); }
  }
  function start() {
    if (lang === 'ko' || typeof MutationObserver === 'undefined') return;
    document.documentElement.lang = lang;
    trTree(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(trTree);
        else if (m.type === 'characterData') trText(m.target);
        else if (m.type === 'attributes') trAttrs(m.target);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    // 알림 창 글도
    const a = g.alert, c = g.confirm, p = g.prompt;
    g.alert = (msg) => a.call(g, tr(msg));
    g.confirm = (msg) => c.call(g, tr(msg));
    g.prompt = (msg, def) => p.call(g, tr(msg), def);
  }

  let saved = null;
  try { saved = localStorage.getItem('tm-lang'); } catch (e) { /* 없어도 됨 */ }
  compile(saved || pickDefault());
  g.tmI18n = {
    LANGS,
    get lang() { return lang; },
    hasChosen: () => { try { return !!localStorage.getItem('tm-lang'); } catch (e) { return false; } },
    set(code) { try { localStorage.setItem('tm-lang', code); } catch (e) { /* */ } compile(code); },
    tr,
    start
  };
  g.tr = tr;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
