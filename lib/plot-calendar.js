import {calendarStamp as date} from './story-days.js';
import {coordinates,period} from './plot-scene.js';
import {parseChineseInteger} from './item-details.js';
import {advancesClock} from './plot-clock.js';

const namedCalendar=stamp=>stamp?.before?.match(/[\p{Script=Han}]{0,10}历$/u)?.[0]||'';
export function sameCalendar(a,b){
    if(!a||!b||(a.year===null)!==(b.year===null))return false;
    const ca=namedCalendar(a),cb=namedCalendar(b);
    return !(ca.length>=2&&cb.length>=2&&ca!==cb);
}
export const prologueWhere=/(?:^|·)(?:前史|前世回溯)(?:$|·)/u;

// Interpret a scene heading against the active branch, not raw keyword
// hits. A mention in a briefing or a flashback is not the day of the event.
const announcement=/通知|宣布将|说明|介绍|告知|预告|预定|报名|备战|筹备|准备参加|即将|明(?:日|天)|下(?:周|月|星期)|[天周月年]后(?:开始|举行|举办)|定于/u;
const retrospective=/回忆|当年|提及|想起|回顾|结束后|结束时|曾经|上届|上次|赛后|提到|得知/u;
const opening=/首场|首轮|首日|第一[轮场天]|揭幕|开幕|开赛|开场|正式开始|拉开帷幕|正式举行|正式开/u;
const jumpLead=/^(?:转眼间?|一晃眼?|很快|直接|终于|就|又|也|一直|已(?:经)?|时间|剧情|场景|故事|镜头|时光)*(?:来到|到了?|至|(?:快进|跳转?|推进|切换?|转)(?:到|至))了?/u;
// The date comes from the branch calendar, never from prose such as
// "next week". Only the opening premise is needed alongside a full chapter.
function agendaItem(node,text,topic){
    const lines=text.split(/(?<=[。！？])/u);
    const line=lines.find(s=>topic.some(w=>s.includes(w)))||lines[0];
    const cue=opening.test(lines[0])&&lines[0].length<21?lines.slice(0,2).join(''):line;
    const kind=announcement.test(cue)?'通知或准备':opening.test(cue)?'开始':'安排';
    const clauses=cue.split(/[，；。！？]/u).filter(Boolean);
    const title=kind==='开始'?clauses.slice(0,clauses.findIndex(s=>opening.test(s))+2).join('，'):
        kind==='通知或准备'?clauses.find(s=>announcement.test(s))||clauses[0]:
        clauses.find(s=>topic.some(w=>s.includes(w)))||clauses[0];
    return node.where+'（'+(node.replaced?'本局已改期，':'')+kind+'）'+title.replace(/\s+/gu,' ').slice(0,54);
}

export function plotCalendar(route,scene,subject=''){
    if(!route.dated||route.side||!route.nodes?.length)return [];
    const now=period(date(scene.时间)?.after);
    const words=new Set();
    for(const token of (subject+' '+(scene.阶段||'')).match(/[\p{L}]{3,}/gu)||[])
        for(let i=0;i+3<=token.length;i++)words.add(token.slice(i,i+3));
    const upcoming=route.nodes.filter(n=>n.compatible&&n.distance!==null&&n.distance<=0&&
        !(n.distance===0&&n.slot>=0&&n.slot<now)&&!route.finished?.has(n.code)&&
        (!route.changes?.has(n.code)||n.replaced));
    // Bound the agenda by the nearest dated chapters, even while the
    // player is off campus. The next visit to the same room can be years away.
    const next=upcoming.reduce((a,b)=>a&&a.distance>=b.distance?a:b,null);
    const near=route.current?.chapter||next?.chapter;
    if(!near)return [];
    const chapters=[...new Set(route.nodes.map(n=>n.chapter))],index=chapters.indexOf(near);
    const scope=new Set(chapters.slice(Math.max(0,index-1),index+2));
    const days=new Map();
    const topic=[...words];
    for(const node of upcoming){
        if(!scope.has(node.chapter)&&!node.replaced)continue;
        const hit=topic.some(w=>node.text.includes(w));
        // A linked scene can happen earlier in this save. Never announce it again.
        if(node===route.current&&node.linked&&node.distance!==0)continue;
        // A chapter may span years. A shared city is not a reason to send
        // later life events with an otherwise unrelated scene.
        if(node.distance<0&&node.weight<=1&&!hit&&!node.replaced)continue;
        if(!node.here&&!hit)continue;
        const start=opening.test(node.text.slice(0,38));
        const priority=(node===route.current?32:0)+(node.replaced?16:0)+(start?8:0)+(hit?4:0)+(node.here?2:0)+(node.weight>=10?1:0);
        const existing=days.get(node.distance);
        if(!existing||existing.priority<priority)days.set(node.distance,{node,priority,hit,start});
    }
    const ordered=[...days.values()].sort((a,b)=>b.node.distance-a.node.distance);
    // Keep the next dates even with no outstanding query. A named event
    // further along the local timeline may be preceded by several lessons.
    if(!route.current&&route.nearest?.length&&!ordered.some(x=>x.hit||x.node.replaced))return [];
    return ordered.filter((x,i)=>i<3||x.hit||x.node.replaced||x.start).slice(0,5)
        .map(({node})=>agendaItem(node,node.text,topic));
}

