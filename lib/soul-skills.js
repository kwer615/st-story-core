// The book supplies names, the active branch supplies what has actually been learned.
// Ring numbers alone are not unique: one ring can carry several skills.
import {splitList} from './item-details.js';
import {mentionedPeople} from './focus.js';
import {effectLimit,spiritLimit,effectGuide,fieldDescriptions} from './field-guide.js';
import {bookGender,losesVisualDetail} from './appearance.js';

const clean=(s,n=40)=>typeof s==='string'?s.trim().slice(0,n).replace(/[\uD800-\uDBFF]$/u,''):'';
import {ringLabel,ringSlots,ringKey,skillEffect} from './soul-rings.js';
const records=v=>Array.isArray(v)?v:[];
export const soulGuide='主角和人物的武魂名与武魂说明在 changes 分栏提交。已记名却缺说明时，结合本轮展示与 skillReferences 补齐，双生按“武魂名：说明”分别写。推定保留标记，不提前授予后期能力。'+fieldDescriptions.武魂说明+'。'+effectGuide+
    '以下 soulSkills 与 soulRings 专供具名 NPC，不含主角。'+
    'soulSkills 每招独立一项 {name:人物全名,spirit:所属武魂,skill:招名,ring:魂环序号, effect:一段自然的魂技说明,quote:依据原句}。用自己的话写清这招怎么起作用、对人或周围产生什么具体变化。写这招独有的机制和影响，像反噬、失去平衡等具体后果自然带出，省去泛泛的修为评价。结合 skillReferences 和正文写出可沿用的能力，别把某场战斗的偶然结果当成固有效果。'+
    'soulRings 每枚魂环一项 {name:人物,spirit:单个武魂名,ring:序号,color:环色,years:年限,quote:正文原句}。每个武魂各自从第一魂环算起。十万年起不足百万年的魂环有两个魂技，百万年起有四个。新获得或确认这样的魂环时，把同一魂环的招式分别写全，ring 相同。missingRingSkills 是已确认魂环尚缺的招式，可复用对应的 quote。原著有名沿用原名，仅已明确效果而未命名的招式可按效果命名，依据不足留缺，不因有槽位就编造招式。档案已有的名字沿用，未施展的招式不记作战斗经历。'+
    '魂骨技、装备效果、功法、武魂融合技另计。玩家实际改变能力来源并使某招进化时，另填 replaces 旧名、cause 本楼改变的原句及 intervention 玩家促成改变的输入原句。';
export const soulHeading='魂技用名参考（未必已习得）';
export const soulNaming='原著有名沿用原名，未命名的按武魂和效果取名，后续沿用。只有玩家实际改变能力来源，才调整受影响的招式。';

export function spiritsOf(raw){
    if(Array.isArray(raw))return [...new Set(raw.flatMap(spiritsOf))];
    const source=typeof raw==='object'?raw?.name:raw;
    const list=splitList((typeof source==='string'?source:'').trim().replace(/^(?:双生|多生)?武魂[：:]/u,''))
        .flatMap(t=>t.split(/[/／|｜+\n]+(?![^（(]*[）)])/u))
        .map(t=>t.trim().replace(/^(?:第[一二三四\d]+|主|副)武魂[：:]?\s*/u,''))
        .filter(Boolean);
    return [...new Set(list)];
}
const indexOfRing=v=>{
    const n=String(v??'').trim().match(/^(?:第)?([1-9]\d?|[一二三四五六七八九十])(?:魂?环|魂技)?$/u)?.[1];
    return Number(n)||Math.max(0,'〇一二三四五六七八九十'.indexOf(n));
};
export function ringInfo(s){
    const ring=indexOfRing(s?.ring??s?.index);
    const color=clean(s?.color,32);
    const years=clean(String(s?.years||''),32);
    return {...(ring?{ring}:{}),...(color&&color!=='未知'?{color}:{}),...(years&&years!=='未知'?{years}:{})};
}
export function readRings(rows,verify){
    const rings=[];
    for(const row of records(rows).slice(0,60)){
        const name=clean(row?.name,28),quote=clean(row?.quote,110);
        const spirits=spiritsOf(row?.spirit),meta=ringInfo(row);
        if(!name||['你','我','主角'].includes(name)||spirits.length!==1||!meta.ring||
            !(meta.color||meta.years)||!verify(quote))continue;
        rings.push({name,spirit:clean(spirits[0],spiritLimit),...meta,quote});
    }
    return rings;
}

