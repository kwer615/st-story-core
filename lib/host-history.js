import {contextWindow,historyBoundary} from './context-window.js';

// PromptManager.tryGenerate runs Generate(..., true), which bypasses every
// generation interceptor. Use ST's own transient skip marker before it builds
// and counts messages. Do not set is_system or persist an extra field.
export function bindPreview(manager,context,engine,signal){
    if(signal.aborted||typeof manager?.tryGenerate!=='function')return;
    const original=manager.tryGenerate;
    const owners=new Map();
    function release(owner){
        for(const [extra,entry] of owners){
            if(owner&&!entry.users.delete(owner))continue;
            if(owner&&entry.users.size)continue;
            if(extra[entry.key]===true)delete extra[entry.key];
            if(entry.temp&&entry.row.extra===extra&&!Reflect.ownKeys(extra).length)delete entry.row.extra;
            owners.delete(extra);
        }
    }
    async function preview(...args){
        if(signal.aborted||!engine.enabled())return original.apply(this,args);
        const ctx=context(),rows=ctx.chat,key=ctx.symbols?.ignore;
        const cut=historyBoundary(rows,contextWindow(engine.config).historyTurns);
        if(!cut||typeof key!=='symbol')return original.apply(this,args);
        const owner={};
        try{
            for(let i=0;i<cut;i++){
                const row=rows[i];
                if(!row||row.is_injection||row.is_system&&!row.extra?.tool_invocations)continue;
                const temp=!('extra' in row);
                // ST spreads the row into a fresh object. A missing extra must
                // survive that spread, but never become saved chat metadata.
                if(temp&&Object.isExtensible(row))
                    row.extra=Object.create({toJSON(){return Object.keys(this).length?{...this}:undefined;}});
                const extra=row.extra;
                if(!extra||typeof extra!=='object')continue;
                let entry=owners.get(extra);
                if(!entry){
                    if(key in extra||!Object.isExtensible(extra))continue;
                    Object.defineProperty(extra,key,{value:true,configurable:true,writable:true});
                    owners.set(extra,entry={row,temp,key,users:new Set()});
                }
                entry.users.add(owner);
            }
            return await original.apply(this,args);
        }finally{release(owner);}
    }
    manager.tryGenerate=preview;
    signal.addEventListener('abort',()=>{
        if(manager.tryGenerate===preview)manager.tryGenerate=original;
        release();
    },{once:true});
    return ()=>manager.renderDebounced?.();
}

// Only a user deletion at the end should follow the new last message.
// A regenerated answer, a deleted swipe and a middle edit must not scroll.
export function bindTailDeletion(doc,context,engine,signal){
    const win=doc.defaultView;
    let intent,cleanup;
    const cancel=()=>{cleanup?.();cleanup=null;};
    const reset=()=>{intent=null;cancel();};
    doc.addEventListener('click',e=>{
        const btn=e.target.closest?.('.mes_edit_delete,#dialogue_del_mes_ok');
        if(!btn)return;
        reset();
        if(!engine.enabled())return;
        const box=doc.getElementById('chat'),length=context().chat.length;
        if(!box||!length)return;
        const tail=box.querySelector('.mes[mesid="'+(length-1)+'"]');
        if(!tail||btn.id!=='dialogue_del_mes_ok'&&btn.closest('.mes')!==tail)return;
        intent={box,tail,length,scope:engine.current()};
    },{capture:true,signal});
    signal.addEventListener('abort',reset,{once:true});
    function deleted(){
        const pending=intent;
        reset();
        if(!pending||!engine.enabled())return;
        const {box,tail,length,scope}=pending,now=context().chat.length;
        if(tail.isConnected||!box.isConnected||now>=length||!now||engine.current()!==scope)return;
        if(!box.querySelector('.mes'))box.querySelector('#show_more_messages')?.click();
        let frame=0;
        const events=new win.AbortController();
        const settle=()=>{
            frame=0;
            if(!box.isConnected||engine.current()!==scope||context().chat.length!==now)return cancel();
            box.scrollTop=box.scrollHeight;
        };
        const queue=()=>{if(!frame)frame=win.requestAnimationFrame(settle);};
        const resize=new win.ResizeObserver(queue);
        for(const el of box.querySelectorAll(':scope > .mes'))resize.observe(el);
        const timeout=win.setTimeout(cancel,1500);
        cleanup=()=>{
            events.abort();
            resize.disconnect();
            win.clearTimeout(timeout);
            win.cancelAnimationFrame(frame);
        };
        for(const type of ['wheel','touchstart','pointerdown','keydown'])
            doc.addEventListener(type,cancel,{capture:true,passive:true,signal:events.signal});
        settle();
        if(cleanup)queue();
    }
    return {deleted,reset};
}
