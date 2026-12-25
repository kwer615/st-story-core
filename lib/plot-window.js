import {period} from './plot-scene.js';
import {branchText} from './branch-reference.js';
import {calendarStamp} from './story-days.js';
import {sceneFields} from './ledger.js';
import {sceneOf} from './timeline.js';
import {calendarEra} from './card-sync.js';

// A header may abbreviate a date. Use the current branch's full clock
// to resolve its year without borrowing one from another calendar.
function datedSources(rows){
    const clocks=rows.map(row=>calendarStamp(row.时间));
    return rows.map((row,i)=>{
        const stamp=clocks[i];
        if(!stamp||stamp.explicit)return row;
        const era=calendarEra(stamp.before);
        const base=clocks.find(s=>s?.explicit&&(!era||calendarEra(s.before)===era));
        if(!base)return row;
        const full=calendarStamp(row.时间,base);
        if(!full)return row;
        const label=(era?stamp:base).before.match(/[\p{Script=Han}]{1,10}历$/u)?.[0]||'';
        return {...row,时间:label+full.year+'年'+full.month+'月'+full.date+'日'+full.after};
    });
}

// Resolve the read-only clock separately from the status snapshot. An
// unfinished update must never put last turn's cast back in the room.
export function plotScene(ctx,rows,through,waiting=false){
    let saved=ctx.chatMetadata?.variables?.douluo_state;
    if(typeof saved==='string')try{saved=JSON.parse(saved);}catch{saved=null;}
    const state=sceneOf(rows);
    let header={};
    let latest=-1;
    for(let i=Math.min(through??Infinity,(ctx.chat?.length||0)-1);i>=0;i--){
        const m=ctx.chat[i];
        if(!m||m.is_user||m.is_hidden||m.is_system)continue;
        if(/<douluo_scene\b/i.test(m.mes)){
            header=sceneOf(sceneFields(m.mes));
            latest=i;
        }
        break;
    }
    const card=saved&&!saved.uninitialized?{时间:saved.time,地点:saved.location,阶段:saved.plotStage,
        剧情编号:saved.plotProgression?.currentChapterAnchor}:{};
    const clockFloor=rows.find(s=>s.type==='场景'&&s.field==='时间')?.floor;
    // A completed receipt can omit the clock. A newer, dated header still
    // outranks that inherited value, never an explicit same-floor end time.
    const newer=Number.isInteger(clockFloor)&&clockFloor<latest&&calendarStamp(header.时间);
    const sources=datedSources(waiting||newer?[header,state,card]:[state,header,card]);
    const primary=sources[0];
    const clock=sources.find(x=>typeof x.时间==='string'&&calendarStamp(x.时间));
    const scene={};
    for(const key of ['时间','地点','阶段','剧情编号']){
        if(key==='时间'&&clock){scene[key]=clock.时间;continue;}
        for(const row of sources){
            if(row!==primary&&clock&&calendarStamp(row.时间)?.day!==calendarStamp(clock.时间).day)continue;
            if(typeof row[key]==='string'&&row[key].trim()){scene[key]=row[key];break;}
        }
    }
    return scene;
}

export function plotFocus(route,scene){
    const nodes=route.nodes.filter(n=>n.compatible);
    const clock=period(calendarStamp(scene.时间)?.after||'');
    const score=n=>Math.abs(n.distance)*16+(clock<0||n.inPeriod?0:n.slot<0?4:Math.abs(n.slot-clock));
    const byDate=nodes.filter(n=>n.distance!==null).reduce((best,n)=>
        !best||score(n)<score(best)||score(n)===score(best)&&n.here&&!best.here?n:best,null);
    const matched=nodes.includes(route.current)?route.current:null;
    const explicit=!byDate&&nodes.find(n=>n.code===scene.剧情编号);
    const at=matched||route.nearest?.[0]||byDate||explicit||nodes[0];
    const label=matched?'场景对应':route.nearest?.length?'地点相近':byDate?'时间相近':explicit?'剧情定位':'开篇';
    return {nodes,at,matched,label};
}