export function bookPowers(entry) {
    if(!entry.comment?.includes('|人物·'))return;
    const data=entry.extensions?.st_story_core;
    const line=entry.content.match(/^[ \t]*((?:双生|本体)?武魂(?:[（(]推定[）)])?|本体与能力)[：:][ \t]*([^\r\n]+)/mu);
    const raw=line?.[2]?.trim()||'';
    const first=raw.split(/[。；;]/u,1)[0];
    const natural=line?.[1]==='本体与能力';
    const inferred=line?.[1]?.includes('推定');
    // An entity's innate powers are not automatically a martial spirit.
    const spirit=clean(data?.spirit||(natural?'':first),spiritLimit);
    const spiritNote=clean(data?.spiritNote||raw.slice(first.length+1),600);
    const identity=entry.content.match(/^[ \t]*身份[：:][ \t]*([^\r\n]+)/mu)?.[1]?.trim();
    const skills=records(data?.skills).flatMap(s=>{
        const skill=clean(s?.skill);
        if(!skill)return [];
        return [{skill,spirit:clean(s.spirit,spiritLimit)||spirit,...ringInfo(s),effect:clean(skillEffect(s),effectLimit),
            aliases:records(s.aliases).map(a=>clean(a)).filter(Boolean)}];
    });
    const gender=bookGender(entry.content);
    return spirit||skills.length||gender||identity||natural?{spirit,skills,...(gender?{gender}:{}),
        ...(identity?{identity}:{}),...(spiritNote?{spiritNote}:{}),...(inferred?{inferred:true}:{}),
        ...(natural?{innate:first}:{})}:undefined;
}

export function spiritReference(source,raw){
    if(!source?.spiritNote||!raw)return '';
    const base=name=>name.replace(/[（(].*[）)]$/u,'').trim();
    const held=spiritsOf(raw).map(base);
    const names=spiritsOf(source.spirit||source.innate).map(base);
    if(!names.length||!held.length||!held.every(name=>names.includes(name)))return '';
    if(names.every(name=>held.includes(name)))return source.spiritNote;
    // A character can still have only the first of two spirits at this point.
    return source.spiritNote.split(/(?<=[。！？；])/u)
        .filter(s=>held.some(n=>s.includes(n))&&!names.some(n=>!held.includes(n)&&s.includes(n))).join('');
}

