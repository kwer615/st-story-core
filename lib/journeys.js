import {calendarStamp} from './story-days.js';

// Keep only public place names. The planner can mention motives or secrets
// in the same sentence; it must never be copied wholesale into a meeting.
function knownSite(site,nodes,world){
    const matches=s=>s?.startsWith(site)||site.length>=4&&s?.startsWith(site.slice(0,2))&&s.endsWith(site.slice(2));
    return nodes.some(n=>matches(n.where.split('·')[1]))||world.some(r=>
        !r.foreign&&/\|(?:地点|组织)·/u.test(r.label)&&(matches(r.label.split('·')[1]?.split(' ')[0])||r.matches?.some(matches)));
}
function destination(name,story,route,world,since,now){
    for(let i=story.length-1;i>=0;i--){
        const w=story[i];
        if(w.floor<=since)break;
        const step=w.developments?.find(d=>d.basis===w.anchor&&d.step);
        if(!step||!step.progress?.includes(name))continue;
        const node=route.nodes.find(n=>n.code===step.basis);
        if(!node||node.distance<0||step.stage!=='结束'||!node.text.includes(step.source))return;
        for(const part of step.source.split(/[。！？，；]/u)){
            const phrase=part.trim();
            if(!phrase.startsWith(name)||!step.progress.includes(phrase))continue;
            const site=phrase.slice(name.length).match(/^(?:返回|回到?|动身前往|前往|抵达|到达|赶往|留在)(\p{Script=Han}{2,16})$/u)?.[1];
            if(!site||!knownSite(site,route.nodes,world))continue;
            const at=w.time&&calendarStamp(w.time);
            if(!now||!at||(now.year===null)!==(at.year===null))return phrase;
            if(at.day>now.day)return;
            const when=now.day>at.day?(now.day-at.day)+'天前':'当天';
            return when+'（'+w.time+'）已推进到'+phrase;
        }
        return;
    }
}

// A dated departure is a local fact; the destination is still provisional.
// Neither one moves a character in the ledger.
export function journeyHints(story,route,state,events,world,targets,scheduled){
    const hints=[],routed=new Set();
    if(!route?.nodes?.length||!targets.size)return {hints,routed};
    const now=calendarStamp(route.transition?.to||state.find(r=>r.type==='场景'&&r.field==='时间')?.value);
    const times=new Map(),away=[];
    for(const name of targets){
        const absent=state.find(r=>r.type==='人物'&&r.name===name&&r.field==='在场');
        if(absent?.value!=='否'||!absent.floor)continue;
        const evidence=events?.findLast(e=>e.floor===absent.floor&&e.kind==='离场安排'&&e.quote&&
            !e.inactive&&!e.clarification&&e.people?.includes(name));
        const left=evidence?.recordedAt&&calendarStamp(evidence.recordedAt);
        if(now&&left&&now.day>left.day&&(now.year===null)===(left.year===null)){
            const list=times.get(evidence.recordedAt)||[];
            list.push(name);
            times.set(evidence.recordedAt,list);
        }
        if(scheduled.has(name)){
            // A travel premise can explain an absence, never a destination,
            // companion, secret, or confirmed meeting.
            const node=route.calendar;
            const first=node?.text.split(/[，。；！？]/u,1)[0]||'';
            if(!node?.cause&&!route.finished?.has(node.code)&&first.startsWith(name)&&
                /^(?:已|正|正在|仍在)?(?:外出|远行|离开|离校|出差|出海|启程|离城|出发|在外)/u.test(first.slice(name.length)))
                away.push(name);
            continue;
        }
        // Personal forecasts can be newer than this trip without being
        // evidence of a later move. Only the physical record supersedes it.
        const since=state.filter(r=>r.type==='人物'&&r.name===name&&['位置','状态','在场'].includes(r.field))
            .reduce((n,r)=>Math.max(n,r.floor||0),absent.floor);
        const phrase=destination(name,story,route,world,since,now);
        if(phrase){routed.add(name);hints.push(phrase);}
    }
    const lines=[];
    if(away.length)lines.push('同期行程参考 · '+away.join('、')+'可能外出，是否回来要看本局消息。');
    if(times.size)lines.push([...times].map(([at,names])=>names.join('、')+'上次离场于'+at+'，距今'+(now.day-calendarStamp(at).day)+'天').join('。'));
    if(hints.length)lines.push('幕后行程 · '+hints.join('。')+'。是否遇见仍看现场。');
    return {hints:lines,routed};
}

