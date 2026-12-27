/* Reads cards with the camera, adds them to the open box, and looks up prices. */
{
  const $ = i => document.getElementById(i), A = window.App, D = $('scan'), OCR = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let ix = null, reader = null, stream = null, busy = false, last = null, added = 0, hits = [];
  const say = t => { $('smsg').textContent = t; };
  const img = (c, small = 1) => { const u = A.pic(c, small); return u ? `<img alt="" loading="lazy" src="${A.esc(u)}">` : '<i></i>'; };
  const setCode = s => s.code || s.id.toUpperCase();

  /* getting ready */
  const index = async () => ix || (ix = await A.all().then(({ sets, cards }) => CardMatch.build(sets, cards)));
  const script = src => new Promise((ok, no) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = () => { e.remove(); no(new Error('load')); }; document.head.append(e); });
  const ready = () => reader || (reader = (async () => {
    if (!window.Tesseract) await script(OCR);
    const w = await Tesseract.createWorker('eng');
    await w.setParameters({ tessedit_pageseg_mode: '11' });
    return w;
  })().catch(e => { reader = null; throw e; }));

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
  const sure = ([a, b]) => !!a && (a.exact ? a.sc > 5 && (!b || a.sc - b.sc >= 2.5) : a.sc > 8 && (!b || a.sc - b.sc >= 3.5));
  async function identify(src, W, H, framed) {
    const w = await ready(), t = async (b, px, m) => (await w.recognize(cut(src, W, H, b, px, m))).data.text, all = [0, 0, 1, 1], I = await index();
    if (!framed) { const text = await t(all, 1800, 'dark') + '\n' + await t(all, 1800), corner = text + '\n' + await t(all, 1800, 'light'); return CardMatch.find(I, { text, corner }, 12); }
    const N = [.08, .02, .8, .12], K = [.03, .9, .42, .985], name = await t(N, 700, 'dark') + '\n' + await t(N, 1200, 'dark'), corner = [await t(K, 1300), await t(K, 800, 'light'), await t(K, 800, 'dark')].join('\n');
    const quick = CardMatch.find(I, { name, corner }, 12); if (sure(quick)) return quick;
    return CardMatch.find(I, { name, corner, text: await t(all, 1100) }, 12);
  }
  async function look(src, W, H, framed) {
    say('Reading the card…');
    const got = await identify(src, W, H, framed), [a] = got;
    if (sure(got)) { add(a.c, a.s); return true; }
    choose(got, got.energy ? 'That looks like basic Energy. Which type?' : got.length ? 'Which one is it?' : 'Could not read that one. Move closer, avoid glare, or type the name.'); return false;
  }

  /* results */
  function choose(L, text) {
    hits = L; say(text); last = null;
    $('sout').innerHTML = L.length ? `<div class="hits">${L.map((h, i) => `<button data-hit="${i}">${img(h.c)}${A.esc(h.c.name)}<br>${A.esc(setCode(h.s))} ${A.esc(A.num(h.c.n))}</button>`).join('')}</div>` : '';
  }
  function change(who, r, n) {
    const old = A.box(who) || {}, rows = structuredClone(old.rows || []), k = A.key(r), i = rows.findIndex(x => A.key(x) === k);
    if (i >= 0) { rows[i].q += n; if (rows[i].q < 1) rows.splice(i, 1); } else if (n > 0) rows.push({ ...r, q: n });
    A.put('boxes', who, { ...old, rows, date: old.date || A.today() }); A.draw();
  }
  function add(c, s, p = 'Normal') {
    const who = A.who, r = { c: setCode(s), sn: s.name, n: c.n, nm: c.name, p, v: null };
    const have = A.rows().find(x => A.key(x) === A.key(r)); if (have) r.v = have.v ?? null;
    change(who, r, 1); added++; last = { who, r, c, s }; shown(); if (r.v === null) price(last);
  }
  function shown() {
    const { r, c } = last, q = A.box(last.who)?.rows.find(x => A.key(x) === A.key(r))?.q || 0, F = A.fins(c, r.p);
    say(`${added} added this time.`);
    $('sout').innerHTML = `<div class="got">${img(c)}<div><b>Added ${A.esc(c.name)}</b><br>${A.esc(r.c)} ${A.esc(A.num(r.n))}, ${A.esc(A.fin(c, r.p))}. You have ${q}.</div></div>${F.length > 1 ? `<p style="margin-bottom:8px">Which version is it?</p><div class="row" role="group" aria-label="Version" style="margin-bottom:14px">${F.map((p, i) => `<button class="b fin" data-fin="${i}" aria-pressed="${p === r.p}">${A.esc(A.fin(c, p))}</button>`).join('')}</div>` : ''}<div class="row" style="margin-bottom:12px"><button class="b" data-s="undo">Undo</button><button class="b" data-s="more">Add another copy</button></div>`;
  }

  /* prices from TCGdex */
  async function fetchPrice(r) {
    const s = A.setOf(r), c = A.info(r); if (!s?.t || c.un) return null;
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
    const no = t => { $('cmsg').textContent = t; $('cmsg').hidden = false; $('guide').hidden = true; $('snap').disabled = true; };
    $('cmsg').hidden = true; $('guide').hidden = false; $('snap').disabled = false;
    if (!navigator.mediaDevices?.getUserMedia) return no('This browser cannot open the camera here. Use Choose photos.');
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
      if (!D.open) return st.getTracks().forEach(t => t.stop());
      stream = st; $('vid').srcObject = st; await $('vid').play().catch(() => {});
    } catch (e) { no(e.name === 'NotAllowedError' ? 'Camera access is off. Allow it in Settings, or use Choose photos.' : 'No camera found. Use Choose photos.'); }
  }
  function stop() { stream?.getTracks().forEach(t => t.stop()); stream = null; $('vid').srcObject = null; }
  function frame() {
    const v = $('vid'), b = v.getBoundingClientRect(), g = $('guide').getBoundingClientRect(), k = Math.max(b.width / v.videoWidth, b.height / v.videoHeight);
    const ox = (v.videoWidth * k - b.width) / 2, oy = (v.videoHeight * k - b.height) / 2, c = document.createElement('canvas');
    c.width = Math.round(g.width / k); c.height = Math.round(g.height / k);
    c.getContext('2d').drawImage(v, (g.left - b.left + ox) / k, (g.top - b.top + oy) / k, c.width, c.height, 0, 0, c.width, c.height); return c;
  }
  const work = async f => { if (busy) return; busy = true; $('snap').disabled = true; try { await f(); } catch (e) { say('The card reader could not start. Check your internet connection and try again.'); } finally { busy = false; $('snap').disabled = !stream; } };
  const snap = () => { if ($('vid').videoWidth) { const c = frame(); $('sout').innerHTML = ''; work(() => look(c, c.width, c.height, true)); } };
  let queue = [];
  const next = () => work(async () => { while (queue.length) { const f = queue.shift(); let b; try { b = await createImageBitmap(f); } catch (e) { say('That picture could not be opened.'); continue; } if (!await look(b, b.width, b.height, false)) break; } });

  async function open() {
    added = 0; queue = []; last = null; $('sout').innerHTML = ''; $('sq').value = ''; D.showModal(); say(`Adding to ${A.name}. Fill the frame with one card and hold still.`);
    camera(); try { await index(); await ready(); } catch (e) { if (D.open) say('The card reader could not load. You can still type a name.'); }
  }
  async function type() {
    const q = $('sq').value.trim().toLowerCase(); if (q.length < 2) return; await index();
    const w = q.split(/\s+/), L = ix.all.filter(a => { const t = `${a.c.name} ${setCode(a.s)} ${CardMatch.num(a.c.n)} ${a.s.name}`.toLowerCase(), T = t.split(/\s+/); return w.every(x => /^\d+(\/\d+)?$/.test(x) ? T.includes(CardMatch.num(x.split('/')[0])) : t.includes(x)); }).slice(0, 40);
    choose(L, L.length ? 'Tap the card to add it.' : 'No card matches that.');
  }
  D.addEventListener('close', () => { stop(); queue = []; });
  D.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); const s = b.dataset.s;
    if (b.dataset.hit) { const h = hits[b.dataset.hit]; add(h.c, h.s); $('sq').value = ''; if (queue.length) next(); }
    else if (s === 'close') D.close(); else if (s === 'snap') snap();
    else if (s === 'undo' && last) { change(last.who, last.r, -1); added--; last = null; $('sout').innerHTML = ''; say('Removed.'); }
    else if (s === 'more' && last) { change(last.who, last.r, 1); added++; shown(); }
    else if (b.dataset.fin && last) { const o = last, p = A.fins(o.c, o.r.p)[b.dataset.fin]; if (p !== o.r.p) { change(o.who, o.r, -1); added--; add(o.c, o.s, p); } }
    else if (s === 'energy') { await index(); choose(ix.all.filter(a => a.s.id === 'mee' && +a.c.n <= 8), 'Tap the Energy type to add one.'); }
  });
  $('sq').addEventListener('input', type);
  $('sfile').addEventListener('change', e => { queue.push(...e.target.files); e.target.value = ''; $('sout').innerHTML = ''; next(); });
  window.Scan = { open, prices, identify, sure, price: (who, r) => price({ who, r }) };
}
