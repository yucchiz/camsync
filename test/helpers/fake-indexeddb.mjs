import { DB_NAME, STORE_NAME } from '../../lib/storage.mjs';

// ---------------------------------------------------------------------------
// テスト用の最小 IndexedDB フェイク。ストレージ層が使う API だけを模倣する。
// リクエストはマイクロタスクで完了し、未完了リクエストがなくなった次のタスクで
// トランザクションが complete になる。abort 時は開始時点の内容へ戻す。
// ---------------------------------------------------------------------------

function domError(name) {
  const err = new Error(name);
  err.name = name;
  return err;
}

function keyMatches(query, key) {
  return query === undefined || query === null || query === key;
}

class FakeTransaction {
  constructor(db, names, mode) {
    this.db = db;
    this.names = names;
    this.mode = mode;
    this.pending = 0;
    this.finished = false;
    this.error = null;
    this.snapshot = new Map(names.map((name) => [name, db.data.stores.get(name).snapshot()]));
    this.scheduleCompletion();
  }

  objectStore(name) {
    if (!this.names.includes(name)) throw domError('NotFoundError');
    return new FakeStoreHandle(this, this.db.data.stores.get(name));
  }

  request(operation) {
    if (this.finished) throw domError('TransactionInactiveError');
    if (this.mode === 'readonly' && operation.write) throw domError('ReadOnlyError');
    const request = { result: undefined, error: null, onsuccess: null, onerror: null };
    this.pending += 1;
    queueMicrotask(() => {
      if (this.finished) return;
      try {
        request.result = operation.run();
        request.onsuccess?.({ target: request });
      } catch (err) {
        request.error = err;
        this.error = err;
        request.onerror?.({ target: request });
        this.abort();
      } finally {
        this.pending -= 1;
        this.scheduleCompletion();
      }
    });
    return request;
  }

  scheduleCompletion() {
    setTimeout(() => {
      if (this.finished || this.pending > 0) return;
      this.finished = true;
      this.oncomplete?.();
    }, 0);
  }

  abort() {
    if (this.finished) throw domError('InvalidStateError');
    this.finished = true;
    this.snapshot.forEach((rows, name) => this.db.data.stores.get(name).restore(rows));
    setTimeout(() => this.onabort?.(), 0);
  }
}

class FakeStoreData {
  constructor({ keyPath, autoIncrement = false }) {
    this.keyPath = keyPath;
    this.autoIncrement = autoIncrement;
    this.nextKey = 1;
    this.rows = new Map();
    this.indexes = new Map();
  }

  snapshot() {
    return { rows: new Map(this.rows), nextKey: this.nextKey };
  }

  restore({ rows, nextKey }) {
    this.rows = rows;
    this.nextKey = nextKey;
  }

  sortedValues() {
    return [...this.rows.entries()].sort(([a], [b]) => a - b).map(([, value]) => value);
  }
}

class FakeStoreHandle {
  constructor(transaction, data) {
    this.transaction = transaction;
    this.data = data;
  }

  createIndex(name, keyPath) {
    this.data.indexes.set(name, keyPath);
  }

  write(value, { overwrite }) {
    const data = this.data;
    // 容量不足などの書き込み失敗を再現するためのフック。
    if (data.failWritesWith) throw domError(data.failWritesWith);
    const copy = { ...value };
    let key = copy[data.keyPath];
    if (key === undefined && data.autoIncrement) {
      key = data.nextKey;
      copy[data.keyPath] = key;
    }
    if (key === undefined) throw domError('DataError');
    if (!overwrite && data.rows.has(key)) throw domError('ConstraintError');
    if (typeof key === 'number' && key >= data.nextKey) data.nextKey = Math.floor(key) + 1;
    data.rows.set(key, copy);
    return key;
  }

  add(value) {
    return this.transaction.request({ write: true, run: () => this.write(value, { overwrite: false }) });
  }

  put(value) {
    return this.transaction.request({ write: true, run: () => this.write(value, { overwrite: true }) });
  }

  get(key) {
    return this.transaction.request({ run: () => this.data.rows.get(key) });
  }

  getAll() {
    return this.transaction.request({ run: () => this.data.sortedValues() });
  }

  delete(key) {
    return this.transaction.request({ write: true, run: () => { this.data.rows.delete(key); } });
  }

  clear() {
    return this.transaction.request({ write: true, run: () => { this.data.rows.clear(); } });
  }

  index(name) {
    const keyPath = this.data.indexes.get(name);
    if (!keyPath) throw domError('NotFoundError');
    const matches = (query) => this.data.sortedValues().filter((value) => keyMatches(query, value[keyPath]));
    return {
      getAll: (query) => this.transaction.request({ run: () => matches(query) }),
      getAllKeys: (query) => this.transaction.request({
        run: () => matches(query).map((value) => value[this.data.keyPath]),
      }),
      count: (query) => this.transaction.request({ run: () => matches(query).length }),
    };
  }
}

class FakeConnection {
  constructor(data) {
    this.data = data;
    this.closed = false;
    this.onversionchange = null;
    this.objectStoreNames = { contains: (name) => data.stores.has(name) };
  }

  createObjectStore(name, options) {
    const store = new FakeStoreData(options);
    this.data.stores.set(name, store);
    return new FakeStoreHandle(this.upgradeTransaction, store);
  }

  transaction(names, mode = 'readonly') {
    if (this.closed) throw domError('InvalidStateError');
    const list = Array.isArray(names) ? names : [names];
    list.forEach((name) => {
      if (!this.data.stores.has(name)) throw domError('NotFoundError');
    });
    return new FakeTransaction(this, list, mode);
  }

  close() {
    this.closed = true;
  }
}

export function createFakeIndexedDB() {
  const databases = new Map();
  const opened = [];
  return {
    databases,
    opened,
    open(name, version) {
      const request = { result: undefined, error: null, transaction: null };
      setTimeout(() => {
        const data = databases.get(name) ?? { version: 0, stores: new Map() };
        if (version < data.version) {
          request.error = domError('VersionError');
          request.onerror?.();
          return;
        }
        const connection = new FakeConnection(data);
        opened.push(connection);
        request.result = connection;
        if (version > data.version) {
          const oldVersion = data.version;
          connection.upgradeTransaction = { objectStore: () => null };
          request.transaction = connection.upgradeTransaction;
          request.onupgradeneeded?.({ target: request, oldVersion, newVersion: version });
          data.version = version;
          databases.set(name, data);
          request.transaction = null;
        }
        request.onsuccess?.();
      }, 0);
      return request;
    },
  };
}

export function seedVersion1(factory, records) {
  const store = new FakeStoreData({ keyPath: 'id', autoIncrement: true });
  store.indexes.set('timestamp', 'timestamp');
  records.forEach((record) => {
    store.rows.set(record.id, { ...record });
    store.nextKey = Math.max(store.nextKey, record.id + 1);
  });
  factory.databases.set(DB_NAME, { version: 1, stores: new Map([[STORE_NAME, store]]) });
}
