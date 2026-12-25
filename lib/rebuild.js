import {storyText,lineage} from './ledger.js';
import {escapeHtml as h} from './html.js';

export const lanes={memory:'记忆',scene:'场景',player:'主角',people:'人物',items:'物品',world:'世界动态',modules:'自定义模块'};
export const stateKeys=['scene','player','people','items'];
const owner=r=>r.field==='物品'?'items':r.type==='场景'?'scene':(r.type==='主角'||!r.type&&r.name==='主角')?'player':'people';
const fields={scene:['openingDate','sceneChanged','sceneDetails'],player:['playerRings','playerSkills','playerDetails'],people:['soulRings','soulSkills','peopleDetails'],
    items:['itemLife','itemNotes','itemMentions','itemsDetails'],modules:['extras']};
export function combineState(previous,next,chosen){
    if(!next)return previous;
    const merged={...previous,changes:[...(previous?.changes||[]).filter(r=>!chosen.has(owner(r))),
        ...next.changes.filter(r=>chosen.has(owner(r)))]};
    for(const [group,keys] of Object.entries(fields)){
        if(!chosen.has(group))continue;
        for(const key of keys){
            if(next[key]!==undefined)merged[key]=next[key];
            else delete merged[key];
        }
    }
    if(chosen.has('player')||chosen.has('people')){
        const closed=[...(previous?.closed||[]).filter(r=>!chosen.has(owner(r))),...(next.closed||[]).filter(r=>chosen.has(owner(r)))];
        if(closed.length)merged.closed=closed;else delete merged.closed;
    }
    if(stateKeys.some(k=>chosen.has(k))){
        merged.omitted=next.omitted||0;
        if(next.omittedReasons)merged.omittedReasons=next.omittedReasons;else delete merged.omittedReasons;
    }
    return merged;
}
const parsed=new WeakMap();
function hasStory(m){
    if(typeof m?.mes!=='string'||!m.mes||m.is_hidden||m.is_system||m.is_user)return false;
    if(m.extra?.api==='manual'||['comment','narrator'].includes(m.extra?.type))return false;
    const prior=parsed.get(m);
    if(prior?.text===m.mes)return prior.ok;
    const ok=storyText(m.mes).length>0;
    parsed.set(m,{text:m.mes,ok});
    return ok;
}
export function eligible(chat,from,to){
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<from||to>=chat.length)return [];
    const floors=[];
    for(let i=from;i<=to;i++){
        if(hasStory(chat[i]))floors.push(i);
    }
    return floors;
}
// SillyTavern assigns the character's greeting an assistant role too.
export function replyFloors(ctx){
    const {chat}=ctx,first=chat[0],card=ctx.characters?.[ctx.characterId];
    const generated=first?.gen_started||first?.gen_finished||first?.extra?.api||first?.extra?.model;
    const greeting=card&&!generated&&first?.mes&&(
        first.mes===card.first_mes||first.mes===card.data?.first_mes||
        card.data?.alternate_greetings?.includes(first.mes)||
        first.swipes?.[0]===card.first_mes&&first.swipes?.includes(first.mes)
    );
    return eligible(chat,greeting?1:0,chat.length-1);
}
export function replyRange(floors,first,last){
    if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<1||last<first||last>floors.length)return;
    return {from:floors[first-1],to:floors[last-1],count:last-first+1};
}
export function createReplay({context,current,enabled,notify,enqueue,prepare,apply}){
    let status={},controller;
    const set=value=>{status={...status,...value};notify();};
    const stop=()=>controller?.abort();
    function reset(){stop();status={};controller=null;}
    function start({from,to,lanes:selection}){
        if(controller)throw Error('已有重算任务');
        const chosen=new Set(selection.filter(k=>Object.hasOwn(lanes,k)));
        if(!chosen.size)throw Error('请选择重算内容');
        if(!enabled())throw Error('请先启用书页之间');
        const ctx=context(),scope=current(),all=replyFloors(ctx);
        const floors=all.filter(i=>i>=from&&i<=to);
        if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to>=ctx.chat.length)throw Error('请检查回复范围');
        if(!floors.length)throw Error('请检查范围，区间内没有可处理的正文');
        const ctl=controller=new AbortController(),signal=ctl.signal;
        const check=()=>{
            signal.throwIfAborted();
            if(current()!==scope||!enabled())throw new DOMException('聊天已切换','AbortError');
        };
        const snapshot=lineage(ctx,to);
        const first=all.indexOf(floors[0])+1;
        status={scope,running:true,done:0,total:floors.length,from,to,first,last:first+floors.length-1,selection:[...chosen]};
        notify();
        return enqueue(async()=>{
            try{
                const {turns,path,scope:storage}=await snapshot;
                const keys=new Map(turns.map(t=>[t.floor,t]));
                check();
                const session=await prepare(chosen,signal,storage,path);
                for(const floor of floors){
                    check();
                    const key=keys.get(floor);
                    if(!key||path.get(floor)!==(await lineage(context(),floor)).path.get(floor))throw Error('楼层已变更，请重新选择范围');
                    check();
                    const {chat}=context();
                    const query=storyText(chat.slice(0,floor).findLast(m=>m?.is_user&&!m.is_hidden&&!m.is_system)?.mes);
                    set({floor,reply:first+status.done});
                    await apply(key,chat[floor].mes,{query,chosen,signal,check,session});
                    if(controller!==ctl)return;
                    set({done:status.done+1});
                }
                set({message:'已完成'});
            }catch(e){
                if(controller===ctl)set({message:e.name==='AbortError'?'已停止':e.message});
            }finally{
                if(controller===ctl){controller=null;set({running:false});}
            }
        });
    }
    return {start,stop,reset,get status(){return status;}};
}

