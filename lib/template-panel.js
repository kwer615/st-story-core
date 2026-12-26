import {escapeHtml as h} from './html.js';
import {cardKey,character} from './card-sync.js';
import {targets} from './card-facets.js';
import {parseTemplate,saveTemplate,templateRoles,templateSource,defaultTemplate,basicLayout} from './card-template.js';
import {views} from './template-definition.js';
import {sheetSections,formatDetails} from './template-view.js';

const channels={recall:'召回',memory:'记忆',delta:'状态更新',world:'世界演化'};
const tabs={rules:'世界观',...targets,'':'其他',links:'记忆联想',prompts:'模型提示词'};
const cmd=(key,text,classes='link')=>'<button type="button" class="'+classes+'" data-tpl-action="'+key+'">'+text+'</button>';
const input=(k,label,v,n=36)=>'<label class="field"><span>'+label+'</span><input data-tpl="'+k+'" maxlength="'+n+'" value="'+h(v)+'"></label>';
const area=(k,label,v,n,rows=4,hint='')=>'<label class="field"><span>'+label+'</span><textarea placeholder="'+h(hint)+'" rows="'+rows+'" data-tpl="'+k+'" maxlength="'+n+'">'+h(v)+'</textarea></label>';
const opt=(id,title,selected)=>'<option value="'+h(id)+'"'+(id===selected?' selected':'')+'>'+h(title)+'</option>';
const choice=(key,text,on)=>'<label class="check"><input data-attr="'+key+'" type="checkbox"'+(on?' checked':'')+'>'+text+'</label>';
const order=(a,b)=>(a.order??1e5)-(b.order??1e5);
function rowsFor(t,key){
    const groups=new Map();
    for(const row of [...t.layout,...t.fields].filter(r=>(r.target||'')===key).sort(order)){
        if(!groups.has(row.group))groups.set(row.group,[]);
        groups.get(row.group).push(row);
    }
    return [...groups.values()].flat();
}
function controls(t,label){
    return '<div class="tpl-top"><b class="tpl-name">'+h(t.name)+'</b><span class="tpl-src">'+h(label)+'</span>'+
        cmd('load','导入')+cmd('download','导出')+'<input hidden type="file" data-tpl-file accept=".json,application/json"></div>'+
        '<div class="tpl-line"><select aria-label="编辑模板分区" data-tpl-filter>'+
        Object.entries(tabs).map(([k,title])=>opt(k,title,'rules')).join('')+'</select>'+
        cmd('new','新建')+cmd('copy','复制')+cmd('suggest','AI 起草')+'</div><div class="tpl-page"></div>'+
        '<div class="actions settings-submit">'+cmd('save','保存到当前卡','action primary')+cmd('reset','恢复默认')+
        '<output aria-live="polite"></output></div>';
}
function toDraft(t){
    return structuredClone({...t,items:t.items||{currency:[],keep:[]},layout:t.layout||basicLayout(),links:t.links||[],worldview:t.worldview||'',relations:t.relations||'',inventory:t.inventory||''});
}
function portable(t){
    return parseTemplate({...t,version:2,base:'generic'});
}
function details(f,native){
    const path=['player','people','scene'].includes(f.target);
    const show=Object.entries(views).filter(([k])=>k!=='tree'||(!native&&path));
    return '<div class="tpl-attrs">'+input('group','分组',f.group)+input(native?'label':'name',native?'显示名称 · '+h(f.name):'栏目名称',native?f.label||f.name:f.name)+
        '<label class="field"><span>显示方式</span><select data-tpl="display">'+show.map(([k,label])=>opt(k,label,f.display||'text')).join('')+'</select></label>'+
        input('unit','单位',f.unit,12)+'<div class="tpl-range"'+(f.display==='meter'?'':' hidden')+'>'+input('min','最小值',f.min??0,12)+input('max','最大值',f.max??100,12)+'</div></div>'+
        area('description','填写与更新',f.description,300,3)+'<div class="tpl-tools">'+choice('hidden','隐藏',f.hidden)+
        (path?choice('history','查看变化',f.history):'')+
        (['player','scene'].includes(f.target)?choice('quick','快捷面板',f.quick):'')+
        (!native&&['player','people'].includes(f.target)?choice('persistent','跨场景保留',f.persistent):'')+
        cmd('up','上移')+cmd('down','下移')+(!native?cmd('remove','删除'):'')+'</div>';
}
function page(t,key){
    switch(key){
        case 'rules':return '<div class="tpl-title">'+input('name','模板名称',t.name,60)+
            '<label class="field"><span>强调色</span><input data-tpl="color" type="color" value="'+h(t.color||'#d45b7c')+'"></label></div>'+
            area('worldview','世界规则与时间体系',t.worldview,2400,6)+area('relations','关系与认知',t.relations,1400)+area('inventory','物品流转与消耗',t.inventory,1600);
        case 'links':return area('associations','联想词与查找方向',t.links.map(r=>r.terms.join('、')+' | '+r.seek).join('\n'),20000,12,'每行一组，例如  归还、借走 | 查找物主、约定和交还记录');
        case 'prompts':return templateRoles.map(role=>'<details class="tpl-role"><summary>'+channels[role]+'<span></span></summary>'+area(role,'',t.prompts[role],4000,10,'留空沿用默认')+'</details>').join('');
    }
    const rows=rowsFor(t,key);
    const groups=new Map();
    rows.forEach((r,i)=>{
        if(!groups.has(r.group))groups.set(r.group,[]);
        groups.get(r.group).push([r,i]);
    });
    const body=[...groups].map(([group,items])=>'<section class="tpl-group"><h3>'+h(group||'新增栏目')+'</h3>'+
        items.map(([item,i])=>'<details class="tpl-entry" data-index="'+i+'"><summary draggable="true"><span class="tpl-grip" aria-hidden="true">⠿</span><b>'+
            h(item.label||item.name||'未命名')+'</b><small>'+h(item.hidden?'隐藏':views[item.display||'text'])+'</small></summary></details>').join('')+'</section>').join('');
    const inventory=key==='items'?'<details class="tpl-role"><summary>分类与存放期限<span></span></summary>'+
        area('currency','货币名称',t.items.currency.join('、'),3200,2,'多个币种用顿号分隔')+
        area('keep','长期保管的物品关键词',t.items.keep.join('、'),3200,2,'例如  印章、信物')+
        '<div class="tpl-attrs">'+input('foodDays','普通鲜食保留天数',t.items.foodDays,5)+input('temporaryDays','临时物品闲置天数',t.items.temporaryDays,5)+'</div></details>':'';
    return inventory+'<div class="tpl-tools">'+cmd('add','＋ 添加栏目')+(key?cmd('preview','预览'):'')+'</div><div class="tpl-sample" hidden></div><div class="tpl-list">'+body+'</div>';
}
export function templatePanel(ctx,engine){
    const id=cardKey(ctx),t=engine.template(),{invalid,source}=templateSource(ctx,engine.config);
    return '<div class="settings-group tpl" data-template-card="'+h(id)+'">'+(id?
        controls(t,invalid?'模板异常 · '+source:source):'<p class="empty-inline">请先打开角色卡</p>')+'</div>';
}
function download(t){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(t,null,2)],{type:'application/json'}));
    a.download=t.name.replace(/[^\p{L}\p{N}._ -]/gu,'_')+'.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),8000);
}
function preview(spec,key){
    const list=rowsFor(spec,key);
    if(!list.length)return '<p class="empty-inline">暂无自定义栏目</p>';
    const sample=list.map(f=>{
        const value=['meter','number'].includes(f.display)?'36':'示例内容';
        if(['world','items'].includes(key))return {...f,value};
        return {type:targets[key],name:targets[key],value,field:f.name,...(spec.fields.includes(f)?
            {cardGroup:f.group,cardLabel:f.name,cardId:f.id,...(f.display==='tree'?{cardPath:'分支 > 项目'}:{})}:{})};
    });
    return ['world','items'].includes(key)?formatDetails(sample,spec,key):sheetSections(spec,key,sample);
}