export function powerIndex(world=[]) {
    const index=new Map();
    for(const row of world){
        if(!row?.powers||row.foreign||row.plot)continue;
        const name=row.label.match(/\|人物·([^\s（(]+)/u)?.[1];
        if(name)index.set(name,row.powers);
    }
    return index;
}

export function powerNotes(world,state,text,book=powerIndex(world)) {
    const people=state.filter(r=>r.type==='人物');
    const named=mentionedPeople(world,text,people.map(r=>r.name));
    for(const p of people)if(p.field==='在场'&&p.value==='是')named.add(p.name);
    const notes=[];
    for(const name of named){
        const source=book.get(name);
        const known=people.find(r=>r.name===name&&r.field==='魂技')?.skills||[];
        const spirit=people.find(r=>r.name===name&&r.field==='武魂')?.value||source?.spirit;
        const existing=new Set(known.flatMap(s=>[s.skill,...(s.previous||[])]));
        const groups=new Map();
        for(const sk of source?.skills||[]){
            if(existing.has(sk.skill))continue;
            const key=sk.spirit||spirit||'';
            if(!groups.has(key))groups.set(key,[]);
            const alias=sk.aliases?.length?'原文别称：'+sk.aliases.join('、')+'。':'';
            const detail=alias+skillEffect(sk);
            groups.get(key).push((sk.ring?ringLabel(sk.ring)+'·':'')+sk.skill+(detail?'（'+detail+'）':''));
        }
        const info=[...groups].map(([k,items])=>k+' · '+items.join('、'));
        const note=people.some(r=>r.name===name&&r.field==='武魂说明'&&r.value)?'':spiritReference(source,spirit);
        if(spirit&&(note||!info.length))info.unshift('武魂 '+spirit+(source?.inferred?'（推定）':'')+(note?'：'+note:''));
        if(info.length)notes.push(name+'　'+info.join(' / '));
    }
    return notes;
}

function skillRows(state,name){
    return state.find(r=>r.type==='人物'&&r.name===name&&r.field==='魂技')?.skills||[];
}
const matches=(entry,name)=>entry.skill===name||entry.aliases?.includes(name);
const unique=list=>list.length===1?list[0]:undefined;
function resolve(list,label,spirit){
    const found=list.filter(s=>matches(s,label));
    return unique(found.filter(s=>s.spirit===spirit))||unique(found);
}

// Only rings already grounded in a turn can supply additional skills. No
// global skill list is granted to a character merely because they were seen.
function ringRecords(state,rings=[]){
    const known=new Map();
    for(const row of state){
        if(row.type!=='人物')continue;
        for(const r of records(row.skills))if(r.ring&&r.spirit)known.set(ringKey(r),r);
    }
    for(const r of [...state.flatMap(row=>row.type==='人物'?records(row.rings):[]),...rings]){
        const key=ringKey(r);
        known.set(key,{...known.get(key),...r});
    }
    return known;
}
export function missingRingSkills(state,body){
    const result=[];
    const present=new Set(state.filter(x=>x.field==='在场'&&x.value==='是').map(x=>x.name));
    for(const [key,ring] of ringRecords(state)){
        const total=ringSlots(ring);
        if(total<2||!ring.quote||!(body.includes(ring.name)||present.has(ring.name)))continue;
        const skills=skillRows(state,ring.name).filter(s=>ringKey(s)===key).map(s=>s.skill);
        if(skills.length<total)result.push({name:ring.name,spirit:ring.spirit,...ringInfo(ring),
            known:skills,missing:total-skills.length,quote:ring.quote});
    }
    return result.length?result:undefined;
}
function completeRings(rows,state,book,rings){
    const known=ringRecords(state,rings);
    const active=new Set(rings.map(ringKey));
    for(const row of rows){
        if(!row.ring||!row.spirit)continue;
        const key=ringKey(row);
        known.set(key,{...row,...known.get(key)});
        active.add(key);
    }
    const keep=new Set(rows);
    for(const key of active){
        const ring=known.get(key),slots=ringSlots(ring);
        if(slots<2)continue;
        const incoming=rows.filter(s=>ringKey(s)===key);
        const old=skillRows(state,ring.name).filter(s=>ringKey(s)===key);
        const occupied=new Set(old.map(s=>s.skill));
        const replaced=new Set([...old,...incoming].flatMap(s=>s.previous||[]));
        for(const s of incoming)if(s.replaces){occupied.delete(s.replaces);occupied.add(s.skill);}
        const refs=book.get(ring.name)?.skills||[];
        for(const ref of refs){
            if(ref.spirit!==ring.spirit||ref.ring!==ring.ring||replaced.has(ref.skill)||occupied.has(ref.skill))continue;
            if(occupied.size>=slots)break;
            const row=incoming.find(s=>s.skill===ref.skill);
            if(!row&&ref.effect){
                const linked={name:ring.name,spirit:ring.spirit,skill:ref.skill,...ringInfo(ring),
                    effect:ref.effect,quote:ring.quote,source:'同环原著'};
                keep.add(linked);
            }
            if(row||ref.effect)occupied.add(ref.skill);
        }
        for(const row of incoming){
            if(!occupied.has(row.skill)&&occupied.size>=slots)keep.delete(row);
            else occupied.add(row.skill);
        }
    }
    return [...keep];
}
export function readSkills(rows,{state=[],book=new Map(),user=''}={},verify,rings=[]){
    const sources=ringRecords(state,rings);
    const out=[];
    for(const s of records(rows).slice(0,48)){
        const name=clean(s?.name,28),label=clean(s?.skill),quote=clean(s?.quote,110);
        if(!name||['主角','你','我'].includes(name)||!label||!quote)continue;
        if(s.kind&&s.kind!=='魂技'&&s.kind!=='武魂魂技')continue;
        const profile=book.get(name);
        const existing=skillRows(state,name).concat(out.filter(r=>r.name===name));
        const spirit=clean(s.spirit,spiritLimit);
        const replaces=clean(s.replaces),cause=clean(s.cause,110);
        const list=profile?.skills||[];
        const sameOwner=existing.filter(r=>!r.spirit||!spirit||r.spirit===spirit);
        const lookup=key=>resolve(sameOwner,key,spirit)||resolve(list,key,spirit);
        const old=replaces&&lookup(replaces);
        const action=clean(s.intervention,110);
        if(replaces&&(!old||!user||!action||!user.includes(action)||!verify(cause)||!quote.includes(label)||replaces===label))continue;
        const matches=list.filter(row=>row.skill===label||row.aliases?.includes(label));
        if(matches.length>1&&!resolve(matches,label,spirit))continue;
        const found=lookup(label);
        const skill=found?.skill||label;
        if(sameOwner.some(k=>k.previous?.includes(skill)))continue;
        const owners=spiritsOf(found?.spirit||spirit||old?.spirit||profile?.spirit);
        const result={name,skill,spirit:owners.length===1?owners[0]:'',
            ...ringInfo(old),...ringInfo(s),...ringInfo(found),quote};
        const confirmed=sources.get(ringKey(result));
        const sameRing=confirmed&&ringSlots(confirmed)>1;
        const inText=verify(quote);
        if(!inText&&(!sameRing||confirmed.quote!==quote||replaces||found&&existing.includes(found)))continue;
        if(!found&&!quote.includes(label)&&!sameRing)continue;
        const effect=clean(skillEffect(s),effectLimit)||skillEffect(found);
        if(effect)result.effect=effect;
        if(sameRing&&!found&&!quote.includes(label)){
            if(!effect)continue;
            result.source='同环推演';
        }
        if(old){
            if(skill===old.skill)continue;
            result.replaces=old.skill;
            result.fromSpirit=old.spirit;
            result.cause=cause;
            result.previous=[...new Set([...(old.previous||[]),old.skill])];
        }
        if(!out.some(p=>p.name===name&&p.skill===skill&&p.spirit===result.spirit))out.push(result);
    }
    return completeRings(out,state,book,rings);
}

// A named move and its visible effect may occupy different paragraphs.
// Only search this turn's text, never the reference book or earlier skills.
const skillPrefix=/第\s*([1-9]\d?|[一二三四五六七八九十])\s*魂技\s*[·•・:：—-]*\s*/u;
const submittedPrefix=new RegExp('^'+skillPrefix.source,'u');
const spokenPrefix=new RegExp(skillPrefix.source+'$','u');
function playerMove(row,lead,parts,quote,meta){
    const raw=typeof row.skill==='string'?row.skill.trim():'';
    const prefix=raw.match(submittedPrefix);
    const skill=raw.slice(prefix?.[0].length||0).trim();
    if(!skill||skill.length>40)return;
    const submitted=indexOfRing(prefix?.[1]);
    if(submitted&&meta.ring&&submitted!==meta.ring)return;
    const expected=meta.ring||submitted;
    let bare;
    for(const {text} of parts){
        for(let at=text.indexOf(skill);at>=0;at=text.indexOf(skill,at+skill.length)){
            const before=text.slice(Math.max(0,at-80),at);
            const call=before.match(spokenPrefix);
            const start=at-(call?.[0].length||0);
            const speaker=text.slice(Math.max(0,start-40),start).match(/【([^】\n]+)】\s*[{“「]?\s*$/u)?.[1];
            if(speaker&&lead&&![lead,'主角','我','你'].includes(speaker))continue;
            const ring=indexOfRing(call?.[1]);
            if(ring&&expected&&ring!==expected)continue;
            const source=text.slice(start,at+skill.length);
            const result={skill,...(ring||expected?{ring:ring||expected}:{}),
                ...(quote.includes(skill)?{quote}:{quote:source,effectQuote:quote})};
            if(call)return result;
            bare??=result;
        }
    }
    return bare;
}
// Player powers never enter the NPC book resolver or same-ring inference.
export function readPlayerPowers(raw,lead,verify,parts){
    const take=(own,people,skill=false)=>{
        const named=records(people).filter(r=>r?.name==='主角'||lead&&clean(r?.name,28)===lead);
        return [...records(own),...named].slice(0,60).flatMap(r=>{
            if(r?.name&&r.name!=='主角'&&clean(r.name,28)!==lead)return [];
            const spirit=clean(r?.spirit,spiritLimit),meta=ringInfo(r);
            const source=typeof r?.quote==='string'?r.quote.trim():'';
            if(!spirit||source.length<2||source.length>110)return [];
            const verified=verify(source);
            if(!verified)return [];
            const quote=typeof verified==='string'?verified:source;
            if(skill){
                const move=playerMove(r,lead,parts??[{text:quote}],quote,meta);
                if(!move)return [];
                return [{spirit,...meta,...move,effect:clean(skillEffect(r),effectLimit)}];
            }
            if(!meta.ring||!(meta.color||meta.years))return [];
            return [{spirit,...meta,quote}];
        });
    };
    const playerRings=take(raw.playerRings,raw.soulRings);
    const playerSkills=take(raw.playerSkills,raw.soulSkills,true);
    return {...(playerRings.length?{playerRings}:{}),...(playerSkills.length?{playerSkills}:{})};
}
function ratioOf(rings){
    const groups=new Map();
    for(const r of rings){
        if(!groups.has(r.spirit))groups.set(r.spirit,[]);
        groups.get(r.spirit).push(r);
    }
    return [...groups].map(([name,items])=>{
        const colors=items.sort((a,b)=>a.ring-b.ring).map(r=>r.color||r.years).filter(Boolean).join('、');
        return colors&&(groups.size>1?name+'：':'')+colors;
    }).filter(Boolean).join('；');
}
export function projectSkills(state,delta,floor,lead){
    function owners(npc,player){
        return [...records(npc).filter(r=>r?.name&&r.name!=='主角')
            .map(r=>lead&&r.name===lead?{...r,name:'主角'}:r),
            ...records(player).map(r=>({...r,name:'主角'}))];
    }
    for(const row of owners(delta?.soulRings,delta?.playerRings)){
        if(!row.spirit||!row.ring)continue;
        const name=row.name,type=name==='主角'?'主角':'人物',field='魂环',key=JSON.stringify([type,name,field]);
        const rings=[...(state.get(key)?.rings||[])];
        const i=rings.findIndex(s=>s.spirit===row.spirit&&s.ring===row.ring);
        if(i<0)rings.push(row);
        else rings[i]={...rings[i],...row};
        const value=rings.map(s=>s.spirit+ringLabel(s.ring)+' '+[s.color,s.years].filter(Boolean).join(' ')).join('、');
        state.set(key,{type,name,field,value,rings,quote:row.quote,floor});
        if(type==='主角'){
            const ratio=ratioOf(rings),id=JSON.stringify([type,name,'魂环配比']);
            if(ratio&&(!floor||state.get(id)?.floor!==floor||state.get(id)?.derived))
                state.set(id,{type,name,field:'魂环配比',value:ratio,floor,derived:true});
        }
    }
    for(const row of owners(delta?.soulSkills,delta?.playerSkills)){
        if(!row.skill)continue;
        const field='魂技',name=row.name,type=name==='主角'?'主角':'人物',key=JSON.stringify([type,name,field]);
        let skills=state.get(key)?.skills||[];
        if(row.replaces)skills=skills.filter(s=>s.skill!==row.replaces||row.fromSpirit&&s.spirit!==row.fromSpirit);
        if(skills.some(s=>s.previous?.includes(row.skill)&&(!row.spirit||s.spirit===row.spirit||s.fromSpirit===row.spirit)))continue;
        const prior=skills.find(s=>s.skill===row.skill&&(!s.spirit||!row.spirit||s.spirit===row.spirit));
        const combined=prior?{...prior,...row,spirit:prior.spirit||row.spirit}:row;
        const {activation,limits,...record}=combined;
        const incoming=skillEffect(row),oldEffect=skillEffect(prior);
        const effect=losesVisualDetail('魂技效果',incoming,oldEffect,row.quote)?oldEffect:incoming||oldEffect;
        if(effect)record.effect=effect;
        if(prior)skills=skills.map(s=>s===prior?record:s);
        else skills=[...skills,record];
        const value=skills.map(s=>(s.spirit?s.spirit+'·':'')+(s.ring?ringLabel(s.ring)+'·':'')+s.skill+
            (skillEffect(s)?'（'+skillEffect(s)+'）':'')+
            (s.replaces?'〔由'+s.replaces+'演化〕':'')).join('、');
        state.set(key,{type,name,field,value,skills,quote:row.quote,floor});
    }
}

