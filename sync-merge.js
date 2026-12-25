// T:M 동기화 병합 — PC 앱과 핸드폰 웹앱이 함께 씀
// base: 마지막으로 맞춘 내용, local: 이 기기 내용, remote: 드라이브 내용
// 한쪽만 바뀐 곳은 바뀐 쪽을, 둘 다 바뀐 곳은 항목(id·날짜) 단위로 합치고, 같은 칸을 둘 다 고쳤으면 이 기기 쪽을 씀
(function (g) {
  const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  function eq(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!eq(a[i], b[i])) return false;
      return true;
    }
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !eq(a[k], b[k])) return false;
    return true;
  }
  const idList = (arr) => Array.isArray(arr) && arr.length > 0 && arr.every((x) => isObj(x) && x.id != null);
  // pr: 둘 다 고친 칸에서 드라이브 쪽을 쓸지 (이 기기가 처음 동기화할 때)
  function merge3(b, l, r, pr) {
    if (eq(l, r)) return l;
    if (eq(b, l)) return r; // 이 기기는 그대로 → 드라이브 쪽
    if (eq(b, r)) return l; // 드라이브는 그대로 → 이 기기 쪽
    // 둘 다 바뀜
    if (l === undefined) return isObj(r) || Array.isArray(r) ? r : undefined; // 이쪽은 지웠는데 저쪽은 고침 → 고친 것을 남김
    if (r === undefined) return isObj(l) || Array.isArray(l) ? l : undefined;
    if (isObj(l) && isObj(r)) {
      const bo = isObj(b) ? b : {};
      const out = {};
      const keys = [...new Set([...Object.keys(l), ...Object.keys(r)])];
      for (const k of keys) {
        const v = merge3(bo[k], l[k], r[k], pr);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    if (Array.isArray(l) && Array.isArray(r)) {
      const bArr = Array.isArray(b) ? b : [];
      if ((idList(l) || l.length === 0) && (idList(r) || r.length === 0) && (idList(bArr) || bArr.length === 0)) {
        const bm = new Map(bArr.map((x) => [x.id, x]));
        const lm = new Map(l.map((x) => [x.id, x]));
        const rm = new Map(r.map((x) => [x.id, x]));
        const order = [...l.map((x) => x.id)];
        // 저쪽에서 새로 생긴 것은 저쪽 순서 자리에 끼워 넣음
        r.forEach((x, i) => {
          if (lm.has(x.id) || bm.has(x.id)) return;
          const prev = i > 0 ? r[i - 1].id : null;
          const at = prev == null ? -1 : order.indexOf(prev);
          order.splice(at + 1, 0, x.id);
        });
        for (const x of r) if (!order.includes(x.id)) order.push(x.id);
        const out = [];
        for (const id of order) {
          const v = merge3(bm.get(id), lm.get(id), rm.get(id), pr);
          if (v !== undefined) out.push(v);
        }
        return out;
      }
      if (l.every((x) => !isObj(x)) && r.every((x) => !isObj(x))) {
        // 글자·숫자 목록: 저쪽에서 더한 것은 더하고, 저쪽에서 뺀 것은 뺌
        const added = r.filter((x) => !bArr.includes(x) && !l.includes(x));
        const removed = bArr.filter((x) => !r.includes(x));
        return [...l.filter((x) => !removed.includes(x)), ...added];
      }
      return pr ? r : l;
    }
    return pr ? r : l;
  }
  // 이 기기에 직접 쓴 기록이 하나도 없는지 (처음 설치해서 기본 화면만 있는 상태)
  function isFresh(d) {
    if (!d) return true;
    const arr = ['todos', 'memos', 'habits', 'ledger', 'goals', 'bucket', 'timeline', 'records'];
    const obj = ['diary', 'journals', 'dayEval'];
    return arr.every((k) => !(Array.isArray(d[k]) && d[k].length)) && obj.every((k) => !(d[k] && Object.keys(d[k]).length));
  }
  // 동기화 한 번: base 가 없으면(이 기기의 첫 동기화) 드라이브 쪽을 우선
  function syncMerge(base, local, remote) {
    if (remote === undefined || remote === null) return local;
    if (!base) {
      if (isFresh(local)) return remote;
      return merge3(undefined, local, remote, true);
    }
    return merge3(base, local, remote, false);
  }
  // 동기화하지 않는 기기별 설정 (링크 열 브라우저 등)
  const LOCAL_SETTINGS = ['browser'];
  function forSync(d) {
    const c = JSON.parse(JSON.stringify(d || {}));
    if (c.settings) for (const k of LOCAL_SETTINGS) delete c.settings[k];
    return c;
  }
  function withLocal(merged, local) {
    const out = merged;
    if (local && local.settings) {
      out.settings = out.settings || {};
      for (const k of LOCAL_SETTINGS) if (local.settings[k] !== undefined) out.settings[k] = local.settings[k];
    }
    return out;
  }
  const api = { eq, merge3, forSync, withLocal, syncMerge, isFresh };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  g.tmSync = api;
})(typeof window !== 'undefined' ? window : globalThis);
