import {losesVisualDetail} from './appearance.js';
import {stateLimit} from './field-guide.js';
import {itemDetails} from './item-details.js';
import {splitList} from './inventory.js';

function* unpack(items){
    for(const item of items){
        yield item;
        yield* unpack(item.contents);
    }
}
const contents=value=>unpack(splitList(value).map(itemDetails));

// These notes are display metadata. Never rewrite possession, totals or quoted evidence.
export function missingNotes(state,limit=12){
    const here=new Set(state.filter(r=>r.field==='在场'&&r.value==='是').map(r=>r.name));
    const rank=r=>r.type==='主角'?0:here.has(r.name)?1:2;
    const bags=state.filter(r=>r.field==='物品').sort((a,b)=>rank(a)-rank(b));
    const pending=[];
    for(const bag of bags){
        const known=new Set((bag.itemNotes||[]).map(n=>n.name));
        for(const item of contents(bag.value)){
            if(!item.name||item.description||known.has(item.name)||item.name.length>90)continue;
            known.add(item.name);
            pending.push({owner:bag.name,name:item.name});
            if(pending.length===limit)return pending;
        }
    }
    return pending;
}
export function readNotes(raw,pending){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return [];
    return pending.flatMap(({owner,name},i)=>{
        const value=raw[i+1];
        if(typeof value!=='string')return [];
        const note=value.trim();
        if(!note||note===name||/^(?:无|暂无|未知|不明|略)$|原文|第\s*\d+\s*楼/.test(note))return [];
        return [{owner,name,note:note.slice(0,stateLimit).replace(/[\uD800-\uDBFF]$/u,'')}];
    });
}
export function addedNotes(additions){
    return additions.flatMap(({owner,label,note})=>readNotes({1:note},[{owner,name:itemDetails(label).name}]));
}
export function projectNotes(state,changes,notes){
    const touched=new Set(changes.filter(r=>r?.field==='物品').map(r=>r.type==='主角'?'主角':r.name));
    for(const n of notes)if(n?.owner)touched.add(n.owner);
    for(const name of touched){
        const bag=state.get(JSON.stringify([name==='主角'?'主角':'人物',name,'物品']));
        if(!bag)continue;
        const names=new Set([...contents(bag.value)].map(i=>i.name));
        const byName=new Map();
        for(const n of [...(bag.itemNotes||[]),...notes]){
            if(n?.owner===name&&names.has(n.name)&&typeof n.note==='string'&&
                !losesVisualDetail('物品简介',n.note,byName.get(n.name)?.note))byName.set(n.name,n);
        }
        if(byName.size)bag.itemNotes=[...byName.values()];
        else delete bag.itemNotes;
    }
}
