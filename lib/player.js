import {playerSkillQuote} from './field-guide.js';
import {ringInfo,projectSkills,soulGuide} from './soul-skills.js';
import {splitList} from './item-details.js';
import {skillEffect} from './soul-rings.js';
import {cardAppearance,visualFields,visualField,normalizeProfiles} from './appearance.js';

// One vocabulary for the delta prompt, replay and the player sheet.
export const playerAudit='逐项对照 current 和本轮结尾的主角位置、状态、近身状态、体魄、魂力、资金、等级、武魂及说明、魂环配比和装备。旧记录与本轮事实冲突也算变化。伤势、恢复、疲劳另交体魄，接触或距离变化另交近身状态，不能只改状态。离开或松开后无接触可填“无”。';
export const playerGuide=[
    playerAudit,
    'playerName 是本局主角真名，提交时统一 type=主角、name=主角，不列入人物或 cast。姓名只作身份标识，changes 不重复提交。',
    '正文写到主角的服装、鞋子、袜履、面容或身材，必须分别写入 appearance。',
    '未给余量时照录消耗或恢复情况，不推算百分比。',
    '主角的魂环与魂技分别核对，同轮出现就同时提交。playerRings 每环一条（spirit 武魂名、ring 环号、color 环色、years 年限、quote 原句）。',
    'playerSkills 每招一条（spirit、ring、skill 纯招名、effect 效果、quote）。第几魂技写入 ring，招名不带序号。'+playerSkillQuote,
    '只依据本轮实际展示的主角魂技，不按环数补招。',
    soulGuide
].join('');
export const playerGroups=[
    ['近况',['位置','状态','体魄','资金','目标','近身状态','备注']],
    ['修炼',['等级','魂力','先天魂力','称号','武魂','武魂说明','魂环配比','魂灵','魂核','能力','领域','魂骨','斗铠','器物','装备']],
    ['外貌与衣着',['外貌',...Object.keys(visualFields)]],
    ['身份与经历',['身份','性别','年龄','出身','性格','经历','当前阶段','成长']]
];
export const playerFields=['姓名','物品',...playerGroups.flatMap(([,keys])=>keys)];
export const playerChanges=playerFields.filter(k=>!['姓名','物品'].includes(k)&&!Object.hasOwn(visualFields,k));
const aliases=new Map([['体魄状态','体魄'],['身体状况','体魄'],['健康状况','体魄'],['魂力等级','等级'],['剩余魂力','魂力'],['魂力余量','魂力'],['当前魂力','魂力'],['武魂名','武魂'],['魂环配置','魂环配比']]);
export const playerField=k=>aliases.get(k)||visualField(k);

