import { diagnostic } from './channel-issues.js';

export function retries(value){
    const n=Number(value);
    return Number.isSafeInteger(n)&&n>=0?n:0;
}
function pause(ms,signal){
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
        const stop=()=>{clearTimeout(id);reject(signal.reason);};
        const id=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);
        signal.addEventListener('abort',stop,{once:true});
    });
}
export function retryAfter(header){
    if(!header)return 0;
    const seconds=Number(header);
    return Math.max(0,Number.isFinite(seconds)?seconds*1000:Date.parse(header)-Date.now()||0);
}
export async function repeatRequest(work,limit,signal,report,delay=pause){
    limit=retries(limit);
    let regenerated=false;
    for(let attempt=0;;attempt++){
        signal.throwIfAborted();
        try{
            const result=await work();
            signal.throwIfAborted();
            return result;
        }catch(error){
            signal.throwIfAborted();
            if(attempt>=limit || error?.name==='AbortError')throw error;
            if(error?.regenerate){
                if(regenerated)throw error;
                regenerated=true;
            }else if(!error?.transient && error?.name!=='TimeoutError')throw error;
            const wait=Math.max(Math.min(8000,500*2**Math.min(4,attempt)),error.after||0);
            if(wait>2147483647)throw error;
            report?.({retries:attempt+1,limit,wait,...diagnostic(error)});
            await delay(wait,signal);
        }
    }
}

