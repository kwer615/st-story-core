import {itemDetails} from './item-details.js';
import {supplyPolicy,timedKinds} from './supplies.js';
export {supplyClock as itemClock} from './supplies.js';

// Convert model-facing slot numbers to labels while the original numbering is known.
// Review is limited to possessions actually present in the request.
export function reviewItems(raw,lists,parts,rules){
    const edits=[];
    for(const [owner,slots] of Object.entries(raw||{})){
        if(!Object.hasOwn(lists,owner)||!slots||typeof slots!=='object'||Array.isArray(slots))continue;
        for(const [no,rule] of Object.entries(slots)){
            const kind=typeof rule==='string'?rule:rule?.kind;
            if(!Object.hasOwn(lists[owner],no))continue;
            const label=lists[owner][no],item=itemDetails(label);
            if(!item.name)continue;
            if(kind==='保留'||kind==='常备'||rules?.keep?.some(s=>item.name.includes(s))){
                edits.push({owner,label,kind:'常备'});
                continue;
            }
            if(item.contents.length&&!['杂物','临时'].includes(kind))continue;
            if(timedKinds.has(kind)){
                const policy=supplyPolicy(typeof rule==='string'?{kind}:rule,label,rules);
                if(policy)edits.push({owner,label,...policy});
                continue;
            }
            if(kind!=='临时')continue;
            const seen=parts.some(p=>p.text.includes(item.name));
            edits.push({owner,label,kind,...(rules?.temporaryDays?{expiresDays:rules.temporaryDays}:{}),...(seen?{seen:true}:{})});
        }
    }
    return edits;
}

// Remember only matching item names, not the body. A mention keeps a tool in use,
// without changing the age of its contents, food or medicine.
export function itemMentions(lists,parts){
    const text=parts.map(p=>p.text).join('\n'),seen=[];
    for(const [owner,slots] of Object.entries(lists)){
        function visit({name,contents}){
            if(name.length>=2&&text.includes(name))seen.push([owner,name]);
            contents.forEach(visit);
        }
        for(const label of Object.values(slots))visit(itemDetails(label));
    }
    return seen;
}

