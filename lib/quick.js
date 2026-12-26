import {display} from './modules.js';
export const LONG_PRESS_MS=450;
export const DRAG_CANCEL_PX=5;
export const HOVER_CLOSE_MS=220;
export const QUICK_MODES=Object.freeze(['longpress','hover','paw']);

const MODE_LABELS=Object.freeze({longpress:'长按',hover:'悬停',paw:'猫爪'});
const CLOSE_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const UP_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
const DOWN_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const REMOVE_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V4h6v3M8 7l1 13h6l1-13"/></svg>';

export const QUICK_ITEMS=Object.freeze([
    {id:'lead',label:'主角',kind:'summary'},
    {id:'present',label:'在场人物',kind:'summary'},
    {id:'scene',label:'场景',kind:'summary'},
    {id:'memory',label:'记忆',kind:'page',page:1,icon:'<path d="M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3ZM12 6v15"/>'},
    {id:'state',label:'状态',kind:'page',page:2,icon:'<path d="M3 12h4l3-8 4 16 3-8h4"/>'},
    {id:'recall',label:'召回',kind:'page',page:4,icon:'<path d="M3 5h18v14H3ZM7 10l3 2-3 2M13 15h4"/>'},
    {id:'tasks',label:'后台任务',kind:'page',page:5,icon:'<path d="M5 5h14v15H5ZM9 3h6v4H9ZM9 14l2 2 4-5"/>'}
].map(item=>Object.freeze(item)));

const ITEMS=new Map(QUICK_ITEMS.map(item=>[item.id,item]));
const DEFAULT_ITEMS=Object.freeze(QUICK_ITEMS.map(item=>item.id));

export const DEFAULT_QUICK_CONFIG=Object.freeze({mode:'longpress',items:DEFAULT_ITEMS});

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const clamp=(value,min,max)=>max<min?min:Math.max(min,Math.min(max,value));

function sameItems(a,b){
    return Array.isArray(a)&&a.length===b.length&&a.every((value,index)=>value===b[index]);
}

export function normalizeQuickConfig(raw){
    const source=raw&&typeof raw==='object'?raw:{};
    const mode=QUICK_MODES.includes(source.mode)?source.mode:DEFAULT_QUICK_CONFIG.mode;
    let items;
    if(Array.isArray(source.items)){
        if(!source.items.length)items=[];
        else{
            items=[];
            for(const id of source.items)if(ITEMS.has(id)&&!items.includes(id))items.push(id);
            if(!items.length)items=[...DEFAULT_QUICK_CONFIG.items];
        }
    }else items=[...DEFAULT_QUICK_CONFIG.items];
    return {mode,items};
}

export function ensureQuickConfig(config){
    const target=config&&typeof config==='object'?config:{};
    const current=target.quick;
    const normalized=normalizeQuickConfig(current);
    if(!current||typeof current!=='object'||current.mode!==normalized.mode||!sameItems(current.items,normalized.items)){
        const extra=current&&typeof current==='object'&&!Array.isArray(current)?current:{};
        target.quick={...extra,...normalized};
    }
    return target.quick;
}

function itemsOf(config){
    return Array.isArray(config)?normalizeQuickConfig({items:config}).items:normalizeQuickConfig(config).items;
}

export function addQuickItem(config,id){
    const items=itemsOf(config);
    return ITEMS.has(id)&&!items.includes(id)?[...items,id]:items;
}

export function removeQuickItem(config,id){
    return itemsOf(config).filter(item=>item!==id);
}

export function moveQuickItem(config,id,delta){
    const items=itemsOf(config),from=items.indexOf(id),to=from+delta;
    if(from<0||!Number.isInteger(delta)||to<0||to>=items.length)return items;
    const next=[...items];
    [next[from],next[to]]=[next[to],next[from]];
    return next;
}

function textValue(value,max=40){
    if(typeof value!=='string'&&typeof value!=='number')return '';
    const text=String(value).replace(/\s+/g,' ').trim();
    return text.length>max?text.slice(0,max-1)+'…':text;
}

