import {escapeHtml as h} from './html.js';

const typeName={scene:'场景',player:'主角',people:'人物',items:'物品',world:'世界演化'};
const address=(r)=>JSON.stringify([r.type,r.name,r.cardId||r.cardGroup||'',r.cardId?'':r.cardLabel||r.field,r.cardPath||'']);

// Read only the active branch. Never copy the ledger or chat into settings.
function changesFor(active,type,name) {
    const byField=new Map();
    function save(key,value,floor,quote){
        if(!value)return;
        if(!byField.has(key))byField.set(key,[]);
        const rows=byField.get(key);
        if(rows.at(-1)?.value!==value)rows.push({floor,value,quote});
    }
    for(const r of active){
        if(type==='人物'&&r.memory?.stateEdits?.some(e=>e.kind==='removePerson'&&e.name===name)){byField.clear();continue;}
        const delta=r.delta;
        if(!delta)continue;
        for(const item of delta.changes||[]){
            if(item.type===type&&item.name===name)save(address(item),item.remove?'已移除':item.value,r.floor,item.quote);
        }
        const tag=type==='主角'?'player':type==='场景'?'scene':'people';
        for(const item of delta[tag+'Details']||[]){
            if(item.owner!==name)continue;
            save(address({type,name,cardId:item.id,cardGroup:item.group,cardLabel:item.name,cardPath:item.path}),
                item.remove?'已移除':item.value,r.floor,item.quote);
        }
    }
    return byField;
}
export function showValue(f,value) {
    const text=String(value??'').trim();
    const n=text.match(/^[+\-]?\d+(?:\.\d+)?/u)?.[0];
    const unit=n&&text===n&&f.unit?' '+h(f.unit):'';
    const body=h(text)+unit;
    if(f.display==='meter'&&n!==undefined){
        const progress=Math.max(f.min,Math.min(f.max,Number(n)));
        return '<span class="tpl-meter">'+body+'<meter aria-label="'+h(f.label||f.name)+'" min="'+f.min+'" max="'+f.max+'" value="'+progress+'"></meter></span>';
    }
    if(f.display==='badge')return '<span class="tag">'+body+'</span>';
    if(f.display==='number')return '<b class="tpl-number">'+body+'</b>';
    return body;
}
function render(f,row,history) {
    const label=(row.lastKnown?'上次':'')+(f.label||f.name);
    const key=address(row);
    const values=f.history?history.get(key):null;
    const detail=values?.length?'<ol class="tpl-log">'+values.slice().reverse().map(e=>
        '<li><small>#'+h(e.floor)+'</small> '+h(e.value)+(e.quote&&e.quote!==e.value?'<q>'+h(e.quote)+'</q>':'')+'</li>').join('')+'</ol>':'';
    const value=showValue(f,row.value);
    const line='<span class="field-key">'+h(label)+'</span><span class="field-val wrap">'+(f.display==='fold'?'展开':value)+'</span>';
    if(f.display==='fold'||detail)return '<details class="state-field tpl-trace" data-fold="'+h(key)+'"><summary>'+line+'</summary>'+
        (f.display==='fold'?'<p class="wrap">'+value+'</p>':'')+detail+'</details>';
    return '<div class="state-field player-fact">'+line+'</div>';
}
function subtree(items,level,history) {
    const groups=new Map();
    const body=[];
    for(const item of items){
        const key=item.path[level];
        if(!key){body.push(render({...item.f,label:item.path.at(-1)||item.f.label},item.row,history));continue;}
        if(level===item.path.length-1){body.push(render({...item.f,label:key},item.row,history));continue;}
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(item);
    }
    for(const [key,children] of groups){
        const {row,path}=children[0];
        const id=[row.type,row.name,row.cardGroup,row.cardLabel,...path.slice(0,level+1)];
        body.push('<details class="tpl-branch" data-fold="'+h(JSON.stringify(id))+'"><summary>'+h(key)+'</summary>'+subtree(children,level+1,history)+'</details>');
    }
    return body.join('');
}
export function sheetSections(t,target,rows,active=[],fallback=[],slot){
    const type=typeName[target];
    const name=rows[0]?.name||type;
    const history=changesFor(active,type,name);
    const custom=t.fields.filter(f=>f.target===target);
    const specs=t.layout.filter(f=>f.target===target);
    const groups=new Map();
    const fallbackNames=new Map(fallback.flatMap(([label,names])=>names.map(n=>[n,label])));
    const taken=new Set();
    for(const f of [...specs,...custom].sort((a,b)=>(a.order??1e5)-(b.order??1e5)))groups.set(f.group,[]);
    const candidates=rows.filter(r=>r.value&&r.value!=='未记录'&&!['姓名','物品','在场','剧情编号'].includes(r.field)&&!slot?.hide?.includes(r.field));
    function add(f,row){
        taken.add(row);
        if(f.hidden)return;
        if(!groups.has(f.group))groups.set(f.group,[]);
        const path=row.cardPath?[f.label||f.name,...row.cardPath.split(' > ')]:[];
        groups.get(f.group).push({row,path,f});
    }
    for(const f of specs)for(const row of candidates)if(!row.cardGroup&&row.field===f.name)add(f,row);
    for(const f of custom)for(const row of candidates){
        if(!row.cardGroup||taken.has(row))continue;
        if(row.cardId&&f.id?row.cardId===f.id:row.cardLabel===f.name&&row.cardGroup===f.group)add(f,row);
    }
    for(const row of candidates)if(!taken.has(row)){
        add({name:row.cardLabel||row.field,group:row.cardGroup||fallbackNames.get(row.field)||'其他'},row);
    }
    const html=[];
    let panel=slot?.html;
    for(const [title,entries] of groups){
        entries.sort((a,b)=>(a.f.order??1e5)-(b.f.order??1e5));
        if(entries.length)html.push('<section class="state-section"><div class="section-head"><h3>'+h(title)+'</h3></div>'+subtree(entries,0,history)+'</section>');
        if(panel&&title===slot.after){html.push(panel);panel='';}
    }
    const content=html.join('')+(panel||'');
    return content&&t.color?'<div class="tpl-sheet" style="--tpl-color:'+h(t.color)+'">'+content+'</div>':content;
}
export function formatDetails(details,t,target){
    if(!details?.length)return '';
    const fields=t?.fields?.filter(f=>f.target===target)||[];
    const view=details.map(d=>({d,f:fields.find(f=>f.id&&d.id?f.id===d.id:f.name===d.name&&f.group===d.group)}))
        .filter(x=>!x.f?.hidden).sort((a,b)=>(a.f?.order??1e5)-(b.f?.order??1e5)||fields.indexOf(a.f)-fields.indexOf(b.f));
    return view.length?'<dl class="card-details">'+view.map(({d,f=d})=>'<div><dt>'+h(f.group)+' · '+h(f.label||f.name)+'</dt><dd>'+showValue(f,d.value)+'</dd></div>').join('')+'</dl>':'';
}
