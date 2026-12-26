import {branchText} from './branch-reference.js';
import {arcContext} from './arc.js';
import {sameCalendar,prologueWhere,namedCut} from './plot-calendar.js';
import {calendarStamp as date,sceneTime} from './story-days.js';
import {plotClock,inPlotPeriod,advancesClock} from './plot-clock.js';
import {actionText,byEvidence as distinguish,coordinates,period,siteEvidence,withinPeriod} from './plot-scene.js';

const short=(v,n)=>String(v||'').replace(/\s+/g,' ').slice(0,n);
export function sceneOf(rows){
    return Object.fromEntries(rows.filter(r=>r.type==='场景').map(r=>[r.field,r.value]));
}
// Read the date first. Parse its narrative role separately from the
// calendar name so modifiers cannot consume it or silently change eras.
// Parse the subject and modifiers independently from the movement and
// its endpoint. A plan or a conditional still has an unmatched subject.
const clockSubject=/^(?:把|将|让)?(?:时间|时光|日子|剧情|故事|场景|镜头)/u;
const clockModifier=/^(?:一?转眼间?|一晃眼?|很快|便|就|又|也|已(?:经)?|终于|直接)+/u;
const transition=/^(?:来|(?:快|推)进|跳转?|跨|切换?|转移?)?(?:到|至)了?$/u;
function describesArrival(prefix){
    const phrase=prefix.replace(/\s+/gu,'');
    const verb=phrase.replace(clockModifier,'').replace(clockSubject,'').replace(clockModifier,'');
    return transition.test(verb)||verb==='是'&&phrase!==verb;
}
// After a cut, resolve only destinations actually entered by the narrator.
// No location is inferred from quoted speech, somebody else's action or a plan.
const dayPart=/^(?:凌晨|清晨|早晨|早上|上午|中午|下午|傍晚|晚上|夜晚|夜里|深夜|黄昏|正午)/u;
const hour=/^(?:[零〇一二两三四五六七八九十\d]{1,3}点(?:半|[零〇一二三四五六七八九十\d]{1,3}分)?|\d{1,2}[:：]\d{2})/u;
function clockAt(text){
    const period=text.match(dayPart)?.[0]||'';
    const time=text.slice(period.length).match(hour)?.[0]||'';
    return period+time;
}
function destination(raw,arrivalOnly){
    const clause=raw.trim();
    const action=clause.slice(clockAt(clause).length).trim().replace(/^(?:这天|当天|那天)?我们?/u,'');
    const path=action.match(/^(.*?)(来到|走进|走到|抵达|回到|赶到|赶往|进入|直奔|前往|到了?|去)了?(.+)$/u);
    if(!path)return;
    if(arrivalOnly&&/^(?:去|前往|赶往|直奔)$/u.test(path[2]))return;
    const lead=path[1].replace(/(?:随即|随后|转身|径直|直接|先|再)+$/u,'');
    if(lead&&!/^(?:(?:提前|特意)?(?:背|提|拿|拎|带|夹|抱|捧|挎|揣)(?:着|上|起|好)|跟着?|随着?|和|同|与|从|沿着?).{1,48}$/u.test(lead))return;
    if(/想|准备|打算|计划|希望|要|如果|打听|听说|约好|让|请|问|等|没|不|说|提起|劝|明天|明日/u.test(lead))return;
    const address=path[3].split(/找|等|见|看|问/u,1)[0];
    if(!/或|还是/u.test(address))return address;
}
function enteredSite(tail,world,arrivalOnly=false){
    if(!world?.length)return;
    const addresses=tail.split(/[。！？；;，,\n]/u).map(raw=>destination(raw,arrivalOnly)).filter(Boolean);
    if(!addresses.length)return;
    const sites=new Set();
    for(const row of world)if(row.plot&&!row.foreign)for(const n of row.nodes||[]){
        for(const part of coordinates(n.where).parts)sites.add(part);
    }
    let last;
    for(const address of addresses){
        const matches=[...sites].filter(s=>address.includes(s)).sort((a,b)=>address.indexOf(a)-address.indexOf(b)||b.length-a.length);
        if(matches.length)last=matches.filter((s,i)=>!matches.slice(0,i).some(t=>t.includes(s))).join('·');
    }
    return last;
}
// A condition governs the rest of its sentence, including later movement
// clauses. Keep earlier actions and start fresh at the next sentence.
function narratedClauses(sentence){
    if(/[?？]$/u.test(sentence.trim()))return [];
    const clauses=sentence.replace(/[。！；;\n]+$/u,'').split(/[，,]/u);
    const guard=clauses.findIndex(raw=>/^(?:但|不过|那|到时候|接下来|我们?)*(?:如果|假如|倘若|要是|若|除非|万一|只要|如无|否则|不然)|的话$/u.test(raw.trim()));
    return guard<0?clauses:clauses.slice(0,guard);
}
// Resolve a narrated cut against the last confirmed day. A bare “明天”
// is usually an appointment, so only use retrospective scene headings.
function relativeCut(clause,base){
    if(!base?.explicit||base.partial)return;
    const heading=clause.trim().replace(/^(?:转眼(?:就)?到了?|时间来到|直接跳到)/u,'');
    const next=heading.match(/^(翌晨|次晨|次日|翌日|第二天|隔天|隔日)(.*)$/u);
    if(!next){
        // Only complete scene headings. A date inside speech, a plan or
        // an unfinished sentence does not move the story clock.
        if(!/^(?:过了|经过|时隔|又过了|转眼间?)?[零〇一二两三四五六七八九十百千万\d]+(?:天|日|周|星期|个月|年)(?:之后|后|过去)?/u.test(heading))return;
        const stamp=base.year+'年'+base.month+'月'+base.date+'日';
        const resolved=sceneTime(heading,stamp);
        const point=resolved===heading?null:date(resolved);
        if(!point||point.day<=base.day||clockAt(point.after)!==point.after)return;
        return point;
    }
    if(!next)return;
    const rest=next[2].trim(),clock=clockAt(rest);
    if(rest!==clock)return;
    const t=new Date((base.day+1)*86400000);
    return {day:base.day+1,year:t.getUTCFullYear(),month:t.getUTCMonth()+1,date:t.getUTCDate(),
        after:clock||(/晨/u.test(next[1])?'清晨':'')};
}