export function replayPanel(engine,pane,context,signal){
    let root,scope,preview,followEnd;
    function open(){
        const all=replyFloors(context()),task=engine.replay.status;
        if(!pane.contains(root??null)||scope!==engine.current()){
            root?.remove();
            scope=engine.current();
            followEnd=!task.total;
            const defaults=task.selection||['memory',...stateKeys,...(engine.hasWorld()?['world']:[]),...(engine.workshop.auto()?['modules']:[])];
            const input=(name,title,n)=>'<label class="field"><span>'+title+'</span><input type="number" inputmode="numeric" name="'+name+'" min="1" step="1" value="'+n+'" required></label>';
            root=document.createElement('form');
            root.className='replay';
            root.innerHTML='<div class="replay-total">当前分支 <b data-total></b></div>'+
                '<div class="replay-range">'+input('from','起始回复',task.first??(all.length?1:''))+input('to','结束回复',task.last??(all.length||''))+'</div>'+
                '<div class="replay-lanes">'+Object.entries(lanes).map(([id,label])=>'<label><input type="checkbox" name="lane" value="'+id+'" '+(defaults.includes(id)?'checked':'')+'>'+h(label)+'</label>').join('')+'</div>'+
                '<p class="info" data-count></p><div class="actions"><button class="action" type="submit">开始重算</button>'+
                '<button type="button" class="action" data-halt>停止</button></div><p role="status"></p>';
            pane.append(root);
            const start=root.elements.namedItem('from'),end=root.elements.namedItem('to');
            const selection=()=>[...root.querySelectorAll('input:checked')].map(el=>el.value);
            preview=(floors=replyFloors(context()))=>{
                const total=floors.length,running=engine.replay.status.running;
                root.querySelector('[data-total]').textContent='共 '+total+' 条 AI 回复';
                if(total&&start.max==='0'&&!start.value)start.value='1';
                start.max=end.max=String(total);
                if(followEnd&&!running)end.value=total||'';
                const range=replyRange(floors,start.valueAsNumber,end.valueAsNumber);
                root.querySelector('[data-count]').textContent=!total?'当前没有可重算的 AI 回复':range?
                    '已选 '+range.count+' 条 AI 回复 · 酒馆 #'+range.from+(range.from===range.to?'':' 至 #'+range.to):
                    '请按 AI 回复序号填写 1 至 '+total+'，起始不能大于结束';
                root.querySelector('[type=submit]').disabled=!range||!selection().length||!!running;
                return range;
            };
            root.addEventListener('input',e=>{
                if(e.target===end)followEnd=false;
                preview();
            });
            root.addEventListener('submit',e=>{
                e.preventDefault();
                const range=preview(),selected=selection();
                if(!range||!selected.length||engine.replay.status.running)return;
                const label=start.value===end.value?'第 '+start.value+' 条':'第 '+start.value+' 至 '+end.value+' 条';
                if(!globalThis.confirm('重算'+label+' AI 回复，共 '+range.count+' 条？\n'+selected.map(k=>lanes[k]).join('、')+' 将逐条替换，停止后保留已完成的回复。'))return;
                try{void engine.replay.start({from:range.from,to:range.to,lanes:selected});}
                catch(err){root.querySelector('[role=status]').textContent=err.message;}
            });
            root.querySelector('[data-halt]').onclick=()=>engine.replay.stop();
        }
        for(const el of root.querySelectorAll('input'))el.disabled=!!task.running;
        root.querySelector('[data-halt]').hidden=!task.running;
        preview(all);
        if(task.total){
            root.querySelector('[role=status]').textContent=(task.running?'正在处理':task.message||'')+
                (task.reply!=null&&task.done<task.total?' · 第 '+task.reply+' 条 AI 回复（#'+task.floor+'）':'')+' · '+task.done+' / '+task.total;
        }
    }
    signal.addEventListener('abort',()=>engine.replay.stop(),{once:true});
    return {open};
}
