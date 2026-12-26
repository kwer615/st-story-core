import {directPlot,plotWindow} from './plot-window.js';
import {readPassages} from './novels.js';
import {calendarStamp} from './story-days.js';
import {volumeName} from './library.js';
import {branchText,exclusions} from './branch-reference.js';
import {plotCues,rank} from './recall.js';
import {actionText,byEvidence,coordinates,period} from './plot-scene.js';

// A witnessed intervention can change one step of a scene in progress.
// Never revive a cancelled, moved or completed scene, or a planned detour.
function activeRemainder(route){
    const node=route.current;
    if(!node||node.cause||route.finished?.has(node.code))return;
    const branch=route.changes?.get(node.code);
    if(branch?.kind!=='亲历')return;
    const step=node.text.split(/(?<=[。！？])/u).filter(s=>s.trim())[branch.step-1];
    const omit=exclusions(node.text,branch.omit?.length?branch.omit:step?[step]:[]);
    if(!omit.length)return;
    const text=branchText(node.text,{omit});
    return {node:{...node,text,label:node.where+' '+text},omit};
}

// Confirm the scene independently of the player's wording. The timeline
// has already compared the calendar, venue and simultaneous events.
function confirmedScene(timeline,nodes,follow){
    const {route,preview,ongoing}=timeline;
    const node=nodes.find(n=>n.code===route.current?.code);
    if(!node||!node.here||!node.inPeriod)return;
    if(node.linked)return node;
    if(node.distance!==0)return;
    const stage=preview.阶段||'';
    const pinned=preview.剧情编号===node.code||ongoing;
    const clock=period(calendarStamp(preview.时间)?.after);
    const timed=clock>=0&&node.slot===clock;
    const unique=route.nearest?.length===1;
    const stageMatch=byEvidence(nodes,stage,'',true)===node;
    const venue=coordinates(node.where).parts.at(-1);
    const arrived=unique&&(route.transition?.site||follow&&venue&&preview.地点?.includes(venue));
    if(!pinned&&!arrived&&!(timed&&unique)&&!(stageMatch&&(timed||node.weight>=10||
        plotCues(stage,node.text).length>=4)))return;
    return node;
}

// Keep phrases intact. The room and the current activity can name a
// particular part of an event whose cast also appeared the previous day.
function sceneTerms(node,preview,topic){
    const others=node.chapter.nodes.filter(n=>Math.abs(n.node-node.node)===1).map(n=>n.text).join('\n');
    const terms=new Set();
    // An ordinal can narrow a named event, but "第一次" on its own
    // must never discard every candidate actually about that event.
    const subject=node.text.replace(/第[零〇一二两三四五六七八九十百千\d]+(?:阶段|[次回场轮届天日节课组局关步])/gu,' ');
    for(const word of subject.match(/[\p{L}]{3,}/gu)||[]){
        for(let i=0;i<=word.length-3;i++){
            const term=word.slice(i,i+3);
            if(!others.includes(term))terms.add(term);
        }
    }
    const hits=text=>[...terms].filter(term=>text?.includes(term));
    const venue=hits(preview.地点),stage=hits(preview.阶段),action=hits(topic);
    return [...new Set([...venue,...stage,...action])];
}

function sceneSource(node,preview,topic,corpus,current=true,continuation){
    const terms=plotCues(preview.阶段||'',node.text);
    const cues=plotCues(topic,node.text);
    // Several book chapters can share one dated event. Short replies use
    // the validated step or the last action, not the whole event every time.
    const {progress,recent}=continuation||{};
    const step=progress?.steps[progress.last.step-1]?.text;
    const last=recent?sceneTerms(node,{},actionText(recent)):[];
    const detail=last.length>=2?last.join(' '):step&&node.text.includes(step)?step:'';
    // An outline paraphrases the novel. Its words help rank a passage
    // but must not eliminate passages that express it differently.
    const phrases=detail?[]:sceneTerms(node,preview,topic);
    const focus=detail||(phrases.length?[...new Set([...phrases,...cues,...terms])].join(' '):node.text);
    const rare=!phrases.length&&node.text.length<=32?plotCues(node.text,node.text,corpus):[];
    return {chapter:node.chapter,node,members:[node],role:current?'场景对应':'相邻剧情，尚未发生',current,
        confirmed:true,phrases,rare,focus,cues:cues.length?cues:terms};
}