// The player can put a date on the same line as the opening action.
// Only an independent heading moves the clock. Keep the actual message intact.
function datedOpening(input){
    const start=input.trimStart().match(/^(\S+)[\t\p{Zs}]+([^。！？?\n]+)([。！？?\n]|$)/u);
    if(!start||/[?？]/u.test(start[3]))return input;
    const point=date(start[1]);
    if(!point?.explicit||point.before||point.after)return input;
    const clock=clockAt(start[2]);
    const action=start[2].slice(clock.length).trimStart();
    if(!action||/^(?:的|才|再|之[前后]|以[前后]|起|至|到期|为止|如|若|要是|假如|是否|那天|这天|以前|以后|有空|之前)/u.test(action))return input;
    if(/^(?:我们?|你们?|大家)?(?:听说|回忆|说好|约好|约定|计划|准备|打算|想起|记得|希望|预计|应该|会|要不要|能不能)/u.test(action))return input;
    return start[1]+clock+'，'+action+start[3]+input.trimStart().slice(start[0].length);
}

// Both runtimes describe the old snapshot as such when the player changes
// scenes. A generic card never supplies a plot or a list of destinations.
export function sceneWindow(scene,input,world=[]){
    const preview=storyPreview(scene,datedOpening(input),world);
    if(preview===scene)return {preview};
    const change={from:scene.时间,to:preview.时间};
    if(preview.地点!==scene.地点)change.site=preview.地点;
    return {preview,transition:change};
}

