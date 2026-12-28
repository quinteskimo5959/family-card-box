/* Finds a card from the words a photo gives. Used by the scanner. */
(root => {
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');
  const CJK = /[\u3041-\u3096\u30a1-\u30fa\u30fc\u4e00-\u9fff]/;
  /* Japanese and Chinese have no spaces, so they are compared by pairs of letters */
  const pairsOf = s => { const o = new Set(); for (const run of String(s || '').normalize('NFKC').replace(/\s+/g, '').split(/[^\u3041-\u3096\u30a1-\u30fa\u30fc\u4e00-\u9fff]+/)) for (let i = 0; i + 1 < run.length; i++) o.add(run.slice(i, i + 2)); return o; };
  const words = s => norm(s).match(/[a-z]{3,}/g) || [];
  const num = n => String(n ?? '').replace(/^0+(?=.)/, '');
  function build(sets, cardsBySet) {
    const all = [], df = new Map();
    for (const s of sets) for (const c of cardsBySet[s.id] || []) {
      const w = new Set(words([c.name, c.ev, c.ar, ...(c.ab || []).flatMap(a => [a.n, a.x]), ...(c.at || []).flatMap(a => [a.n, a.x]), ...(c.ru || [])].join(' ')));
      all.push({ c, s, w, nw: words(c.name) });
      for (const x of w) df.set(x, (df.get(x) || 0) + 1);
    }
    const N = all.length, idf = new Map([...df].map(([w, d]) => [w, Math.log(N / d)]));
    for (const a of all) a.tot = [...a.w].reduce((t, w) => t + idf.get(w), 0);
    return { all, idf };
  }
  /* one changed letter still counts */
  const near = (a, b) => { if (a === b) return true; if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; let x = a.length - 1, y = b.length - 1; while (x >= i && y >= i && a[x] === b[y]) { x--; y--; } return Math.max(x, y) - i <= 0; };
  /* text: the whole card. name: the top strip. corner: the bottom left strip. */
  function find(ix, { text = '', name = '', corner = '' }, limit = 6) {
    const t = new Set(words([text, name, corner].join(' '))), T = [...t], top = new Set(words(name)), flat = norm(corner), pairs = [...flat.replace(/[il|]/g, '1').replace(/o/g, '0').matchAll(/(\d{1,3})\s*[\/7]\s*(\d{2,3})(?!\d)/g)].map(m => [num(m[1]), +m[2]]);
    const run = flat.replace(/[il|!]/g, '1').replace(/[oq]/g, '0').replace(/[ \t]/g, ''), up = String(corner).toUpperCase(), out = [], full = [...norm(text).matchAll(/(\d{2,3})\s*\/\s*(\d{2,3})(?!\d)/g)].map(m => [num(m[1]), +m[2]]);
    pairs.push(...full);
    for (const w of T) if (!ix.idf.has(w)) for (const k of ix.idf.keys()) if (near(w, k)) { t.add(k); if (top.has(w)) top.add(k); break; }
    for (const a of ix.all) {
      let hit = 0; for (const w of a.w) if (t.has(w)) hit += ix.idf.get(w);
      let sc = hit / Math.sqrt(a.tot + 20), n = num(a.c.n), exact = false;
      const named = a.nw.length && a.nw.every(w => t.has(w));
      if (named) sc += a.nw.every(w => top.has(w)) ? 2.5 : 1.2;
      const [cn, off] = /\//.test(a.c.n) ? a.c.n.split('/') : [n, a.s.o];
      if (pairs.some(([p, o]) => p === num(cn) && off && o === +off)) { sc += 4; exact = true; }
      /* the slash is often read as a 7 or a 1, so look for this card's own number */
      else if (named && +off > 9 && /^\d+$/.test(cn) && new RegExp('(^|\\D|0)' + num(cn) + '[^\\d\\n]?[71]?[^\\d\\n]?' + off).test(run)) { sc += 4; exact = true; }
      if (a.s.code && a.s.code.length === 3 && new RegExp('\\b' + a.s.code + (a.s.code === 'MEW' ? '\\W{0,2}EN\\W{1,3}' : '(?:\\W{0,2}[A-Z0-9]{1,3}\\W{1,3}|[A-Z]{0,3}\\W{1,3})') + '0*' + n + '\\b').test(up)) { sc += 4; exact = true; }
      if (sc > 1.5) out.push({ c: a.c, s: a.s, sc, exact, hit });
    }
    out.sort((x, y) => y.sc - x.sc);
    /* basic Energy has no type name on it, so offer all eight */
    const nrg = [...top].some(w => /[ef]ner[gov]|nergy/.test(w)) || (!name && /basic[^\n]{0,12}energy/.test(norm(text)) && !(out[0]?.sc > 3));
    if (nrg && !out[0]?.exact && !out.some(o => o.c.s === 'E' && !(o.c.t || []).includes('Basic') && words(o.c.name).length > 1 && words(o.c.name).every(w => top.has(w)))) {
      const e = ix.all.filter(a => a.s.id === 'mee' && +a.c.n <= 8).map(a => ({ c: a.c, s: a.s, sc: 0, exact: false })); e.energy = true; return e;
    }
    return out.slice(0, limit);
  }
  /* Japanese and Chinese cards: the printed number, the set code beside it, the name and the attack names */
  function asia(ix, { text = '', name = '', corner = '' }, limit = 12) {
    const J = pairsOf(name + '\n' + text), top = pairsOf(name), flat = norm(corner + '\n' + text), run = flat.replace(/[il|!]/g, '1').replace(/[oq]/g, '0').replace(/[ \t]/g, ''), out = [];
    const pairs = [...run.matchAll(/(\d{1,3})[\/7](\d{2,3})(?!\d)/g)].map(m => [num(m[1]), num(m[2])]), code = flat.toUpperCase().replace(/\./g, '').replace(/[^A-Z0-9\n]/g, ' ');
    for (const a of ix.all) {
      if (!a.cj) { a.cj = [pairsOf(a.c.on), pairsOf((a.c.oa || '') + ' ' + [...(a.c.ab || []), ...(a.c.at || [])].filter(x => CJK.test(x.n)).map(x => x.n + ' ' + (x.x || '')).join(' ') + ' ' + (a.c.ru || []).filter(x => CJK.test(x)).join(' '))]; a.sc = a.s.t.replace(/[^A-Za-z0-9]/g, '').toUpperCase(); }
      const off = a.c.o || a.s.o, part = (S, H) => { let n = 0; for (const x of S) if (H.has(x)) n++; return S.size ? n / S.size : 0; }, [N, T] = a.cj, n = num(a.c.n);
      const nm = Math.max(part(N, J), part(N, top)), at = part(T, J); let sc = nm * 4 * Math.min(1, .5 + N.size / 6) + at * 4 * Math.min(1, .3 + T.size / 10), exact = false;
      if (off && pairs.some(([p, o]) => p === n && o === num(off))) { sc += 4; exact = true; }
      else if (off > 9 && nm > .4 && new RegExp('(^|\\D|0)' + n + '[^\\d\\n]?[71]?[^\\d\\n]?0*' + off + '(?!\\d)').test(run)) { sc += 3; exact = true; }
      if (sc > 1.4 && a.sc.length > 2 && new RegExp('(^|[^A-Z0-9])' + a.sc + '([^A-Z0-9]|[A-Z]?( |$))').test(code)) sc += 2.5;
      if (sc > 1.6) out.push({ c: a.c, s: a.s, sc, exact, hit: nm });
    }
    return out.sort((x, y) => y.sc - x.sc).slice(0, limit);
  }
  /* the versions a card was printed in, named the way the box stores them */
  const FOIL = { pokeball: 'Poké Ball', masterball: 'Master Ball', loveball: 'Love Ball', duskball: 'Dusk Ball', friendball: 'Friend Ball', quickball: 'Quick Ball' };
  const title = s => String(s).split('-').map(w => w === 'eb' ? 'EB' : w === 'wotc' ? 'Wizards' : w[0].toUpperCase() + w.slice(1)).join(' ');
  /* world championship decks: a player's signature and another card back, so not the card itself */
  const PLAYER = /^(jason-klaczynski|david-cohen|michael-pramawat|tsubasa-nakamura|dylan-lefavour|chris-fulop|yuta-komatsuda|takashi-yoneda|jimmy-ballard|stephen-silvestro|michael-gonzalez|reed-weichler|miska-saari|jun-hasebe|jeremy-scharff-kim|mychael-bryan|kevin-nguyen|jason-martinez|tsuguyoshi-yamato|tom-roos|hiroki-yano|yuka-furusawa|akira-miyazaki|ross-cawthon|paul-atanassov|jeremy-maron|tristan-robinson|gustavo-wada|curran-hill|christopher-kan|igor-costa|zachary-bokhari|shuto-itagaki|liao-fu-guan|chase-moloney|shao-tong-yen|gabriel-fernandez|sakuya-ota|jose-cruz-galindo-resendiz|jesse-parker)$/;
  const SUB = { shadowless: 'Shadowless', '1999-2000-copyright': '1999-2000 print', 'no-rarity': 'No rarity symbol' };
  function finishes(list) {
    /* in older sets every reverse holo carries the set logo, so it only counts as a separate version beside a plain one */
    const logo = (Array.isArray(list) ? list : []).some(v => v?.type === 'reverse' && !v.foil && !(v.stamp || []).length);
    const V = (Array.isArray(list) ? list : []).filter(v => v && ['normal', 'holo', 'reverse'].includes(v.type) && (!v.size || v.size === 'standard') && !(v.stamp || []).some(s => PLAYER.test(s)) && (!v.subtype || v.subtype === 'unlimited' || SUB[v.subtype]))
      .map(v => ({ v, type: v.type, foil: v.foil, sub: SUB[v.subtype], first: (v.stamp || []).some(s => /^1st.edition$/i.test(s)), stamp: (v.stamp || []).filter(s => !/^1st.edition$/i.test(s) && !(!logo && s === 'set-logo' && v.type === 'reverse')) })), out = [];
    const plain = v => !v.foil && !v.stamp.length && !v.first && !v.sub, base = V.find(v => plain(v) && v.type === 'normal') || V.find(v => plain(v) && v.type === 'holo') || V.find(v => v.type !== 'reverse' && !v.stamp.length && !v.first) || V.find(v => v.type !== 'reverse');
    for (const v of V) {
      const t = v.type === 'reverse' ? 'Reverse Holo' : v.type === 'holo' ? 'Holo' : '', x = [v.first && '1st Edition', !v.first && v.sub].filter(Boolean);
      const l = ([v.foil && (FOIL[v.foil] || title(v.foil)), t, ...x].filter(Boolean).join(' ') || 'Regular') + (v.stamp.length ? ` (${v.stamp.map(title).join(', ')} stamp)` : ''), p = v === base ? 'Normal' : l;
      if (!out.some(o => o.p === p)) out.push({ p, l, v: v.v });
    }
    if (!base) out.unshift({ p: 'Normal', l: 'Regular', v: null });
    return out;
  }
  root.CardMatch = { build, find, asia, num, finishes };
})(typeof window === 'undefined' ? globalThis : window);