// The saved clock describes the last completed reply. A player can start
// a new activity before a new status snapshot exists (including a swipe).
// Resolve that action for reading only. Never advance the save or planner.
function readingWindow(timeline,window,excluded,remainder){
    const {route,preview,subject}=timeline;
    if(route.side)return [];
    const current=turnFocus(timeline,window,excluded,remainder);
    const at=route.current||route.calendar;
    if(!at||at.distance!==0)return current?[current]:[];
    const local=window.flatMap(s=>s.members).filter(n=>n.chapter.section===at.chapter.section&&
        n.compatible&&!n.prologue&&!n.cause&&!excluded.has(n.code)&&
        n.distance!==null&&n.distance<=0&&n.distance>=-1);
    const pos=route.nodes.indexOf(at);
    const nearby=local.filter(n=>route.nodes.indexOf(n)>=pos&&(n.here||
        route.transition?.site&&n.chapter===at.chapter));
    const action=actionText(subject||'')+' '+(route.transition?.site||'');
    // A lone upcoming scene at this address is still only a candidate.
    // The traveller may simply be passing by, or talking about another day.
    const identified=action.trim()?byEvidence(nearby,action,'',nearby.length===1):null;
    const corpus=timeline.world.flatMap(ch=>ch.plot&&!ch.foreign?ch.nodes:[]);
    const first=identified&&identified.code!==remainder?.node.code&&
        (identified!==at||route.transition&&!current?.confirmed)?
        sceneSource(identified,{地点:route.transition?.site},action,corpus):current;
    if(!first)return [];
    const out=[first];
    // Reserve the next local event independently. Competition for one
    // chapter slot must not remove the transition just beyond this turn.
    const next=route.nodes[route.nodes.findIndex(n=>n.code===first.node.code)+1];
    if(first.confirmed&&next?.here&&nearby.includes(next)&&!next.chapter.personal)
        out.push(sceneSource(next,{},'',corpus,false));
    return out;
}

function turnFocus(timeline,window,excluded,remainder){
    const {route,preview,subject,query}=timeline;
    if(route.side)return;
    const available=window.flatMap(s=>s.members).filter(n=>!excluded.has(n.code));
    const choices=available.filter(n=>n===route.current||route.nearest?.includes(n)||
        n.code===preview.剧情编号&&n.distance===0&&n.inPeriod);
    if(!choices.length)return;
    const stage=preview.阶段||'';
    const follow=!query||/^(?:我)?(?:继续|接着|然后呢|点头|嗯|好|好吧|行|跟上|照做|看看|等着)[。！？…\s]*$/u.test(query);
    const nodes=choices.map(n=>remainder?.node?.code===n.code?remainder.node:n);
    const arrival=timeline.arriving?.filter(name=>nodes.some(n=>n.here&&n.text.includes(name))).join(' ');
    // Use the same distinction as the timeline between something the
    // player is doing now and a plan, a quotation, or a recollection.
    const topic=arrival||(follow?stage:actionText(subject??query));
    const corpus=timeline.world.flatMap(ch=>ch.plot&&!ch.foreign?ch.nodes:[]);
    const descriptions=nodes.map(n=>n.text).join(' ');
    // The current activity can confirm a recurring term (e.g. a lesson or
    // a match) that would be too broad on its own. Never use the clock alone.
    const evidence=[...new Set([...plotCues(topic,descriptions,arrival?undefined:corpus),
        ...plotCues(topic,stage).filter(c=>descriptions.includes(c))])];
    const confirmed=confirmedScene(timeline,nodes,follow);
    if(confirmed)return sceneSource(confirmed,preview,topic,corpus,true,
        follow&&confirmed===route.current?{progress:route.progress,recent:timeline.recent}:undefined);
    if(query&&!evidence.length)return;
    const [first,second]=rank(nodes.map(node=>({node,label:node.text})),evidence.join(' '));
    const node=first.score>(second?.score||0)?first.row.node:nodes.find(n=>n.code===route.current?.code);
    if(!node)return;
    // A clock by itself cannot resume yesterday's scene. Keep genuinely
    // delayed scenes and explicit transitions recognised by the timeline.
    if(node.distance!=null&&node.distance!==0&&!node.delayed)return;
    const cues=evidence.filter(c=>node.text.includes(c));
    if(query&&!cues.length)return;
    // A common action may refine an identified event, even though the
    // same action alone would be too vague to start one.
    const matched=plotCues(topic,node.text);
    // For a full sentence, one incidental pair is insufficient unless
    // the active stage independently identifies the same detail.
    if(!follow&&matched.length===1&&!stage.includes(matched[0])&&
        topic.replace(/[^\p{L}\d]/gu,'').length>8)return;
    return {chapter:node.chapter,node,members:[node],role:'场景对应',current:true,focus:matched.join(' '),cues};
}

