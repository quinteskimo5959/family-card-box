/* Mainland Chinese cards. Their list is read straight from its own page at github.com/duanxr/PTCG-CHS-Datasets
   (non-commercial use, no redistribution), so none of it is stored in this project. Each device keeps its own trimmed copy. */
(() => {
  const RAW = 'https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/main/', BOX = 'mainland-cards', KEY = 'cards-1', TY = ['', 'G', 'R', 'W', 'L', 'P', 'F', 'D', 'M', 'Y', 'N', 'C'];
  const none = x => !x || x === 'none' ? '' : x, num = n => String(n ?? '').replace(/^0+(?=.)/, '');
  const tidy = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null && !(Array.isArray(v) && !v.length)));
  function build(J, L) {
    return J.collections.filter(c => c.commodityCode && c.cards?.length).map(col => {
      const by = new Map();
      for (const x of col.cards) {
        const d = x.details || {}, raw = String(d.collectionNumber || x.id).trim(), m = raw.match(/^([\d ]+)\/(\d+)$/), n = m ? m[1].replace(/ /g, '') : raw.split('/')[0], on = String(d.cardName || x.name).trim();
        const url = x.image ? RAW + x.image : '', same = by.get(num(n)), star = +d.special_shiny_type || 0;
        /* the same card printed with a star or two beside its rarity is a foil version of it */
        if (same && same.on === on) { const v = star ? `Foil ${'★'.repeat(Math.min(star, 9))}` : `Version ${same.fi.length + 1}`; if (!same.fi.includes(v)) { same.fi.push(v); same.iu[v] = url; } continue; }
        const at = L.m[x.id], tw = at >= 0 ? L.e[at] : null, name = tw ? tw.slice(tw.indexOf('|') + 1) : at < 0 ? L.n[-1 - at] : null, s = d.cardType === '1' ? 'P' : d.cardType === '2' ? 'T' : 'E', basic = /^Basic /.test(name || '');
        const text = tw || basic ? undefined : (d.abilityItemList || []).filter(a => none(a.abilityName)).map(a => tidy({ n: a.abilityName, c: String(none(a.abilityCost)).split(',').map(c => TY[+c] || '').join(''), d: none(a.abilityDamage), x: none(a.abilityText) }));
        const c = tidy({ n: by.has(num(n)) ? `${n}-${x.id}` : n, o: m ? +m[2] : undefined, name: name || on, on, s, t: s === 'E' && basic ? ['Basic'] : s === 'P' ? [{ 1: 'Stage 1', 2: 'Stage 2' }[String(d.evolveText || '')[0]] || 'Basic'] : undefined, hp: +d.hp || undefined, ty: TY[+d.attribute] || undefined, at: text, ru: tw || basic ? undefined : [none(d.ruleText)].filter(Boolean),
          rc: d.retreatCost || undefined, ra: d.rarityText === '无标记' ? undefined : d.rarityText, ar: (d.illustratorName || []).join(', '), img: url, tw: tw ? tw.slice(0, tw.indexOf('|')) : undefined, oa: (d.abilityItemList || []).map(a => none(a.abilityName)).join(' ').trim(), tr: tw || basic ? 2 : name ? 1 : 0 });
        c.fi = ['Normal']; c.iu = {}; by.set(num(c.n), c);
      }
      const cards = [...by.values()]; for (const c of cards) if (c.fi.length < 2) delete c.iu;
      return { id: 'cn-' + col.commodityCode, code: col.commodityCode.toUpperCase() + ' CN', name: `Chinese ${col.commodityCode} ${col.name}`, date: String(col.salesDate || '').replace(/-/g, '/'), n: cards.length, t: col.commodityCode, l: 'cn', cards };
    });
  }
  let once = null;
  window.Mainland = {
    host: RAW,
    load: v => once || (once = (async () => {
      const box = await caches.open(BOX).catch(() => null), had = await box?.match(KEY); if (had) return had.json();
      const [J, L] = await Promise.all([fetch(RAW + 'ptcg_chs_infos.json').then(r => { if (!r.ok) throw new Error('list'); return r.json(); }), fetch('data/cn-links.json?v=' + v).then(r => r.json())]);
      const S = build(J, L); await box?.put(KEY, new Response(JSON.stringify(S), { headers: { 'content-type': 'application/json' } })).catch(() => {}); return S;
    })().catch(e => { once = null; throw e; }))
  };
})();
