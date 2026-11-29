// Armazenamento local (IndexedDB): cópia dos dados do utilizador para uso offline e fila de ações.
const DB = 'fisiostudio'; let dbp;
function db() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction(store, mode); const s = t.objectStore(store); const out = fn(s);
    t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error);
  }));
}
export const kv = {
  get: (k) => tx('kv', 'readonly', (s) => s.get(k)),
  set: (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k)),
  del: (k) => tx('kv', 'readwrite', (s) => s.delete(k)),
};
export const queue = {
  add: (op) => tx('queue', 'readwrite', (s) => s.add(op)),
  all: () => tx('queue', 'readonly', (s) => s.getAll()),
  remove: (id) => tx('queue', 'readwrite', (s) => s.delete(id)),
};
/** Apaga tudo o que está guardado neste dispositivo (ao sair ou apagar a conta). */
export async function wipeLocal() {
  await tx('kv', 'readwrite', (s) => s.clear());
  await tx('queue', 'readwrite', (s) => s.clear());
  if ('caches' in window) await caches.delete('videos-v1');
}