export function preparePlot(timeline,library){
    const {route,preview,world}=timeline;
    const window=plotWindow(route,preview);
    const books=new Set(library?.books?.map(b=>b.era));
    const changes=new Map(route.changes);
    for(const ch of world)for(const item of ch.changes||[])changes.set(item.id,item.cause);
    const excluded=new Set([...changes.keys(),...(route.finished||[])]);
    const affected=new Set([...excluded].map(id=>id.split('#')[0]));
    const reading=books.size>0;
    const remainder=books.has(route.current?.chapter.section)?activeRemainder(route):undefined;
    if(remainder)excluded.delete(remainder.node.code);
    const eligible=readingWindow(timeline,window,excluded,remainder);
    const focus=eligible[0];
    if(focus?.confirmed){
        // An index boundary can split a scene. Keep the neighbouring ranges
        // as search locations only, never as alternative plot events.
        const sameVolume=window.filter(s=>s.chapter.section===focus.chapter.section&&!s.chapter.personal);
        const at=sameVolume.findIndex(s=>s.chapter===focus.chapter);
        focus.ranges=at<0?[]:[sameVolume[at-1],sameVolume[at+1]].filter(Boolean)
            .map(({chapter})=>({plot:chapter.plot,title:chapter.title}));
    }
    timeline.reading=reading;
    timeline.covered=new Set(window.map(s=>s.chapter.id));
    const plots=reading?[]:directPlot(route,preview,eligible);
    const seen=new Set(),facts=[];
    // These are validated player experiences/agreements from this path,
    // never a planner's predictions. Keep them even if recall is offline.
    const involved=new Set([focus?.chapter.plot,route.current?.chapter.plot].filter(Boolean));
    // Include the trigger even when cancellation removed the last remaining
    // node on this date and it disappeared from the window.
    const now=calendarStamp(preview.时间);
    if(now)for(const ch of world)if(ch.changes?.length&&ch.retired?.some(where=>calendarStamp(where)?.day===now.day))
        involved.add(ch.plot);
    for(const [code,e] of changes){
        if(!involved.has(code.split('#')[0])||seen.has(e.id))continue;
        seen.add(e.id);
        facts.push({id:e.id,kind:e.kind,text:e.summary||e.quote});
    }
    const blocked=new Map(),changedNodes=new Set();
    if(excluded.size)for(const ch of timeline.original||world){
        if(!ch.plot||!affected.has(ch.plot))continue;
        const nodes=ch.nodes.filter(n=>excluded.has(ch.plot+'#'+n.node));
        for(const n of nodes)if(changes.has(ch.plot+'#'+n.node))changedNodes.add(n);
        if(nodes.length)blocked.set(ch.section,[...(blocked.get(ch.section)||[]),...nodes]);
    }
    const center=focus?.node;
    const report=center?(reading?'当前剧情定位 ':'剧情直入 ')+center.code+
        (focus.node.code!==route.current?.code&&route.current?'（上轮 '+route.current.code+'）':''):'';
    return {window:eligible,center,books,affected,excluded,blocked,changedNodes,plots,facts,report,remainder};
}

