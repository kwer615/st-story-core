import {summaryLimit} from './field-guide.js';
import {splitList} from './inventory.js';
import {itemDetails} from './item-details.js';
import {projectNotes} from './item-notes.js';
// A branch-local view of an event. The original evidence, ID, date, kind and
// source paragraph never come from the editor or a model's replacement text.
function fields(e){
    return {title:e.title||'',summary:e.summary||'',place:e.place||'',
        people:e.people||[],knownBy:e.knownBy||[],inactive:!!e.inactive};
}
export function fingerprint(e){
    return JSON.stringify([e.id,e.quote,fields(e),e.revisions?.length||0]);
}
export function revise(e,values,floor,actor){
    const before=fields(e);
    const after=fields({...before,...values});
    if(JSON.stringify(before)===JSON.stringify(after))return;
    const revisions=[...(e.revisions||[]),{floor,actor,before}];
    Object.assign(e,after,{revisions,correctedAt:floor});
}
export function manualEdit(event,action,values){
    const current=fields(event);
    const parsed=(name,max)=>{
        const s=String(values[name]??'').trim();
        if(s.length>max)throw Error('内容过长，未保存');
        return s;
    };
    const people=name=>[...new Set(parsed(name,256).split(/[，,、\n]/).map(x=>x.trim()).filter(Boolean))];
    let next;
    if(action==='save'){
        next={...current,title:parsed('title',45),summary:parsed('summary',summaryLimit),place:parsed('place',48),
            people:people('people'),knownBy:people('knownBy')};
        if(!next.title||!next.summary)throw Error('请保留标题和摘要');
    }else if(action==='restore')next=event.revisions?.at(-1)?.before;
    else if(action==='toggle')next={...current,inactive:!current.inactive};
    if(!next||JSON.stringify(current)===JSON.stringify(next))throw Error('没有改动');
    return {id:event.id,from:fingerprint(event),values:next};
}
export function applyManualEdits(events,row){
    const edits=row.memory?.edits;
    if(!Array.isArray(edits))return;
    for(const edit of edits){
        const e=events.get(edit?.id);
        if(e&&edit.from===fingerprint(e)){
            revise(e,edit.values,row.floor,'玩家');
            e.manual=true;
        }
    }
}




function removeNestedItem(entry,childIndex,childRaw,childName){
    const open=entry.lastIndexOf('（')>=0?entry.lastIndexOf('（'):entry.lastIndexOf('(');
    const close=entry.endsWith('）')||entry.endsWith(')')?entry.length-1:-1;
    if(open<0||close<=open)return entry;
    const inner=entry.slice(open+1,close);
    const m=inner.match(/^内含[：:]?\s*/u);
    if(!m)return entry;
    const items=splitList(inner.slice(m[0].length));
    let idx=Number.isInteger(childIndex)&&childIndex>=0&&items[childIndex]===childRaw?childIndex:items.indexOf(childRaw);
    if(idx<0&&childName)idx=items.findIndex(x=>itemDetails(x).name===childName);
    if(idx<0)return entry;
    items.splice(idx,1);
    const base=entry.slice(0,open).trim();
    return items.length?base+'（内含'+items.join('、')+'）':base;
}
export function stateManualEdit(action,target){
    if(action==='removePerson'){
        const name=String(target?.name??target??'').trim();
        if(!name||name==='主角'||name.length>28)throw Error('无效的人物名称');
        return {kind:'removePerson',name};
    }
    if(action==='removeItem'){
        const owner=String(target?.owner??'').trim();
        const raw=String(target?.raw??'').trim();
        const name=String(target?.name??itemDetails(raw).name??'').trim();
        if(!owner||(!raw&&!name))throw Error('无效的物品信息');
        const index=Number.isInteger(target?.index)&&target.index>=0?target.index:-1;
        const edit={kind:'removeItem',owner,index,raw,name};
        if(Number.isInteger(target?.childIndex)&&target.childIndex>=0){
            edit.childIndex=target.childIndex;
            edit.childRaw=String(target?.childRaw??'').trim();
            edit.childName=String(target?.childName??itemDetails(edit.childRaw).name??'').trim();
        }
        return edit;
    }
    if(action==='removeWorld'){
        const floor=Number(target?.floor??target);
        if(!Number.isInteger(floor)||floor<0)throw Error('无效的世界动态楼层');
        const {person,thread}=target||{};
        if(person!==undefined||thread!==undefined){
            const key=person??thread;
            if(typeof key!=='string'||!key.trim()||key.length>512||!!person===!!thread)throw Error('无效的世界动态');
            return {kind:'removeWorld',floor,...(person?{person}:{thread})};
        }
        return {kind:'removeWorld',floor};
    }
    throw Error('不支持的手动编辑操作');
}
export function applyStateEdits(state,row){
    const edits=row?.memory?.stateEdits;
    if(!Array.isArray(edits)||!edits.length)return;
    for(const edit of edits){
        if(!edit||typeof edit!=='object')continue;
        if(edit.kind==='removePerson'&&edit.name){
            for(const [key,val] of [...state.entries()]){
                if(val?.type==='人物'&&val.name===edit.name)state.delete(key);
            }
        }else if(edit.kind==='removeItem'&&edit.owner){
            const type=edit.owner==='主角'?'主角':'人物';
            const key=JSON.stringify([type,edit.owner,'物品']);
            const bag=state.get(key);
            if(!bag||typeof bag.value!=='string')continue;
            const list=splitList(bag.value);
            let idx=Number.isInteger(edit.index)&&edit.index>=0&&list[edit.index]===edit.raw?edit.index:list.indexOf(edit.raw);
            if(idx<0&&edit.name)idx=list.findIndex(x=>itemDetails(x).name===edit.name);
            if(idx<0)continue;
            if(Number.isInteger(edit.childIndex)&&edit.childIndex>=0){
                list[idx]=removeNestedItem(list[idx],edit.childIndex,edit.childRaw,edit.childName);
            }else{
                list.splice(idx,1);
            }
            if(!list.length){
                state.delete(key);
            }else{
                const updated={...bag,value:list.join('、')};
                state.set(key,updated);
                projectNotes(state,[updated],[]);
            }
        }
    }
}