export function storyPreview(scene,input,world=[]){
    const now=plotClock(scene.时间);
    const label=now?.before.match(/^[\p{Script=Han}]{0,10}历$/u)?.[0]||'';
    const prose=input.replace(/【[^】]*】\s*\{[^}]*\}|[“「『《"]([^”」』》"]*)[”」』》"]/gu,' ');
    let target,tail='';
    for(const sentence of now?prose.split(/(?<=[。！？；;?\n])/u):[]){
        const clauses=narratedClauses(sentence);
        if(target&&clauses.length)tail+=clauses.join('，')+'。';
        for(let i=0;i<clauses.length;i++){
            const named=scene.剧情编号!=='支线'&&!/打算|约好|说好|希望|计划|想起|回忆|听说|准备去|问道/u.test(clauses.slice(0,i).join(''))&&
                namedCut(clauses[i],target||now,world);
            if(named){
                target=named;
                tail=clauses.slice(i+1).join('，')+'。';
                continue;
            }
            const relative=i===0&&relativeCut(clauses[i],target||now);
            if(relative){
                target=relative;
                tail=[relative.after,...clauses.slice(i+1)].join('，')+'。';
                continue;
            }
            const stamp=date(clauses[i],target||now);
            if(!stamp||!advancesClock(target||now,stamp))continue;
            const prefix=label&&stamp.before.endsWith(label)?stamp.before.slice(0,-label.length).trim():stamp.before;
            const heading=i===0&&!prefix&&stamp.explicit&&clockAt(stamp.after)===stamp.after;
            const cut=i>0&&/(?:跳过|略过|带过|省略)$/u.test(clauses[i-1].trim());
            const stated=cut&&stamp.explicit&&stamp.before.endsWith(label)&&clockAt(stamp.after)
                &&/^[\p{Script=Han}]{0,4}(?:来到|抵达|到了?|切到)$/u.test(prefix)&&!/[想要拟如愿]/u.test(prefix);
            if(!heading&&!stated&&!describesArrival(prefix))continue;
            const rest=stamp.after||clauses[i+1]?.trim()||'';
            if(/^(?:再|才会|才要|的话|之前|之后|以后|以前|为止|吗|么|[？?])/u.test(rest))continue;
            target=stamp;
            tail=[stamp.after,...clauses.slice(i+1)].join('，')+'。';
        }
    }
    if(!target){
        const action=actionText(prose);
        const site=enteredSite(action,world,true);
        const heading=action.match(/^(?:到了|时间来到|转眼到了|当日|当天)?(凌晨|清晨|早晨|早上|上午|中午|下午|傍晚|晚上|夜晚|夜里|深夜|黄昏|正午)[，,。]/u)?.[1];
        const advance=now&&!now.partial&&heading&&period(heading)>period(now.after);
        if(!advance&&(!site||scene.地点?.includes(site)))return scene;
        // Do not carry the last classroom's stage or ID to the destination.
        const {阶段,剧情编号,...next}=scene;
        if(advance)next.时间=label+(now.year===null?'':now.year+'年')+now.month+'月'+now.date+'日 '+heading;
        return {...next,...(site?{地点:site}:{}),...(剧情编号==='支线'?{剧情编号}:{})};
    }
    const year=target.year===null?'':target.year+'年';
    const clock=clockAt(target.after);
    const site=enteredSite(tail,world)||target.site;
    const {阶段,剧情编号,...next}=scene;
    const focus=target.code&&site===target.site&&withinPeriod(clock,target.slot)?{剧情编号:target.code,阶段:target.name}:{};
    return {...next,时间:label+year+target.month+'月'+target.date+'日'+(clock?' '+clock:''),...(site?{地点:site}:{}),...focus,...(剧情编号==='支线'?{剧情编号}:{})};
}

const macroRegion=/(?:帝国|联邦|大陆|星系|全大陆|神界)$/u;
const colocation=/(?:位于|设于|设在|坐落|地处|包括|涵盖|下辖|辖内|境内|城内|城中|城南|城北|城东|城西|城外|集中于|邻近|紧邻|毗邻|附近|一墙之隔|内有|设有|所在|内设|就在|同在|根基在|有[^。！？；\n]{0,18}[和与及])/u;
const spatialLink=(body,target)=>String(body||'').split(/[。！？；\n]/u)
    .some(s=>s.includes(target)&&colocation.test(s)&&!/(?:远赴|分部|分塔|遍布|吞并|齐名|前往|逃往|迁往|采购|接壤|合围|联络代表)/u.test(s));