const round=/第([一二两三四五六七八九十百\d]+)(场|轮)/u;
const roundId=match=>match&&(Number(match[1])||parseChineseInteger(match[1]))+match[2];
function eventName(clause){
    const line=clause.trim().replace(/^[（(*【\s]+|[）)*】\s]+$/gu,'').replace(/^我们?(?=直接|快进|跳|来到|到了)/u,'');
    const lead=line.match(jumpLead)?.[0]||'';
    const match=line.slice(lead.length).match(/^([\p{L}\d·]{2,36}?)(?:的)?(这一天|那一天|当天|这天|那天|之日|当日|这日|那日)?(凌晨|早上|清晨|上午|中午|下午|傍晚|晚上|深夜)?$/u);
    if(!match)return;
    const [,title,day,periodName]=match;
    if(!day&&(!lead||!/(?:快进|跳|切|推进|时间|剧情|镜头|转到)/u.test(lead)&&!/(?:现场|开幕|开赛|第.+[场轮])$/u.test(title)))return;
    if(!lead&&/想|准备|打算|计划|说|希望|等到|我们|如果|回忆|提起|记得|约好|问/u.test(title))return;
    const name=title.replace(/(?:正式)?(?:开始|举行|开赛|开幕|到来|举办|现场)(?:的)?$/u,'').replace(/的$/u,'');
    if(name.length<2||date(name))return;
    const sequence=name.match(round);
    const base=name.replace(round,'').replace(/的$/u,'');
    if(base.length<2)return;
    return {name:base,periodName,sequence:roundId(sequence)};
}

export function namedCut(clause,now,world){
    const event=eventName(clause);
    if(!event)return;
    const {name,periodName,sequence}=event;
    const options=[];
    let series;
    for(const chapter of world){
        if(!chapter.plot||chapter.foreign)continue;
        const race=/(?:赛|考核|考评|比试)$/u.test(name);
        const indexed=race&&chapter.matches?.some(k=>k.startsWith(name));
        for(const node of chapter.nodes){
            const exact=node.text.includes(name);
            const start=indexed&&/实际参赛|首场|首轮|揭幕|第一场/u.test(node.text);
            const part=sequence&&roundId(node.text.match(round))===sequence;
            if(!exact&&!start&&!part)continue;
            const {stamp,parts,slot}=coordinates(node.where);
            if(!sameCalendar(now,stamp)||prologueWhere.test(node.where))continue;
            const sentence=node.text.split(/[。！？]/u).find(s=>s.includes(name))||node.text.split('。')[0];
            const first=opening.test(sentence)||opening.test(node.text.split('。')[0])||start;
            if(announcement.test(sentence)||retrospective.test(sentence))continue;
            if(sequence){
                // Later rounds often omit the tournament's name. Only use
                // such a round if the preceding opening established the venue.
                if(first&&(exact||start))series={parts,stamp,section:chapter.section};
                if(!part&&!(sequence.startsWith('1')&&sequence.length===2&&first))continue;
                if(!exact&&(!series||series.section!==chapter.section||series.stamp.day>stamp.day||
                    series.stamp.year!==stamp.year||!parts.some(p=>series.parts.includes(p))))continue;
            }else if(race&&!first&&!/举行|打响|参赛|开始|比试|开战/u.test(sentence))continue;
            if(!advancesClock(now,stamp,true))continue;
            const after=periodName||node.where.split('·').find(s=>period(s)===slot&&slot>=0)||stamp.after;
            if(stamp.day===now.day&&period(after)>=0&&period(after)<period(now.after))continue;
            options.push({...stamp,after,first,site:parts.join('·'),code:chapter.plot+'#'+node.node,
                name:part?node.text.match(round)[0]:name,slot});
        }
    }
    options.sort((a,b)=>a.day-b.day||Number(b.first)-Number(a.first));
    const hit=options[0];
    if(!hit||options.some(o=>o.day===hit.day&&o.first===hit.first&&o.site!==hit.site))return;
    return hit;
}