function fieldSummary(rows,order,limit=3,width=32){
    const values=new Map();
    for(const row of rows){
        if(!row||!order.includes(row.field)||values.has(row.field))continue;
        const value=textValue(row.value,width);
        if(value)values.set(row.field,value);
    }
    return order.filter(field=>values.has(field)).slice(0,limit).map(field=>field+'：'+values.get(field)).join(' · ')||'暂无';
}

function summaryOf(rows,spec,target,order){
    if(!spec?.layout)return fieldSummary(rows,order);
    const names=[];
    const values=[];
    const options=[...spec.layout,...spec.fields].filter(f=>f.target===target).sort((a,b)=>(a.order??1e5)-(b.order??1e5));
    for(const r of rows){
        const f=options.find(f=>r.cardGroup?(f.id&&r.cardId?f.id===r.cardId:f.group===r.cardGroup&&f.name===r.cardLabel):r.field===f.name);
        if(f?.hidden)continue;
        const field=[f?.label||r.cardLabel||r.field,r.cardPath].filter(Boolean).join(' · ');
        if(f?.quick)names.push(field);
        values.push({...r,field});
    }
    return fieldSummary(values,names.length?names:order,Math.max(3,names.length));
}
export function summarizeState(state,spec){
    const rows=Array.isArray(state)?state.filter(row=>row&&typeof row==='object'):[];
    const lead=summaryOf(rows.filter(row=>row.type==='主角'),spec,'player',['状态','等级','位置','装备','资金','能力']);
    const names=[];
    for(const row of rows){
        if(row.type!=='人物'||row.field!=='在场'||String(row.value??'').trim()!=='是')continue;
        const name=textValue(row.name,28);
        if(name&&!names.includes(name))names.push(name);
    }
    const present=!names.length?'暂无':names.length>8?names.slice(0,8).join('、')+' 等'+names.length+'人':names.join('、');
    const scene=summaryOf(rows.filter(row=>row.type==='场景'),spec,'scene',['地点','时间','阶段','天气','下一步']);
    return {lead,present,scene};
}

export function quickViewHtml(state,config=DEFAULT_QUICK_CONFIG,modules=[],spec){
    const cfg=normalizeQuickConfig(config),summary=summarizeState(state,spec);
    const pins=modules.filter(x=>x.pinned&&x.stage==='活跃').map(m=>{
        const line=m.cells.map(f=>(m.simple?'':f.name+' ')+display(f)).join(' · ');
        return '<div class="quick-item quick-summary"><small>'+esc(m.name)+'</small><p>'+esc(textValue(line,120))+'</p></div>';
    }).join('');
    const rows=pins+cfg.items.map(id=>{
        const item=ITEMS.get(id);
        if(!item)return '';
        if(item.kind==='summary'){
            return '<div class="quick-item quick-summary" data-quick-item="'+id+'"><small>'+esc(item.label)+'</small><p>'+esc(summary[id]||'暂无')+'</p></div>';
        }
        return '<button type="button" class="quick-item quick-link" data-quick-item="'+id+'" data-quick-page="'+item.page+'">'+
            '<svg viewBox="0 0 24 24" aria-hidden="true">'+item.icon+'</svg><span>'+esc(item.label)+'</span></button>';
    }).join('');
    return '<div class="quick-head"><b>快捷菜单</b><button type="button" class="quick-close" data-quick-close aria-label="关闭快捷菜单" title="关闭">'+CLOSE_ICON+'</button></div>'+
        '<div class="quick-list">'+(rows||'<p class="quick-empty">暂无快捷项</p>')+'</div>';
}

