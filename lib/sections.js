import {problemText} from './channel-issues.js';
import {branchTree} from './branch-tree.js';
import {detailList} from './card-facets.js';
import {tracks,worldRecords,developmentsByThread} from './continuity.js';
import {escapeHtml as h} from './layout.js';

const menus=[
    [],
    ['全部','重新总结','亲历','计划与约定','听闻与回忆','其他'],
    ['场景','主角','人物','物品','世界动态','自定义'],
    ['当前路径','分支树','其他分支','待补齐'],
    ['本轮注入','组装检查'],
    ['全部','运行中','异常'],
    ['模型分配','模型方案','资料来源','外观与快捷','卡片模板','备份与恢复'],
    [],
    ['全部','召回','重试','异常']
];

export function sectionFor(page,current){
    return menus[page]?.includes(current)?current:menus[page]?.[0]||'';
}
// Persist only validated navigation labels. Cards, search text, forms and
// open records belong to the current session, never to this preference.
export function pageMemory(pages,config,save){
    const labels=pages.map(([label])=>label);
    const last=config.navigation;
    let tab=Math.max(0,labels.indexOf(last?.page));
    const sections=labels.map((label,i)=>sectionFor(i,last?.sections?.[label]));
    function select(i,name=sections[i]){
        if(!Number.isInteger(i)||i<0||i>=labels.length)return;
        const section=sectionFor(i,name);
        if(tab===i&&sections[i]===section)return;
        tab=i;
        sections[i]=section;
        config.navigation={page:labels[i],sections:Object.fromEntries(
            labels.flatMap((label,j)=>sections[j]?[[label,sections[j]]]:[]))};
        save();
    }
    return {get tab(){return tab;},section:(i=tab)=>sections[i],select};
}

