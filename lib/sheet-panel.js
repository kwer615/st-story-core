import {escapeHtml as h} from './layout.js';
import {display,kinds,stages,newId} from './modules.js';
import {template} from './design.js';

const button=(cmd,label,id='',cls='link')=>`<button type="button" class="${cls}" data-sheet="${cmd}" data-id="${h(id)}">${label}</button>`;
const options=(items,v)=>items.map(x=>`<option${x===v?' selected':''}>${h(x)}</option>`).join('');
const check=v=>v?' checked':'';
function fieldValue(f){
    if(f.kind==='进度')return `<progress max="${f.max}" value="${Math.max(0,f.value)}"></progress> ${h(display(f))}`;
    if(f.kind==='列表')return f.value.map(x=>h(typeof x==='string'?x:JSON.stringify(x))).join(' · ');
    if(f.kind==='对象')return Object.entries(f.value).map(([k,v])=>h(k)+'　'+h(typeof v==='string'?v:JSON.stringify(v))).join('<br>');
    if(f.kind==='表格'){
        const names=[...new Set(f.value.flatMap(x=>Object.keys(x)))];
        return '<div class="sheet-table"><table><thead><tr>'+names.map(x=>'<th>'+h(x)+'</th>').join('')+'</tr></thead><tbody>'+
            f.value.map(row=>'<tr>'+names.map(k=>'<td>'+h(typeof row[k]==='string'?row[k]:JSON.stringify(row[k])??'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    }
    return h(display(f));
}
function card(m){
    const fields=m.cells.map(f=>`<div class="sheet-field"><dt>${h([f.group,f.name].filter(Boolean).join(' / '))}</dt><dd>${fieldValue(f)}</dd></div>`).join('');
    return `<details class="custom-sheet" data-fold="module-${m.id}"><summary><span>${m.group?'<small>'+h(m.group)+'</small>':''}${h(m.name)}</span>
        <b>${m.stage!=='活跃'?m.stage:m.simple?fieldValue(m.cells[0]):m.cells.length+' 项'}</b></summary>
        ${m.rule?'<p>'+h(m.rule)+'</p>':''}${m.simple?'':'<dl>'+fields+'</dl>'}
        <div class="actions">${button('edit','编辑',m.id)}${button('pin',m.pinned?'取消快捷':'放入快捷',m.id)}
        ${m.simple?'':button('save','存为样板',m.id)+button('export','导出',m.id)}
        ${m.stage==='活跃'?button('archive','归档',m.id):button('restore','恢复',m.id)}${button('delete','删除',m.id)}</div></details>`;
}
export function sheetPanel(api,data){
    const settings=api.settings(),advanced=settings.mode==='complex',list=data.modules||[];
    const section=(title,items,fold)=>items.length?`<details class="sheet-group" data-fold="${fold}" ${fold==='history'?'':'open'}><summary>${title} <small>${items.length}</small></summary>${items.map(card).join('')}</details>`:'';
    const live=list.filter(x=>x.stage==='活跃');
    const tab=(id,name,active)=>`<button data-sheet="${id}" type="button" aria-pressed="${active}">${name}</button>`;
    return `<section class="custom-status">
        <div class="toolbar"><div class="sheet-modes" role="group" aria-label="更新模式">${tab('normal','普通模式',!advanced)}${tab('complex','复杂模式',advanced)}</div>
        <div class="actions"><button class="link" type="button" data-edit-card>卡片模板</button>${button('simple','＋ 属性')}${button('new','＋ 模块')}</div></div>
        ${advanced?`<label class="sheet-check"><input type="checkbox" data-automatic${check(settings.auto!==false)}>需要增改模块时，保存状态后再调用设计模型</label>`:''}
        ${!list.length?'<p class="empty-inline">还没有自定义记录</p>':''}
        ${section('属性',live.filter(m=>m.simple),'simple')}${section('模块',live.filter(m=>!m.simple),'active')}${section('已暂停与历史',list.filter(m=>m.stage!=='活跃'),'history')}
        <details class="sheet-group" data-fold="templates"><summary>样板 <small>${api.templates().length}</small></summary>
        ${api.templates().map(t=>`<div class="toolbar"><b>${h(t.data.name)}</b><div class="actions">
        <label class="sheet-check"><input type="checkbox" data-reference="${h(t.key)}"${check(settings.templates?.includes(t.key))}>本局参考</label>
        ${button('apply','使用',t.key)}${button('forget','移除',t.key)}</div></div>`).join('')}
        ${button('import','导入样板')}</details></section>`;
}
function cellRow(f,simple=false){
    const calc=f.kind==='计算';
    return `<fieldset data-cell="${h(f.id)}"><div class="line">
        ${simple?'':`<small>${h(f.id)}</small><input name="field" aria-label="字段名" placeholder="字段名" value="${h(f.name||'')}" required>
        <input name="category" aria-label="字段分组" placeholder="分组" value="${h(f.group||'')}">`}
        <select name="kind" aria-label="类型">${options(simple?kinds.slice(0,-1):kinds,f.kind)}</select>${simple?'':button('drop','移除')}</div>
        <div class="line" data-value${calc?' hidden':''}><textarea name="value" aria-label="内容" rows="1" placeholder="内容">${f.value==null?'':h(typeof f.value==='object'?JSON.stringify(f.value):String(f.value))}</textarea>
        <input name="max" aria-label="进度上限" placeholder="上限" type="number" step="any" value="${h(f.max??'')}"${f.kind==='进度'?'':' hidden'}></div>
        <div class="line" data-calc${calc?'':' hidden'}><input name="left" aria-label="左侧字段编号" placeholder="字段编号" value="${h(f.left||'')}">
        <select name="op" aria-label="运算">${options(['+','-','*','/'],f.op)}</select>
        <input name="right" aria-label="右侧字段编号" placeholder="字段编号" value="${h(f.right||'')}"></div></fieldset>`;
}
function editor(root,api,m){
    const base=api.snapshot(),d=document.createElement('dialog');
    d.className='person-sheet module-editor';
    d.innerHTML=`<div class="profile-heading toolbar"><h3>${m.simple?'属性':'模块'}</h3>${button('close','×','','sheet-close')}</div>
        <form class="sheet-body"><div class="line"><input name="title" aria-label="名称" placeholder="名称" value="${h(m.name||'')}" required>
        <input name="group" aria-label="分类" placeholder="分类" value="${h(m.group||'')}">
        <select name="stage" aria-label="状态">${options(stages,m.stage)}</select></div>
        <input name="aliases" aria-label="别名" placeholder="别名（用顿号分隔）" value="${h(m.aliases?.join('、')||'')}">
        ${m.simple?'':`<textarea name="rule" aria-label="管理规则" placeholder="管理规则" rows="2">${h(m.rule||'')}</textarea>`}
        <div class="sheet-cells">${(m.cells||[{id:'f1'}]).map(c=>cellRow(c,m.simple)).join('')}</div>
        <p role="alert"></p><div class="toolbar">${m.simple?'':button('append','＋ 字段')}<button type="submit" class="action primary">保存</button></div></form>`;
    const form=d.querySelector('form'),cells=form.querySelector('.sheet-cells');
    d.addEventListener('close',()=>d.remove(),{once:true});
    d.addEventListener('click',e=>{
        const cmd=e.target.closest('button')?.dataset.sheet;
        if(cmd==='close')d.close();
        if(cmd==='drop')e.target.closest('fieldset').remove();
        if(cmd==='append'){
            let i=1;
            while(cells.querySelector('[data-cell="f'+i+'"]'))i++;
            cells.insertAdjacentHTML('beforeend',cellRow({id:'f'+i}));
            cells.lastElementChild.querySelector('input').focus();
        }
        e.stopPropagation();
    });
    d.addEventListener('change',e=>{
        if(e.target.name!=='kind')return;
        const row=e.target.closest('fieldset'),v=e.target.value;
        row.querySelector('[data-calc]').hidden=v!=='计算';
        row.querySelector('[data-value]').hidden=v==='计算';
        row.querySelector('[name="max"]').hidden=v!=='进度';
    });
    form.addEventListener('submit',async e=>{
        e.preventDefault();
        const data=new FormData(form),name=data.get('title'),button=form.querySelector('[type="submit"]');
        const fields=[...cells.children].map(el=>{
            const val=k=>el.querySelector('[name="'+k+'"]')?.value;
            return {id:el.dataset.cell,name:m.simple?name:val('field'),group:val('category'),kind:val('kind'),
                value:val('value'),max:val('max'),left:val('left'),right:val('right'),op:val('op')};
        });
        button.disabled=true;
        try{await api.change({...m,name,group:data.get('group'),rule:data.get('rule'),stage:data.get('stage'),
            aliases:data.get('aliases').split(/[、,，]/),cells:fields},base);d.close();}
        catch(err){form.querySelector('[role="alert"]').textContent=err.message;}
        finally{button.disabled=false;}
    });
    root.append(d);d.showModal();
}
export function bindSheets(root,engine,signal){
    const api=engine.workshop;
    root.addEventListener('change',e=>{
        const el=e.target;
        if(el.hasAttribute('data-automatic'))api.configure({auto:el.checked});
        if(el.dataset.reference){
            const keys=new Set(api.settings().templates||[]);
            if(el.checked)keys.add(el.dataset.reference);else keys.delete(el.dataset.reference);
            api.configure({templates:[...keys]});
        }
    },{signal});
    root.addEventListener('click',async e=>{
        const b=e.target.closest?.('button[data-sheet]');
        if(!b)return;
        const {sheet:cmd,id}=b.dataset,items=api.templates(),m=engine.data.modules.find(m=>m.id===id);
        try{
            if(cmd==='normal'||cmd==='complex')api.configure({mode:cmd});
            if(cmd==='new'||cmd==='simple')editor(root,api,{simple:cmd==='simple'});
            if(cmd==='edit'&&m)editor(root,api,m);
            if(cmd==='pin')await api.change({...m,pinned:!m.pinned});
            if(cmd==='archive'||cmd==='restore')await api.change({...m,stage:cmd==='archive'?'归档':'活跃'});
            if(cmd==='delete'&&confirm('删除本分支中的「'+m.name+'」？此前楼层和独立记录会保留。'))await api.change({id,deleted:true});
            if(cmd==='forget')api.saveTemplates(items.filter(x=>x.key!==id));
            if(cmd==='apply')editor(root,api,items.find(t=>t.key===id).data);
            if(cmd==='export'||cmd==='save'){
                const data=template(m,confirm('一并保留当前数值？取消则只保留结构。'));
                if(cmd==='save')api.saveTemplates([...items,{key:newId(),data}]);
                else {
                    const a=document.createElement('a');
                    a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
                    a.download=m.name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
                }
            }
            if(cmd==='import'){
                const file=document.createElement('input');file.type='file';file.accept='.json';
                file.onchange=async()=>{
                    try{
                        if(!file.files.length)return;
                        if(file.files[0].size>100000)throw Error('文件过大');
                        const raw=JSON.parse(await file.files[0].text());
                        if(!Array.isArray(raw?.cells)||raw.cells.length>48)throw Error('无效样板');
                        editor(root,api,{...template(raw,true),simple:false});
                    }catch{engine.fail(Error('无法读取样板'));}
                };
                file.click();
            }
        }catch(err){engine.fail(err);}
    },{signal});
}

