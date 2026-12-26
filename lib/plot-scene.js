import {calendarStamp} from './story-days.js';
import {parseChineseInteger} from './item-details.js';
import {bookPowers} from './soul-skills.js';

// Use an optional public profile for the current scene. Never mutate the
// book, an edited profile, or the abilities already confirmed in this save.
export function sceneCast(world,node,state){
    const note=node?.chapter?.body?.split(/- 同期人物:\r?\n/u)[1]?.split(/\r?\n- /u)[0];
    if(!note)return world;
    const cast=new Map();
    for(const line of note.split(/\r?\n/u)){
        const [range,name,identity,traits,spirit,look]=line.trim().split(' | ');
        if(!name||!identity||!traits||!spirit)continue;
        const [start,end]=range.split('-').map(Number);
        if(node.node>=start&&node.node<=(end??start))cast.set(name,{identity,traits,spirit,look});
    }
    return world.map(r=>{
        if(r.foreign||r.category!=='人物'||r.personal)return r;
        const name=r.title.replace(/[（(]女[）)]$/u,'');
        const entry=cast.get(name);
        if(!entry)return r;
        const live=new Map(state.filter(f=>f.type==='人物'&&f.name===name).map(f=>[f.field,f.value]));
        const appearance=live.get('面容')||entry.look||r.body.match(/^\s*外貌[：:]\s*(.+)$/mu)?.[1];
        const body=['身份: '+(live.get('身份')||entry.identity),'日常与性格: '+(live.get('性格')||entry.traits),
            '武魂: '+(live.get('武魂')||entry.spirit),appearance?'外貌: '+appearance:''].filter(Boolean).join('\n');
        return {...r,body,fullText:body,powers:bookPowers({comment:r.label,content:body})};
    });
}

// Keep a named period distinct from an exact time. A heading such as
// “上午” does not assign a minute to an event.
const periods=[
    ['凌晨','黎明'],['清晨','早晨','早上','清早','早间'],['上午','早课'],
    ['中午','正午','午间'],['下午','午后'],['傍晚','黄昏'],
    ['晚上','夜晚','夜里','晚间','入夜'],['深夜','午夜']
];
export function period(value){
    const text=String(value??'').trim().replace(/^[·，, \t]+/u,'');
    const named=periods.findIndex(names=>names.some(n=>text.startsWith(n)));
    const prefix=periods[named]?.find(n=>text.startsWith(n))||'';
    const clock=text.slice(prefix.length).trim().match(/^([零〇一二两三四五六七八九十\d]{1,3})(?:[点时]|[:：]\d{2})/u);
    if(!clock)return named;
    let h=Number(clock[1]);
    if(!Number.isFinite(h))h=parseChineseInteger(clock[1]);
    if(!Number.isInteger(h)||h<0||h>23)return named;
    if(named>=3&&h<12)h+=12;
    if(h===12&&named===7)return 7;
    return [5,8,12,13,17,19,23,24].findIndex(end=>h<end);
}
export function withinPeriod(value,slot){
    const clock=period(value);
    if(clock<0||slot<0||clock===slot)return true;
    // Unqualified 早上/早晨 can refer to breakfast or the morning class.
    return slot===2&&/^[·，,\s]*(?:早上|早晨|早间)(?=$|[，,·\s])/u.test(value);
}
export function coordinates(where){
    const [when,...fields]=where.split('·').map(s=>s.trim());
    const stamp=calendarStamp(when);
    const slot=fields.find(s=>periods.some(names=>names.includes(s)));
    // A numbered round following a venue is a scene label, not another
    // destination. Otherwise "go play round two" can move the player to
    // a site called "round two" from a completely different year.
    const parts=fields.filter(s=>s!==slot&&s.length>=2&&
        !/^(?:前史|前世回溯|第[零〇一二两三四五六七八九十百\d]+(?:场|轮|局|天|日|回合|阶段))$/u.test(s));
    return {stamp,slot:period(slot||stamp?.after),site:parts[0],parts};
}

// Compare ordered place components, not just the city shared by every
// campus, association and street. A named room wins over a campus match.
const broad=/(?:城|市|郡|帝国|联邦|大陆|星系|省|区|王国|星)$/u;
const normalize=s=>s.replace(/寝室/gu,'宿舍').replace(/[零〇一二三四五六七八九]{2,}(?=室|宿舍|号)/gu,
    digits=>digits.replace(/./gu,c=>String('〇一二三四五六七八九'.indexOf(c==='零'?'〇':c))));
// A shared street, facility or journey cannot bridge two named towns.
// Apply the same test before both venue scoring and activity matching.
const townName=/[\p{Script=Han}]{2,6}?(?:城|市|郡|村)(?=[·，、\s区内外的郊]|$)/gu;
export function venueTown(parts,location){
    const town=parts.join('·').match(townName)?.[0]||'';
    return town&&!location.includes(town)&&location.match(townName)?null:town;
}
export function siteEvidence(parts,location){
    const address=normalize(location);
    const matches=parts.filter(s=>address.includes(normalize(s)));
    if(!matches.length||venueTown(parts,address)===null)return 0;
    const specific=matches.filter(s=>!broad.test(s));
    if(!specific.length&&parts.some(s=>!broad.test(s)))return 0;
    return Math.max(...matches.map(s=>broad.test(s)?1:Math.min(7,s.length)+2))+
        (specific.length>1?10:0);
}

// Never use a question, a quoted recollection or a future plan as evidence
// that an event has started. Only narration and a confirmed stage can
// disambiguate simultaneous scenes.
export function actionText(text){
    return String(text||'').replace(/【[^】]*】\s*\{[^}]*\}|[“「『《"]([^”」』》"]*)[”」』》"]/gu,' ')
        .split(/(?<=[。！？；;?\n])/u)
        .filter(s=>!/[？?]/u.test(s))
        .map(s=>{
            const clauses=s.split(/[，,]/u);
            const stop=clauses.findIndex(c=>/回忆|想起|记得|回想|当年|曾经|讲述|打算|计划|准备去|明天|到时候|约好|假如|如果|(?<!主|重)要是|倘若|的话|听说|提到|不去|没去/u.test(c));
            return (stop<0?clauses:clauses.slice(0,stop)).join('，');
        })
        .join(' ');
}
export function byEvidence(group,stage,last,requireProof=false){
    if(!group.length)return null;
    if(!requireProof&&group.length===1)return group[0];
    const score=new Map(group.map(n=>[n,0]));
    // A saved stage describes the scene itself. A conversation about a
    // plan may be exactly that scene. Only free narration needs filtering.
    for(const [input,weight] of [[stage||'',2],[actionText(last.slice(-1300)),1]]){
        const phrases=new Set();
        for(const word of input.match(/[\p{L}\d]{3,}/gu)||[]){
            for(let i=0;i+3<=word.length;i++)phrases.add(word.slice(i,i+3));
        }
        for(const phrase of phrases){
            const matches=group.filter(n=>n.text.includes(phrase));
            if(matches.length===1)score.set(matches[0],score.get(matches[0])+weight);
        }
    }
    const [one,two]=[...group].sort((a,b)=>score.get(b)-score.get(a));
    return score.get(one)>=(requireProof?4:2)&&score.get(one)>(score.get(two)||0)*1.5?one:null;
}
