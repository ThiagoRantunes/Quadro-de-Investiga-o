"use strict";

// Quadros ficam no IndexedDB do navegador (aguenta fotos grandes).
// Se o IndexedDB não estiver disponível, cai para o localStorage.
const Store = {
  db: null,
  fallback: false,
  LS_KEY: "quadroInvestigacao.boards",

  open() {
    return new Promise((resolve) => {
      let req;
      try {
        req = indexedDB.open("quadro-investigacao", 1);
      } catch {
        Store.fallback = true;
        return resolve();
      }
      req.onupgradeneeded = () => req.result.createObjectStore("boards", { keyPath: "id" });
      req.onsuccess = () => { Store.db = req.result; resolve(); };
      req.onerror = () => { Store.fallback = true; resolve(); };
    });
  },

  _store(mode) {
    return Store.db.transaction("boards", mode).objectStore("boards");
  },
  _wrap(req) {
    return new Promise((res, rej) => {
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  },
  _lsAll() {
    try { return JSON.parse(localStorage.getItem(Store.LS_KEY)) || {}; } catch { return {}; }
  },
  _lsSave(all) {
    localStorage.setItem(Store.LS_KEY, JSON.stringify(all));
  },

  async all() {
    if (Store.fallback) return Object.values(Store._lsAll());
    return Store._wrap(Store._store("readonly").getAll());
  },
  async get(id) {
    if (Store.fallback) return Store._lsAll()[id] || null;
    return Store._wrap(Store._store("readonly").get(id));
  },
  async put(board) {
    if (Store.fallback) {
      const all = Store._lsAll();
      all[board.id] = board;
      Store._lsSave(all);
      return;
    }
    return Store._wrap(Store._store("readwrite").put(board));
  },
  async del(id) {
    if (Store.fallback) {
      const all = Store._lsAll();
      delete all[id];
      Store._lsSave(all);
      return;
    }
    return Store._wrap(Store._store("readwrite").delete(id));
  },
};

function newBoardRecord(name) {
  const now = Date.now();
  return {
    id: uid(),
    name: name || "Novo caso",
    created: now,
    updated: now,
    theme: "cork",
    camera: null,
    objects: [],
    strings: [],
    holes: [],
    images: {},
    thumb: null,
  };
}
