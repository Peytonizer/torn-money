// A small key-value wrapper over IndexedDB. Histories are too large for localStorage.

const NAME = 'torn-money';
const VERSION = 1;
const STORES = ['history', 'cache'];
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => STORES.forEach((store) => request.result.createObjectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = null; reject(request.error); };
  });
  return opening;
}

async function run(store, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const db = {
  get: (store, key) => run(store, 'readonly', (target) => target.get(key)),
  set: (store, key, value) => run(store, 'readwrite', (target) => target.put(value, key)),
  async clear() {
    for (const store of STORES) await run(store, 'readwrite', (target) => target.clear());
  },
};
