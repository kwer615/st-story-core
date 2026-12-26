import {t as initSqlite} from '../vendor/sqlite/sqlite3.js';

// Keep the query and transaction code identical to the Node SQLite driver.
// A handle lives only for a single local operation. Never hold it over HTTP.
function connection(sqlite, db) {
    return {
        exec: sql => db.exec(sql),
        close: () => db.close(),
        prepare(sql) {
            const stmt = db.prepare(sql);
            function execute(args, mode) {
                try {
                    if (args.length) stmt.bind(args);
                    if (mode === 'one') return stmt.step() ? stmt.get({}) : undefined;
                    if (mode === 'all') {
                        const rows = [];
                        while (stmt.step()) rows.push(stmt.get({}));
                        return rows;
                    }
                    stmt.step();
                    return {
                        changes: db.changes(),
                        lastInsertRowid: Number(sqlite.capi.sqlite3_last_insert_rowid(db.pointer)),
                    };
                } finally {
                    stmt.reset(true);
                }
            }
            return {
                run: (...args) => execute(args, 'write'),
                get: (...args) => execute(args, 'one'),
                all: (...args) => execute(args, 'all'),
            };
        },
    };
}

// WebViews without synchronous file handles still run SQLite. Persist the
// database image on commit, inside one cross-tab IndexedDB transaction.
function images(sqlite, name) {
    const ready = new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('sqlite');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    return async (file, write, job) => {
        const backing = await ready;
        return new Promise((resolve, reject) => {
            const tx = backing.transaction('sqlite', write ? 'readwrite' : 'readonly');
            const files = tx.objectStore('sqlite');
            let result, failure;
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(failure || tx.error || Error('本机存档提交失败'));
            const entries = file === 'pair'
                ? [['main','story.sqlite'],['shelf','novels.sqlite']] : [['main', file]];
            const reads = entries.map(([,name])=>files.get(name));
            // IndexedDB executes requests in order within this transaction.
            reads.at(-1).onsuccess = () => {
                let db;
                try {
                    db = new sqlite.oo1.DB(':memory:', 'c');
                    if (file === 'pair') db.exec("ATTACH ':memory:' AS shelf");
                    entries.forEach(([schema],i)=>{
                        const bytes=reads[i].result;
                        if (!bytes) return;
                        const ptr = sqlite.wasm.allocFromTypedArray(bytes);
                        // SQLITE_DESERIALIZE_FREEONCLOSE | SQLITE_DESERIALIZE_RESIZEABLE
                        const rc = sqlite.capi.sqlite3_deserialize(db.pointer,schema,ptr,bytes.length,bytes.length,3);
                        if (rc) throw Error('无法读取已有 SQLite 存档，已停止写入');
                    });
                    result = job(connection(sqlite, db));
                    if (write) for (const [schema,name] of entries) {
                        files.put(sqlite.capi.sqlite3_js_db_export(db.pointer,schema),name);
                    }
                } catch (e) {
                    failure = e;
                    tx.abort();
                } finally {
                    db?.close();
                }
            };
        });
    };
}

export async function openLocal(account, driver) {
    const sqlite = await initSqlite({
        locateFile: name => new URL('../vendor/sqlite/' + name, import.meta.url).href,
    });
    const name = 'interleaf-' + account;
    if (driver === 'images') return images(sqlite, name);
    let pool;
    return (file, write, job) => navigator.locks.request(name, async () => {
        if (!pool) {
            pool = await sqlite.installOpfsSAHPoolVfs({
                directory: '.' + name, initialCapacity: 6, preserveOnInitFailure: true,
            });
        } else {
            await pool.unpauseVfs();
        }
        let db;
        try {
            db = new pool.OpfsSAHPoolDb('/' + (file === 'pair' ? 'story.sqlite' : file), 'c');
            if (file === 'pair') db.exec("ATTACH DATABASE '/novels.sqlite' AS shelf");
            return job(connection(sqlite, db));
        } finally {
            try { db?.close(); } finally { pool.pauseVfs(); }
        }
    });
}