export function quickSettingsHtml(config=DEFAULT_QUICK_CONFIG){
    const cfg=normalizeQuickConfig(config);
    const modes=QUICK_MODES.map(mode=>'<label class="quick-mode"><input type="radio" name="quickMode" value="'+mode+'" '+(mode===cfg.mode?'checked':'')+'><span>'+MODE_LABELS[mode]+'</span></label>').join('');
    const rows=cfg.items.map((id,index)=>{
        const item=ITEMS.get(id);
        const label=esc(item.label);
        return '<li class="quick-order-row" data-quick-item="'+id+'"><b>'+label+'</b>'+
            '<button type="button" class="quick-icon" data-quick-action="up" data-quick-id="'+id+'" aria-label="上移 '+label+'" title="上移" '+(index===0?'disabled':'')+'>'+UP_ICON+'</button>'+
            '<button type="button" class="quick-icon" data-quick-action="down" data-quick-id="'+id+'" aria-label="下移 '+label+'" title="下移" '+(index===cfg.items.length-1?'disabled':'')+'>'+DOWN_ICON+'</button>'+
            '<button type="button" class="quick-icon" data-quick-action="remove" data-quick-id="'+id+'" aria-label="移除 '+label+'" title="移除">'+REMOVE_ICON+'</button></li>';
    }).join('');
    const hidden=QUICK_ITEMS.filter(item=>!cfg.items.includes(item.id));
    return '<fieldset class="quick-mode-group"><legend>打开方式</legend><div class="quick-modes">'+modes+'</div></fieldset>'+
        '<div class="quick-manage"><span class="quick-label">菜单项</span>'+
        (rows?'<ol class="quick-order">'+rows+'</ol>':'<p class="quick-order-empty">暂无快捷项</p>')+
        (hidden.length?'<div class="quick-add"><span class="quick-label">可添加</span><div class="quick-add-list">'+
            hidden.map(item=>'<button type="button" class="quick-add-button" data-quick-action="add" data-quick-id="'+item.id+'">+ '+esc(item.label)+'</button>').join('')+
            '</div></div>':'')+
        '</div>';
}

