/* Reads cards with the camera, adds them to the open box, and looks up prices. */
{
  const $ = i => document.getElementById(i), A = window.App, D = $('scan'), OCR = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let dk = null; const spot = {}; const IX = {}, KEY = 'card-language'; let lang = 'en', reader = null, reader2 = {}, stream = null, busy = false, last = null, added = 0, hits = [], pend = null, heard = '', tally = {};
  /* copies added since the scanner was opened, for each person, card and version */
  const tick1 = (who, r, n) => { const k = who + '|' + A.key(r); tally[k] = (tally[k] || 0) + n; }, since = (who, r) => tally[who + '|' + A.key(r)] || 0;
  const pan = D.querySelector('.pan');
  const say = t => { $('smsg').textContent = t; };
  const img = (c, p) => { const u = A.pic(c, 1, p); return u ? `<img alt="" loading="lazy" src="${A.esc(u)}"${A.alt(c, 1, p)}>` : '<i></i>'; };
  const setCode = s => s.code || s.id.toUpperCase();

  /* getting ready */
  const index = async (g = lang) => IX[g] || (IX[g] = await A.all(g).then(({ sets, cards }) => CardMatch.build(sets, cards)));
  const script = src => new Promise((ok, no) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = () => { e.remove(); no(new Error('load')); }; document.head.append(e); });
  const ready = () => reader || (reader = (async () => {
    if (!window.Tesseract) await script(OCR);
    const w = await Tesseract.createWorker('eng');
    await w.setParameters({ tessedit_pageseg_mode: '11' });
    return w;
  })().catch(e => { reader = null; throw e; }));

  /* a second reader for Japanese or Chinese letters, fetched the first time it is needed */
  const ready2 = (g, script2 = g === 'ja' ? 'jpn' : 'chi_sim') => reader2[script2] || (reader2[script2] = (async () => {
    if (!window.Tesseract) await script(OCR);
    const w = await Tesseract.createWorker(script2);
    await w.setParameters({ tessedit_pageseg_mode: '11' });
    return w;
  })().catch(e => { delete reader2[script2]; throw e; }));

  /* picture work: grey, stretched contrast, and close-ups of the name and corner */
  /* mode: grey, or dark / light to keep only letters darker / lighter than what is around them */
  function cut(src, W, H, [x0, y0, x1, y1], w, mode) {
    const sx = x0 * W, sy = y0 * H, sw = (x1 - x0) * W, sh = (y1 - y0) * H, c = document.createElement('canvas');
    c.width = w; c.height = Math.round(w * sh / sw);
    const g = c.getContext('2d', { willReadFrequently: true }), h = c.height;
    g.imageSmoothingQuality = 'high'; g.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h), p = d.data, G = new Float32Array(w * h), hist = new Uint32Array(256);
    for (let i = 0; i < G.length; i++) { const v = (p[i * 4] * 77 + p[i * 4 + 1] * 150 + p[i * 4 + 2] * 29) >> 8; G[i] = v; hist[v]++; }
    const set = (i, v) => { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = v; };
    if (mode) {
      const S = new Float64Array((w + 1) * (h + 1)), r = Math.max(8, Math.round((x1 - x0 > .9 ? .03 : .2) * h));
      for (let y = 0; y < h; y++) for (let x = 0, t = 0; x < w; x++) { t += G[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + t; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const X0 = Math.max(0, x - r), X1 = Math.min(w, x + r + 1), Y0 = Math.max(0, y - r), Y1 = Math.min(h, y + r + 1), q = w + 1;
        const m = (S[Y1 * q + X1] - S[Y0 * q + X1] - S[Y1 * q + X0] + S[Y0 * q + X0]) / ((X1 - X0) * (Y1 - Y0)), v = G[y * w + x];
        set(y * w + x, (mode === 'dark' ? v < m - 12 : v > m + 12) ? 0 : 255);
      }
    } else {
      const n = G.length / 100; let lo = 0, hi = 255;
      for (let t = 0; lo < 254 && (t += hist[lo]) < n; lo++); for (let t = 0; hi > lo + 1 && (t += hist[hi]) < n; hi--);
      for (let i = 0; i < G.length; i++) set(i, Math.max(0, Math.min(255, (G[i] - lo) * 255 / (hi - lo))));
    }
    g.putImageData(d, 0, 0); return c;
  }
  /* basic Energy printings differ only by number, so a clear number is enough */
  const basic = c => c.s === 'E' && /^Basic \w+ Energy$/.test(c.name);
  const sure = ([a, b]) => !!a && (a.exact && basic(a.c) && (!b || a.sc - b.sc >= 2.5) || a.exact ? a.sc > 5 && (!b || a.sc - b.sc >= 2.5) : a.sc > 8 && (!b || a.sc - b.sc >= 3.5));
  /* Chinese cards come in two scripts. Mainland cards often have no readable number, so the name and attacks decide,
     and cards from the set that was added last come first */
  let lastSet = '';
  async function chinese(src, W, H, framed) {
    const [w, sim, I] = await Promise.all([ready(), ready2('zh'), index('zh')]), t = async (r, b, px, m) => (await r.recognize(cut(src, W, H, b, px, m))).data.text, all = [0, 0, 1, 1], N = [.08, .02, .8, .13], K = [.03, .9, .5, .985];
    const rank = o => CardMatch.asia(I, o, 400).map(h => ({ ...h, sc: h.sc + (h.s.id === lastSet ? .8 : 0) })).sort((a, b) => b.sc - a.sc).slice(0, 24);
    const big = framed ? [1100, 900] : [1800, 1800]; let name = '', text = '', corner = '', got;
    corner = framed ? [await t(w, K, 1300), await t(w, K, 800, 'dark'), await t(w, K, 800, 'light')].join('\n') : await t(w, all, 1800) + '\n' + await t(w, all, 1800, 'dark');
    if (framed) { name = await t(sim, N, 700, 'dark') + '\n' + await t(sim, N, 1000); got = rank({ name, corner }); if (sure(got)) return got; }
    text = await t(sim, all, big[0], 'dark') + '\n' + await t(sim, all, big[1]); got = rank({ name, corner, text }); if (sure(got)) return got;
    if (got[0]?.sc > 5.5 && got[0].s.l === 'cn') return got;
    const tra = await ready2('zh', 'chi_tra'); if (framed) name += '\n' + await t(tra, N, 700, 'dark') + '\n' + await t(tra, N, 1000);
    text += '\n' + await t(tra, all, big[1]); return rank({ name, corner, text });
  }
  async function foreign(src, W, H, framed, g) {
    if (g === 'zh') return chinese(src, W, H, framed);
    const [w, w2, I] = await Promise.all([ready(), ready2(g), index(g)]), t = async (r, b, px, m) => (await r.recognize(cut(src, W, H, b, px, m))).data.text, all = [0, 0, 1, 1];
    if (!framed) return CardMatch.asia(I, { text: await t(w2, all, 1800) + '\n' + await t(w2, all, 1800, 'dark'), corner: await t(w, all, 1800) + '\n' + await t(w, all, 1800, 'dark') });
    const N = [.08, .02, .8, .13], K = [.03, .9, .5, .985], K2 = [.5, .9, .98, .985];
    const name = await t(w2, N, 700, 'dark') + '\n' + await t(w2, N, 1000), corner = [await t(w, K, 1300), await t(w, K, 800, 'dark'), await t(w, K, 800, 'light')].join('\n');
    const quick = CardMatch.asia(I, { name, corner }); if (sure(quick)) return quick;
    return CardMatch.asia(I, { name, corner: corner + '\n' + await t(w, K2, 1300), text: await t(w2, all, 1300) });
  }
  async function identify(src, W, H, framed, g = lang) {
    /* a photo already trimmed to the card can use the close-ups too */
    if (!framed && W / H > .67 && W / H < .77) { const got = await identify(src, W, H, true, g); if (sure(got)) return got; }
    if (g !== 'en') return foreign(src, W, H, framed, g);
    const w = await ready(), t = async (b, px, m) => (await w.recognize(cut(src, W, H, b, px, m))).data.text, all = [0, 0, 1, 1], I = await index('en');
    if (!framed) { const text = await t(all, 1800, 'dark') + '\n' + await t(all, 1800), corner = text + '\n' + await t(all, 1800, 'light'); return CardMatch.find(I, { text, corner }, 12); }
    const N = [.08, .02, .8, .12], K = [.03, .9, .42, .985], name = await t(N, 700, 'dark') + '\n' + await t(N, 1200, 'dark'), corner = [await t(K, 1300), await t(K, 800, 'light'), await t(K, 800, 'dark')].join('\n');
    const quick = CardMatch.find(I, { name, corner }, 12); if (sure(quick)) return quick;
    /* cards from before 2003 or so have the number at the bottom right */
    const R = [.55, .9, .98, .985], right = [await t(R, 1000), await t(R, 800, 'dark')].join('\n');
    return CardMatch.find(I, { name, corner: corner + '\n' + right, text: await t(all, 1100) }, 12);
  }
  /* shows what was read; nothing goes in a box until "Add card" is tapped. quiet: a try by auto scan, which says nothing about weak guesses */
  async function look(src, W, H, framed, quiet) {
    say('Reading the card…');
    const got = await identify(src, W, H, framed), [a] = got, I = await index();
    if (sure(got)) { const twin = x => x.c.name === a.c.name; offer([...new Set([a, ...got.filter(twin), ...I.all.filter(twin).slice(0, 12), ...got])].slice(0, 24), 0, true); return true; }
    if (quiet && !got.energy && (quiet === 1 || !(a?.sc > 3.5))) return false;
    choose(got.energy ? await eight() : got, got.energy ? 'That looks like basic Energy. Which type?' : got.length ? (got[0].s.l === 'cn' && got.length > 6 ? 'Tap your card. Not here? Type its name in English with the set and number, like "leafeon cbb2c 0701".' : 'Which one is it?') : 'Could not read that one. Move closer, avoid glare, or type the name.', true); return true;
  }

  /* the eight Energy types, from the printing that was added last */
  let enSet = 'mee', enFrom = 1;
  const block = c => Math.floor((+c.n - 1) / 8) * 8 + 1;
  const eight = async () => (await index('en')).all.filter(a => a.s.id === enSet && basic(a.c) && block(a.c) === enFrom);
  const prints = c => basic(c) && IX.en ? ['mee', 'sve'].flatMap(i => IX.en.all.filter(a => a.s.id === i && a.c.name === c.name)) : [];

  /* results */
  const act = (go, no) => `<div class="act">${go ? '<button class="b go" data-s="add">Add card</button>' : ''}<button class="b" data-s="no">${no}</button></div>`;
  const wipe = () => { pend = null; pan.classList.remove('cf'); $('sout').innerHTML = ''; };
  /* scan: the list came from a picture, so the other controls step aside until the card is picked */
  function choose(L, text, scan) {
    hits = L; hits.scan = scan; heard = text; say(text); last = null; pend = null; const cf = !!scan && (L.length || queue.length); pan.classList.toggle('cf', !!cf); if (cf) pan.scrollTop = 0;
    $('sout').innerHTML = (L.length ? `<div class="hits">${L.map((h, i) => `<button data-hit="${i}">${img(h.c)}${A.esc(h.c.name)}<br>${A.esc(h.s.l ? setCode(h.s) : h.s.name)} ${A.esc(h.s.l === 'cn' ? h.c.n : A.num(h.c.n))}</button>`).join('')}</div>` : '') + (cf ? act(false, L.length ? 'Not here' : 'Next photo') : '');
  }
  /* every copy of one card in a person's box, whatever its version */
  function copies(who, c, s) {
    const own = (A.box(who)?.rows || []).filter(x => x.c === setCode(s) && A.num(x.n) === A.num(c.n) && x.nm === c.name), sum = f => own.reduce((t, x) => t + f(x), 0);
    return { own, q: sum(x => x.q), fresh: sum(x => since(who, x)), mix: ` (${own.map(x => `${x.q} ${A.esc(A.fin(c, x.p))}`).join(', ')})` };
  }
  /* asks before adding: L is every card it could be, i the one shown, p its version */
  function offer(L, i, scan, p = 'Normal') {
    const { c, s } = L[i], F = A.fins(c, p), E = prints(c), { own, q, fresh, mix } = copies(A.who, c, s), pl = A.pname(A.who, spot[A.who] || '');
    const at = pend && pend.L === L ? pan.scrollTop : 0; pend = { L, i, scan, p }; last = null; pan.classList.add('cf'); say('Is this your card?');
    const O = scan ? L.map((h, k) => [h, k]).filter(([h, k]) => k !== i && !E.some(x => x.c === h.c)) : [];
    $('sout').innerHTML = `<div class="got cfm">${img(c, p)}<div><b>${A.esc(c.name)}</b><br>${A.esc(s.name)}<br>${A.esc(setCode(s))} ${A.esc(A.num(c.n))}, ${A.esc(A.fin(c, p))}${c.on ? `<br>Printed name: ${A.esc(c.on)}` : ''}<br>${q ? `You have <b>${q}</b> now${own.length > 1 || own[0].p !== p ? mix : ''}.${fresh ? ` Added this time: <b>${fresh}</b>.` : ''}` : 'You do not have this one yet.'}${pl ? `<br>Goes in: <b>${A.esc(pl)}</b>` : ''}</div></div>${E.length > 1 ? `<p>Which picture is on yours? Check the number at the bottom left.</p><div class="hits enp">${E.map((h, k) => `<button data-pe="${k}" aria-pressed="${h.c === c}">${img(h.c)}${A.esc(h.s.code)} ${A.esc(A.num(h.c.n).padStart(3, '0'))}</button>`).join('')}</div>` : ''}${F.length > 1 ? `<p>Which version is it?</p><div class="vers" role="group" aria-label="Version">${F.map((v, k) => `<button class="b fin" data-pv="${k}" aria-pressed="${v === p}">${A.esc(A.fin(c, v))}</button>`).join('')}</div>` : ''}${O.length ? `<p>Not your card? Tap the right one.</p><div class="hits">${O.map(([h, k]) => `<button data-po="${k}">${img(h.c)}${A.esc(h.c.name)}<br>${A.esc(h.s.l ? setCode(h.s) : h.s.name)} ${A.esc(h.s.l === 'cn' ? h.c.n : A.num(h.c.n))}</button>`).join('')}</div>` : ''}${act(true, !scan ? 'Back' : queue.length ? 'Skip this photo' : 'Scan again')}`;
    pan.scrollTop = at;
  }
  function confirm() { const { L, i, p } = pend, { c, s } = L[i]; wipe(); add(c, s, p); $('sq').value = ''; pan.scrollTop = 0; if (queue.length) next(); }
  function refuse() {
    const o = pend; if (o && !o.scan) return choose(hits, heard);
    wipe(); if (queue.length) return next(); eye.again(); say(auto ? 'Hold a card still in the frame.' : 'Take another picture, or type the name.');
  }
  /* d: the date to leave on the card, used when an add is undone */
  function change(who, r, n, d, pl = '') {
    const old = A.box(who) || {}, rows = structuredClone(old.rows || []), k = A.key(r), i = rows.findIndex(x => A.key(x) === k);
    if (i >= 0) { rows[i].q += n; if (n > 0) rows[i].d = Date.now(); else if (d) rows[i].d = d; else delete rows[i].d; if (rows[i].q < 1) rows.splice(i, 1); else A.putIn(rows[i], pl, n); } else if (n > 0) rows.push(A.putIn({ ...r, q: n, d: Date.now() }, pl, n));
    A.put('boxes', who, { ...old, rows, date: old.date || A.today() }); A.draw();
  }
  function add(c, s, p = 'Normal', who = A.who, to = dk, pl = spot[who] || '') {
    const r = { c: setCode(s), sn: s.name, n: c.n, nm: c.name, p, v: null };
    const have = (A.box(who)?.rows || []).find(x => A.key(x) === A.key(r)); if (have) r.v = have.v ?? null;
    const had = !!to && A.spare(who, r) > 0;
    change(who, r, 1, null, pl); tick1(who, r, 1); if (to) { A.deckAdd(to, r, 1); A.draw(); } added++; last = { who, r, c, s, d: have?.d, to, had, box: true, pl }; lastSet = s.id; if (basic(c) && /^(mee|sve)$/.test(s.id)) { enSet = s.id; enFrom = block(c); } shown(); if (c.tw) A.full(c).then(() => A.draw()); if (r.v === null) price(last);
  }
  /* take back the last add, from the deck too */
  function back(o) { if (o.to) A.deckAdd(o.to, o.r, -1); if (o.box) { change(o.who, o.r, -1, o.d, o.pl); tick1(o.who, o.r, -1); } else A.draw(); }
  function shown() {
    const { r, c } = last, { own, q, fresh: n, mix } = copies(last.who, c, last.s), F = A.fins(c, r.p), E = prints(c);
    say(last.to ? `${A.size(last.to)} of 60 cards in ${A.deck(last.to)?.name || 'the deck'}.` : `${c.name} added to ${A.people().find(([i]) => i === last.who)?.[1] || 'this person'}'s box. Added: ${n}. Total: ${q}.`);
    $('sout').innerHTML = `<div class="got">${img(c, r.p)}<div><b>Added ${A.esc(c.name)}</b><br>${A.esc(r.c)} ${A.esc(A.num(r.n))}, ${A.esc(A.fin(c, r.p))}<br>Added this time: <b>${n}</b>. You now have <b>${q}</b>${own.length > 1 ? mix : ''}.${last.box && A.pname(last.who, last.pl) ? `<br>Stored: <b>${A.esc(A.pname(last.who, last.pl))}</b>` : ''}${c.on ? `<br>Printed name: ${A.esc(c.on)}` : ''}</div></div><div class="row" style="margin-bottom:12px"><button class="b" data-s="undo">Undo</button><button class="b" data-s="more">Add another copy</button>${last.had && last.box ? '<button class="b" data-s="owned">Already in my box</button>' : ''}</div>${last.had && last.box ? '<p style="margin-bottom:12px">You had a spare one of these. If this is that same card, tap "Already in my box" so it is not counted twice.</p>' : ''}${F.length > 1 ? `<p style="margin-bottom:8px">Which version is it?</p><div class="row" role="group" aria-label="Version" style="margin-bottom:14px">${F.map((p, i) => `<button class="b fin" data-fin="${i}" aria-pressed="${p === r.p}">${A.esc(A.fin(c, p))}</button>`).join('')}</div>` : ''}${E.length > 1 ? `<p style="margin-bottom:8px">Which picture is on yours? Check the number at the bottom left.</p><div class="hits enp" style="margin-bottom:14px">${E.map((h, i) => `<button data-en="${i}" aria-pressed="${h.c === c}">${img(h.c)}${A.esc(h.s.code)} ${A.esc(A.num(h.c.n).padStart(3, '0'))}</button>`).join('')}</div>` : ''}`;
  }

  /* Japanese cards are priced in euros on Cardmarket, so they are turned into dollars at today's rate */
  let rate = null;
  const usd = () => rate || (rate = fetch('https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD').then(x => x.json()).then(j => { if (!(j.rates?.USD > 0)) throw new Error('rate'); return j.rates.USD; }).catch(e => { rate = null; throw e; }));
  async function japan(s, c, r) {
    const x = await fetch(`https://api.tcgdex.net/v2/ja/cards/${encodeURIComponent(s.t + '-' + c.n)}`); if (!x.ok) return null;
    const j = await x.json(); if (j.name !== c.on) return null;
    const v = CardMatch.finishes(j.variants_detailed).find(f => f.p === r.p)?.v, m = v?.pricing?.cardmarket; if (!m || m.unit !== 'EUR') return null;
    const ok = n => typeof n === 'number' && n > 0, L = ['trend', 'avg30', 'avg'], F = v.type === 'reverse' ? L.map(k => k + '-holo').concat(L) : L, k = F.find(k => ok(m[k]));
    return k ? Math.round(m[k] * await usd() * 100) / 100 : null;
  }

  /* prices from TCGdex */
  async function fetchPrice(r) {
    const s = A.setOf(r), c = A.info(r); if (!s?.t || c.un) return null;
    if (s.l) return s.l === 'ja' ? japan(s, c, r) : null;
    const id = c.tid || (/^\d+$/.test(c.n) ? c.n.padStart(s.z || 0, '0') : c.n), x = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(s.t + '-' + id)}`);
    if (!x.ok) return null;
    const j = await x.json(), plain = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!/Energy/.test(c.name) && plain(j.name).slice(0, 5) !== plain(c.name).slice(0, 5)) return null;
    const hit = CardMatch.finishes(j.variants_detailed).find(f => f.p === r.p);
    if (hit?.v) { const o = Object.values(hit.v.pricing?.tcgplayer || {}).find(o => typeof o?.marketPrice === 'number'); if (o) return o.marketPrice; }
    if (r.p !== 'Normal' && r.p !== 'Reverse Holo') return null;
    const t = { ...(j.pricing?.tcgplayer || {}) }, m = k => t[k]?.marketPrice ?? null;
    const v = /Reverse/.test(r.p) ? m('reverse-holofoil') ?? m('reverse') : m('normal') ?? m('holofoil') ?? m('holo');
    return typeof v === 'number' && isFinite(v) ? v : null;
  }
  async function price({ who, r }) {
    try {
      const v = await fetchPrice(r); if (v === null) return;
      const old = A.box(who), rows = structuredClone(old?.rows || []), x = rows.find(y => A.key(y) === A.key(r)); if (!x) return;
      x.v = v; A.put('boxes', who, { ...old, rows }); A.draw();
    } catch (e) { /* the card stays, without a price */ }
  }
  let pricing = false;
  async function prices() {
    if (pricing) return; const who = A.who, L = A.rows().map(r => ({ ...r })); if (!L.length) return A.toast('No cards to price yet.');
    pricing = true; const got = {}; let i = 0, done = 0, bad = 0;
    try {
      A.toast('Looking up prices…');
      await Promise.all([0, 1, 2, 3].map(async () => { while (i < L.length) { const r = L[i++]; try { const v = await fetchPrice(r); v === null ? bad++ : got[A.key(r)] = v; } catch (e) { bad++; } if (++done % 20 === 0) A.toast(`Prices: ${done} of ${L.length}`); } }));
      const n = Object.keys(got).length; if (!n) return A.toast('Could not reach the price list. Try again later.');
      const old = A.box(who); if (!old) return;
      A.put('boxes', who, { ...old, date: A.today(), rows: old.rows.map(r => A.key(r) in got ? { ...r, v: got[A.key(r)] } : r) }); A.draw();
      A.toast(`Updated ${n} prices.${bad ? ` ${bad} had none, so those kept the old price.` : ''}`);
    } finally { pricing = false; }
  }

  /* camera */
  async function camera() {
    const no = t => { $('cmsg').textContent = t; $('cmsg').hidden = false; $('guide').hidden = true; $('sauto').hidden = true; $('snap').disabled = true; };
    $('cmsg').hidden = true; $('guide').hidden = false; $('sauto').hidden = false; $('snap').disabled = false;
    if (!navigator.mediaDevices?.getUserMedia) return no('This browser cannot open the camera here. Use Photos.');
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
      if (!D.open) return st.getTracks().forEach(t => t.stop());
      stream = st; $('vid').srcObject = st; await $('vid').play().catch(() => {});
    } catch (e) { no(e.name === 'NotAllowedError' ? 'Camera access is off. Allow it in Settings, or use Photos.' : 'No camera found. Use Photos.'); }
  }
  function stop() { stream?.getTracks().forEach(t => t.stop()); stream = null; $('vid').srcObject = null; }
  function frame(w) {
    const v = $('vid'), b = v.getBoundingClientRect(), g = $('guide').getBoundingClientRect(), k = Math.max(b.width / v.videoWidth, b.height / v.videoHeight);
    const ox = (v.videoWidth * k - b.width) / 2, oy = (v.videoHeight * k - b.height) / 2, c = document.createElement('canvas');
    c.width = w || Math.round(g.width / k); c.height = w ? Math.round(w * g.height / g.width) : Math.round(g.height / k);
    c.getContext('2d', { willReadFrequently: !!w }).drawImage(v, (g.left - b.left + ox) / k, (g.top - b.top + oy) / k, g.width / k, g.height / k, 0, 0, c.width, c.height); return c;
  }
  const work = async f => { if (busy) return; busy = true; $('snap').disabled = true; try { await f(); } catch (e) { say('The card reader could not start. Check your internet connection and try again.'); } finally { busy = false; $('snap').disabled = !stream; } };
  const snap = () => { $('sask').hidden = true; if ($('vid').videoWidth) { const c = frame(); wipe(); eye.seen(); work(() => look(c, c.width, c.height, true)); } };

  /* auto scan: watches the frame and takes the picture once a card is held still and in focus.
     It waits for the card to change before the next one, so one card is not read over and over. */
  let auto = false, timer = 0; const AUTO = 'auto-scan', W0 = 24, H0 = 33;
  const eye = (() => {
    let prev = null, now = null, ref = null, still = 0, tries = 0, S = [];
    const avg = a => a.reduce((t, v) => t + v, 0) / a.length;
    /* a tiny grey copy, so noise and small hand shakes do not matter; evened out so a light change does not either */
    function small(G, w, h) {
      const t = new Float32Array(W0 * H0), n = new Float32Array(W0 * H0);
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const i = (y * H0 / h | 0) * W0 + (x * W0 / w | 0); t[i] += G[y * w + x]; n[i]++; }
      for (let i = 0; i < t.length; i++) t[i] /= n[i] || 1; const m = avg(t); return t.map(v => v - m);
    }
    const like = (a, b) => { let x = 0, y = 0, z = 0; for (let i = 0; i < a.length; i++) { x += a[i] * b[i]; y += a[i] * a[i]; z += b[i] * b[i]; } return x / Math.sqrt(y * z || 1); };
    /* fine detail compared with broad detail: high when in focus, low when blurry, whatever the card */
    function sharp(G, w, h) {
      let a = 0, b = 0;
      for (let y = 2; y < h - 2; y += 2) for (let x = 2; x < w - 2; x++) { const i = y * w + x; a += Math.abs(2 * G[i] - G[i - 1] - G[i + 1]); b += Math.abs(G[i + 2] - G[i - 2]); }
      return a / (b || 1);
    }
    function measure() {
      const c = frame(420), w = c.width, h = c.height, p = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, G = new Float32Array(w * h);
      for (let i = 0; i < G.length; i++) G[i] = (p[i * 4] * 77 + p[i * 4 + 1] * 150 + p[i * 4 + 2] * 29) >> 8;
      const t = small(G, w, h); return { t, s: sharp(G, w, h), move: prev ? avg(t.map((v, i) => Math.abs(v - prev[i]))) : 99, bold: avg(t.map(Math.abs)) };
    }
    function tick() {
      if (!D.open || !auto || busy || document.hidden || !$('vid').videoWidth) return;
      const m = measure(); prev = now = m.t; eye.last = m;
      if (ref && like(m.t, ref) < .75) { ref = null; tries = 0; S = []; }
      if (pan.classList.contains('cf') || !$('sask').hidden || queue.length || $('sq').value || $('sout').querySelector('[data-hit]') || document.activeElement === $('sq') || ref) { still = 0; return; }
      still = m.move < 5 ? still + 1 : Math.min(still, 0); S.push(m.s); if (S.length > 4) S.shift();
      if (still < 3 || m.bold < 8 || m.s < .3 || m.s < .93 * Math.max(...S)) return;
      const at = m.t, c = frame(); still = 0; $('guide').classList.add('on');
      work(async () => {
        const ok = await look(c, c.width, c.height, true, ++tries); $('guide').classList.remove('on');
        if (ok || tries > 1) { ref = at; tries = 0; if (!ok) say('Could not read that. Move closer, avoid glare, or tap Take picture.'); } else say('Hold the card still.');
      }).finally(() => $('guide').classList.remove('on'));
    }
    return { tick, again() { ref = null; tries = 0; still = -4; S = []; }, seen() { ref = now; tries = 0; } };
  })();
  function watch(on, tell) {
    auto = on; $('sauto').setAttribute('aria-pressed', on); clearInterval(timer); eye.again();
    if (on && D.open) timer = setInterval(eye.tick, 250);
    if (tell) { try { localStorage.setItem(AUTO, on ? '1' : ''); } catch (e) {} say(on ? ($('sask').hidden ? 'Auto scan is on. Fill the frame with one card and hold still.' : 'Auto scan is on. Pick a container below to start.') : 'Auto scan is off. Tap Take picture for each card.'); }
  }
  const wasAuto = () => { try { return !!localStorage.getItem(AUTO); } catch (e) { return false; } };
  let queue = [];
  const next = () => work(async () => { while (queue.length) { const f = queue.shift(); let b; try { b = await createImageBitmap(f); } catch (e) { say('That picture could not be opened.'); continue; } await look(b, b.width, b.height, false); break; } });

  function tongue() { $('slang').value = lang; }
  async function speak(g) {
    if (g === 'zh' && !A.cnReady()) delete IX.zh; lang = g; tongue(); try { localStorage.setItem(KEY, g); } catch (e) {} wipe(); last = null; const L = { en: 'English', ja: 'Japanese', zh: 'Chinese' }[g]; say(`Getting ready for ${L} cards…${g === 'zh' ? ' The first time takes a minute.' : ''}`);
    try { await index(g); await (g === 'en' ? ready() : ready2(g)); if (lang === g) { say(`Ready for ${L} cards.`); if ($('sq').value) type(); } } catch (e) { if (lang === g) say('Could not load those cards. Check your internet connection and try again.'); }
  }
  try { const g = localStorage.getItem(KEY); if (g === 'ja' || g === 'zh') lang = g; } catch (e) {}
  /* where cards go: a person's box, or a deck, which puts them in the box too */
  function aim() {
    const P = A.people(), v = dk ? A.who + '|' + dk : A.who + '|';
    $('swho').innerHTML = P.map(([i, n]) => `<optgroup label="${A.esc(n)}">${[['', `For ${n}`], ...A.decks(i).map(([k, t]) => [k, `Deck: ${t}`]), ['+', `New deck for ${n}`]].map(([k, t]) => `<option value="${A.esc(i + '|' + k)}">${A.esc(t)}</option>`).join('')}</optgroup>`).join('');
    $('swho').value = v; shelf();
  }
  /* which container the cards are going into; it stays put until changed or the app closes */
  function shelf() {
    const L = A.places(A.who); if (!L.some(x => x.id === spot[A.who])) spot[A.who] = '';
    $('splace').innerHTML = `<option value="">No container</option>${L.map(x => `<option value="${A.esc(x.id)}">In: ${A.esc(x.name)}</option>`).join('')}<option value="+">New container</option>`;
    $('splace').value = spot[A.who];
  }
  /* asked each time the scanner opens, so cards land in the right container from the first one */
  function ask(name) {
    const L = A.places(A.who), box = $('sask'); box.hidden = false;
    box.innerHTML = name ? '<p>What is this box or tin called?</p><div class="sfind"><input id="snew" type="text" maxlength="40" placeholder="Pink Pikachu tin" aria-label="Container name"><button class="b go" data-s="newplace">Save</button></div>'
      : `<p>Which container are these cards going in?</p><div class="row">${L.map(x => `<button class="b" data-in="${A.esc(x.id)}">${A.esc(x.name)}</button>`).join('')}<button class="b" data-in="+">New container</button><button class="b" data-in="">No container</button></div>`;
    if (name) $('snew').focus();
  }
  function stow(id) { $('sask').hidden = true; spot[A.who] = id; shelf(); say(id ? `Every card you scan now goes in ${A.pname(A.who, id)}.` : 'These cards will have no container.'); }
  async function open(to = null) {
    added = 0; tally = {}; queue = []; last = null; wipe(); $('sq').value = ''; D.showModal(); dk = to; aim(); say(dk ? 'Cards go into this deck and the box. Fill the frame with one card.' : 'Fill the frame with one card and hold still.');
    ask(); camera(); tongue(); watch(wasAuto()); if (auto) say('Auto scan is on. Pick a container below to start.'); try { await index(); await ready(); if (lang !== 'en') await ready2(lang); } catch (e) { if (D.open) { say('The card reader could not load. You can still type a name.'); } }
  }
  async function type() {
    const q = $('sq').value.trim().toLowerCase(); if (q.length < 2) return; const I = await index();
    const w = q.split(/\s+/), L = I.all.filter(a => { const t = `${a.c.name} ${a.c.on || ''} ${setCode(a.s)} ${CardMatch.num(a.c.n)} ${a.s.name}`.toLowerCase(), T = t.split(/\s+/); return w.every(x => /^\d+(\/\d+)?$/.test(x) ? T.includes(CardMatch.num(x.split('/')[0])) : t.includes(x)); }).slice(0, 40);
    choose(L, L.length ? 'Tap your card.' : 'No card matches that.');
  }
  D.addEventListener('close', () => { stop(); queue = []; wipe(); clearInterval(timer); });
  D.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); const s = b.dataset.s;
    if (b.dataset.hit) { $('sask').hidden = $('sask').hidden || !!hits.scan; offer(hits, +b.dataset.hit, hits.scan); }
    else if (pend && s === 'add') confirm();
    else if (s === 'no') refuse();
    else if (pend && b.dataset.pv) offer(pend.L, pend.i, pend.scan, A.fins(pend.L[pend.i].c, pend.p)[b.dataset.pv]);
    else if (pend && b.dataset.po) offer(pend.L, +b.dataset.po, pend.scan);
    else if (pend && b.dataset.pe) { const h = prints(pend.L[pend.i].c)[b.dataset.pe]; let L = pend.L, i = L.findIndex(x => x.c === h.c); if (i < 0) { L = [...L, h]; i = L.length - 1; } offer(L, i, pend.scan); }
    else if (s === 'auto') watch(!auto, true);
    else if (s === 'newplace') { const id = A.addPlace(A.who, $('snew').value); if (!id) return $('snew').focus(); stow(id); }
    else if (b.dataset.in !== undefined) b.dataset.in === '+' ? ask(true) : stow(b.dataset.in);
    else if (s === 'close') D.close(); else if (s === 'snap') snap();
    else if (s === 'undo' && last) { back(last); added--; last = null; $('sout').innerHTML = ''; say('Removed.'); }
    else if (s === 'more' && last) { const had = !!last.to && A.spare(last.who, last.r) > 0; last.d = Date.now(); change(last.who, last.r, 1, null, last.pl); tick1(last.who, last.r, 1); if (last.to) { A.deckAdd(last.to, last.r, 1); A.draw(); } last.had = had; last.box = true; added++; shown(); }
    else if (s === 'owned' && last?.box) { change(last.who, last.r, -1, last.d, last.pl); tick1(last.who, last.r, -1); last.box = false; shown(); }
    else if (b.dataset.fin && last) { const o = last, p = A.fins(o.c, o.r.p)[b.dataset.fin]; if (p !== o.r.p) { back(o); added--; add(o.c, o.s, p, o.who, o.to, o.pl); } }
    else if (b.dataset.en && last) { const o = last, h = prints(o.c)[b.dataset.en]; if (h && h.c !== o.c) { back(o); added--; add(h.c, h.s, 'Normal', o.who, o.to, o.pl); } }
    else if (s === 'energy') choose(await eight(), 'Tap the Energy type to add one.');
  });
  $('swho').addEventListener('change', e => {
    const [p, k] = e.target.value.split('|'); const other = p !== A.who; if (other) { A.pick(p); ask(); } dk = k === '+' ? A.makeDeck(p) : k || null; A.draw(); aim();
    if (pend) offer(pend.L, pend.i, pend.scan, pend.p); else say(dk ? `Cards go into ${A.deck(dk).name} and ${A.name}'s box.` : `Now adding to ${A.name}.`);
  });
  $('splace').addEventListener('change', e => {
    if (e.target.value !== '+') return stow(e.target.value);
    shelf(); ask(true);
  });
  $('slang').addEventListener('change', e => speak(e.target.value));
  D.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'snew') D.querySelector('[data-s=newplace]').click(); });
  $('sq').addEventListener('input', type);
  $('sfile').addEventListener('change', e => { queue.push(...e.target.files); e.target.value = ''; wipe(); next(); });
  window.Scan = { eye, open, prices, identify, sure, price: (who, r) => price({ who, r }) };
}
