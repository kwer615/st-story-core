import {escapeHtml as h} from './layout.js';
import {roles,endpointUrl,makeScheme,putScheme,removeScheme,schemeTimeout} from './schemes.js';
import {channelMode,channelModes} from './kcat.js';
import {cardKey,resolveCardBook} from './card-sync.js';
import {contextWindow} from './context-window.js';

const option=(v,selected,label=v)=>'<option value="'+h(v)+'"'+(v===selected?' selected':'')+'>'+h(label)+'</option>';
const button=(op,label,primary=false)=>'<button type="button" class="action'+(primary?' primary':'')+'" data-scheme="'+op+'">'+label+'</button>';
const field=(title,control,full=false)=>'<label class="field'+(full?' full':'')+'"><span>'+title+'</span>'+control+'</label>';
const select=(name,values,current)=>'<select name="'+name+'">'+Object.entries(values).map(([v,label])=>option(v,current,label)).join('')+'</select>';
const schemeOptions=(cfg,id)=>cfg.schemes.map(s=>option(s.id,id,s.name)).join('');
export function assignmentsHtml(cfg){
    function row(role){
        const id=cfg.assignments[role];
        const empty=['world','vector','rerank'].includes(role)?'关闭':'请选择方案';
        return '<label class="assignment"><span>'+roles[role]+'</span><select data-assign="'+role+'">'+option('',id,empty)+
            schemeOptions(cfg,id)+'</select></label>';
    }
    return ['recall','memory','delta','world'].map(role=>'<div class="allocation">'+row(role)+'</div>').join('')+
        '<div class="allocation"><strong>记忆检索</strong>'+row('vector')+row('rerank')+'</div>'+
        (cfg.schemes.length?'':button('create','新建方案'))+'<output role="status"></output>';
}
export function schemesHtml(cfg,keys,id=cfg.schemes[0]?.id){
    const s=cfg.schemes.find(s=>s.id===id)||{},saved=!!keys['scheme:'+s.id];
    const {min,max,default:seconds}=schemeTimeout;
    const picker=cfg.schemes.length?'<div class="inline-field scheme-picker">'+
        '<select data-scheme-picker aria-label="选择方案">'+(s.id?'':option('','','新建方案'))+
        schemeOptions(cfg,s.id)+'</select>'+button('new','＋ 新建方案')+'</div>':'';
    return picker+
        '<form id="scheme-editor" autocomplete="off" data-id="'+h(s.id||'')+'"><div class="form">'+
        field('方案名称','<input name="name" required value="'+h(s.name||'')+'">')+
        field('接口地址','<input name="url" type="url" required placeholder="填到 /v1 或填写完整地址" value="'+h(s.url||'')+'">')+
        field('副模型与模型列表',select('connection',{'':'默认连接',tavern:'酒馆转发'},s.connection)+
            '<small data-relay-note'+(s.connection==='tavern'?'':' hidden')+'>请求和密钥会经过酒馆。127.0.0.1 指酒馆所在设备。向量和重排仍走原连接。</small>',true)+
        '<div class="inline-field full">'+field('API 密钥','<input name="secret" type="password" autocomplete="new-password" placeholder="'+
        (saved?'已保存于本机，留空保持不变':'无鉴权可留空')+'">')+button('clear','清空密钥')+'</div>'+
        '<div class="inline-field full">'+field('模型名称','<input name="model" required value="'+h(s.model||'')+'">')+button('fetch','拉取模型')+'</div>'+
        '<div class="full" data-models></div>'+
        '<div class="scheme-options full">'+
        field('失败重试次数（0 关闭）','<input type="number" name="retries" min="0" required value="'+h(s.retries??0)+'">')+
        field('超时秒数（'+min+'~'+max+'）','<input type="number" name="timeout" min="'+min+'" max="'+max+'" required value="'+h(s.timeout??seconds)+'">')+
        field('工具通道',select('toolMode',channelModes,channelMode(s.toolMode)))+
        field('原生推理请求',select('effort',{'':'跟随接口',none:'尝试关闭',low:'低',medium:'中',high:'高'},s.effort))+'</div></div>'+
        '<div class="actions"><button class="action primary" type="submit">保存方案</button>'+
        (s.id?button('copy','另存为副本')+button('delete','删除方案'):'')+'</div><output role="status"></output></form>';
}
export function sourceHtml(ctx,engine){
    const cfg=engine.config,card=cardKey(ctx);
    const {historyTurns}=contextWindow(cfg);
    const scope=engine.current?.();
    const source=scope?field('本聊天的向量与重排',
        '<input type="hidden" name="rawScope" value="'+h(scope)+'">'+
        select('semanticSource',{quotes:'事件和已摘录的原句',raw:'也检索未摘录的正文'},engine.rawEnabled?.()?'raw':'quotes')+
        '<small>开启后，本聊天已保存的 AI 正文会分段发送给启用的向量或重排接口。</small>',true):'';
    const selected=cfg.cardBooks?.[card]||'';
    const books=new Set(ctx.getWorldInfoNames?.()||[]);
    if(selected&&selected!=='__none__')books.add(selected);
    const auto=resolveCardBook(ctx,{book:cfg.book})||'未匹配';
    const mode=cfg.storageMode==='local'?'当前浏览器 · SQLite':cfg.storageMode==='server'?'酒馆服务端 · SQLite':'等待连接';
    const storage=field('存档位置','<span>'+mode+'</span><button type="button" class="action" data-detect-storage>重新检测</button>',true);
    return field('资料世界书','<select name="book"'+(card?'':' disabled')+'>'+
        option('',selected,'自动匹配当前角色卡（当前：'+auto+'）')+option('__none__',selected,'不检索世界书')+
        [...books].map(name=>option(name,selected)).join('')+'</select>',true)+
        field('正文保留最近几轮（0 为全部）','<input name="historyTurns" type="number" min="0" step="1" required value="'+historyTurns+'">')+
        source+storage;
}
export function bindModels(pane,engine,signal,switchSection){
    const cfg=engine.config,keys=engine.schemeKeys;
    const editor=()=>pane.querySelector('#scheme-editor');
    const assignment=()=>pane.querySelector('[data-assignments]');
    function edit(id,message=''){
        const box=pane.querySelector('[data-schemes]');
        if(!box)return;
        box.innerHTML=schemesHtml(cfg,keys,id);
        editor().querySelector('output').textContent=message;
    }
    function changed(){
        engine.modelsChanged();
        if(assignment())assignment().innerHTML=assignmentsHtml(cfg);
    }
    engine.secretsReady.then(()=>{
        const form=editor();
        if(!signal.aborted&&form&&keys['scheme:'+form.dataset.id])
            form.elements.secret.placeholder='已保存于本机，留空保持不变';
    });
    pane.addEventListener('change',e=>{
        const input=e.target,role=input.dataset.assign;
        if(input.matches('[data-scheme-picker]')){
            edit(input.value);
            pane.querySelector('[data-scheme-picker]')?.focus({preventScroll:true});
            return;
        }
        if(role){
            cfg.assignments[role]=input.value;
            engine.modelsChanged();
            assignment().querySelector('output').textContent=roles[role]+'已保存';
            return;
        }
        if(!input.closest('#scheme-editor'))return;
        if(input.name==='connection')editor().querySelector('[data-relay-note]').hidden=input.value!=='tavern';
        if(['connection','url','secret'].includes(input.name))editor().querySelector('[data-models]').replaceChildren();
        if(input.name==='choices'&&input.value)editor().elements.model.value=input.value;
    },{signal});
    async function action(form,op){
        if(form.dataset.busy)return;
        const id=form.dataset.id,status=form.querySelector('output'),data=Object.fromEntries(new FormData(form));
        const secret=data.secret.trim();
        if(['save','copy'].includes(op)&&!form.reportValidity())return;
        form.dataset.busy='true';
        const box=form.closest('[data-schemes]');
        box.inert=true;
        status.textContent='';
        try{
            await engine.secretsReady;
            const original=cfg.schemes.find(s=>s.id===id);
            if(['save','copy','fetch'].includes(op)&&original&&!secret&&keys['scheme:'+id]&&
                new URL(endpointUrl(data.url,'models')).origin!==new URL(original.url).origin)
                throw Error('接口地址已换站，请重新填写密钥，或先清空旧密钥。');
            if(op==='fetch'){
                endpointUrl(data.url,'models');
                const list=form.querySelector('[data-models]');
                list.replaceChildren();
                list.setAttribute('role','status');
                list.textContent='正在拉取模型…';
                const {models}=await engine.listModels({url:data.url,key:secret,schemeId:id,connection:data.connection});
                list.textContent='已拉取 '+models.length+' 个模型';
                if(models.length)list.insertAdjacentHTML('beforeend','<select name="choices" aria-label="选择拉取的模型">'+option('','','选择模型')+models.map(m=>option(m,data.model)).join('')+'</select>');
                return;
            }
            if(op==='clear'){
                if(id)await engine.setSecret(id,'');
                form.elements.secret.value='';
                form.elements.secret.placeholder='无鉴权可留空';
                status.textContent='已清空密钥';
                return;
            }
            if(op==='delete'){
                if(!confirm('删除此方案并清除引用它的任务分配？'))return;
                await engine.setSecret(id,'');
                removeScheme(cfg,id);
                changed();
                edit(cfg.schemes[0]?.id,'已删除方案');
                return;
            }
            const copy=op==='copy';
            if(copy&&cfg.schemes.find(s=>s.id===id)?.name===data.name)data.name+=' 副本';
            const scheme=makeScheme(data,copy||!id?undefined:id);
            const token=secret||(copy&&keys['scheme:'+id]);
            if(token)await engine.setSecret(scheme.id,token);
            putScheme(cfg,scheme);
            changed();
            edit(scheme.id,'方案已保存');
        }catch(error){
            const target=op==='fetch'?form.querySelector('[data-models]'):status;
            target.textContent=error.name==='TimeoutError'?'拉取超时，请重试':error.message;
        }
        finally{box.inert=false;delete form.dataset.busy;}
    }
    pane.addEventListener('submit',e=>{
        if(e.target.id!=='scheme-editor')return;
        e.preventDefault();
        void action(e.target,'save');
    },{signal});
    pane.addEventListener('click',e=>{
        const b=e.target.closest('button');
        if(!b||editor()?.dataset.busy)return;
        const op=b.dataset.scheme;
        if(!op)return;
        if(op==='create')switchSection('模型方案');
        if(op==='create'||op==='new'){edit('');editor().elements.namedItem('name').focus();return;}
        void action(editor(),op);
    },{signal});
}
