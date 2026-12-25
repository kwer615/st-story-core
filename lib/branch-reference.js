import {participation} from './shared.js';

// The book is immutable. Only a change tied to a player's witnessed event
// on the active branch can retire a clause from the writing reference.
const parts=text=>text.match(/[^，；。！？]+[，；。！？]?/gu)||[];
const body=part=>part.replace(/[，；。！？]$/u,'').trim();
export function exclusions(text,list){
    if(!Array.isArray(list))return [];
    const vocabulary=parts(text).map(body);
    const selected=new Set(list.filter(x=>typeof x==='string').flatMap(x=>parts(x).map(body)));
    const result=vocabulary.filter((x,i)=>x&&selected.has(x)&&vocabulary.lastIndexOf(x)===i&&vocabulary.indexOf(x)===i);
    return result.length===vocabulary.length?[]:result;
}
export function branchText(text,branch){
    if(!branch?.omit?.length)return text;
    const drop=new Set(branch.omit);
    return text.split(/(?<=[。！？])/gu).map(sentence=>{
        let kept='',gap=false,changed=false;
        for(const fragment of parts(sentence)){
            if(drop.has(body(fragment))){gap=true;changed=true;continue;}
            // Do not join a surviving predicate to the wrong speaker.
            if(gap)kept+='……';
            kept+=fragment;
            gap=false;
        }
        if(!changed)return sentence;
        return gap?kept.replace(/[，；]$/u,'。'):kept;
    }).join('')||text;
}

// Follow only consecutive records of this node. Keep the evidence, never a
// private forecast or the model's preferred ending, in the public projection.
function branchReference(node,history,events,world,player){
    // Stage describes the current scene. The origin may be many turns
    // earlier. A legacy receipt is recoverable only from actual participation.
    const decisions=history.filter(w=>(Object.hasOwn(w,'revision')?w.revision?.floor===w.floor:
        w.reasons?.includes('玩家参与'))&&w.developments?.some(d=>d.basis===node.code&&d.stage==='改道'));
    if(!decisions.length)return;
    const byFloor=new Map(history.filter(w=>w.revision).map(w=>[w.revision.floor,w.revision]));
    // A later decision can also restore a previously blocked outcome.
    for(const w of decisions.reverse()){
        const change=w.developments.find(d=>d.basis===node.code&&d.stage==='改道');
        if(!change.source||!node.text.includes(change.source))continue;
        const receipt=byFloor.get(w.floor);
        const options=participation(node,events,world,player,w.floor,w.floor-1);
        const fact=receipt?options.find(e=>e.id===receipt.id&&e.quote===receipt.quote):
            options.findLast(e=>e.kind==='约定')||options.at(-1);
        if(!fact||events.find(e=>e.id===fact.id)?.clarification)continue;
        return {floor:w.floor,id:fact.id,kind:fact.kind,quote:fact.quote,summary:fact.summary,step:change.step,
            checked:!!receipt,omit:exclusions(node.text,receipt?.omit)};
    }
}

// locateStory owns fresh node copies. Project past consequences once on these
// copies for both the writer and the planner, leaving book text and the current
// planner's step numbers intact. Use the latest visit to each past node.
export function applyBranches(route,records,events,world,player){
    records=records.filter(w=>w.anchor||w.waitingFor?.length||w.side);
    const seen=new Set();
    route.changes=new Map();
    const nodes=new Map(route.nodes.map(n=>[n.code,n]));
    let current;
    for(let end=records.length;end>0;){
        const code=records[end-1].anchor;
        let start=end-1;
        while(start&&records[start-1].anchor===code)start--;
        const node=nodes.get(code);
        if(node&&!seen.has(code)){
            seen.add(code);
            const active=node===route.calendar&&end===records.length;
            const branch=branchReference(node,records.slice(start,end),events,world,player);
            if(branch)route.changes.set(node.code,branch);
            if(active)current=branch;
            else if(branch?.omit.length&&node!==route.calendar&&(node.distance>0||node===route.previous))
                node.text=branchText(node.text,branch);
        }
        end=start;
    }
    return current;
}

export function revisionFor(input,plot,raw,floor){
    const branch=input.arc?.branch;
    const change=plot?.stage==='改道';
    if(!change&&(!branch||branch.checked))return;
    const available=(input.shared||[]).filter(e=>e.current);
    const prior=branch&&(raw?.changedBy===branch.id||!raw?.changedBy&&(!change||!available.length));
    const fact=prior?branch:raw?.changedBy?available.find(e=>e.id===raw.changedBy):
        available.findLast(e=>e.kind==='约定')||available.at(-1);
    if(prior&&branch.checked&&!Array.isArray(raw?.omit))return;
    if(!fact?.quote)return;
    const source=input.canon.find(x=>x.id===input.anchor)?.text;
    if(!source)return;
    return {floor:prior?branch.floor:floor,id:fact.id,quote:fact.quote,
        omit:exclusions(source,raw?.basis===input.anchor?raw.omit:null)};
}

