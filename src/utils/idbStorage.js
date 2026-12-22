const DB_NAME = 'rotaboa_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

let dbPromise = null;

const resetDbConnection = () => {
    dbPromise = null;
};

const openDatabase = () => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            resetDbConnection();
            reject(new Error('IndexedDB unavailable'));
            return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        req.onsuccess = () => {
            const db = req.result;
            db.onclose = resetDbConnection;
            db.onversionchange = () => {
                try { db.close(); } catch { /* noop */ }
                resetDbConnection();
            };
            resolve(db);
        };
        req.onerror = () => {
            resetDbConnection();
            reject(req.error || new Error('IndexedDB open failed'));
        };
        req.onblocked = () => {
            resetDbConnection();
            reject(new Error('IndexedDB open blocked'));
        };
    });
    return dbPromise;
};

export const getIdbItem = async (key) => {
    try {
        const db = await openDatabase();
        return await new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get(key);
            req.onsuccess = () => resolve(req.result ?? null);
            req.onerror = () => resolve(null);
        });
    } catch {
        return null;
    }
};

export const setIdbItem = async (key, value) => {
    try {
        const db = await openDatabase();
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).put(value, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch {
        // Fallback silently; caller can mirror to localStorage
    }
};

export const removeIdbItem = async (key) => {
    try {
        const db = await openDatabase();
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch {
        // noop
    }
};
