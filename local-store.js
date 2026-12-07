// Local browser storage adapter replacing Claude's artifact database.
// Stores each collection in localStorage on this device (with in-memory fallback)
// and syncs updates immediately in-tab and across tabs on the same origin.
(function () {
  "use strict";

  const PREFIX = "sdf_v1_";
  const mem = Object.create(null);
  const subs = Object.create(null); // collection -> Set<fn>

  function clone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }

  function hasLocalStorage() {
    try {
      const k = PREFIX + "__probe__";
      window.localStorage.setItem(k, "1");
      window.localStorage.removeItem(k);
      return true;
    } catch (e) {
      return false;
    }
  }

  const persistent = hasLocalStorage();

  function readCol(name) {
    if (persistent) {
      try {
        const raw = window.localStorage.getItem(PREFIX + name);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
      } catch (e) {
        return {};
      }
    }
    return clone(mem[name] || {});
  }

  function writeCol(name, obj) {
    if (persistent) {
      window.localStorage.setItem(PREFIX + name, JSON.stringify(obj));
    } else {
      mem[name] = clone(obj);
    }
    notify(name);
  }

  function notify(name) {
    const set = subs[name];
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(); } catch (e) {}
    }
  }

  window.addEventListener("storage", function (e) {
    if (!e.key || !e.key.startsWith(PREFIX)) return;
    notify(e.key.slice(PREFIX.length));
  });

  function makeDocSnap(colName, id) {
    const all = readCol(colName);
    const has = Object.prototype.hasOwnProperty.call(all, id);
    return {
      id: id,
      exists: has,
      metadata: { fromCache: false },
      data: function () { return has ? clone(all[id]) : undefined; },
    };
  }

  function makeColSnap(colName) {
    const all = readCol(colName);
    const docs = Object.keys(all).map(function (id) {
      return {
        id: id,
        exists: true,
        data: function () { return clone(all[id]); },
      };
    });
    return { docs: docs, metadata: { fromCache: false } };
  }

  function subscribe(colName, fn) {
    if (!subs[colName]) subs[colName] = new Set();
    subs[colName].add(fn);
    setTimeout(fn, 0);
    return function () { subs[colName].delete(fn); };
  }

  function makeDocRef(colName, id) {
    return {
      id: id,
      get: async function () { return makeDocSnap(colName, id); },
      set: async function (v) {
        const all = readCol(colName);
        all[id] = clone(v);
        writeCol(colName, all);
      },
      update: async function (v) {
        const all = readCol(colName);
        all[id] = Object.assign({}, all[id] || {}, clone(v));
        writeCol(colName, all);
      },
      delete: async function () {
        const all = readCol(colName);
        delete all[id];
        writeCol(colName, all);
      },
      onSnapshot: function (ok) {
        return subscribe(colName, function () { ok(makeDocSnap(colName, id)); });
      },
    };
  }

  function makeColRef(colName) {
    return {
      doc: function (id) { return makeDocRef(colName, id); },
      add: async function (v) {
        const id = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        const all = readCol(colName);
        all[id] = clone(v);
        writeCol(colName, all);
        return { id: id };
      },
      onSnapshot: function (ok) {
        return subscribe(colName, function () { ok(makeColSnap(colName)); });
      },
    };
  }

  const db = {
    collection: makeColRef,
    doc: function (path) {
      const parts = String(path || "").split("/");
      return makeDocRef(parts[0], parts.slice(1).join("/"));
    },
  };

  window.LocalDogStore = {
    persistent: persistent,
    getDb: function () { return db; },
  };
})();
