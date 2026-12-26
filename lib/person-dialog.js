import {sheetSections} from './template-view.js';
import {opinions,witnesses} from './continuity.js';
import {escapeHtml as h,groupLabel} from './layout.js';
import {profileGroups,roster,presenceLabel} from './people.js';
import {loadProfiles} from './portraits.js';
import {bagList} from './bag.js';

import {spiritGroups,spiritPanel} from './spirit-panel.js';

function knowledgeSheet(events,name){
    const own=events.filter(e=>witnesses(e).includes(name)&&!e.inactive).slice(-8).reverse();
    if(!own.length)return '';
    return '<details class="source-details" data-fold="perspective"><summary>经历与认知</summary>'+
        own.map(e=>{
            const belief=opinions(e).find(v=>v.name===name)?.belief;
            return '<article class="world-note"><small>'+h(e.kind)+'　'+h(e.recordedAt||'')+'</small><p>'+
                h(e.kind==='听闻'?e.quote:e.summary||e.title)+'</p>'+(belief?'<small>当时的看法 · '+h(belief)+'</small>':'')+'</article>';
        }).join('')+'</details>';
}
function profileSections(items,legacy,profile,base,active){
    if(base?.version===2){
        const fallback=profileGroups(items.filter(r=>!r.cardGroup),legacy,profile);
        const rows=fallback.flatMap(([,pairs])=>pairs.map(([key,value])=>{
            const source=items.find(r=>!r.cardGroup&&(key===r.field||'上次'+r.field===key));
            return {...source,name:items[0]?.name,type:'人物',field:source?.field||key,value};
        }));
        rows.push(...items.filter(r=>r.cardGroup));
        const groups=fallback.map(([title,pairs])=>[groupLabel(title,base.base),pairs.map(p=>p[0])]);
        return [sheetSections(base,'people',rows,active,groups,base.status?.section?.(items,legacy,profile,base,active))];
    }
    const spirits=spiritGroups(items,legacy,profile);
    const facts=profileGroups(items,legacy,profile).map(([title,fields])=>[title,fields.filter(([key])=>
        !(key==='武魂'&&spirits.length||key==='武魂说明'&&spirits.some(g=>g.note||g.sharedNote)))])
        .filter(([,fields])=>fields.length);
    const sections=facts.map(([title,fields])=>'<section><h3>'+h(groupLabel(title,base))+'</h3><dl>'+
        fields.map(([key,value])=>'<div><dt>'+h(key)+'</dt><dd class="wrap">'+h(value)+'</dd></div>').join('')+'</dl></section>');
    const index=facts.findIndex(([title])=>title==='修炼'||title==='外貌与衣着');
    if(spirits.length)sections.splice(index<0?sections.length:index,0,spiritPanel(spirits));
    return sections;
}
export function personSheet(person,legacy,profile,events=[],base,active=[]){
    const {name,items,presence}=person;
    const sections=profileSections(items,legacy,profile,base,active);
    sections.push(knowledgeSheet(events,name));
    const bag=items.find(r=>r.field==='物品'&&r.value&&r.value!=='无');
    const place=presenceLabel(presence);
    return `<div class="profile-heading" data-profile="${h(name)}">
        <button type="button" data-picture="avatar" title="点击查看或更换头像">${h(Array.from(name)[0])}</button>
        <h3 class="wrap">${h(name)}</h3>${place?'<span class="presence-badge" data-tone="'+(presence==='是'?'here':'away')+'">'+h(place)+'</span>':''}
        <button type="button" class="corner-remove sheet-remove" data-remove-person="${h(name)}" title="删除此人物" aria-label="删除 ${h(name)}">删</button>
        <button type="button" class="sheet-close" aria-label="关闭档案">×</button></div>
        <div class="sheet-body">${sections.join('')}
        ${bag?'<section class="bag own-bag"><h3>随身物品</h3>'+bagList(bag,base)+'</section>':''}</div>`;
}

export function mountPersonDialog(root){
    const box=document.createElement('dialog');
    box.className='person-sheet profile';
    let current='',last='',lastFloor,lastPortrait;
    box.addEventListener('click',e=>{
        if(e.target.closest('.sheet-close'))box.close();
        if(e.target===box){
            const r=box.getBoundingClientRect();
            if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)box.close();
        }
    });
    box.addEventListener('close',()=>{if(box.open)return;current='';last='';box.replaceChildren();box.remove();});
    function update(data,params){
        if(!current)return;
        const person=roster(data.state).find(p=>p.name===current);
        if(!person){box.close();return;}
        let legacy=params.spec?.status?.relationship?.(current);
        if(params.base==='douluo'||(!params.base&&/四时长卷|斗罗纪元/.test(params.card))){
            try{legacy=globalThis.DouluoRuntime?.getState?.()?.relationships?.find(p=>p.name===current);}catch{}
        }
        const html=personSheet(person,legacy,data.powers?.get(current),data.events,params.spec?.version===2?params.spec:params.base,data.active);
        const portrait=[params.era,params.revision].join('/');
        if(box.open&&html===last&&params.floor===lastFloor&&lastPortrait===portrait)return;
        lastPortrait=portrait;
        const pos=box.querySelector('.sheet-body')?.scrollTop||0;
        const opened=new Set([...box.querySelectorAll('[data-fold][open]')].map(d=>d.dataset.fold));
        box.innerHTML=last=html;
        lastFloor=params.floor;
        for(const fold of box.querySelectorAll('details[data-fold]'))fold.open=opened.has(fold.dataset.fold);
        box.setAttribute('aria-label',current);
        if(!box.open){root.append(box);box.showModal();}
        box.querySelector('.sheet-body').scrollTop=pos;
        void loadProfiles(box,params);
    }
    return {
        show(name,data,params){current=name;update(data,params);},
        refresh(data,params){if(box.open)update(data,params);},
        close(){if(box.open)box.close();}
    };
}