export function mountQuick({paw,menu,engine,openPage,signal,getPetRect,bubble=null}){
    const config=ensureQuickConfig(engine.config);
    const doc=globalThis.document,win=globalThis.window,viewport=globalThis.visualViewport;
    let opened=false,closeTimer=0,lastMode=config.mode,lastHtml='',openCtl=null;

    const listen=(target,type,fn,options={})=>{
        if(!target)return;
        target.addEventListener(type,fn,signal?{...options,signal}:options);
    };
    const clearClose=()=>{
        if(closeTimer)clearTimeout(closeTimer);
        closeTimer=0;
    };
    const setPawState=()=>{
        const expanded=opened&&config.mode==='paw';
        paw.setAttribute?.('aria-expanded',String(expanded));
        paw.setAttribute?.('aria-label',expanded?'关闭 k喵快捷菜单':'打开 k喵快捷菜单');
    };
    const placePaw=()=>{
        if(paw.hidden)return;
        const box=getPetRect?.();
        if(!box)return;
        const width=paw.offsetWidth||40,height=paw.offsetHeight||width;
        const vw=Number(globalThis.innerWidth)||0,vh=Number(globalThis.innerHeight)||0;
        if(vw<=0||vh<=0)return;
        const edge=4,gap=6,maxX=vw-edge-width,maxY=vh-edge-height;
        let x=box.right+gap;
        if(x>maxX)x=box.left-gap-width;
        paw.style.left=Math.round(clamp(x,edge,maxX))+'px';
        paw.style.top=Math.round(clamp(box.bottom-height-2,edge,maxY))+'px';
    };
    const positionMenu=()=>{
        if(!opened)return;
        const pet=getPetRect?.();
        const anchor=config.mode==='paw'?paw.getBoundingClientRect():pet;
        if(!anchor)return;
        const vw=Number(globalThis.innerWidth)||0,vh=Number(globalThis.innerHeight)||0;
        if(vw<=0||vh<=0)return;
        const edge=8,gap=8;
        // Keep all three floating controls clear, even when the paw sits below the bubble.
        const boxes=[anchor,pet,bubble&&!bubble.hidden&&bubble.getBoundingClientRect?.()].filter(Boolean);
        const right=Math.max(...boxes.map(r=>r.right))+gap;
        const left=Math.min(...boxes.map(r=>r.left))-gap;
        const top=Math.min(...boxes.map(r=>r.top))-gap;
        const bottom=Math.max(...boxes.map(r=>r.bottom))+gap;
        menu.style.maxHeight='';
        const width=Math.min(menu.offsetWidth||292,Math.max(0,vw-edge*2));
        let height=Math.min(menu.offsetHeight||0,Math.max(0,vh-edge*2));
        let x=anchor.left+(anchor.width-width)/2,y=anchor.top+(anchor.height-height)/2;
        if(right+width<=vw-edge)x=right;
        else if(left-width>=edge)x=left-width;
        else{
            const above=top-edge,below=vh-edge-bottom,room=Math.floor(Math.max(above,below));
            // On narrow screens scroll the menu instead of covering the task or the pet.
            if(height>room&&room>=96){
                height=room;
                menu.style.maxHeight=height+'px';
            }
            y=height<=above||above>=below?top-height:bottom;
        }
        menu.style.left=Math.round(clamp(x,edge,vw-edge-width))+'px';
        menu.style.top=Math.round(clamp(y,edge,vh-edge-height))+'px';
    };
    const render=()=>{
        const next=quickViewHtml(engine.data?.state,config,engine.data?.modules,engine.template?.());
        if(next===lastHtml)return;
        lastHtml=next;menu.innerHTML=next;
    };
    const detachOpen=()=>{
        if(openCtl)openCtl.abort();
        openCtl=null;
    };
    const attachOpen=()=>{
        detachOpen();
        openCtl=new AbortController();
        const options={signal:openCtl.signal,capture:true};
        doc?.addEventListener('pointerdown',onOutside,options);
        doc?.addEventListener('keydown',onKeydown,{signal:openCtl.signal});
    };
    const inPath=(event,node)=>{
        const path=typeof event.composedPath==='function'?event.composedPath():[];
        return path.includes(node)||!!node.contains?.(event.target);
    };
    function onOutside(event){
        if(!opened||event.button!==0)return;
        if(inPath(event,menu)||inPath(event,paw))return;
        close();
    }
    function onKeydown(event){
        if(!opened||event.key!=='Escape')return;
        close();
        event.preventDefault?.();
        event.stopPropagation?.();
    }
    function open(){
        clearClose();
        if(opened){render();positionMenu();return;}
        opened=true;menu.hidden=false;menu.style.visibility='hidden';
        render();positionMenu();menu.style.visibility='';
        attachOpen();setPawState();
        if(!engine.data.connected&&engine.current?.())void engine.refresh();
    }
    function close(){
        const had=opened;
        opened=false;clearClose();detachOpen();
        menu.hidden=true;menu.innerHTML='';lastHtml='';
        menu.style.visibility='';
        setPawState();
        return had;
    }
    function scheduleClose(){
        if(!opened||config.mode!=='hover')return;
        clearClose();
        closeTimer=setTimeout(()=>{closeTimer=0;close();},HOVER_CLOSE_MS);
    }
    function reset(){
        close();
        sync();
    }
    function sync(){
        if(config.mode!==lastMode){lastMode=config.mode;close();}
        paw.hidden=config.mode!=='paw';
        if(paw.hidden)paw.setAttribute?.('aria-expanded','false');
        else setPawState();
        placePaw();
        if(opened){render();positionMenu();}
        else menu.hidden=true;
    }
    const reflow=()=>{placePaw();if(opened)positionMenu();};
    listen(paw,'click',()=>opened?close():open());
    listen(menu,'pointerenter',()=>clearClose());
    listen(menu,'pointerleave',()=>{if(config.mode==='hover')scheduleClose();});
    listen(menu,'click',event=>{
        const closeButton=event.target?.closest?.('[data-quick-close]');
        if(closeButton){close();return;}
        const pageButton=event.target?.closest?.('[data-quick-page]');
        if(!pageButton)return;
        const page=Number(pageButton.dataset.quickPage);
        if(!Number.isInteger(page))return;
        close();openPage?.(page);
    });
    listen(win,'resize',reflow);
    listen(viewport,'resize',reflow);
    listen(viewport,'scroll',reflow);

    const cleanup=()=>{
        clearClose();detachOpen();opened=false;lastHtml='';
        menu.hidden=true;menu.innerHTML='';paw.hidden=true;
    };
    if(signal?.aborted)cleanup();
    else{
        signal?.addEventListener('abort',cleanup,{once:true});
        sync();
    }
    return {
        open,close,reset,sync,
        toggle:()=>opened?close():open(),
        scheduleClose,
        cancelClose:clearClose,
        isOpen:()=>opened
    };
}
