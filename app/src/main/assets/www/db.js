// Armazenamento local (IndexedDB) — tudo fica dentro do tablet, funciona offline.
const DB = (() => {
  let db;
  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('cifras-missa', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('songs', { keyPath: 'id' });   // {id, title, cats:[], createdAt}
        d.createObjectStore('pdfs');                        // id -> ArrayBuffer
        d.createObjectStore('masses', { keyPath: 'id' });  // {id, name, date, moments:[{name, songs:[id]}]}
        d.createObjectStore('meta');                        // 'categories' -> [..]
      };
      r.onsuccess = () => { db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  }
  function tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      const req = fn(s);
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  return {
    open,
    all: (store) => tx(store, 'readonly', s => s.getAll()),
    get: (store, key) => tx(store, 'readonly', s => s.get(key)),
    put: (store, val, key) => tx(store, 'readwrite', s => key === undefined ? s.put(val) : s.put(val, key)),
    del: (store, key) => tx(store, 'readwrite', s => s.delete(key)),
  };
})();

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
