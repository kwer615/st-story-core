// Portable data only. Parsing never evaluates a card's strings or resolves URLs.
export const templateRoles = ['recall','memory','delta','world'];
export const scopes = ['scene','player','people','items','world'];
export const views = {text:'文字',number:'数值',badge:'徽章',meter:'进度',fold:'折叠',tree:'分层记录'};
const string = (s,n) => {
    if(typeof s!=='string'||s.length>n)throw Error('模板含无效内容或文字过长');
    return s.trim();
};
const clean=s=>s.normalize('NFKC').replace(/\s/gu,'').toLowerCase();
const list=(v,n)=>{
    if(!Array.isArray(v)||v.length>n)throw Error('模板列表格式或长度不正确');
    return v;
};
function object(v){
    if(!v||typeof v!=='object'||Array.isArray(v))throw Error('模板格式不正确');
    return v;
}
const optional=(s,n)=>string(s??'',n);
function fieldsOf(input,layout,version){
    const seen=new Set(),keys=new Set();
    return list(input,version===1?64:192).map(item=>{
        const f=object(item);
        const group=string(f.group,36),name=string(f.name,36),target=f.target??'';
        if(typeof target!=='string'||(target&&!scopes.includes(target))||(layout&&!target))throw Error('未知的栏目归属');
        const key=JSON.stringify([target,layout?'':clean(group),clean(name)]);
        if(!group||!name||seen.has(key))throw Error('分组和栏目不能为空或重复');
        seen.add(key);
        const out={...(target?{target}:{}),group,name,description:optional(f.description,300)};
        if(version===1)return out;
        if(f.id&&!layout){
            const id=string(f.id,64);
            if(!/^[\p{L}\p{N}_.-]+$/u.test(id)||keys.has(target+'/'+id))throw Error('栏目编号无效或重复');
            keys.add(target+'/'+id);
            out.id=id;
        }
        if(Number.isInteger(f.order)&&f.order>=0&&f.order<512)out.order=f.order;
        if(f.label)out.label=string(f.label,36);
        if(f.unit)out.unit=string(f.unit,12);
        if(f.display&&f.display!=='text'){
            if(typeof f.display!=='string'||!Object.hasOwn(views,f.display))throw Error('不支持的显示类型');
            if(f.display==='tree'&&(layout||!target||target==='world'||target==='items'))throw Error('分层记录仅用于场景、主角和人物自定义栏');
            out.display=f.display;
            if(f.display==='meter'){
                const min=f.min??0,max=f.max??100;
                if(!Number.isFinite(min)||!Number.isFinite(max)||min>=max)throw Error('进度起点必须小于终点');
                Object.assign(out,{min,max});
            }
        }
        for(const flag of ['hidden','history','persistent','quick'])if(f[flag]===true)out[flag]=true;
        return out;
    });
}
export function parseTemplate(value){
    const input=object(value),version=input.version;
    if(![1,2].includes(version)||(version===1?!['generic','douluo'].includes(input.base):input.base&&input.base!=='generic'))
        throw Error('请选择书页之间的角色卡模板');
    const prompts=object(input.prompts??{});
    const t={version,base:input.base??'generic',name:optional(input.name,60)||'通用',
        fields:fieldsOf(input.fields??[],false,version),
        prompts:Object.fromEntries(templateRoles.map(k=>[k,optional(prompts[k],4000)]))};
    if(version===1)return t;
    t.layout=fieldsOf(input.layout??[],true,version);
    t.worldview=optional(input.worldview,2400);
    t.relations=optional(input.relations,1400);
    t.inventory=optional(input.inventory,1600);
    const policy=object(input.items??{});
    const terms=values=>[...new Set(list(values??[],64).map(s=>string(s,48)).filter(Boolean))];
    t.items={currency:terms(policy.currency),keep:terms(policy.keep)};
    for(const k of ['foodDays','temporaryDays']){
        if(policy[k]===undefined)continue;
        if(!Number.isSafeInteger(policy[k])||policy[k]<1||policy[k]>36500)throw Error('存放天数应为 1 到 36500 的整数');
        t.items[k]=policy[k];
    }
    t.links=list(input.links??[],48).map(r=>{
        const terms=Array.from(new Set(list(object(r).terms,16).map(s=>string(s,40)).filter(Boolean)));
        const seek=string(r.seek,200);
        if(!terms.length||!seek)throw Error('联想规则需要触发词和查找内容');
        return {terms,seek};
    });
    if(input.color){
        if(typeof input.color!=='string'||!/^#[0-9a-f]{6}$/i.test(input.color))throw Error('请使用六位颜色值');
        t.color=input.color;
    }
    if(new TextEncoder().encode(JSON.stringify(t)).length>262144)throw Error('模板超过 256 KB');
    return t;
}
const cards=new WeakMap();
export function embeddedTemplate(ctx){
    if(ctx?.groupId!=null)return;
    const raw=ctx?.characters?.[ctx.characterId]?.data?.extensions?.story_template;
    if(!raw)return;
    if(typeof raw!=='object')return null;
    if(cards.has(raw))return cards.get(raw);
    try{
        const data=parseTemplate(raw);
        cards.set(raw,data);
        return data;
    }catch{return null;}
}
// Only current input can trigger supplemental local lookups. Never rewrite
// the user's query, and never promote a suggestion to a fact.
export function linkTerms(spec,query){
    const links=spec?.links?.filter(r=>r.terms.some(t=>query.includes(t)))||[];
    return [...new Set(links.flatMap(r=>r.terms.filter(t=>t.length>1&&!query.includes(t))))].slice(0,6);
}
export function linkedSearch(spec,query){
    return (spec?.links||[]).filter(r=>r.terms.some(t=>query.includes(t))).map(r=>r.seek);
}
export function guidance(t,role){
    if(t?.version!==2||!templateRoles.includes(role))return [];
    const notes=[];
    if(t.worldview)notes.push('本卡世界设定。仅作背景，实际经历以本局证据为准。\n'+t.worldview);
    if(t.relations&&['world','delta'].includes(role))notes.push(t.relations);
    if(role==='delta'){
        if(t.inventory)notes.push(t.inventory);
        if(t.items?.currency?.length)notes.push('以下币种在持有人的资金栏结算，不能当作背包物品。'+t.items.currency.join('、'));
        if(t.items?.keep?.length)notes.push('已确实持有的以下物件持续追踪，转交、使用和丢失按正文处理。'+t.items.keep.join('、'));
    }
    if(role==='memory'&&t.links.length)notes.push('遇到有关经历时保留能查回细节的词和原句。其他事件照常记录。\n'+t.links.map(r=>r.terms.join('/')+' → '+r.seek).join('\n'));
    if(role==='delta'||role==='world'){
        const guide=t.layout.filter(f=>f.description&&((role==='world')===(f.target==='world')));
        if(guide.length)notes.push('已有栏目沿用原字段名，按以下规则填写。\n'+guide.map(f=>f.target+' '+f.name+' '+f.description).join('\n'));
    }
    return notes;
}