function editPanel(panel,context,engine,signal,afterSave){
    const id=panel.dataset.templateCard;
    let t=toDraft(engine.template()),revision=0,drag;
    const selector=()=>panel.querySelector('[data-tpl-filter]');
    const key=()=>selector().value;
    const current=()=>!signal.aborted&&panel.isConnected&&cardKey(context())===id;
    const bound=new WeakMap();
    const get=el=>bound.get(el.closest('.tpl-entry'));
    const message=(note,error=false)=>{
        const el=panel.querySelector('output');el.textContent=note;el.toggleAttribute('data-error',error);
    };
    function dirty(note='未保存'){
        revision++;
        panel.dataset.dirty='yes';
        message(note);
    }
    const repaint=(focus)=>{
        const pane=panel.querySelector('.tpl-page');
        pane.innerHTML=page(t,key());
        const list=rowsFor(t,key());
        for(const node of pane.querySelectorAll('.tpl-entry'))bound.set(node,list[Number(node.dataset.index)]);
        panel.style.setProperty('--tpl-color',t.color||'var(--accent)');
        if(!focus)return;
        const i=rowsFor(t,key()).indexOf(focus);
        const row=pane.querySelector('[data-index="'+i+'"]');
        if(row){
            row.open=true;
            row.scrollIntoView({block:'nearest'});
            row.querySelector('summary').focus({preventScroll:true});
        }
    };
    const replace=(next,label='草稿')=>{
        t=toDraft(next);
        panel.innerHTML=controls(t,label);
        repaint();
        revision++;
    };
    const confirmReplace=()=>!panel.dataset.dirty||confirm('替换当前未保存的草稿？');
    const check=()=>{if(!current())throw Error('角色卡已切换，请重新打开模板');};
    function move(from,to){
        const list=rowsFor(t,key());
        if(to<0||to>=list.length||from===to||!list[from])return;
        const row=list[from];
        if(row.group===list[to].group){
            list.splice(from,1);list.splice(to,0,row);
        }else{
            const moving=list.filter(x=>x.group===row.group),rest=list.filter(x=>x.group!==row.group);
            const toGroup=list[to].group;
            const pos=from<to?rest.findLastIndex(x=>x.group===toGroup)+1:rest.findIndex(x=>x.group===toGroup);
            rest.splice(pos,0,...moving);
            list.splice(0,list.length,...rest);
        }
        list.forEach((item,i)=>{item.order=i;});
        dirty();
        repaint(row);
    }
    function change(event){
        const el=event.target,k=el.dataset.tpl||el.dataset.attr;
        if(!k||!current())return;
        const row=get(el);
        if(row){
            row[k]=el.dataset.attr?el.checked:['min','max'].includes(k)?Number(el.value):el.value;
            const parent=el.closest('details');
            parent.querySelector('b').textContent=row.label||row.name||'未命名';
            parent.querySelector('small').textContent=row.hidden?'隐藏':views[row.display||'text'];
            parent.querySelector('.tpl-range').hidden=row.display!=='meter';
        }else if(['currency','keep'].includes(k))t.items[k]=el.value.split(/[、，,\n]/u).map(v=>v.trim()).filter(Boolean);
        else if(['foodDays','temporaryDays'].includes(k))t.items[k]=el.value.trim()?Number(el.value):undefined;
        else if(k==='associations'){
            t.links=el.value.split(/\r?\n/u).filter(s=>s.trim()).map(line=>{
                const [terms,...rest]=line.split('|');
                return {terms:terms.split(/[、，,]/u),seek:rest.join('|')};
            });
        }else if(templateRoles.includes(k))t.prompts[k]=el.value;
        else t[k]=el.value;
        if(k==='color')panel.style.setProperty('--tpl-color',t.color);
        if(k==='name'&&!row)panel.querySelector('.tpl-name').textContent=t.name;
        const sample=panel.querySelector('.tpl-sample');
        if(sample)sample.hidden=true;
        dirty();
    }
    panel.addEventListener('input',change);
    panel.addEventListener('toggle',e=>{
        const line=e.target;
        if(!line.matches('.tpl-entry')||!line.isConnected)return;
        const row=get(line);
        if(!row)return;
        if(line.open&&!line.querySelector('.tpl-attrs'))line.insertAdjacentHTML('beforeend',details(row,t.layout.includes(row)));
        if(!line.open&&line.closest('section')?.querySelector('h3')?.textContent!==row.group)repaint();
    },true);
    panel.addEventListener('dragstart',e=>{
        drag=e.target.closest('summary[draggable]')?.parentElement;
        if(drag)e.dataTransfer.setData('text/plain',drag.dataset.index);
    });
    panel.addEventListener('dragend',()=>{drag=null;});
    panel.addEventListener('dragover',e=>{if(drag&&e.target.closest('.tpl-entry'))e.preventDefault();});
    panel.addEventListener('drop',e=>{
        const line=e.target.closest('.tpl-entry');
        if(!drag||!line||!panel.contains(drag))return;
        e.preventDefault();const list=rowsFor(t,key());move(list.indexOf(get(drag)),list.indexOf(get(line)));drag=null;
    });
    panel.addEventListener('change',async e=>{
        if(e.target===selector()){repaint();return;}
        if(!e.target.matches('[data-tpl-file]'))return;
        const file=e.target.files?.[0],stamp=revision;
        if(!file)return;
        e.target.value='';
        try{
            if(file.size>262144)throw Error('模板文件超过 256 KB');
            const parsed=parseTemplate(JSON.parse(await file.text()));
            if(!current()||stamp!==revision||!confirmReplace())return;
            replace(parsed);dirty('已导入，保存后生效');
        }catch(err){message(err instanceof SyntaxError?'文件不是有效的 JSON':err.message,true);}
    });
    panel.addEventListener('click',async e=>{
        const btn=e.target.closest('[data-tpl-action]');
        if(!btn)return;
        const act=btn.dataset.tplAction;
        try{
            check();
            const row=get(btn),items=rowsFor(t,key());
            switch(act){
                case 'add':{
                    const f={target:key(),group:items.at(-1)?.group||'自定义',name:'',id:'f'+crypto.getRandomValues(new Uint32Array(3)).join('-'),description:''};
                    t.fields.push(f);repaint(f);dirty();return;
                }
                case 'up':case 'down':move(items.indexOf(row),items.indexOf(row)+(act==='up'?-1:1));return;
                case 'remove':
                    if(!row||!t.fields.includes(row)||!confirm('从模板移除此栏目？历史记录会保留。'))return;
                    t.fields.splice(t.fields.indexOf(row),1);repaint();dirty();return;
                case 'preview':{
                    const el=panel.querySelector('.tpl-sample');
                    if(el.hidden)el.innerHTML=preview(portable(t),key());
                    el.hidden=!el.hidden;
                    panel.querySelector('.tpl-list').hidden=!el.hidden;
                    btn.textContent=el.hidden?'预览':'返回编辑';
                    return;
                }
                case 'save':{
                    const value=portable(t);
                    saveTemplate(context(),engine.config,id,value);
                    engine.saved();revision++;
                    delete panel.dataset.dirty;
                    panel.querySelector('.tpl-src').textContent='个人';
                    message('已保存');afterSave?.();return;
                }
                case 'reset':
                    if(!confirm('恢复当前卡的默认模板？现有状态和记忆会保留。'))return;
                    saveTemplate(context(),engine.config,id,null);
                    engine.saved();
                    replace(engine.template(),templateSource(context(),engine.config).source);
                    delete panel.dataset.dirty;
                    message('已恢复默认');afterSave?.();return;
                case 'load':panel.querySelector('[data-tpl-file]').click();return;
                case 'download':download(portable(t));return;
                case 'new':
                    if(!confirmReplace())return;
                    replace({...defaultTemplate(),name:character(context())?.name||'新模板'});dirty();return;
                case 'copy':replace({...portable(t),name:t.name.slice(0,55)+' 副本'});dirty();return;
                case 'suggest':{
                    if(!confirmReplace()||!confirm('将当前卡的设定与世界书节选发送到状态更新模型，生成待编辑的模板草稿？'))return;
                    const stamp=revision;
                    btn.disabled=true;
                    message('正在起草…');
                    const next=await engine.authorTemplate(t.layout,signal);
                    if(!current()||stamp!==revision)return;
                    replace(next);dirty('草稿已生成');return;
                }
            }
        }catch(error){if(panel.isConnected)message(error.message,true);}
        finally{btn.disabled=false;}
    });
    repaint();
}
export function bindTemplate(pane,context,engine,signal,afterSave){
    const prepared=new WeakSet();
    return ()=>{
        const panel=pane.querySelector('[data-template-card]');
        if(!panel?.dataset.templateCard||panel.hidden||prepared.has(panel))return;
        prepared.add(panel);
        editPanel(panel,context,engine,signal,afterSave);
    };
}
