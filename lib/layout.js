import {sheetSections} from './template-view.js';
import {roster,presenceLabel} from './people.js';
import {playerGroups,playerFields,playerName} from './player.js';
import {escapeHtml} from './html.js';
import {genderOf,femaleField} from './appearance.js';
import {spiritGroups,spiritPanel} from './spirit-panel.js';
export {escapeHtml};

const text = value => {
    if(typeof value==='string'||typeof value==='number')return String(value).trim();
    return '';
};
const list = value => Array.isArray(value)?value:[];
const tag = value => '<span class="tag">'+escapeHtml(value)+'</span>';

function navButton(index,label,path,current=false){
    return '<button class="nav-item" type="button" data-page="'+index+'" aria-current="'+(current?'true':'false')+'">'+
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+escapeHtml(path)+'"/></svg>'+
        '<span class="nav-label">'+escapeHtml(label)+'</span></button>';
}

export function navHtml(pages,order){
    const rows=list(pages);
    const groups=[[],[],[]];
    for(const index of order??rows.keys()){
        const group=index<=2?0:index===3||index===7?1:2;
        groups[group].push(navButton(index,...rows[index],index===0));
    }
    const links=groups.filter(items=>items.length).map(items=>'<div class="nav-group">'+items.join('')+'</div>').join('');
    return '<button class="nav-scrim" type="button" data-nav-scrim tabindex="-1" aria-label="关闭书页目录"></button>'+
        '<span class="nav-caption" aria-hidden="true">书页目录</span>'+
        '<div class="nav-drawer" id="nav-drawer" data-nav-drawer>'+
            '<div class="drawer-head">'+
                '<span class="sprite drawer-sprite" aria-hidden="true"></span>'+
                '<strong>k喵 · 书页之间</strong>'+
                '<button class="nav-drawer-close" type="button" data-nav-close aria-label="关闭书页目录">×</button>'+
            '</div>'+
            '<div id="drawer-card" class="drawer-card card-identity" data-kind="none"></div>'+
            '<p id="drawer-connection" class="drawer-connection"></p>'+
            '<div class="drawer-section-label">书页目录</div>'+
            '<div class="directory-links">'+links+'</div>'+
        '</div>';
}

function stateRows(state){
    return list(state).filter(row=>row&&typeof row==='object');
}

function latestValue(rows,type,field,name){
    let value='';
    for(const row of rows){
        if(row.type!==type||row.field!==field)continue;
        if(name!==undefined&&row.name!==name)continue;
        const next=text(row.value);
        if(next)value=next;
    }
    return value;
}

export function sceneSnapshot(state){
    const rows=stateRows(state),present=[],nearby=[];
    for(const row of rows){
        if(row.type!=='人物'||row.field!=='在场')continue;
        const name=text(row.name),presence=text(row.value);
        if(!name)continue;
        if(presence==='是'&&!present.includes(name))present.push(name);
        if(presence==='附近'&&!nearby.includes(name))nearby.push(name);
    }
    const location=latestValue(rows,'场景','地点')||latestValue(rows,'主角','位置')||'地点待确认';
    const playerLocation=latestValue(rows,'主角','位置');
    return {
        location,
        playerLocation:playerLocation&&playerLocation!==location?playerLocation:'',
        time:latestValue(rows,'场景','时间')||'时间待确认',
        stage:latestValue(rows,'场景','阶段'),
        weather:latestValue(rows,'场景','天气'),
        next:latestValue(rows,'场景','下一步'),
        present,
        nearby
    };
}

function timelineHtml(events){
    const recent=list(events).slice(-7).reverse();
    if(!recent.length)return '<div class="info">暂无事件</div>';
    return '<ol class="timeline">'+recent.map(event=>{
        const people=list(event?.people).map(text).filter(Boolean);
        const floor=text(event?.floor);
        const kind=text(event?.kind)||'事件';
        const place=text(event?.place);
        const recorded=text(event?.recordedAt);
        return '<li class="timeline-item">'+
            '<span class="floor-mark" aria-label="第 '+escapeHtml(floor)+' 楼">#'+escapeHtml(floor||'?')+'</span>'+
            '<div class="timeline-rail" aria-hidden="true"><span></span></div>'+
            '<div class="timeline-body">'+
                '<div class="timeline-meta">'+tag(kind)+(place?'<span class="timeline-place">'+escapeHtml(place)+'</span>':'')+
                (recorded?'<small>'+escapeHtml(recorded)+'</small>':'')+'</div>'+
                '<b class="wrap">'+escapeHtml(text(event?.title)||'未命名事件')+'</b>'+
                (text(event?.summary)&&text(event?.summary)!==text(event?.title)?'<p class="wrap">'+escapeHtml(text(event?.summary))+'</p>':'')+
                (people.length?'<small class="wrap">参与 '+escapeHtml(people.join('、'))+'</small>':'')+
            '</div></li>';
    }).join('')+'</ol>';
}

