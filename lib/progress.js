export const PROGRESS_MODES=['off','small','standard'];

export const PROGRESS_TEXT=Object.freeze({
    recall:'正在召回相关资料',
    both:'正在整理记忆和状态 · 剩 2 项',
    memory:'正在整理记忆 · 剩 1 项',
    delta:'正在整理状态 · 剩 1 项',
    world:'正在推演世界动态',
    modules:'状态已存 · 正在整理模块',
    generic:'正在整理本轮记录',
    done:'已确认保存本轮记录',
    failed:'任务未完成，详情看「后台任务」',
    doneWithError:'本轮已保存，另有任务未完成 · 看「后台任务」',
    stopped:'任务已停止'
});

export const PROGRESS_TIMING=Object.freeze({done:1800,failed:3600,stopped:1600});

export function normalizeProgressMode(value){
    return PROGRESS_MODES.includes(value)?value:'small';
}

function activeMessage(action,tasks){
    if(action==='reading')return {kind:'progress',text:PROGRESS_TEXT.recall,ms:0};
    if(action!=='writing')return null;
    const running=tasks.filter(t=>t&&t.status==='运行中');
    const memory=running.filter(t=>t.role==='memory').length;
    const delta=running.filter(t=>t.role==='delta').length;
    if(running.some(t=>t.role==='world'))return {kind:'progress',text:PROGRESS_TEXT.world,ms:0};
    if(memory&&delta)return {kind:'progress',text:PROGRESS_TEXT.both,ms:0};
    if(memory)return {kind:'progress',text:PROGRESS_TEXT.memory,ms:0};
    if(delta)return {kind:'progress',text:PROGRESS_TEXT.delta,ms:0};
    if(running.some(t=>t.role==='modules'))return {kind:'progress',text:PROGRESS_TEXT.modules,ms:0};
    return {kind:'progress',text:PROGRESS_TEXT.generic,ms:0};
}

export function createProgressTracker(){
    let started=false,scope,lastFinished=0,lastError=false;
    let rowStatuses=new WeakMap();

    function clear(){
        started=false;scope=undefined;lastFinished=0;lastError=false;
        rowStatuses=new WeakMap();
    }

    function scanRows(tasks){
        let stopped=false;
        for(const row of tasks){
            if(!row||typeof row!=='object')continue;
            const status=typeof row.status==='string'?row.status:'';
            const previous=rowStatuses.get(row);
            if(previous!==undefined&&previous!=='已停止'&&status==='已停止')stopped=true;
            rowStatuses.set(row,status);
        }
        return stopped;
    }

    return {
        reset:clear,
        sync(input={}){
            const nextScope=input.scope??'';
            const finished=Number.isFinite(input.finished)?Math.max(0,Math.floor(input.finished)):0;
            const error=!!input.error;
            const action=input.action==='reading'||input.action==='writing'?input.action:'idle';
            const tasks=Array.isArray(input.tasks)?input.tasks:[];

            if(started&&nextScope!==scope){
                clear();
                return {reset:true,active:false,message:null};
            }

            const stopped=scanRows(tasks);
            const progress=activeMessage(action,tasks);

            if(!started){
                started=true;scope=nextScope;lastFinished=finished;lastError=false;
                return {reset:false,active:!!progress,message:progress};
            }

            const saved=finished>lastFinished;
            if(saved)lastFinished=finished;

            if(progress){
                if(!error)lastError=false;
                return {reset:false,active:true,message:progress};
            }

            if(saved){
                if(error){
                    lastError=true;
                    return {reset:false,active:false,message:{kind:'error',text:PROGRESS_TEXT.doneWithError,ms:PROGRESS_TIMING.failed}};
                }
                lastError=false;
                return {reset:false,active:false,message:{kind:'done',text:PROGRESS_TEXT.done,ms:PROGRESS_TIMING.done}};
            }

            if(error){
                if(!lastError){
                    lastError=true;
                    return {reset:false,active:false,message:{kind:'error',text:PROGRESS_TEXT.failed,ms:PROGRESS_TIMING.failed}};
                }
                return {reset:false,active:false,message:null};
            }

            lastError=false;
            if(stopped){
                return {reset:false,active:false,message:{kind:'stopped',text:PROGRESS_TEXT.stopped,ms:PROGRESS_TIMING.stopped}};
            }
            return {reset:false,active:false,message:null};
        }
    };
}
