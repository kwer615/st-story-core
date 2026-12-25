import {resolveRoleConfig} from './schemes.js';
import {sheet,projectSheets} from './modules.js';
import {proposal,designInput} from './design.js';

export function shelf(rows,active,scope){
    return {scope,modules:projectSheets(active),revision:rows.reduce((n,r)=>Math.max(n,r.sheet?.rev||0),0)};
}
export function workshop({view,config,saved,notify,db,read,load,run,abort,context,current,model,keys,enabled}){
    const settings=()=>config.workshops?.[view().scope]||{};
    const auto=()=>settings().mode==='complex'&&settings().auto!==false;
    const configure=patch=>{
        const {scope}=view();
        if(!scope)return;
        (config.workshops??={})[scope]={...settings(),...patch};
        if(!auto())abort();
        saved();notify();
    };
    const templates=()=>config.sheetTemplates||[];
    const saveTemplates=items=>{config.sheetTemplates=items;saved();notify();};
    async function commit(base,changes,signal){
        if(!changes.length)return;
        const head=base.active.at(-1);
        if(!head?.delta)throw Error('请等本轮状态保存');
        const line=await load();
        signal?.throwIfAborted();
        if(line.scope!==base.scope||line.turns.at(-1)?.id!==head.id||view().scope!==base.scope||
            view().revision!==base.revision)throw Error('状态已变化，请重新打开');
        const items=new Map((head.sheet?.items||[]).map(m=>[m.id,m]));
        for(const item of changes)items.set(item.id,item);
        await db('modules',{scope:base.scope,id:head.id,version:head.version,rev:base.revision,items:[...items.values()]},
            signal?AbortSignal.any([signal,AbortSignal.timeout(8000)]):undefined);
        if(view().scope===base.scope)await read();
    }
    // Keep a reference to the revision the editor actually displayed.
    function snapshot(){
        const {active,revision,scope,modules=[]}=view();
        return {active,revision,scope,modules};
    }
    async function change(raw,base=snapshot()){
        const old=base.modules.find(x=>x.id===raw.id);
        if(raw.id&&!old)throw Error('该记录已变更');
        const item=raw.deleted?{id:old.id,deleted:true}:sheet(raw,old);
        if(!raw.deleted&&base.modules.some(m=>m.id!==item.id&&m.group===item.group&&[m.name,...m.aliases].includes(item.name)))throw Error('同类下已有这项记录');
        await commit(base,[item]);
    }
    let last=Promise.resolve();
    function start(key,payload){
        if(!enabled()||!auto()||key.floor!==context().chat.findLastIndex(m=>m?.mes&&!m.is_hidden&&!m.is_system))return;
        const base=snapshot(),head=base.active.at(-1);
        if(head?.id!==key.id||!head.delta)return;
        const name=current();
        const optIn=settings().templates||[];
        const refs=templates().filter(t=>optIn.includes(t.key)).map(t=>t.data);
        last=run('modules',async(signal,row)=>{
            try{
                const {key:secret,...profile}=resolveRoleConfig(config,keys,'delta');
                const result=await model('modules',profile,secret,
                    designInput({...payload,changes:head.delta.changes},base.modules,refs),signal,stats=>Object.assign(row,stats));
                signal.throwIfAborted();
                if(name!==current()||!auto())return;
                const items=proposal(result,base.modules,payload.parts);
                await commit(base,items,signal);
                row.detail=items.length?'更新 '+items.length+' 项':'无需新建';
            }catch(e){if(!signal.aborted)row.detail=e.message;throw e;}
        }).catch(()=>{}); // Failure belongs to this task, never to the saved primary turn.
    }
    return {settings,auto,configure,change,start,snapshot,templates,saveTemplates,settle:()=>last};
}

