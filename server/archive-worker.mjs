import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openAsBlob} from 'node:fs';
import {mkdir,readdir,writeFile,rename,unlink,lstat} from 'node:fs/promises';
import {archiveService, validSnapshotId} from '../lib/archive-service.js';
import {fault, peekArchive, safeFault} from '../lib/archive-format.js';

const {dir,data}=workerData;
const folder=join(dir,'backups');
function filename(id) {
    if(!validSnapshotId(id))throw fault('missing');
    return join(folder,id+'.interleaf');
}
async function get(id) {
    const path=filename(id);
    try {
        if(!(await lstat(path)).isFile())throw fault('missing');
        return await openAsBlob(path);
    } catch(e) {
        if(e.code==='ENOENT')throw fault('missing');
        throw e;
    }
}
const vault={
    get,
    async list() {
        const records=[];
        for(const item of await readdir(folder,{withFileTypes:true})) {
            if(!item.isFile()||!item.name.endsWith('.interleaf'))continue;
            const id=item.name.slice(0,-'.interleaf'.length);
            if(!validSnapshotId(id))continue;
            try {
                const meta=await peekArchive(await get(id));
                records.push({id,kind:id.split('-')[0],...meta});
            } catch(e) {
                if(e.backupCode!=='invalid'&&e.backupCode!=='missing')throw e;
            }
        }
        return records;
    },
    async put(record,file) {
        const target=filename(record.id),tmp=join(folder,randomUUID()+'.tmp');
        try {
            await writeFile(tmp,file.stream(),{mode:0o600,flag:'wx',flush:true});
            await rename(tmp,target);
        } catch(error) {
            await unlink(tmp).catch(()=>{});
            throw error;
        }
    },
    remove:id=>unlink(filename(id)),
};

// Both files stay attached for the entire transaction. Compression and disk
// rotation take place after releasing the SQLite locks.
function pair(write,job) {
    const db=new DatabaseSync(join(dir,'story.sqlite'));
    try {
        db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
        db.prepare('ATTACH DATABASE ? AS shelf').run(join(dir,'novels.sqlite'));
        return job(db);
    } finally { db.close(); }
}
try {
    await mkdir(folder,{recursive:true,mode:0o700});
    const result=await archiveService(pair,vault)(data);
    if(result instanceof Blob) {
        const bytes=await result.arrayBuffer();
        parentPort.postMessage({bytes},[bytes]);
    } else parentPort.postMessage({result});
} catch(e) { parentPort.postMessage({failure:safeFault(e).backupCode}); }
