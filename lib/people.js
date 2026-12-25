import {favorText,hasFavorScore} from './favor.js';
import {visualFields,cardAppearance,normalizeProfiles,genderOf,femaleField,validVisual} from './appearance.js';
export const groups=[
    ['近况',['状态','位置','体魄','资金','关系','好感','目标','约定','近身状态','备注']],
    ['身份',['身份','年龄','性别','称号','性格','出身','经历','当前阶段','成长']],
    ['修炼',['武魂','武魂说明','等级','魂力','魂环配比','魂灵','魂核','能力','领域','魂骨','斗铠','器物','装备']],
    ['外貌与衣着',Object.keys(visualFields)]
];
export const personalFields=groups.flatMap(([,fields])=>fields);
const columns={
    身份:'identity',年龄:'age',性别:'gender',称号:'title',性格:'personality',当前阶段:'stagePhase',成长:'growthArc',
    关系:'relation',好感:'favor',近身状态:'condition',备注:'note',武魂:'soul',武魂说明:'soulNote',等级:'level',魂环配比:'rings',
    魂骨:'soulBones',斗铠:'battleArmor',器物:'weapon'
};
function plain(value){
    if(Array.isArray(value))return value.map(plain).filter(Boolean).join('、');
    return typeof value==='string'||typeof value==='number'?String(value).trim():'';
}
// Only exclude a copied biography, not the short legitimate job title shared by both sources.
export function copiedBiography(value,profile,quote=''){
    if(!value||!profile?.identity)return false;
    const normalize=s=>String(s).replace(/\s+/gu,'').replace(/^[男女][，,]/u,'').replace(/[。.]$/u,'');
    const text=normalize(value);
    return text===normalize(profile.identity)&&/[。；]|后来|此后|最终|将来|未来|长大后/u.test(text)&&!normalize(quote).includes(text);
}
export function currentRoles(rows,book){
    return rows.filter(r=>r.type!=='人物'||r.field!=='身份'||!copiedBiography(r.value,book?.get(r.name),r.quote));
}
export function profileGroups(rows,legacy,profile){
    const current=new Map(rows.map(r=>[r.field,r.value]));
    if(current.has('武魂')&&legacy?.soul&&current.get('武魂')!==legacy.soul){
        legacy={...legacy,soulNote:''};
    }
    const appearance=cardAppearance(legacy);
    const gender=genderOf(current.get('性别'),legacy?.gender,profile?.gender);
    const observations=Object.keys(visualFields).map(field=>({
        type:'人物',field,value:plain(current.get(field)===''||validVisual(current.get(field))?current.get(field):appearance[field])
    })).filter(r=>r.value);
    const visual=new Map(normalizeProfiles(observations).map(r=>[r.field,r.remove?'':r.value]));
    const value=key=>key==='性别'&&gender?gender:Object.hasOwn(visualFields,key)?visual.get(key):plain(current.get(key))||plain(legacy?.[columns[key]]);
    const history=new Set(rows.filter(r=>r.lastKnown).map(r=>r.field));
    const extra=gender==='女'||!gender&&(value('胸乳')||value('蜜穴'));
    const basic = groups.map(([title,fields])=>{
        const items=fields.flatMap(key=>{
            if(femaleField(key)&&!extra)return [];
            const text=key==='好感'?favorText(value(key),legacy?.favor):value(key);
            if(key==='身份'&&copiedBiography(text,profile,rows.find(r=>r.field==='身份')?.quote))return [];
            return text||Object.hasOwn(visualFields,key)?[[history.has(key)?'上次'+key:key,text||'未记录']]:[];
        });
        return [title,items];
    }).filter(([,items])=>items.length);
    const custom=new Map();
    for(const row of rows)if(row.cardGroup){
        if(!custom.has(row.cardGroup))custom.set(row.cardGroup,[]);
        custom.get(row.cardGroup).push([row.cardLabel,row.value]);
    }
    return basic.concat([...custom]);
}
// Same request as the ordinary status update. No new model call for missing fields.
export function profileReview(rows){
    const people=new Map();
    for(const row of rows){
        if(row.type!=='人物')continue;
        if(!people.has(row.name))people.set(row.name,new Map());
        people.get(row.name).set(row.field,row.value);
    }
    return [...people].flatMap(([name,fields])=>{
        const missing=[];
        if(!fields.get('身份'))missing.push('身份');
        if(!hasFavorScore(fields.get('好感')))missing.push('好感总分');
        if(fields.get('武魂')&&!fields.get('武魂说明'))missing.push('武魂说明');
        return missing.length?[{name,missing}]:[];
    });
}
export function presenceLabel(value){
    if(value==='是')return '在场';
    if(value==='否')return '离场';
    return value&&value!=='不明'?value:'未确认';
}
export function roster(rows){
    const persons=new Map();
    for(const row of rows){
        if(row?.type!=='人物'||!row.name)continue;
        if(!persons.has(row.name))persons.set(row.name,{name:row.name,presence:'',items:[]});
        const person=persons.get(row.name);
        person.items.push(row);
        if(row.field==='在场')person.presence=row.value;
    }
    const priority=new Map(['是','附近','远程','不明','否'].map((key,i)=>[key,i]));
    return [...persons.values()].sort((a,b)=>(priority.get(a.presence)??5)-(priority.get(b.presence)??5));
}