// A site and a nearby institution may be different rooms in the same story.
// Use only local geography and colocation documented in this era's own book.
function connects(world,node,place){
    const site=node.where.split('·')[1];
    if(!site||site.length<2||macroRegion.test(site))return false;
    const entities=world.filter(r=>!r.foreign&&!r.plot&&/\|(?:地点|组织)·/.test(r.label));
    const name=r=>r.label.split(' ')[0].split('·').at(-1);
    const isPlace=r=>/\|地点·/.test(r.label);
    const matches=entities.filter(r=>name(r).length>=2&&!macroRegion.test(name(r))&&place.includes(name(r)));
    const localPlaces=matches.filter(isPlace);
    return localPlaces.some(r=>spatialLink(r.body,site))||
        entities.some(r=>name(r)===site&&matches.some(local=>spatialLink(r.body,name(local))));
}
const multiCityFacility=new Set(['传灵塔','武魂殿','武魂分殿','升灵台','唐门','斗魂场','锻造师协会']);
function siteMatchesPlace(site,node,chapter,place,world){
    if(!site||!place.includes(site))return false;
    if(!multiCityFacility.has(site))return true;
    const cities=world.filter(r=>!r.foreign&&!r.plot&&/\|地点·/.test(r.label))
        .map(r=>r.label.split(' ')[0].split('·').at(-1))
        .filter(n=>n.length>=2&&!multiCityFacility.has(n)&&!macroRegion.test(n));
    const playerCity=cities.find(c=>place.includes(c));
    if(!playerCity)return true;
    const nearby=chapter.nodes.filter(x=>Math.abs(x.node-node.node)<=1).map(x=>x.where+' '+x.text).join(' ');
    if(nearby.includes(playerCity))return true;
    return !cities.some(c=>c!==playerCity&&nearby.includes(c));
}
// A parallel date does not erase a local lead. Carry only the previous
// dated group, either from yesterday or between two visits in the same
// chapter. The later visit supplies no content or date to the writer.
function priorAtSite(nodes,stops,stage,last){
    const days=nodes.filter(n=>n.distance>0).map(n=>n.distance);
    const age=Math.min(...days,...stops.filter(t=>t>0));
    if(!Number.isFinite(age)||age>14)return null;
    const next=Math.max(...nodes.filter(n=>n.distance<0).map(n=>n.distance));
    const local=nodes.filter(n=>n.distance===age&&n.here&&
        (age===1||nodes.some(t=>t.distance===next&&t.here&&t.chapter===n.chapter&&
            t.where.split('·')[1]===n.where.split('·')[1])));
    return distinguish(local,stage,last);
}
export function localPrelude(route){
    const past=route?.localPast;
    if(!past||route.finished?.has(past.code))return '';
    return '[当地前情 '+past.code+'，本局尚待核实] '+past.where+' '+short(past.text,220)+
        ' 只作当地线索，不据此认定人物在场、玩家知情或事件已经发生。';
}
// One edition-checked cursor for the reader and the world planner. A
// previous decision is useful only while its source sentence still exists.
export function sceneProgress(local,history){
    const positions=new Map();
    if(!history.length)return positions;
    const wanted=new Map(local.map(n=>[n.code,n]));
    for(let i=history.length-1;i>=0&&wanted.size;i--){
        const node=wanted.get(history[i].anchor);
        if(!node)continue;
        wanted.delete(node.code);
        const arc=arcContext(node.code,[{id:node.code,text:short(node.text,currentPlotLimit)}],history,i);
        if(arc?.last)positions.set(node.code,arc);
    }
    return positions;
}
export function locateStory(world,scene,last='',history=[],action='',resolveScene){
    const point=plotClock(scene.时间||last.slice(0,85));
    const stamp=point?.partial?null:point;
    const time=point?.after||scene.时间;
    const clock=period(time);
    const place=scene.地点||last.slice(0,120);
    const chapters=world.filter(r=>r.plot&&!r.foreign);
    const retired=chapters.flatMap(ch=>ch.retired||[]);
    const nodes=chapters.sort((a,b)=>a.plot.localeCompare(b.plot))
        .flatMap(chapter=>chapter.nodes.map(n=>{
            const {stamp:at,site,parts,slot}=coordinates(n.where);
            const prologue=prologueWhere.test(n.where);
            const inCalendar=!prologue&&(!point||!at||sameCalendar(point,at));
            const compatible=inCalendar&&inPlotPeriod(point,at);
            const distance=compatible&&stamp&&at?stamp.day-at.day:null;
            const weight=prologue?0:siteEvidence(parts,place);
            const here=weight>0&&(!multiCityFacility.has(site)||siteMatchesPlace(site,n,chapter,place,world));
            const inPeriod=withinPeriod(time,slot);
            return {...n,chapter,code:chapter.plot+'#'+n.node,distance,prologue,slot,weight,here,inPeriod,
                inCalendar,compatible};
        }));
    // Retired dates are boundaries only. Moving or cancelling today's
    // scene cannot bring yesterday's plot back into the foreground.
    const stops=retired.map(where=>date(where)).filter(at=>sameCalendar(stamp,at)&&at.day<=stamp.day)
        .map(at=>stamp.day-at.day);
    if(retired.length)nodes.sort((a,b)=>a.distance===null||b.distance===null?0:b.distance-a.distance);
    const fixed=scene.剧情编号;
    const periodRange=point?.partial?point:undefined;
    if(fixed==='支线')return {nodes,side:true,period:periodRange};
    const candidates=nodes.filter(n=>n.compatible);
    const chosen=candidates.find(n=>n.code===fixed);
    // Only bind recent/active timeline intervals; stale nodes from weeks or months ago
    // must never be revived as current world dynamics.
    const past=nodes.filter(n=>n.distance!==null&&n.distance>=0);
    const gap=past.reduce((best,n)=>Math.min(n.distance,best),Math.min(...stops));
    // A timed scene is not a multi-day interval. A later time on the same
    // date cannot be used by the writer or resumed by the offstage planner.
    const day=gap<=14?past.filter(n=>n.distance===gap):[];
    const parallel=day.filter(n=>n.slot<0||gap===0&&n.inPeriod);
    // Do not fall back to another room on the same campus just because
    // its event fits the hour. Its own cast can still act offstage.
    const precise=day.some(n=>n.here&&n.weight>=10);
    const local=parallel.filter(n=>n.here&&(!precise||n.weight>=10));
    const weight=n=>n.weight+(clock>=0&&n.slot===clock?1:0);
    const best=Math.max(...local.map(weight));
    let nearest=local.filter(n=>weight(n)===best);
    // No date alone can prove that an old visit has resumed. A distinctive
    // action at the recorded place can continue after a delay or lost clock.
    const boundary=Math.min(...stops);
    const recovery=candidates.filter(n=>n.here&&(!stamp&&n.inPeriod||
        n.distance===0&&n.slot>=0&&n.slot<clock&&boundary>0&&(!precise||n.weight>=10)||
        n.distance>0&&n.distance<=14&&n.distance<boundary));
    // A milestone with a later date at this venue supersedes old stage
    // labels. Yesterday's test is not the active class for the next fortnight.
    const newest=Math.min(...past.filter(n=>n.here&&n.slot<0).map(n=>n.distance));
    const matched=(!nearest.length||gap>0)&&recovery.length?
        distinguish(recovery.filter(n=>n.distance<=newest),scene.阶段,last,true):null;
    if(matched){
        matched.delayed=!!stamp;
        nearest=[matched];
    }
    // A card can identify a scene from the action as well as the address.
    // Resolve before checking the ledger so a finished scene stays finished.
    const linked=resolveScene?.({nodes:candidates,scene,action,last,clock,nearest,world,point});
    if(linked&&candidates.includes(linked)&&linked.inPeriod&&!linked.cause){
        linked.here=true;
        linked.linked=true;
        nearest=[linked];
    }
    const positions=sceneProgress(nearest,history);
    const finished=new Set([...positions].filter(([,arc])=>arc.last.stage==='结束'&&arc.last.step===arc.steps.length)
        .map(([id])=>id));
    const prior=history.findLast(h=>h.anchor||h.waitingFor?.length||h.side);
    const at=nearest.find(n=>n.code===prior?.anchor&&n.distance===0);
    const successor=at&&finished.has(at.code)?nodes[nodes.indexOf(at)+1]:null;
    nearest=nearest.filter(n=>!finished.has(n.code));
    // A cursor is only a tie breaker. Without a day it also needs an
    // independent location in the known period and may not displace a match.
    const selected=chosen&&!finished.has(chosen.code)&&(nearest.includes(chosen)||
        !nearest.length&&periodRange&&chosen.inPeriod&&chosen.here&&place);
    const resumed=at&&positions.has(at.code)&&!finished.has(at.code)?at:
        successor&&nearest.includes(successor)&&successor.where===at.where?successor:null;
    const confirmed=nearest.length>1&&distinguish(nearest,scene.阶段,'',true);
    const current=confirmed||(selected?chosen:null)||(!finished.size?distinguish(nearest,scene.阶段,last):null)||
        distinguish(nearest,actionText(action),'',nearest.length<=1)||resumed;
    const remoteCandidate=!nearest.length&&!finished.size&&gap<=3?distinguish(parallel,scene.阶段,last):null;
    const calendar=current||remoteCandidate||null;
    const background=!current&&calendar&&!calendar.here&&connects(world,calendar,place)?calendar:null;
    const i=nodes.indexOf(calendar);
    const localPast=gap===0&&parallel.length&&!nearest.length&&!current?priorAtSite(nodes,stops,scene.阶段,last):null;
    const previous=i>0?nodes[i-1]:null;
    return {nodes,current,nearest,parallel,calendar,background,localPast,dated:!!stamp,period:periodRange,finished,
        progress:current&&at===current?positions.get(current.code):undefined,
        previous:previous&&!previous.prologue?previous:null,next:i>=0?nodes[i+1]:null};
}

