import {archiveLimit, fault} from './archive-format.js';
import {randomId} from './id.js';

export async function serverBackup(context, data, signal) {
    const {file,...meta}=data;
    const headers=new Headers(context().getRequestHeaders());
    if(file) {
        if(!(file instanceof Blob))throw fault('invalid');
        if(file.size>archiveLimit)throw fault('large');
        headers.set('Content-Type','application/octet-stream');
        headers.set('X-Interleaf-Archive',JSON.stringify(meta));
    } else headers.set('Content-Type','application/json');
    const response=await fetch('/api/plugins/st-story-core/backup',{
        method:'POST',headers,signal,body:file||JSON.stringify(meta),redirect:'error',cache:'no-store',
    });
    if(!response.ok) {
        if([404,405,501].includes(response.status))throw fault('old');
        const raw=await response.text().catch(()=>'');
        if(/Unsupported endpoint:\s*\/api\/plugins\/st-story-core\/backup\b/i.test(raw))throw fault('old');
        let code;
        try{code=JSON.parse(raw)?.backupCode;}catch{}
        throw fault(code);
    }
    if(data.action==='export') {
        if(!response.headers.get('content-type')?.includes('application/octet-stream'))throw fault('old');
        return response.blob();
    }
    const result=await response.json().catch(()=>null);
    if(!result||data.action==='list'&&!Array.isArray(result.records))throw fault('old');
    return result;
}

const changed = (op,data) => ['write','rebuild','modules'].includes(op) ||
    (op==='library' && data.items!==undefined) ||
    (op==='avatars' && ['set','delete'].includes(data.action)) ||
    (op==='novels' && ['import','delete'].includes(data.action));

// Only a committed user-data mutation marks the account dirty. Never delay
// generation, index warming or save receipts for compression or file I/O.
export function backupClient({config,storage,save,busy,onRestore,record,clock=Date.now,delay=15000}) {
    let timer,active,restoring=false,stale=false,revision=0,closed=false,channel,marker,started=false,error='';
    let writes=0,unsupported=false,dirty=false;
    const remember=value=>{
        dirty=value;
        try{
            if(!marker)return;
            if(dirty)globalThis.localStorage?.setItem(marker,String(clock()));
            else globalThis.localStorage?.removeItem(marker);
        }catch{}
    };
    const committed=()=>{
        stale=true;
        clearTimeout(timer);
        onRestore();
    };
    function connect() {
        if(started||closed||typeof window==='undefined')return;
        started=true;
        if(!config.localDatabaseId) {
            config.localDatabaseId=randomId().replaceAll('-','');
            save();
        }
        marker='interleaf:changed:'+config.storageMode+':'+config.localDatabaseId;
        try {
            if(typeof BroadcastChannel!=='undefined') {
                channel=new BroadcastChannel(marker);
                channel.onmessage=event=>{if(event.data==='restored')committed();};
            }
        }catch{}
        try{ if(globalThis.localStorage?.getItem(marker)){dirty=true;schedule();} }catch{}
    }
    function schedule(ms=delay) {
        if(closed||stale||unsupported||config.autoBackup===false||timer)return;
        timer=setTimeout(()=>{
            timer=undefined;
            void flush().catch(()=>{});
        },Math.max(0,ms));
        timer.unref?.();
    }
    async function request(data) {
        if(closed||stale)throw fault('refresh');
        if (active)throw fault('busy');
        if (data.action==='restore'&&(writes||busy()))throw fault('pending');
        const writing = data.action==='restore';
        if(writing)restoring=true;
        const controller=new AbortController();
        active=controller;
        try {
            const result=await storage.db('backup',data,AbortSignal.any([controller.signal,AbortSignal.timeout(180000)]));
            connect();
            error='';
            if(unsupported){
                unsupported=false;
                if(dirty&&data.action!=='restore')schedule();
            }
            if(result.restored) {
                remember(false);
                try{channel?.postMessage('restored');}catch{}
                committed();
            }
            if(result.restored||result.saved||data.action==='export')record('saved');
            return result;
        }catch(e){
            if(!closed) {
                error=e.backupCode||'io';
                if(error==='old'){
                    unsupported=true;
                    clearTimeout(timer);
                    timer=undefined;
                }
                record('failed',error);
            }
            throw e;
        }finally{
            active=undefined;
            restoring=false;
        }
    }
    async function flush() {
        if(closed||stale||unsupported||config.autoBackup===false)return;
        if(writes||busy()||active)return schedule();
        const seen=revision;
        const result=await request({action:'auto'});
        if(result.due)schedule(Math.min(3600000,Math.max(delay,result.due-clock())));
        else if(seen===revision)remember(false);
        else schedule();
        return result;
    }
    async function db(operation,data,signal) {
        if(stale)throw fault('refresh');
        if(restoring)throw fault('busy');
        const writing=changed(operation,data);
        if(writing)writes++;
        try{
            const result=await storage.db(operation,data,signal);
            connect();
            if(writing&&!stale&&!closed) {
                revision++;
                remember(true);
                schedule();
            }
            return result;
        }finally{if(writing)writes--;}
    }
    function setAuto(value) {
        config.autoBackup=!!value;
        save();
        if(value) {unsupported=false;remember(true);schedule();}
        else {clearTimeout(timer);timer=undefined;}
    }
    return {
        db,request,setAuto,flush,
        get locked(){return restoring||stale;},
        get stale(){return stale;},
        get error(){return error;},
        close(){
            closed=true;
            clearTimeout(timer);
            channel?.close();
            active?.abort();
        },
    };
}