// Drop only an incompatible former life state. Silence, a move or a time skip alone never heals injuries.
const playerKey=field=>JSON.stringify(['主角','主角',field]);
export function reconcilePlayer(state,floor){
    const body=state.get(playerKey('体魄'));
    if(!body||body.floor>=floor||!/^(?:已经?死亡|死亡|已死|已身亡|身亡|已断气|生命体征消失|0%)(?:$|[（(，,。；;：:\s])/u.test(body.value))return;
    const activity=['状态','近身状态'].map(key=>state.get(playerKey(key))).filter(r=>r?.floor===floor)
        .map(r=>r.value).join('；');
    if(!activity||/回忆|前世|生前|幻境|梦中|假如|亡灵|灵魂|魂体|幽灵|尸体|死亡|身亡|断气|未能复活/u.test(activity))return;
    const conscious=/蹲|起身|站起|行走|走到|奔跑|抬手|开口|说话|说着|安抚|挥动|握住|走进|睁开/u.test(activity);
    const alive=/呼吸|心跳|脉搏|喘息|疲惫|发麻|颤抖|轻颤|体力|肌肉|出汗|流汗/u.test(activity);
    if(/复活了|死而复生|重获新生|恢复意识|苏醒过来|恢复呼吸/u.test(activity)||conscious&&alive){
        const status=state.get(playerKey('状态'));
        const symptom=status?.floor===floor&&status.value.split(/[；;。，,]/u)
            .find(piece=>/肌肉|发麻|颤抖|轻颤|喘息|疲惫|体力|恢复呼吸/u.test(piece));
        if(symptom)state.set(playerKey('体魄'),{...status,field:'体魄',value:symptom.trim()});
        else state.delete(playerKey('体魄'));
    }
}

function plain(v){
    if(typeof v!=='string'&&!Number.isFinite(v))return '';
    const s=String(v).trim();
    return /^(?:待定|—|未知|未记录|待补充|待开局|未命名魂师)$/.test(s)?'':s;
}
function unit(v,suffix){
    const s=plain(v);
    return /^\d+(\.\d+)?$/.test(s)?s+suffix:s;
}
const list=v=>Array.isArray(v)?v:[];
const join=(...values)=>[...new Set(values.map(plain).filter(Boolean))].join(' · ');
const slots={head:'头部',torso:'躯干',left_arm:'左臂',right_arm:'右臂',left_leg:'左腿',right_leg:'右腿',external:'外附'};
function describe(entries,keys){
    return (Array.isArray(entries)?entries:[entries]).map(x=>{
        if(!x||typeof x!=='object')return plain(x);
        return join(...keys.split(' ').map(k=>k==='years'?unit(x[k],'年'):
            k==='slot'&&Object.hasOwn(slots,x[k])?slots[x[k]]:x[k]));
    }).filter(Boolean).join('；');
}

// The opening is a fixed card-generated header, never a search through dialogue.
export function playerOpening(text){
    const lines=plain(text).split(/\r?\n/).map(s=>s.trim().replace(/。$/u,''));
    if(!/^【进入纪元(?:\s*·[^】]+)?】$/u.test(lines[0]))return {};
    const identity=lines[1]||'';
    const name=identity.match(/^我叫([^（(，,。]{1,28})/u)?.[1]?.trim();
    const details=identity.match(/(?:[（(]|^身份[：:])([^）)]+)/u)?.[1]||'';
    const gender=details.match(/^([男女]性?)(?=[，,）)]|$)/u)?.[1];
    const age=details.match(/(?:^|[，,])\s*(\d+(?:\.\d+)?)\s*岁?/u)?.[1];
    const origin=identity.match(/(?:^|[，,])出身于(.+)$/u)?.[1];
    const stop=lines.findIndex(line=>/^(?:开局场景参考[：:]|【开局衔接说明】)/u.test(line));
    const header=lines.slice(2,stop<0?undefined:stop);
    const get=key=>header.find(line=>line.startsWith(key+'：')||line.startsWith(key+':'))?.slice(key.length+1).trim();
    const start=header.findIndex(line=>/^武魂配置[：:]/u.test(line));
    const config=start<0?'':header.slice(start).join('\n').replace(/^武魂配置[：:]\s*/u,'');
    const [raw='',power='']=config.split(/[；;]\s*当前魂力等级[：:]\s*/u);
    const souls=splitList(raw).map(part=>{
        const [,name,detail]=part.match(/^([^（(]+)(?:[（(](.*)[）)])?$/su)||[];
        return {name:plain(name),note:detail};
    });
    const level=power.match(/^(\d+)\s*级/u)?.[1];
    const innate=power.match(/先天[^0-9]*?(\d+(?:\.\d+)?)\s*级/u)?.[1];
    return {name,gender,age,origin,appearance:get('外貌'),personality:get('性格'),experience:get('过往经历'),
        souls,level,innateSoulPower:innate};
}

function cardPowers(souls){
    const playerRings=[],playerSkills=[];
    for(const soul of souls){
        const spirit=soul.name;
        for(const [i,raw] of list(soul.rings).entries()){
            if(!raw)continue;
            const r=typeof raw==='string'?{color:raw}:raw;
            const meta={spirit,ring:i+1,...ringInfo(r)};
            const source=plain(r.source);
            const skills=[...list(r.skills),{name:r.skill,effect:r.effect}];
            const entries=skills.flatMap(item=>{
                const skill=plain(item?.name)||plain(item?.skill)||plain(item);
                return skill?[{...meta,skill,effect:skillEffect(item)}]:[];
            });
            if(!entries.length&&!meta.color&&!meta.years&&!source)continue;
            playerRings.push({...meta,source});
            playerSkills.push(...entries);
        }
    }
    const rows=new Map();
    projectSkills(rows,{playerRings,playerSkills},0);
    return [...rows.values()];
}

function appearanceRows(person){
    const rows=Object.entries(cardAppearance(person)).map(([field,value])=>({type:'主角',name:'主角',field,value}));
    return Object.fromEntries(normalizeProfiles(rows).filter(r=>!r.remove).map(r=>[r.field,r.value]));
}
// Resolve a name only from this chat. A display name alone can be stale.
export function playerSeed(ctx,through=Infinity){
    let data=ctx?.chatMetadata?.variables?.douluo_state;
    if(typeof data==='string')try{data=JSON.parse(data);}catch{data=null;}
    if(!data||data.uninitialized)data={};
    const p=data.player||{};
    const first=list(ctx?.chat).find((m,i)=>i<=through&&m?.is_user&&!m.is_system&&!m.is_hidden);
    const opening=playerOpening(first?.mes);
    const cardName=plain(p.name);
    const start=cardName&&opening.name&&cardName!==opening.name?{}:opening;
    const persona=first?.name===ctx?.name1&&first?.name&&!/^(?:user|玩家|主角|我|你|\{\{user\}\})$/i.test(first.name)?plain(first.name):'';
    const name=cardName||start.name||persona;
    const current=list(data.souls??p.souls).map(s=>typeof s==='string'?{name:s}:s).filter(s=>plain(s?.name));
    if(!current.length&&plain(p.soul))current.push({name:plain(p.soul)});
    const souls=(current.length?current:list(start.souls)).map(s=>({...s,name:plain(s.name)})).filter(s=>s.name);
    const notes=souls.flatMap(s=>{
        const openingNote=list(start.souls).find(x=>x.name===s.name)?.note;
        const description=join(s.note,s.description,s.desc,s.ability);
        // Saved metadata alone is not a replacement for the custom opening.
        // Keep the full original when the saved note is just an abbreviation.
        const keepOpening=openingNote&&(!description||openingNote.includes(description)||
            description.length<=16&&openingNote.length>description.length*3);
        const detail=keepOpening?join(openingNote,s.status,description&&!openingNote.includes(description)?description:''):
            join(s.grade,s.category,s.type,s.status,description);
        return detail?[s.name+'（'+detail+'）']:[];
    });
    const armor=data.battleArmor??p.battleArmor;
    const innate=[p.innateSoulPower,data.innateSoulPower,p.innateSoulLabel,data.innateSoulLabel,start.innateSoulPower].map(plain).find(Boolean);
    const facts={
        姓名:name,等级:unit(plain(p.level)||start.level,'级'),魂力:unit(p.soulPowerPct,'%')||plain(p.soulPower),
        先天魂力:unit(innate,'级'),称号:p.title,武魂:souls.map(s=>s.name).join('、'),
        武魂说明:notes.join('；'),状态:p.condition,体魄:unit(p.hp,'%'),资金:p.currency,身份:p.identity,
        性别:plain(p.gender)||start.gender,年龄:unit(plain(p.age)||start.age,'岁'),出身:plain(p.origin)||start.origin,
        外貌:plain(p.appearance)||start.appearance,性格:plain(p.personality)||start.personality,经历:plain(p.experience)||start.experience,
        魂骨:describe(data.soulBones??p.soulBones,'slot name years color source skill effect note'),
        斗铠:join(describe(armor,'tier name forgeRank effect note'),describe(armor?.parts,'slot name tier material effect note')),
        魂灵:describe(data.soulSpirits,'name species years color boundSoul ability effect note'),
        魂核:describe(data.soulCores,'name position attribute stability ability effect note'),
        能力:describe(data.customSkills,'name category origin mastery effect triggerCost status note'),
        领域:describe(data.domains,'name tier origin range effect amplify suppress evolvedEffect status evolutionStage'),
        ...appearanceRows(start),...appearanceRows(p)
    };
    const rows=Object.entries(facts).flatMap(([field,v])=>{
        const value=plain(v);
        return value?[{type:'主角',name:'主角',field,value,floor:0}]:[];
    });
    const powers=cardPowers(souls);
    const ratios=souls.flatMap(s=>{
        const colors=plain(s.ringRatio)||plain(s.rings);
        return colors?[(souls.length>1?s.name+'：':'')+colors]:[];
    });
    const ratio=plain(p.rings)||plain(p.ringRatio)||plain(data.ringRatio)||ratios.join('；');
    if(ratio){
        const row=powers.find(r=>r.field==='魂环配比');
        if(row)Object.assign(row,{value:ratio,derived:false});
        else rows.push({type:'主角',name:'主角',field:'魂环配比',value:ratio,floor:0});
    }
    return rows.concat(powers);
}
export const playerName=state=>state?.find(row=>row.type==='主角'&&row.field==='姓名')?.value;
