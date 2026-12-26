import {escapeHtml as h} from './html.js';
import {spiritsOf,ringInfo,spiritReference} from './soul-skills.js';
import {ringArt} from './ring-art.js';
import {ringLabel,skillEffect} from './soul-rings.js';
const list=v=>Array.isArray(v)?v:[];
const yearLabel=n=>n&&/^\d+(?:\.\d+)?$/.test(n)?n+'年':n||'';
function colors(raw){
    const text=String(raw||'').trim();
    if(!text)return [];
    if(/^[白黄紫黑红]{2,12}$/u.test(text))return [...text];
    const basic=text.matchAll(/([一二两三四五六七八九十1-9])([白黄紫黑红])/gu);
    const entries=[...basic];
    if(entries.length&&entries.map(r=>r[0]).join('')===text){
        return entries.flatMap(([,n,c])=>Array(Number(n)||'〇一二三四五六七八九十'.indexOf(n.replace('两','二'))).fill(c));
    }
    return text.split(/[、，,；;\/\s]+/).filter(Boolean);
}
function splitRings(raw){
    if(Array.isArray(raw))return raw;
    return colors(raw).map(v=>{
        const years=v.match(/[\d零一二两三四五六七八九十百千万.]+年/u)?.[0];
        const color=v.replace(years||'','').replace(/[（）()]/gu,'');
        return {years,color};
    });
}

