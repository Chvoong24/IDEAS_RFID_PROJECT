/* Storage layer. Every screen talks to MS.store only. Today it is the tablet's IndexedDB;
   a self-hosted version replaces this one file with a server-backed implementation of the same methods. */
(function () {
  const DB = 'makerspace-reporting', VER = 3;
  const DATA = ['stations', 'categories', 'items', 'locations', 'reports'];
  let dbp;
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, VER);
      r.onupgradeneeded = () => {
        const db = r.result;
        // v1 (machines/groups) was never deployed; drop it if a test copy exists.
        ['groups', 'machines'].forEach(n => { if (db.objectStoreNames.contains(n)) db.deleteObjectStore(n); });
        DATA.forEach(n => { if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' }); });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('Close other tabs running this app, then reload.'));
    });
    return dbp;
  }
  MS.store = {
    DATA,
    async getAll(name) { const db = await open(); return req(db.transaction(name).objectStore(name).getAll()); },
    async put(name, obj) { const db = await open(); const t = db.transaction(name, 'readwrite'); t.objectStore(name).put(obj); return done(t); },
    async putMany(name, arr) { const db = await open(); const t = db.transaction(name, 'readwrite'); arr.forEach(o => t.objectStore(name).put(o)); return done(t); },
    async getMeta(key) { const db = await open(); const r = await req(db.transaction('meta').objectStore('meta').get(key)); return r ? r.value : undefined; },
    async setMeta(key, value) { const db = await open(); const t = db.transaction('meta', 'readwrite'); t.objectStore('meta').put({ key, value }); return done(t); },
    // Replace whole stores in one transaction (restore from backup; asset list update).
    async replaceAll(data, names) {
      names = names || DATA;
      const db = await open(); const t = db.transaction(names, 'readwrite');
      names.forEach(n => { const s = t.objectStore(n); s.clear(); (data[n] || []).forEach(o => s.put(o)); });
      return done(t);
    },
    async persist() { try { return navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch (e) { return false; } },
  };
})();
