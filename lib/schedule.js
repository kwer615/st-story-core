import {calendarStamp} from './story-days.js';
import {branchText,exclusions} from './branch-reference.js';
import {participation} from './shared.js';

// Only the writer's confirmed events and a specific edition of the book
// can authorize an exception. Never save a second mutable world calendar.
const key=(chapter,node)=>chapter.plot+'#'+node.node;
const dayOf=node=>calendarStamp(node.where.split('·')[0]);
function movedTo(when,source,now){
    if(typeof when!=='string'||!now?.explicit)return;
    const old=dayOf(source),next=calendarStamp(when);
    if(!old?.explicit||!next?.explicit||next.after||next.before&&next.before!==old.before)return;
    if(next.day<now.day||next.day===old.day)return;
    return old.before+next.year+'年'+next.month+'月'+next.date+'日·'+source.where.split('·').slice(1).join('·');
}

// Make the affected passage explicit. Unrelated scenes on the same day
// and parallel threads are never shifted by a global offset.
export function scheduleChange(input,plot,revision,proposal,floor){
    if(plot?.stage!=='改道'||revision?.floor!==floor||proposal?.changedBy!==revision.id||
        !Array.isArray(proposal.adjust)||!input.window)return;
    const origin=input.window.find(n=>n.id===input.anchor);
    if(!origin)return;
    const now=calendarStamp(input.scene.时间);
    const items=[];
    for(const source of input.window){
        const candidates=proposal.adjust.filter(x=>x?.id===source.id);
        if(candidates.length!==1)continue;
        const raw=candidates[0];
        const when=movedTo(raw.when,source,now);
        const cancel=raw.cancel===true;
        const omit=source===origin?(when?revision.omit:[]):exclusions(source.text,raw.omit);
        if(cancel&&raw.when)continue;
        if(!cancel&&!when&&!omit.length)continue;
        items.push({source,...(cancel?{cancel}:{...(when?{when}:{}),...(omit.length?{omit}:{})})});
    }
    if(items.length)return {origin,items};
}

export function storyOnPath(world,history,events,player){
    const changes=history.filter(w=>w.revision?.schedule&&w.revision.floor===w.floor);
    if(!changes.length)return world;
    const points=new Map();
    for(const chapter of world)if(chapter.plot&&!chapter.foreign)
        for(const node of chapter.nodes)points.set(key(chapter,node),node);
    const matches=source=>{
        const row=points.get(source.id);
        return row&&!row.cancelled&&row.where===source.where&&row.text===source.text;
    };
    for(const w of changes){
        const {id,quote,schedule:{origin,items}}=w.revision;
        if(origin.id!==w.anchor||!matches(origin)||!w.developments.some(d=>d.basis===w.anchor&&d.stage==='改道'))continue;
        const event=participation(origin,events,world,player,w.floor,w.floor-1).find(e=>e.id===id&&e.quote===quote);
        if(!event||events.find(e=>e.id===id)?.clarification)continue;
        for(const change of items){
            const {source,when,cancel}=change;
            if(!matches(source))continue;
            const node=points.get(source.id),where=when||node.where;
            const text=branchText(node.text,change);
            const cause={id,kind:event.kind,summary:event.summary,quote};
            points.set(source.id,{...node,where,text,label:where+' '+text,cause,
                ...(cancel?{cancelled:true}:{}),...(when||cancel?{replaced:node.replaced||node.where}:{})});
        }
    }
    return world.map(chapter=>{
        if(!chapter.plot||chapter.foreign)return chapter;
        const nodes=chapter.nodes.map(node=>points.get(key(chapter,node)));
        if(nodes.every((node,i)=>node===chapter.nodes[i]))return chapter;
        return {...chapter,nodes:nodes.filter(n=>!n.cancelled),retired:nodes.filter(n=>n.replaced).map(n=>n.replaced),
            changes:nodes.filter(n=>n.cause).map(n=>({id:key(chapter,n),cause:n.cause}))};
    });
}
