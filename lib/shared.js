import {witnesses} from './continuity.js';
import {mentionedPeople} from './focus.js';

// Normalize actor identifiers only. Pronouns inside dialogue and prose
// always belong to their original speakers.
export function playerIdentity(name){
    const keys=new Set(['我','你','主角','{{user}}',name].filter(Boolean));
    return value=>keys.has(value);
}

// A subject of conversation need not have taken part. In particular, the
// addressee of a letter is not a witness to someone handing it to a courier.
export function participants(e,isPlayer,includeReports=false){
    if(e.inactive||!e.quote||!(['亲历','约定'].includes(e.kind)||includeReports&&e.kind==='听闻'))return [];
    const people=e.people||[],known=witnesses(e);
    if(!people.some(isPlayer)||!known.some(isPlayer))return [];
    return [...new Set(people.filter(n=>!isPlayer(n)&&n?.length>=2&&known.includes(n)))];
}
// A report already selected from a direct conversation covers its speaker,
// not the third party being talked about. It remains a report, never proof.
export function coveredContacts(rows,player){
    const isPlayer=playerIdentity(player);
    return new Set(rows.flatMap(({event})=>event?participants(event,isPlayer,true):[]));
}
// Only look up prior personal exchanges for explicitly named returning
// characters. Group observation, intention and hearsay cannot fill this slot.
export function reunions(events,world,query,state,player){
    const names=state.filter(x=>x.type==='人物').map(x=>x.name);
    const targets=mentionedPeople(world,query,names);
    // The selector can still recall any relevant event with a companion.
    // Do not inject the two last private meetings while still together.
    for(const row of state)if(row.type==='人物'&&row.field==='在场'&&row.value==='是')targets.delete(row.name);
    const records=new Map(),isPlayer=playerIdentity(player);
    if(!targets.size)return records;
    for(let i=events.length-1;i>=0;i--){
        const e=events[i],people=participants(e,isPlayer);
        if(people.length!==1||!targets.has(people[0])||(e.people||[]).length!==2)continue;
        const name=people[0],list=records.get(name)||[];
        if(list.length<2){list.push(e);records.set(name,list);}
        if(list.length===2)targets.delete(name);
        if(!targets.size)break;
    }
    return records;
}
// Both send-time recall and the planner use the active branch, not a second
// mutable relationship log. Older saves can be read without re-summarizing.
export function participation(node,events,world,player,floor,since){
    if(!node||!Number.isInteger(floor))return [];
    const available=[],isPlayer=playerIdentity(player);
    const names=new Set();
    for(let i=events.length-1;i>=0;i--){
        const e=events[i];
        if(e.floor<=since)break;
        if(e.floor>floor)continue;
        const people=participants(e,isPlayer);
        if(!people.length)continue;
        for(const name of people)names.add(name);
        available.push({e,people});
    }
    if(!names.size)return [];
    const involved=mentionedPeople(world,node.text,[...names]);
    const out=[];
    for(const {e,people}of available){
        const actors=people.filter(name=>involved.has(name));
        if(!actors.length)continue;
        out.push({id:e.id,kind:e.kind,actors,current:e.floor===floor,time:e.recordedAt,
            summary:e.summary||e.title,quote:e.quote});
        if(out.length===6)break;
    }
    return out.reverse();
}