export function sectionNav(page,current){
    const list=menus[page];
    if(!list?.includes(current))current=list?.[0];
    if(!list?.length)return '';
    const short={'计划与约定':'计划约定','听闻与回忆':'听闻回忆','外观与快捷':'外观','模型分配':'分配','模型方案':'方案','资料来源':'资料','卡片模板':'模板','备份与恢复':'备份'};
    const item=name=>{
        const tool=name==='重新总结'?'class="section-tool" ':'';
        const label=short[name]?'<span class="long-label">'+h(name)+'</span><span class="short-label" aria-hidden="true">'+short[name]+'</span>':h(name);
        return '<button type="button" '+tool+'data-sub="'+h(name)+'" aria-pressed="'+(name===current)+'" aria-label="'+h(name)+'">'+label+'</button>';
    };
    const main=list.filter(s=>s!=='重新总结').map(item).join('');
    const tools=list.includes('重新总结')?item('重新总结'):'';
    return '<div class="subpages" role="group" aria-label="分栏">'+main+tools+'</div>';
}
function worldNote(item,title,stage,body,identity){
    const time=item.time||'第 '+item.floor+' 楼';
    const button=Number.isInteger(item.floor)?'<button type="button" class="corner-remove" data-remove-world="'+item.floor+
        '" '+identity+' title="删除这条动向" aria-label="删除 '+h(title)+' 的动向">×</button>':'';
    return '<article class="world-note world-box"><h4>'+h(title)+(stage?'　<small>'+h(stage)+'</small>':'')+
        '</h4>'+body+'<small>'+h(time)+'</small>'+button+'</article>';
}
export function worldPage(active,era,events,state,spec){
    const records=worldRecords(active,era);
    const goals=[...tracks(records,events,state).values()].filter(x=>x.plan.activity||x.plan.goal)
        .sort((a,b)=>b.floor-a.floor);
    const places=developmentsByThread(records).reverse();
    const group=(key,title,items)=>items.length?'<details class="world-entry" data-fold="'+key+'" open><summary>'+
        title+'<small>'+items.length+'</small></summary>'+items.join('')+'</details>':'';
    const people=goals.map(item=>{
        const p=item.plan;
        const body=[p.goal,p.activity,p.resultQuote||p.condition].filter(Boolean);
        return worldNote(item,p.name,item.reviewed?'上次离场 · 未证实':p.stage,
            [...new Set(body)].map(text=>'<p>'+h(text)+'</p>').join(''),'data-world-person="'+h(p.name)+'"');
    });
    const developments=places.map(item=>{
        const d=item.entry;
        return worldNote(item,d.subject,d.step?d.stage:'',
            '<p>'+h(d.progress)+'</p>'+detailList(d.details,spec,'world')+(d.condition?'<p>'+h(d.condition)+'</p>':''),
            'data-world-thread="'+h(item.key)+'"');
    });
    return group('goals','人物目标与动向',people)+group('developments','局势与进展',developments)||
        '<p class="empty-inline">暂无世界动态</p>';
}
export function memoryGroup(kind){
    if(kind==='亲历')return '亲历';
    if(['计划','约定','离场安排'].includes(kind))return '计划与约定';
    if(['听闻','回忆'].includes(kind))return '听闻与回忆';
    return '其他';
}
export function branchPage(rows,active,section,enabled,limit){
    if(section==='分支树')return branchTree(rows,active);
    const list=rows.filter(r=>section==='当前路径'?active.has(r.id):section==='其他分支'?!active.has(r.id):active.has(r.id)&&(!r.memory||!r.delta)).reverse();
    const empty=section==='当前路径'?'暂无记录':section==='待补齐'?'已补齐':'暂无其他分支';
    return list.slice(0,limit).map(r=>{
            const first=r.memory?.events?.[0]?.title;
            const fix=active.has(r.id)&&enabled;
            return `<article class="row branch-row"><div class="line"><span class="tag">#${h(r.floor)}</span>
                <b class="wrap">${h(first||'楼层记录')}</b></div>
                <p>记忆 ${r.memory?r.memory.events.length+' 条':'待补齐'}　状态 ${r.delta?r.delta.changes.length+' 项':'待补齐'}</p>
                <details class="source-details" data-fold="${h(r.id)}"><summary>详情</summary>
                <small class="wrap">上一条 ${h(r.parent?.slice(0,6)||'起点')}　当前 ${h(r.id?.slice(0,6))}</small>
                ${fix&&r.memory?'<button class="link" data-act="fix'+h(r.floor)+'">重新核对本楼记忆</button>':''}</details>
                ${fix&&(!r.memory||!r.delta)?'<button class="link" data-act="fill'+h(r.floor)+'">补齐本楼'+(!r.memory?'记忆':'状态')+'</button>':''}</article>`;
        }).join('')+(!list.length?'<p class="empty-inline">'+empty+'</p>':'')+
        (list.length>limit?'<button class="action" data-act="more">查看更多</button>':'');
}
function attemptText(t){
    const v=[t.time,t.detail];
    if(t.retries){
        const active=t.status==='运行中';
        v.push(active?'重试 '+t.retries+' / '+t.limit:'曾重试 '+t.retries+' 次');
        if(!t.failure&&t.retryCause)v.push('上次失败 '+problemText(t.retryCause));
    }
    if(t.failure)v.push(problemText(t.failure));
    if(t.channel)v.push(t.channel);
    if(Number.isSafeInteger(t.reasoning))v.push('原生推理 '+t.reasoning+' tokens');
    return v.filter(Boolean).map(h).join(' · ');
}
export function taskPage(tasks,labels,section){
    const list=tasks.filter(t=>section==='全部'||(section==='运行中'?t.status==='运行中':['失败','已停止'].includes(t.status)));
    return '<div class="actions">'+(tasks.some(t=>t.status==='运行中')?'<button class="action" data-act="stop">停止后台任务</button>':'')+
        '<button class="action" data-act="retry">补齐最近一楼</button></div>'+
        (list.map(t=>`<div class="row toolbar task-row"><b class="wrap">${h(t.followup?'召回 · 二次核对':labels[t.role])}</b><small class="wrap">${attemptText(t)}</small><span class="tag">${h(t.status)}</span></div>`).join('')||
        '<p class="empty-inline">'+(section==='异常'?'暂无异常':section==='运行中'?'暂无运行中的任务':'暂无任务')+'</p>');
}