export function overviewHtml({data={},enabled=false,master=true}={}){
    const state=stateRows(data.state),events=list(data.events),active=list(data.active);
    const scene=sceneSnapshot(state);
    const people=new Set(state.filter(row=>row.type==='人物').map(row=>text(row.name)).filter(Boolean));
    const facts=[
        ['时间',scene.time],
        scene.stage?['阶段',scene.stage]:null,
        scene.weather?['天气',scene.weather]:null,
        scene.playerLocation?['主角位置',scene.playerLocation]:null,
        scene.next?['下一步',scene.next]:null
    ].filter(Boolean);
    const present=scene.present.length
        ?scene.present.map(name=>'<button class="presence-chip" data-person="'+escapeHtml(name)+'">'+escapeHtml(name)+'</button>').join('')
        :'<span class="empty-inline">暂无</span>';
    const nearby=scene.nearby.length
        ?'<small class="nearby-line wrap">附近 '+escapeHtml(scene.nearby.join('、'))+'</small>'
        :'';
    return '<div class="overview-topline"><h2>概览</h2>'+
        (master?'<div class="toolbar"><button class="action '+(enabled?'':'primary')+'" data-act="toggle">'+(enabled?'暂停本聊天':'启用本聊天')+'</button></div>':'')+'</div>'+
        '<section class="scene-board" aria-label="当前场景">'+
            '<div class="scene-main"><span class="section-label">当前场景</span><h3 class="scene-location wrap">'+escapeHtml(scene.location)+'</h3>'+
                '<dl class="scene-facts">'+facts.map(([label,value])=>
                    '<div><dt>'+escapeHtml(label)+'</dt><dd class="wrap">'+escapeHtml(value)+'</dd></div>'
                ).join('')+'</dl></div>'+
            '<div class="present-block"><div class="present-head"><span class="section-label">在场</span><span class="scene-cat sprite" aria-hidden="true"></span></div>'+
                '<div class="presence-list">'+present+'</div>'+nearby+'</div>'+
        '</section>'+
        '<div class="section-head recent-head"><h3>最近事件</h3>'+
        '<div class="stats-line" aria-label="当前分支统计"><span><b>'+active.length+'</b> 楼</span><span><b>'+events.length+'</b> 件事</span>'+
        '<span><b>'+people.size+'</b> 人</span></div></div>'+timelineHtml(events);
}

const fieldOrder={
    场景:['地点','时间','阶段','天气','下一步','剧情编号'],
    主角:playerFields
};

function sortRows(rows,type){
    const order=fieldOrder[type]||[];
    return rows.map((row,index)=>({row,index})).sort((a,b)=>{
        const ai=order.indexOf(a.row.field),bi=order.indexOf(b.row.field);
        return (ai<0?999:ai)-(bi<0?999:bi)||a.index-b.index;
    }).map(item=>item.row);
}

function stateFieldHtml(row){
    const floor=text(row.floor);
    if(row.type==='主角')return '<div class="state-field player-fact"><span class="field-key">'+escapeHtml(row.field)+'</span><span class="field-val wrap">'+escapeHtml(row.value)+'</span></div>';
    return '<details class="state-field" data-fold="'+escapeHtml(JSON.stringify([row.type,row.name,row.field]))+'"><summary><span class="field-key">'+escapeHtml(text(row.field)||'字段')+'</span>'+
        '<span class="field-val wrap">'+escapeHtml(text(row.value)||'未注明')+'</span></summary>'+
        '<p class="quote wrap">'+(floor?'<b>#'+escapeHtml(floor)+'</b> ':'')+escapeHtml(text(row.quote)||'没有原文摘录')+'</p></details>';
}