// Expand the reference day to complete book entries on both sides.
// Keep individual node numbers for stable references even after rescheduling.
export function plotWindow(route,scene){
    const {nodes,at,matched,label}=plotFocus(route,scene);
    if(!at)return [];
    const chapters=[...new Set(nodes.map(n=>n.chapter))];
    const day=at.distance===null?[at]:nodes.filter(n=>n.distance===at.distance);
    const selected=new Set(day.map(n=>n.chapter));
    // Between equally close dates, cover both edges of the gap. A reminder
    // about tomorrow doesn't move today's clock or mark tomorrow as current.
    if(!matched&&at.distance)for(const n of nodes){
        if(n.distance===-at.distance)selected.add(n.chapter);
    }
    for(const chapter of [...selected]){
        const i=chapters.indexOf(chapter);
        if(i>0)selected.add(chapters[i-1]);
        if(i+1<chapters.length)selected.add(chapters[i+1]);
    }
    const focus=chapters.indexOf(at.chapter),center=nodes.indexOf(at);
    const distance=new Map(nodes.map((n,i)=>[n,Math.abs(i-center)]));
    return chapters.flatMap((ch,i)=>{
        if(!selected.has(ch))return [];
        const role=ch===at.chapter?label:day.some(n=>n.chapter===ch)?'同日':i<focus?'前文':'后续';
        const members=nodes.filter(n=>n.chapter===ch);
        const node=members.reduce((best,n)=>distance.get(n)<distance.get(best)?n:best);
        return [{chapter:ch,node,role,current:ch===at.chapter,members}];
    });
}

// Standalone timeline for cards without imported texts. The novel reader
// consumes the window above as an index only, never this rendered synopsis.
export function directPlot(route,scene,window=plotWindow(route,scene)){
    return window.map(({chapter:ch,role,current,members})=>{
        const heading='【附近原著剧情 · '+role+' · '+ch.plot+'】';
        const lines=[heading+' '+ch.title];
        if(current){
            lines.push('以下各段为原著参照，前后事未必在本局发生。沿用玩家实际造成的变化，不据此跳时或判定在场。');
            if(route.side)lines.push('本局正在支线中。');
            if(route.branch)lines.push('本局变化：'+(route.branch.summary||route.branch.quote||''));
        }
        for(const n of members){
            const note=route.finished?.has(n.code)?'本局已结束':n===route.current?'对应场景':'';
            const cause=n===route.current?route.branch||n.cause:n.cause;
            lines.push('['+n.code+(note?' '+note:'')+'] '+n.where+' '+branchText(n.text,cause));
        }
        return {id:ch.id,code:ch.plot,heading,text:lines.join('\n')};
    });
}

// Use the real entries for this generation only. The underlying book is
// shared across saves and must not inherit another branch's activation.
export function projectPlot(payload,book,sections){
    const selected=new Map(sections.map(s=>[s.code,s]));
    const applied=new Set();
    for(const list of [payload.characterLore,payload.chatLore,payload.globalLore,payload.personaLore]){
        if(!Array.isArray(list))continue;
        for(const [i,entry] of list.entries()){
            if(entry?.world!==book)continue;
            const name=String(entry.comment||entry.name||'').trim();
            const match=name.match(/^(D[1-4](?:·神界)?)\|剧情\|(\d+)\|/u);
            if(!match&&!/^D[1-4](?:·神界)?\|主线事件节点总表/u.test(name))continue;
            const section=match&&selected.get(match[1]+'·'+match[2]);
            // Only one route may deliver a managed chapter. A book can
            // appear in multiple lore lists and can also be keyword-active.
            if(!section||applied.has(section)){
                list[i]={...entry,disable:true,constant:false,content:''};
                continue;
            }
            list[i]={...entry,disable:false,constant:true,ignoreBudget:true,probability:100,
                preventRecursion:true,excludeRecursion:true,order:60+sections.indexOf(section)/1000,
                content:section.text};
            applied.add(section);
        }
    }
    return applied;
}
