// Art packs (#531): the player's pack, kept in the browser's IndexedDB so it survives a restart. The page
// (tools/art-pack.mjs) writes it and the service worker (tools/art-pack-worker.mjs) reads it.

const name = "por-art-pack";

function open() {
  return new Promise((done, failed) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("files");
      request.result.createObjectStore("meta");
    };
    request.onsuccess = () => done(request.result);
    request.onerror = () => failed(request.error);
  });
}

function run(store, mode, work) {
  return open().then((db) => new Promise((done, failed) => {
    const transaction = db.transaction(store, mode);
    const result = work(transaction.objectStore(store));
    transaction.oncomplete = () => { db.close(); done(result instanceof IDBRequest ? result.result : undefined); };
    transaction.onerror = () => { db.close(); failed(transaction.error); };
  }));
}

/** The pack's picture for an art key, when the pack is on and has one. */
export async function packPicture(key) {
  const enabled = await run("meta", "readonly", (meta) => meta.get("enabled"));
  return enabled ? run("files", "readonly", (files) => files.get(key)) : undefined;
}

/** The pack's keys and whether it is on. */
export async function packState() {
  const [keys, enabled] = await Promise.all([run("files", "readonly", (files) => files.getAllKeys()),
    run("meta", "readonly", (meta) => meta.get("enabled"))]);
  return { keys: keys ?? [], enabled: Boolean(enabled) };
}

/** Replace the pack with these pictures ({key: Blob}). */
export function savePack(pictures) {
  return run("files", "readwrite", (files) => {
    files.clear();
    for (const [key, blob] of Object.entries(pictures)) files.put(blob, key);
  });
}

export function setPackEnabled(enabled) {
  return run("meta", "readwrite", (meta) => { meta.put(Boolean(enabled), "enabled"); });
}

export function removePack() {
  return Promise.all([run("files", "readwrite", (files) => { files.clear(); }), setPackEnabled(false)]);
}
