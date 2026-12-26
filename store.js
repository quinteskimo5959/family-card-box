/* Keeps the cards on this device, in the browser's storage. The first time it opens, it starts from family.json. */
{
  const KEY = 'family-card-box', subs = [];
  let data = null;
  const snap = c => ({ docs: Object.entries(data[c] || {}).map(([id, d]) => ({ id, exists: true, data: () => d })) });
  const keep = () => localStorage.setItem(KEY, JSON.stringify(data));
  async function start() {
    try {
      const old = localStorage.getItem(KEY);
      if (old) data = JSON.parse(old);
      else {
        try { data = await (await fetch('family.json', { cache: 'no-store' })).json(); }
        catch (e) { data = {}; }
        const { people = {}, boxes = {}, decks = {} } = data;
        data = { people, boxes, decks };
        keep();
      }
    } catch (e) { return null; }
    navigator.storage?.persist?.().catch(() => {});
    const write = (path, d) => {
      const [c, id] = path.split('/'), before = data[c]?.[id];
      data[c] = data[c] || {};
      if (d === null) delete data[c][id]; else data[c][id] = structuredClone(d);
      try { keep(); } catch (e) { if (before) data[c][id] = before; else delete data[c][id]; throw e; }
      subs.forEach(([n, f]) => n === c && f(snap(c)));
    };
    /* another tab on the same device changed something */
    addEventListener('storage', e => { if (e.key === KEY && e.newValue) { data = JSON.parse(e.newValue); subs.forEach(([n, f]) => f(snap(n))); } });
    return {
      collection: c => ({ onSnapshot: f => { subs.push([c, f]); setTimeout(() => f(snap(c))); } }),
      doc: path => ({ set: async d => write(path, d), delete: async () => write(path, null) })
    };
  }
  let once;
  window.claude = { use: async n => n === 'db' ? (once = once || start()) : null };
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
