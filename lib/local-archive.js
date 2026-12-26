import {archiveService} from './archive-service.js';

// Keep recovery points separate from both live SQLite files. Listing backups
// reads only their small metadata, even if the player imported entire books.
export function localArchive(account,access) {
    let opening;
    function open() {
        return opening ??= new Promise((resolve,reject)=>{
            const request=indexedDB.open('interleaf-backups-'+account,1);
            request.onupgradeneeded=()=>{
                request.result.createObjectStore('copies');
                request.result.createObjectStore('index');
            };
            request.onsuccess=()=>resolve(request.result);
            request.onerror=()=>reject(request.error);
        });
    }
    async function transaction(write,job) {
        const db=await open();
        return new Promise((resolve,reject)=>{
            const tx=db.transaction(['index','copies'],write?'readwrite':'readonly');
            const result=job(tx.objectStore('index'),tx.objectStore('copies'));
            tx.oncomplete=()=>resolve(result?.result);
            tx.onabort=()=>reject(tx.error||Error('备份存储失败'));
        });
    }
    const vault={
        list:()=>transaction(false,index=>index.getAll()),
        get:id=>transaction(false,(_,copies)=>copies.get(id)),
        put:(record,file)=>transaction(true,(index,copies)=>{
            copies.put(file,record.id);
            index.put(record,record.id);
        }),
        remove:id=>transaction(true,(index,copies)=>{
            index.delete(id);
            copies.delete(id);
        }),
    };
    const run=archiveService((write,job)=>access('pair',write,job),vault);
    return data=>navigator.locks ?
        navigator.locks.request('interleaf-backups-'+account,()=>run(data)) : run(data);
}
