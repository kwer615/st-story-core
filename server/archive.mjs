import {Worker} from 'node:worker_threads';
import {archiveLimit,fault,safeFault} from '../lib/archive-format.js';

const active=new Map();
async function requestData(req) {
    const descriptor=req.headers?.['x-interleaf-archive'];
    if(!descriptor) {
        const {action,id,expected,incoming}=req.body||{};
        return {action,id,expected,incoming};
    }
    if(typeof descriptor!=='string'||descriptor.length>512)throw fault('invalid');
    let meta;
    try { meta=JSON.parse(descriptor); } catch { throw fault('invalid'); }
    if(!['inspect','restore'].includes(meta?.action))throw fault('invalid');
    const chunks=[];
    let size=0;
    for await(const chunk of req) {
        size+=chunk.length;
        if(size>archiveLimit)throw fault('large');
        chunks.push(chunk);
    }
    return {action:meta.action,expected:meta.expected,incoming:meta.incoming,file:new Blob(chunks)};
}

export function archiveTask(dir,data) {
    return new Promise((resolve,reject)=>{
        const worker=new Worker(new URL('./archive-worker.mjs',import.meta.url),{workerData:{dir,data}});
        worker.once('message',({result,bytes,failure})=>{
            if(failure)reject(fault(failure));
            else resolve(bytes?Buffer.from(bytes):result);
        });
        worker.once('error',()=>reject(fault('io')));
        worker.once('exit',()=>reject(fault('io')));
    });
}
export async function handleArchive(dir,req,res) {
    res.set('Cache-Control','no-store');
    if(active.has(dir))return res.status(409).json({backupCode:'busy'});
    const task=requestData(req).then(data=>archiveTask(dir,data));
    active.set(dir,task);
    try {
        const result=await task;
        if(Buffer.isBuffer(result))return res.set('Content-Type','application/octet-stream').send(result);
        return res.json(result);
    } catch(error) {
        const {backupCode}=safeFault(error);
        return res.status(backupCode==='changed'?409:backupCode==='io'?500:400).json({backupCode});
    } finally { active.delete(dir); }
}
export const finishArchives=()=>Promise.allSettled([...active.values()]);