// Keep the consequence with its cause in both consumers of the active node.
export const currentPlotLimit=1024;

export function plotText(route,chapter,node){
    if(route?.side)return '';
    const index=chapter.nodes.findIndex(n=>n.node===Number(node));
    if(index<0)return '';
    const code=chapter.plot+'#'+node;
    const point=route?.nodes.find(n=>n.code===code);
    const parallel=route?.background?.code===code;
    if(point?.prologue||point?.distance<0||route?.current&&code!==route.current.code)return '';
    if(route&&!route.current&&!parallel&&!route.nearest?.includes(point))return '';
    const next=route?.next;
    // Only the place and time of the next lead are public, never its outcome.
    const location=n=>point?.delayed?n.where.split('·')[1]:n.where;
    const lead=next?'后续线索 '+next.code+' '+location(next)+'（尚未确认发生，不跳时）':'';
    if(route?.finished?.has(code))return parallel?'':lead;
    const current=point||chapter.nodes[index];
    const prev=route?route.previous:chapter.nodes[index-1];
    const label=parallel?'原著异地动向':current.delayed?'原著情节参考，时间沿用本局':current.distance>0?'原著前情':'原著同期参考';
    if(parallel){
        const opening=branchText(current.text,route.branch).split(/(?<=[。！？])/u)[0];
        return '['+label+' '+code+'，仅作发展方向] '+current.where+' '+short(opening,150)+
            '\n以本局进展为准。异地事件可通过当事人行动、消息或当地能感受到的影响逐步传来，玩家未必知情。';
    }
    const branch=route?.current?.code===code?route.branch||current.cause:null;
    const changed=branch?'本局'+branch.kind+' · '+short(branch.summary||branch.quote,180)+'\n':'';
    let text=changed+'['+label+' '+code+'，沿用本局未改变的因果] '+location(current)+' '+short(branchText(current.text,branch),currentPlotLimit);
    if(prev&&!route?.finished?.has(prev.code))text+='\n前因参考 '+location(prev)+' '+short(prev.text,115);
    if(lead)text+='\n'+lead;
    return text;
}

