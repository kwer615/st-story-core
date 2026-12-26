import {novelStore} from '../lib/novel-store.js';
import {requireInput,parseNovel} from '../lib/novel-query.js';
export {parseNovel};
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {Worker} from 'node:worker_threads';

// Existing installations may still contain an index for pre-template cards.
const legacy=new URL('./chapter-ranges.json',import.meta.url);
const ranges=existsSync(legacy)?JSON.parse(readFileSync(legacy,'utf8')):{};
const sources=new Set(Object.keys(ranges).map(key=>key.split(/·\d+·/u)[0]));
// Plot headings are not chapter boundaries. Index both sides of uncovered
// chapters, without ever crossing into a different volume. The same bounds
// are used for looking up candidates and for expanding the selected text.
const sceneRanges=new Map();
for(const volume of sources){
    const list=Object.entries(ranges).filter(([key])=>key.split(/·\d+·/u)[0]===volume)
        .sort((a,b)=>a[1][0]-b[1][0]);
    for(const [i,[key,[lo,hi]]] of list.entries()){
        const prev=list[i-1]?.[1],next=list[i+1]?.[1];
        sceneRanges.set(key,[prev?Math.min(lo,prev[1]+1):lo,next?Math.max(hi,next[0]-1):hi]);
    }
}
export function openNovels(filename){
    const db=new DatabaseSync(filename);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    return novelStore(db,randomUUID,(key,scene)=>scene===true?sceneRanges.get(key):ranges[key]);
}

// Keep parsing, indexing and full-text matching off the tavern's HTTP thread.
export function novelService(filename){
    const reader=openNovels(filename);
    let serial=0,worker;
    const pending=new Map();
    function start(){
        const w=new Worker(new URL('./novel-worker.mjs',import.meta.url),{workerData:filename});
        w.on('message',({id,result,error,invalid})=>{
            const job=pending.get(id);
            if(!job)return;
            pending.delete(id);
            if(error)job.reject(invalid?new TypeError(error):Error(error));
            else job.resolve(result);
            if(!pending.size)w.unref();
        });
        const stop=()=>{
            if(w!==worker)return;
            worker=null;
            for(const job of pending.values())job.reject(Error('原著服务已停止'));
            pending.clear();
        };
        w.on('error',stop);w.on('exit',stop);
        return w;
    }
    function run(data){
        if(data.action==='list')return {books:reader.books(data.scope)};
        if(data.action==='import')requireInput(typeof data.text==='string'&&Buffer.byteLength(data.text)<=64*1024*1024,'请选择 64 MB 以内的 TXT 正文');
        worker??=start();
        return new Promise((resolve,reject)=>{
            const id=++serial;
            worker.ref();pending.set(id,{resolve,reject});worker.postMessage({id,data});
        });
    }
    return {books:reader.books,run,close(){reader.close();return worker?.terminate();}};
}