// Never interpret player-imported prose as a macro, HTML or a state update.
const quote=s=>s.replace(/[{}<>]/g,c=>({'{':'｛','}':'｝','<':'〈','>':'〉'}[c])).replace(/[\u0000-\u0009\u000b-\u001f]/g,' ');
const chapterNames=r=>r.chapters.map(ch=>'第'+ch+'章').join('、');
function originalSection(r){
    const volume=volumeName(r.era);
    const label=r.current&&r.role==='场景对应'?'当前剧情':r.role;
    const heading='【'+(r.whole?(r.edited?'原著整章（已排除改写部分）':'原著整章'):'原著片段')+' · '+volume+' '+chapterNames(r)+' · '+label+' · '+r.id+'】';
    const body=quote(r.text);
    return {id:'novel:'+r.id,code:'novel:'+r.id,novel:true,whole:r.whole,edited:r.edited,current:r.current,heading,body,text:heading+'\n'+body};
}

export async function plotReadings(context,index,options){
    const {window,center,books,affected,excluded,blocked}=context;
    const {route,sources=[]}=index;
    // Explicit research follows its own subject instead of adding the
    // unrelated scene the player happens to be standing in.
    const lookup=index.reference||sources.some(s=>s.lookup);
    const targets=lookup||!window.length?sources:window;
    if(!targets.length)return {readings:[],plots:[],report:''};
    const novel=[];
    for(const s of targets){
        const {chapter,node}=s;
        const id=chapter.plot+'#'+node.node;
        if(excluded.has(id)||chapter.personal||!books.has(chapter.section))continue;
        const omit=context.remainder&&chapter.section===context.remainder.node.chapter.section?context.remainder.omit:[];
        // A completed scene is not a new anchor, but it may be legitimate
        // background in this chapter. Only changed events need redaction.
        const conflicts=blocked.get(chapter.section)||[];
        const whole=options.novelRadius===0&&!lookup&&s.current;
        const removed=whole&&context.changedNodes?conflicts.filter(n=>context.changedNodes.has(n)):conflicts;
        novel.push({...s,omit,isolated:affected.has(chapter.plot),blocked:removed});
    }
    if(!novel.length){
        const plots=lookup?[]:directPlot(route,index.scene,window.filter(s=>!books.has(s.chapter.section)||s.chapter.personal));
        return {readings:[],plots,report:plots.length?'当前卷未导入原著，使用剧情条目':'没有可用的原著场次'};
    }
    const {readings,report}=await readPassages({...options,sources:novel,
        novelRadius:lookup&&options.novelRadius===0?4:options.novelRadius});
    const chars=readings.reduce((sum,r)=>sum+r.text.length,0);
    const focus=readings.find(r=>r.current);
    const chapter=focus?'当前选段 '+focus.id+' '+chapterNames(focus)+' · '+focus.text.length+' 字':
        !center||lookup?'':'当前场次未命中原文 '+center.code;
    const plots=readings.map(originalSection);
    if(focus?.whole){
        plots[0].text='以下是当前剧情所在章。以本局经历、当前行动和人物档案为准。章内前后场次只供参考，不照抄台词，不把后文当成已经发生的事，也不替玩家推进到章末。\n'+plots[0].text;
        return {readings,plots,report:[report,'当前整章 '+focus.id+' '+chapterNames(focus)+' · '+chars+' 字',
            focus.edited?'已排除本局改写部分':''].filter(Boolean).join(' · ')};
    }
    if(!focus&&!lookup&&window[0]?.confirmed&&!affected.has(center.chapter.plot)){
        plots.unshift(...directPlot(route,index.scene,[window[0]]));
        return {readings,plots,report:chapter+'，当前场次使用剧情条目'};
    }
    if(plots.length)plots[0].text='下列书中片段仅供参考，按本局经历、当前行动与人物档案续写。原作的台词、出场和结局不预设为本局事实。\n'+plots[0].text;
    const nearby=readings.filter(r=>!r.current&&r.role.startsWith('相邻剧情')).map(r=>'相邻选段 '+r.id+' '+chapterNames(r));
    return {readings,plots,report:[report,'原文命中 '+readings.length+' 段 · '+chars+' 字',chapter,...nearby].filter(Boolean).join(' · ')};
}