function stateSection(title,rows,type){
    const ordered=sortRows(rows,type);
    return '<section class="state-section"><div class="section-head"><h3>'+escapeHtml(title)+'</h3></div>'+
        (ordered.length?ordered.map(stateFieldHtml).join(''):'<p class="empty-inline">暂无记录</p>')+'</section>';
}

function avatar(name){
    return '<button type="button" data-picture="avatar" title="点击查看或更换头像" aria-label="'+escapeHtml(name)+'">'+escapeHtml(Array.from(name)[0])+'</button>';
}

export const groupLabel=(title,base)=>base==='generic'&&title==='修炼'?'能力与装备':title;
function playerHtml(name,rows,base,active){
    name=playerName(rows)||name;
    if(base?.version===2){
        const male=genderOf(rows.find(r=>r.field==='性别')?.value)==='男';
        const visible=rows.filter(r=>!(male&&femaleField(r.field)));
        const groups=playerGroups.map(([title,items])=>[groupLabel(title,base.base),items]);
        const body=sheetSections(base,'player',visible,active,groups,base.status?.section?.(rows,null,null,base,active));
        return '<div class="profile" data-profile="'+escapeHtml(name)+'" data-player><div class="profile-heading">'+avatar(name)+'<h3 class="wrap">'+escapeHtml(name)+'</h3></div>'+(body||stateSection('近况',[],'主角'))+'</div>';
    }
    const spirits=rows.some(r=>r.rings?.length||r.skills?.length)?spiritGroups(rows):[];
    const male=genderOf(rows.find(r=>r.field==='性别')?.value)==='男';
    const sections=playerGroups.flatMap(([title,keys])=>{
        const showPanel=keys.includes('武魂')&&spirits.length;
        const facts=rows.filter(r=>keys.includes(r.field)&&r.value&&!(showPanel&&(r.field==='武魂'||r.field==='武魂说明'&&spirits.some(g=>g.note||g.sharedNote)))&&!(male&&femaleField(r.field)));
        const sections=facts.length?[stateSection(groupLabel(title,base),facts,'主角')]:[];
        if(showPanel)sections.push(spiritPanel(spirits));
        return sections;
    });
    const custom=rows.filter(r=>r.cardGroup);
    for(const group of new Set(custom.map(r=>r.cardGroup)))sections.push(stateSection(group,custom.filter(r=>r.cardGroup===group).map(r=>({...r,field:r.cardLabel})),'主角'));
    return '<div class="profile" data-profile="'+escapeHtml(name)+'" data-player>'+
        '<div class="profile-heading">'+avatar(name)+'<h3 class="wrap">'+escapeHtml(name)+'</h3></div>'+
        (sections.join('')||stateSection('近况',[],'主角'))+'</div>';
}

function peopleHtml(rows){
    const people=roster(rows);
    if(!people.length)return '<p class="empty-inline">暂无人物</p>';
    return '<div class="profiles">'+people.map(({name,presence})=>{
        const label=escapeHtml(name),status=escapeHtml(presenceLabel(presence));
        const tone=presence==='是'?'here':presence==='附近'?'near':'away';
        return '<div class="person-row"><button type="button" class="person-tile" data-person="'+label+'" data-profile="'+label+
            '" aria-haspopup="dialog" aria-label="'+label+'，'+status+'">'+
            '<span data-picture="avatar">'+escapeHtml(Array.from(name)[0])+'</span>'+
            '<span class="person-name wrap">'+label+'</span><span class="presence-badge" data-tone="'+tone+'">'+status+'</span></button>'+
            '<button type="button" class="corner-remove" data-remove-person="'+label+'" title="删除人物" aria-label="删除 '+label+'">×</button></div>';
    }).join('')+'</div>';
}

export function stateHtml(state,section='人物',player='主角',base,active=[]){
    const rows=stateRows(state).filter(row=>row.type===section);
    if(section==='场景'&&base?.version===2)return sheetSections(base,'scene',rows,active)||'<p class="empty-inline">暂无记录</p>';
    if(section==='场景')return sortRows(rows,'场景').map(stateFieldHtml).join('')||'<p class="empty-inline">暂无记录</p>';
    if(section==='主角')return playerHtml(player||'主角',rows,base,active);
    return peopleHtml(rows);
}
