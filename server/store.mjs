import {avatarUrl} from '../lib/avatar-url.js';
import { DatabaseSync } from 'node:sqlite';

function check(value, message='invalid input') {
    if (!value) throw new TypeError(message);
}
const validKey = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);

export function openStore(path) {
    const db = new DatabaseSync(path);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2500;');
    db.exec('CREATE TABLE IF NOT EXISTS turns ('+
        'scope TEXT, id TEXT, parent TEXT, floor INTEGER, version INTEGER NOT NULL,'+
        'updated INTEGER, memory TEXT, delta TEXT, PRIMARY KEY(scope,id));');
    db.exec('CREATE TABLE IF NOT EXISTS vectors (scope TEXT,model TEXT,hash TEXT,value BLOB,PRIMARY KEY(scope,model,hash));');
    db.exec('CREATE TABLE IF NOT EXISTS secrets (id TEXT PRIMARY KEY,value TEXT NOT NULL);'+
        'CREATE TABLE IF NOT EXISTS avatars (scope TEXT NOT NULL,name TEXT NOT NULL,url TEXT NOT NULL,PRIMARY KEY(scope,name));');
    const validText=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max&&!/[\r\n\0]/.test(v);
    const avatars=db.prepare('SELECT scope,name,url FROM avatars WHERE scope=?');
    const getVector=db.prepare('SELECT value FROM vectors WHERE scope=? AND model=? AND hash=?');
    const setVector=db.prepare('INSERT OR REPLACE INTO vectors VALUES (?,?,?,?)');
    const dropVectors=db.prepare('DELETE FROM vectors WHERE scope=? AND model=?');
    // One sparse personal edition per card and book, independent of turns.
    db.exec('CREATE TABLE IF NOT EXISTS libraries (scope TEXT PRIMARY KEY,rev INTEGER NOT NULL,content TEXT NOT NULL)');
    const getLibrary=db.prepare('SELECT rev,content FROM libraries WHERE scope=?');
    const createLibrary=db.prepare('INSERT OR IGNORE INTO libraries VALUES (?,1,?)');
    const saveLibrary=db.prepare('UPDATE libraries SET rev=rev+1,content=? WHERE scope=? AND rev=?');
    // A module edit has its own revision. It can neither finish nor invalidate a main turn.
    db.exec('CREATE TABLE IF NOT EXISTS sheets (seq INTEGER PRIMARY KEY AUTOINCREMENT,scope TEXT,id TEXT,content TEXT NOT NULL,UNIQUE(scope,id));');
    const latest=db.prepare('SELECT max(seq) AS rev FROM sheets WHERE scope=?');
    const replace=db.prepare('INSERT OR REPLACE INTO sheets(scope,id,content) VALUES (?,?,?)');
    const joined='SELECT t.*,s.seq,s.content FROM turns t LEFT JOIN sheets s USING(scope,id) WHERE t.scope=?';
    const find=db.prepare(joined+' AND t.id=?');
    const list=db.prepare(joined+' ORDER BY t.floor,t.updated');
    const insert=db.prepare('INSERT OR IGNORE INTO turns(scope,id,parent,floor,version,updated) VALUES (?,?,?,?,0,?)');
    const update=db.prepare('UPDATE turns SET version=version+1,updated=?,memory=?,delta=? WHERE scope=? AND id=? AND version=?');
    const decode=row=>({id:row.id,parent:row.parent,floor:row.floor,version:row.version,
        updated:row.updated,...(row.seq?{sheet:{rev:row.seq,items:JSON.parse(row.content)}}:{}),memory:JSON.parse(row.memory),delta:JSON.parse(row.delta)});
    return {
        close:()=>db.close(),
        getSecrets(){
            return Object.fromEntries(db.prepare('SELECT id,value FROM secrets').all().map(r=>[r.id,r.value]));
        },
        setSecret(id,value){
            check(validText(id,160)&&validText(value,4096));
            db.prepare('INSERT OR REPLACE INTO secrets VALUES (?,?)').run(id,value);
        },
        deleteSecret(id){
            check(validText(id,160));
            db.prepare('DELETE FROM secrets WHERE id=?').run(id);
        },
        getAvatars(scopes){
            check(Array.isArray(scopes)&&scopes.length<=32&&scopes.every(s=>validText(s,4096)));
            return [...new Set(scopes)].flatMap(scope=>avatars.all(scope).map(row=>({...row})));
        },
        setAvatar(scope,name,url){
            const safe=avatarUrl(url,true);
            check(validText(scope,4096)&&validText(name,512)&&safe);
            db.prepare('INSERT OR REPLACE INTO avatars VALUES (?,?,?)').run(scope,name,safe);
        },
        deleteAvatar(scope,name){
            check(validText(scope,4096)&&validText(name,512));
            db.prepare('DELETE FROM avatars WHERE scope=? AND name=?').run(scope,name);
        },
        library({scope,rev,items}){
            check(validKey(scope));
            if(items===undefined){
                const row=getLibrary.get(scope);
                return row?{rev:row.rev,items:JSON.parse(row.content)}:{rev:0,items:[]};
            }
            check(Number.isSafeInteger(rev)&&rev>=0&&Array.isArray(items));
            const content=JSON.stringify(items);
            check(Buffer.byteLength(content)<=8*1024*1024);
            const result=rev===0?createLibrary.run(scope,content):saveLibrary.run(content,scope,rev);
            if(!result.changes)throw Error('conflict');
            return {rev:rev+1};
        },
        vector(scope,model,id){
            const bytes=getVector.get(scope,model,id)?.value;
            return bytes?.length&&bytes.length%4===0?new Float32Array(bytes.slice().buffer):null;
        },
        clearVectors(scope,model){dropVectors.run(scope,model);},
        saveVectors(scope,model,pairs){
            if(!pairs.length)return;
            db.exec('BEGIN IMMEDIATE');
            try{
                for(const [id,v] of pairs)setVector.run(scope,model,id,new Uint8Array(v.buffer,v.byteOffset,v.byteLength));
                db.exec('COMMIT');
            }catch(error){db.exec('ROLLBACK');throw error;}
        },
        read(scope) {
            check(validKey(scope));
            return list.all(scope).map(decode);
        },
        modules({scope,id,version,rev,items}){
            check(validKey(scope)&&validKey(id)&&Number.isSafeInteger(rev)&&rev>=0);
            check(Array.isArray(items)&&items.length<=128&&items.every(x=>x&&typeof x.id==='string'&&x.id.length<=80));
            const content=JSON.stringify(items);
            check(content.length<=160000);
            db.exec('BEGIN IMMEDIATE');
            try{
                const turn=find.get(scope,id);
                if(!turn?.delta||turn.version!==version||(latest.get(scope).rev||0)!==rev)throw Error('conflict');
                const result=replace.run(scope,id,content);
                db.exec('COMMIT');
                return {rev:result.lastInsertRowid};
            }catch(error){db.exec('ROLLBACK');throw error;}
        },
        write({scope,id,parent,floor,version,memory,delta,correct=false,sheets,revision},rebuild=false) {
            if(rebuild&&sheets!==undefined){
                check(Array.isArray(sheets)&&sheets.length<=128&&sheets.every(x=>x&&typeof x.id==='string'&&x.id.length<=80));
                check(JSON.stringify(sheets).length<=160000);
            }
            check(validKey(scope)&&validKey(id)&&(parent===''||validKey(parent))&&id!==parent);
            check(Number.isSafeInteger(floor)&&floor>=0&&Number.isSafeInteger(version)&&version>=0);
            check((memory&&Array.isArray(memory.events))||(delta&&Array.isArray(delta.changes)));
            if(memory!=null)check(Array.isArray(memory.events)&&memory.events.length<=64);
            if(delta!=null)check(Array.isArray(delta.changes)&&delta.changes.length<=200);
            check(JSON.stringify([memory,delta]).length<=180000);
            db.exec('BEGIN IMMEDIATE');
            try {
                insert.run(scope,id,parent,floor,Date.now());
                const old=decode(find.get(scope,id));
                check(old.floor===floor&&old.parent===parent);
                if(old.version!==version)throw new Error('conflict');
                // Only the explicit range operation can replace a completed delta.
                const nextMemory=(rebuild||correct===true)&&memory?memory:old.memory??memory??null;
                const nextDelta=rebuild&&delta?delta:old.delta??delta??null;
                if(rebuild&&sheets!==undefined){
                    if((latest.get(scope).rev||0)!==revision)throw Error('conflict');
                    replace.run(scope,id,JSON.stringify(sheets));
                }
                const r=update.run(Date.now(),JSON.stringify(nextMemory),JSON.stringify(nextDelta),scope,id,version);
                if(!r.changes)throw new Error('conflict');
                const result=decode(find.get(scope,id));
                db.exec('COMMIT');
                return result;
            }catch(error){db.exec('ROLLBACK');throw error;}
        }
    };
}
