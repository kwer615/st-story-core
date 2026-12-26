import { initStory } from './story-store.js';
import { initNovels } from './novel-store.js';
import { fault, safeFault, tables, recordBuilder, packArchive, unpackArchive, peekArchive } from './archive-format.js';

const hour = 60 * 60 * 1000;
export const autoInterval = hour;
export const validSnapshotId = id => typeof id === 'string' && /^(auto|before)-\d{10,16}-[a-f0-9]{12}$/.test(id);
export const snapshotId = (kind,meta) => kind+'-'+meta.time+'-'+meta.hash.slice(0,12);

function transaction(db, write, job) {
    initStory(db);
    initNovels(db,true);
    db.exec(write?'BEGIN IMMEDIATE':'BEGIN');
    try {
        const value=job();
        db.exec('COMMIT');
        return value;
    } catch(e) {
        try { db.exec('ROLLBACK'); } catch {}
        throw e;
    }
}

function capture(db,keep) {
    const out=recordBuilder(keep);
    for(const [index,table] of tables.entries()) {
        const fields=table.fields.split(',');
        const page=db.prepare('SELECT rowid AS n,'+table.fields+' FROM '+table.name+' WHERE rowid>? ORDER BY rowid LIMIT ?');
        let last=0;
        for(;;) {
            const rows=page.all(last,index===3||index===2?4:128);
            if(!rows.length)break;
            for(const row of rows)out.row(index,fields.map(field=>row[field]));
            last=rows.at(-1).n;
        }
    }
    return out.finish();
}
function replace(db,rows) {
    // Binding values to fixed statements prevents uploaded text from becoming SQL.
    for(const table of [...tables].reverse())db.exec('DELETE FROM '+table.name);
    for(const [index,table] of tables.entries()) {
        const values=table.fields.split(',').map(()=>'?').join(',');
        const insert=db.prepare('INSERT INTO '+table.name+'('+table.fields+') VALUES ('+values+')');
        for(const row of rows[index])insert.run(...row);
    }
    if(db.prepare('SELECT 1 FROM sheets s LEFT JOIN turns t USING(scope,id) WHERE t.id IS NULL LIMIT 1').get() ||
        db.prepare('SELECT 1 FROM shelf.novels n LEFT JOIN shelf.passages p USING(rev) GROUP BY n.rev '+
            'HAVING count(p.seq)<>n.parts OR min(p.seq)<>0 OR max(p.seq)<>n.parts-1 OR '+
            'count(DISTINCT CASE WHEN p.chapter>0 THEN p.chapter END)<>n.chapters LIMIT 1').get())
        throw fault('invalid');
}

export function archiveService(pair,vault,clock=Date.now) {
    const read=keep=>pair(false,db=>transaction(db,false,()=>capture(db,keep)));
    async function load(id) {
        if(!validSnapshotId(id))throw fault('missing');
        const file=await vault.get(id);
        if(!file)throw fault('missing');
        return file;
    }
    async function list() {
        const records=await vault.list();
        return records.filter(r=>validSnapshotId(r.id)).sort((a,b)=>b.time-a.time);
    }
    async function save(kind,snapshot) {
        const {meta,file}=await packArchive(snapshot,clock());
        const id=snapshotId(kind,meta);
        const entry={id,kind,...meta};
        // Write the new copy before retiring any older one.
        await vault.put(entry,file);
        const limit=kind==='auto'?3:1;
        const older=(await list()).filter(r=>r.kind===kind).slice(limit);
        for(const record of older)await vault.remove(record.id);
        return entry;
    }
    async function run({action,id,file,expected,incoming}) {
        if(action==='list')return {records:await list()};
        if(action==='export') {
            if(!id)return (await packArchive(await read(true),clock())).file;
            const stored=await load(id);
            await peekArchive(stored);
            return stored;
        }
        if(action==='auto') {
            const last=(await list()).find(r=>r.kind==='auto'),now=clock();
            if(last&&now>=last.time&&now-last.time<autoInterval)return {due:last.time+autoInterval};
            const current=await read(true);
            if(!current.length||last?.hash===current.hash)return {unchanged:true};
            return {saved:await save('auto',current)};
        }
        if(action==='inspect'||action==='restore') {
            const archive=await unpackArchive(id?await load(id):file);
            const before=await read(action==='restore');
            if(action==='inspect')return {
                meta:archive.meta,expected:before.hash,totals:before.totals,same:archive.meta.hash===before.hash,
            };
            if(expected!==before.hash||incoming!==archive.meta.hash)throw fault('changed');
            if(before.hash===incoming)return {unchanged:true};
            if(before.length)await save('before',before);
            await pair(true,db=>transaction(db,true,()=>{
                // A different tab may have written while the safety copy was compressed.
                if(capture(db,false).hash!==before.hash)throw fault('changed');
                try { replace(db,archive.rows); }
                catch(e) {
                    if(e.backupCode)throw e;
                    if(/constraint/i.test(e.message))throw fault('invalid');
                    throw e;
                }
            }));
            return {restored:true,totals:archive.meta.totals};
        }
        throw fault('invalid');
    }
    let tail=Promise.resolve();
    return data=>{
        const result=tail.then(()=>run(data)).catch(error=>{throw safeFault(error);});
        tail=result.catch(()=>{});
        return result;
    };
}