// Provenance is a title qualifier. It never changes the skill/ring ownership key.
const qualification=/^(?:推定|推测|推断|猜测|疑似|待考|待定|待确认|待核实|未确认|未明|不明|未知|存疑|暂定|非官方|原著未明)$/u;
function spiritTitle(text){
    const match=typeof text==='string'&&text.trim().match(/^([^（(]+)[（(](.+)[）)]$/su);
    return match?{name:match[1].trim(),detail:match[2].trim()}:{name:text};
}
export function spiritGroups(items,legacy={},profile={}){
    const get=k=>items.find(r=>r.field===k);
    const known=new Map();
    const matchesLegacy=!get('武魂')||spiritsOf(get('武魂').value).join('、')===spiritsOf(legacy?.soul||legacy?.souls).join('、');
    const explicitNote=get('武魂说明')?.value||(matchesLegacy&&legacy?.soulNote);
    function group(text,legacyNote){
        const {name,detail}=spiritTitle(text);
        const key=name||'归属待确认';
        if(!known.has(key))known.set(key,{name:key,rings:new Map(),skills:[]});
        const g=known.get(key);
        for(const value of [detail,legacyNote]){
            if(typeof value!=='string'||!value.trim())continue;
            if(qualification.test(value.trim()))g.qualifier=value.trim();
            else if(!g.note)g.note=value;
        }
        return g;
    }
    function addSkill(g,row){
        const skill=row?.skill||row?.name;
        if(!skill)return;
        const old=g.skills.find(s=>s.skill===skill);
        const ref=profile?.skills?.find(r=>r.skill===skill&&spiritTitle(r.spirit).name===g.name);
        const merged={...ref,...old,...row,skill};
        if(old)Object.assign(old,merged);
        else g.skills.push(merged);
        if(merged.ring)put(g,merged,merged.ring,false);
    }
    function put(g,raw,i,prefer=true){
        const r=typeof raw==='string'?{color:raw}:raw;
        const {ring=i,...meta}=ringInfo(r),old=g.rings.get(ring)||{};
        if(!ring)return;
        if(prefer&&r?.source)meta.source=r.source;
        g.rings.set(ring,prefer?{...old,...meta,ring}:{...meta,...old,ring});
    }
    function addLegacy(g,rings){
        splitRings(rings).forEach((r,i)=>{
            put(g,r,i+1);
            const at=ringInfo(r).ring||i+1;
            for(const s of list(r?.skills))addSkill(g,typeof s==='string'?{skill:s,ring:at}:{...s,ring:at});
            if(r?.skill)addSkill(g,{skill:r.skill,effect:r.effect,ring:at});
        });
    }
    const raw=get('武魂')?.value||legacy?.soul||(list(legacy?.souls).length?legacy.souls:profile?.spirit);
    const names=spiritsOf(raw).map(text=>group(text).name);
    for(const soul of list(legacy?.souls)){
        if(!soul?.name||names.length&&!names.includes(spiritTitle(soul.name).name))continue;
        addLegacy(group(soul.name,soul.note),soul.rings);
    }
    const ratio=get('魂环配比');
    const rings=ratio?.derived?null:ratio?.value||legacy?.rings;
    // Prose belongs in the intact ratio field. Only parse compact color/year
    // notation as ring slots; commas in a narrative must not invent rings.
    if(rings&&!(typeof rings==='string'&&/[。！？]|第.{1,4}环|魂环/u.test(rings))){
        if(known.size===1)addLegacy(known.values().next().value,rings);
        else if(typeof rings==='string'){
            for(const clause of rings.split(/[；;\n]/)){
                const label=names.find(n=>clause.trim().startsWith(n));
                if(label)addLegacy(group(label),clause.trim().slice(label.length).replace(/^\s*[：:]\s*/u,''));
            }
        }
    }
    for(const r of list(get('魂环')?.rings))put(group(r.spirit),r,r.ring,!(ratio?.floor>get('魂环').floor));
    const skills=list(get('魂技')?.skills);
    for(const r of skills){
        const s=spiritsOf(r.spirit);
        const source=profile?.skills?.filter(x=>x.skill===r.skill);
        const key=s.length===1?s[0]:source?.length===1?source[0].spirit:known.size===1?[...known.keys()][0]:'';
        addSkill(group(key),r);
    }
    const owners=[...known.values()].filter(g=>g.name!=='归属待确认');
    const reference=spiritReference(profile,owners.map(g=>g.name));
    if(profile?.inferred&&reference&&!get('武魂'))for(const g of owners)g.qualifier||='推定';
    const note=typeof explicitNote==='string'&&explicitNote.trim()||reference;
    if(note&&owners.length){
        const parts=note.split(/[；;\n]+/u).map(text=>text.trim()).filter(Boolean);
        const assigned=parts.map(text=>{
            const owner=owners.find(g=>text.startsWith(g.name)&&/^\s*[：:（(]/u.test(text.slice(g.name.length)));
            if(!owner)return;
            const value=text.slice(owner.name.length).trim().replace(/^[：:]\s*/u,'').replace(/^[（(](.*)[）)]$/su,'$1');
            return value?{owner,value}:undefined;
        });
        // Keep unlabelled joint notes intact instead of guessing the owner of each clause.
        if(assigned.length&&assigned.every(Boolean)){
            for(const g of owners){
                const detail=assigned.filter(a=>a.owner===g).map(a=>a.value).join('；');
                if(detail&&(explicitNote||!g.note))g.note=detail;
            }
        }else if(owners.length===1){
            const g=owners[0];
            if(explicitNote||!g.note)g.note=note;
            else if(!note.includes(g.note)&&!g.note.includes(note))g.note+='。'+note;
        }else owners[0].sharedNote=note;
    }
    return [...known.values()].map(g=>({...g,
        rings:[...g.rings.values()].sort((a,b)=>a.ring-b.ring),
        skills:g.skills.sort((a,b)=>(a.ring||99)-(b.ring||99))}));
}

function fold(key,kind,label,content){
    if(!content)return '<div class="'+kind+'"><div class="fold-label">'+label+'</div></div>';
    return '<details class="'+kind+'" data-fold="'+h(JSON.stringify(key))+'">'+
        '<summary class="fold-label">'+label+'<span class="fold-mark" aria-hidden="true"></span></summary>'+
        content+'</details>';
}

function ringLine(spirit,ring,skills,origin){
    const key=['soul',spirit,ring?.ring??null];
    let label='<span class="ring-name">魂技</span>';
    if(ring){
        const icon=ring.color||ring.years?ringArt(ring.color,ring.years):'';
        const age=[ring.color,yearLabel(ring.years),ring.source].filter(Boolean).join(' · ');
        label='<span class="ring-cell" aria-hidden="true">'+(icon||'<span class="ring-empty"></span>')+'</span>'+
            '<span class="ring-name">'+h(ringLabel(ring.ring))+'</span>'+(age?'<small>'+h(age)+'</small>':'');
    }
    const items=skills.map(s=>{
        const effect=skillEffect(s);
        const title='<strong>'+h(s.skill)+'</strong>';
        return '<li>'+fold([...key,s.skill],'skill-entry',title,(effect?'<p>'+h(effect)+'</p>':'')+(origin?.(spirit,ring?.ring,s.skill)||''))+'</li>';
    }).join('');
    return fold(key,'ring-line',label,(items?'<ul>'+items+'</ul>':'')+(origin?.(spirit,ring?.ring)||''));
}

export function spiritPanel(groups,origin,title){
    if(!groups.length)return '';
    const shared=groups.find(g=>g.sharedNote)?.sharedNote;
    return '<section class="spirit-list"><h3>'+h(title||'武魂')+'</h3>'+(shared?'<p class="spirit-note wrap">'+h(shared)+'</p>':'')+groups.map(g=>{
        const rows=g.rings.map(ring=>ringLine(g.name,ring,g.skills.filter(s=>s.ring===ring.ring),origin));
        const free=g.skills.filter(s=>!s.ring);
        if(free.length)rows.push(ringLine(g.name,null,free,origin));
        return '<article class="spirit-row soul-skills"><h4>'+h(g.name)+(g.qualifier?'（'+h(g.qualifier)+'）':'')+'</h4>'+
            (g.note?'<p class="spirit-note wrap">'+h(g.note)+'</p>':'')+rows.join('')+'</article>';
    }).join('')+'</section>';
}