// Reserve direct matches before packing the directory. A shared keyword alone
// does not turn an unrelated location or a future event into the current scene.
export function directReferences(setting,query,place,requested=()=>[]){
    const found=[];
    for(const r of setting){
        const title=r.label.split(' ')[0],name=r.title||title.split('·').at(-1);
        if(!name||name.length<2||/人物·/.test(title))continue;
        const site=!r.foreign&&title.includes('地点·')&&place.includes(name);
        const focus=r.matches?.filter(t=>query.includes(t)).sort((a,b)=>b.length-a.length)[0];
        const word=query.includes(name)?name:focus;
        if(!site&&!word)continue;
        const specific=requested(word).includes(r.section);
        if(r.foreign&&!specific&&word!==name&&word.length<3&&!name.includes(word))continue;
        // A keyword shared with this era has a local explanation already.
        if(r.foreign&&!specific&&setting.some(s=>!s.foreign&&s.label.includes('|基础设定·')&&
            (s.matches?.includes(word)||s.label.split(' ')[0].includes(word))))continue;
        const score=word?word.length*3+(name.includes(word)?6:0)+(specific?4:r.foreign?0:2):1;
        found.push({r,score,focus:word||name,site});
    }
    found.sort((a,b)=>b.score-a.score);
    const hits=[],seen=new Set();
    for(const item of found){
        if(seen.has(item.focus))continue;
        hits.push(item);seen.add(item.focus);
        if(hits.length===3)break;
    }
    return hits;
}

