/** Локальный резерв того же черновика, если запись в localStorage не удалась. */
export interface AccountDraftStore {
  read(prefix: string, limit?: number): Promise<Array<{ key: string; raw: string }>>;
  put(key: string, raw: string): Promise<void>;
  removeIfUnchanged(key: string, raw: string): Promise<void>;
  retireIfUnchanged(key: string, raw: string, retired: string): Promise<void>;
}

export function indexedAccountDraftStore(factory: IDBFactory): AccountDraftStore {
  const storeName = 'drafts';
  let opened: Promise<IDBDatabase> | undefined;
  function open(): Promise<IDBDatabase> {
    if (opened) return opened;
    opened = new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open('play-your-life-account-drafts-v1', 1);
      let blocked = false;
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(storeName))
          request.result.createObjectStore(storeName);
      };
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Резерв черновиков занят другой вкладкой.'));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
        db.onversionchange = () => {
          db.close();
          opened = undefined;
        };
        db.onclose = () => { opened = undefined; };
        resolve(db);
      };
    }).catch((error: unknown) => {
      opened = undefined;
      throw error;
    });
    return opened;
  }

  async function transaction<T>(
    mode: IDBTransactionMode, value: T, perform: (store: IDBObjectStore) => void,
  ): Promise<T> {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error ?? new Error('Запись резервного черновика отменена.'));
      // Запрос считается сохранённым только после события complete всей транзакции.
      try { perform(tx.objectStore(storeName)); }
      catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }

  return {
    read(prefix, limit = Infinity) {
      const rows: Array<{ key: string; raw: string }> = [];
      return transaction('readonly', rows, (store) => {
        const request = store.openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        let scanned = 0;
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor || scanned++ >= limit) return;
          if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix) && typeof cursor.value === 'string')
            rows.push({ key: cursor.key, raw: cursor.value });
          cursor.continue();
        };
      });
    },
    put(key, raw) {
      return transaction('readwrite', undefined, (store) => { store.put(raw, key); });
    },
    retireIfUnchanged(key, raw, retired) {
      return transaction('readwrite', undefined, (store) => {
        const request = store.get(key);
        request.onsuccess = () => { if (request.result === raw) store.put(retired, key); };
      });
    },
    removeIfUnchanged(key, raw) {
      return transaction('readwrite', undefined, (store) => {
        const request = store.get(key);
        request.onsuccess = () => { if (request.result === raw) store.delete(key); };
      });
    },
  };
}

function browserDraftStore() {
  try {
    return typeof indexedDB === 'undefined' ? undefined : indexedAccountDraftStore(indexedDB);
  } catch {
    return undefined;
  }
}
export const browserAccountDraftStore = browserDraftStore();
