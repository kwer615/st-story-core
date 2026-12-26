import {logPage,logText} from './lib/run-log.js';
import {backupHtml,bindBackups} from './lib/backup-panel.js';
import {copyReport,diagnosticText} from './lib/diagnostics.js';
import {libraryPanel} from './lib/library-panel.js';
import {bindCardTools} from './lib/card-module.js';
import {replayPanel} from './lib/rebuild.js';
import {assignmentsHtml,schemesHtml,sourceHtml,bindModels} from './lib/model-settings.js';
import {templatePanel,bindTemplate} from './lib/template-panel.js';
import {cardKey} from './lib/card-sync.js';
import {inventoryHtml} from './lib/bag.js';
import {loadProfiles,avatarCache,bubbleTarget,openAvatarModal,mountBubbles} from './lib/portraits.js';
import {bindSheets,sheetPanel} from './lib/sheet-panel.js';
import {mountPersonDialog} from './lib/person-dialog.js';
import {pageMemory,sectionNav,memoryGroup,branchPage,taskPage,worldPage} from './lib/sections.js';
import {createEngine,labels} from './lib/engine.js';
import {bindPreview,bindTailDeletion} from './lib/host-history.js';
import {mountPet} from './lib/pet.js';
import {normalizeTheme,resolveTheme,toggleTheme,themeToggleMeta} from './lib/theme.js';
import {mountQuick,ensureQuickConfig,normalizeQuickConfig,addQuickItem,removeQuickItem,moveQuickItem,quickSettingsHtml} from './lib/quick.js';
import {normalizeProgressMode} from './lib/progress.js';
import {summaryLimit} from './lib/field-guide.js';
import {segments} from './lib/ledger.js';
import {mountFrame} from './lib/frame.js';
import {getCardIdentity,updateCardIdentity} from './lib/card-header.js';
import {escapeHtml as html,navHtml,overviewHtml,stateHtml} from './lib/layout.js';

const pages=[
    ['概览','M3 11 12 3l9 8v10h-6v-7H9v7H3Z'],
    ['记忆','M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3ZM12 6v15'],
    ['状态','M3 12h4l3-8 4 16 3-8h4'],
    ['存档分支','M6 4v16M6 14Q18 14 18 5M4 4h4v3H4ZM16 3h4v3h-4ZM4 18h4v3H4Z'],
    ['本轮请求','M3 5h18v14H3ZM7 10l3 2-3 2M13 15h4'],
    ['后台任务','M5 5h14v15H5ZM9 3h6v4H9ZM9 14l2 2 4-5'],
    ['模型与设置','M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4'],
    ['知识库','M4 4h12v5M4 4v16h12v-3M7 8h5M7 12h3M12 15l7-7 2 2-7 7-3 1z'],
    ['日志','M5 3h14v18H5ZM9 8h6M9 12h6M9 16h3']
];
const option=(v,selected,label)=>'<option value="'+html(v)+'" '+(v===selected?'selected':'')+'>'+html(label??v)+'</option>';
const act=(id,text,primary=false)=>'<button class="action '+(primary?'primary':'')+'" data-act="'+id+'">'+text+'</button>';
const info=s=>'<div class="info">'+html(s)+'</div>';
const tag=s=>'<span class="tag">'+html(s)+'</span>';
const context=()=>globalThis.SillyTavern.getContext();
const scopeChanged=()=>globalThis.dispatchEvent(new CustomEvent('st-story-core:scope-changed'));
let teardown;
export function bindCardEvents(host,sync,signal){
    for(const event of ['douluo-era-changed','douluo:era-changed'])
        host.addEventListener(event,e=>sync(e.detail?.era),{signal});
    host.addEventListener('message',e=>{
        if(e.data?.type==='douluo:commit-opening')sync(e.data.summary?.era);
    },{signal});
}
export function clean(){teardown?.();teardown=null;}
export function activate(){
    clean();
    const ctl=new AbortController(),host=document.createElement('div');
    host.id='st-story-core';
    const root=host.attachShadow({mode:'open'});
    const $=q=>root.querySelector(q);
    root.innerHTML='<link rel="stylesheet"><button id="pet" aria-label="k喵，打开书页之间"><span class="sprite"></span></button>'+
      '<div id="pet-progress" role="status" aria-live="polite" aria-atomic="true" data-size="small" data-kind="progress" hidden></div>'+
      '<button id="paw" type="button" aria-label="打开 k喵快捷菜单" aria-controls="quick-menu" aria-expanded="false" title="快捷菜单" hidden>'+
      '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="6.2" cy="9.2" rx="1.6" ry="2.1"/><ellipse cx="10.1" cy="5.8" rx="1.6" ry="2.1"/>'+
      '<ellipse cx="14.4" cy="5.8" rx="1.6" ry="2.1"/><ellipse cx="18.1" cy="9.2" rx="1.6" ry="2.1"/>'+
      '<path d="M7.2 15.3c0-2.3 2.1-4.4 4.8-4.4s4.8 2.1 4.8 4.4c0 2-1.5 3.5-3.1 3.5-1 0-1.4-.5-1.7-.5s-.7.5-1.7.5c-1.6 0-3.1-1.5-3.1-3.5Z"/></svg></button>'+
      '<div id="quick-menu" role="dialog" aria-label="k喵快捷菜单" hidden></div>'+
      '<dialog aria-label="书页之间"><header><button id="nav-toggle" class="nav-toggle" type="button" aria-label="打开书页目录" aria-controls="nav-drawer" aria-expanded="false" data-current="false">'+
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>'+
      '<span class="sprite title-sprite" aria-hidden="true"></span><strong class="title-brand">k喵 · 书页之间</strong>'+
      '<div id="current-card" class="card-identity" role="status" aria-live="polite" aria-atomic="true" data-kind="none"></div>'+
      '<span id="connection" role="status"></span>'+
      '<div class="frame-actions"><button id="master-power" role="switch" aria-label="书页之间总开关" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v9M6.6 5.8a8.4 8.4 0 1 0 10.8 0"/></svg></button><button id="theme-toggle" type="button">'+
      '<svg class="icon-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A9 9 0 0 1 9.8 3.5a9 9 0 1 0 10.7 10.7Z"/></svg>'+
      '<svg class="icon-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg></button>'+
      '<button id="frame-mode" type="button" aria-label="全屏显示" title="全屏显示" aria-pressed="false"><svg class="enter-full" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg><svg class="exit-full" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="15" height="13" rx="2"/><path d="M9 6V4h11v12h-2"/></svg></button>'+
      '<button id="close" type="button" aria-label="关闭">×</button></div></header>'+
      '<nav id="page-nav" aria-label="管理页" data-drawer-open="false">'+navHtml(pages,[0,1,2,3,7,4,5,8,6])+'</nav>'+
      '<main><div class="error" id="warning" role="alert"></div><section></section></main>'+
      '<div id="frame-resize" class="frame-resize" aria-hidden="true"></div></dialog>';
    $('link').href=new URL('./style.css',import.meta.url).href;
    document.body.append(host);
    const dialog=$('dialog'),pane=$('section'),nav=$('#page-nav'),navPanel=$('#nav-drawer'),navToggle=$('#nav-toggle'),navScrim=$('[data-nav-scrim]');
    let tab,draw,search='',count=36,drawerOpen=false;
    const currentSection=()=>navigation.section();
    let lastState='',lastFloor;
    function currentContext(){try{return context();}catch{return null;}}
    function refreshCardIdentity(){updateCardIdentity($('#current-card'),$('#drawer-card'),getCardIdentity(currentContext()));}
    function drawerFocusables(){
        return [...navPanel.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
            .filter(el=>!el.hidden&&el.tabIndex>=0);
    }
    function syncNavLayout(layout){
        const compact=(layout?.layout||dialog.dataset.layout)==='compact';
        const wasOpen=drawerOpen;
        if(!compact)drawerOpen=false;
        dialog.dataset.drawerOpen=String(compact&&drawerOpen);
        nav.dataset.drawerOpen=String(compact&&drawerOpen);
        navToggle.setAttribute('aria-expanded',String(compact&&drawerOpen));
        if(compact){
            const locked=!drawerOpen;
            navPanel.inert=locked;
            if(locked)navPanel.setAttribute('inert','');else navPanel.removeAttribute('inert');
            navPanel.setAttribute('aria-hidden',String(locked));
            navScrim.setAttribute('aria-hidden',String(!drawerOpen));
        }else{
            navPanel.inert=false;
            navPanel.removeAttribute('inert');
            navPanel.removeAttribute('aria-hidden');
            navScrim.setAttribute('aria-hidden','true');
            if(wasOpen)nav.querySelector('button[data-page][aria-current=true]')?.focus?.({preventScroll:true});
        }
    }
    function setDrawer(open,{restoreFocus=true}={}){
        const compact=dialog.dataset.layout==='compact';
        const next=!!open&&compact;
        if(next===drawerOpen&&dialog.dataset.drawerOpen===String(next))return;
        const wasOpen=drawerOpen;
        drawerOpen=next;
        dialog.dataset.drawerOpen=String(drawerOpen);
        nav.dataset.drawerOpen=String(drawerOpen);
        navToggle.setAttribute('aria-expanded',String(drawerOpen));
        navScrim.setAttribute('aria-hidden',String(!drawerOpen));
        if(compact){
            navPanel.inert=!drawerOpen;
            if(drawerOpen)navPanel.removeAttribute('inert');else navPanel.setAttribute('inert','');
            navPanel.setAttribute('aria-hidden',String(!drawerOpen));
        }
        if(drawerOpen){
            navPanel.scrollTop=0;
            const target=navPanel.querySelector('[data-nav-close]')||drawerFocusables()[0];
            target?.focus?.({preventScroll:true});
        }else if(wasOpen&&restoreFocus){
            navToggle.focus?.({preventScroll:true});
        }
    }
    const engine=createEngine(context,()=>{
        host.dataset.design=engine.tasks.some(t=>t.role==='modules'&&t.status==='运行中')?'running':'idle';
        draw?.();
        if(dialog.open){indicators();if([0,2,4,5,8].includes(tab)||tab===1&&currentSection()==='重新总结')render();}
    });
    bindCardTools(window,context,engine,ctl.signal);
    const replay=replayPanel(engine,pane,context,ctl.signal);
    const prepareBackups=bindBackups(pane,engine,ctl.signal);
    bindSheets(root,engine,ctl.signal);
    const cfg=engine.config;
    let refreshPreview;
    const tail=bindTailDeletion(document,context,engine,ctl.signal);
    // Late import keeps the host's own module graph and non-browser tests independent.
    void import('../../../openai.js').then(({promptManager})=>{
        refreshPreview=bindPreview(promptManager,context,engine,ctl.signal);
        if(engine.enabled())refreshPreview?.();
    }).catch(error=>console.warn('[书页之间] 无法同步聊天历史预览',error));
    const navigation=pageMemory(pages,cfg,engine.saved);
    tab=navigation.tab;
    const scheme=matchMedia('(prefers-color-scheme: dark)'),themeButton=$('#theme-toggle');
    function applyTheme(){
        const effective=resolveTheme(cfg.theme,scheme.matches);
        const {label,pressed}=themeToggleMeta(effective);
        host.dataset.theme=effective;
        themeButton.setAttribute('aria-label',label);
        themeButton.title=label;
        themeButton.setAttribute('aria-pressed',String(pressed));
        for(const input of pane.querySelectorAll('input[name="theme"]'))input.checked=input.value===cfg.theme;
    }
    function saveTheme(value){
        cfg.theme=normalizeTheme(value);
        applyTheme();
        engine.saved();
    }
    applyTheme();
    scheme.addEventListener('change',applyTheme,{signal:ctl.signal});
    themeButton.addEventListener('click',()=>saveTheme(toggleTheme(cfg.theme,scheme.matches)),{signal:ctl.signal});
    const library=libraryPanel(pane,engine);
    const avatars=avatarCache(engine.avatars);
    let portraitVersion=0;
    const pictures=()=>{
        const ctx=currentContext();
        const card=ctx?.characters?.[ctx?.characterId]?.name||ctx?.name2;
        return {card,cardKey:cardKey(ctx||{}),scope:engine.current(),avatars,revision:avatars.revision+'-'+portraitVersion,
            era:engine.era(),spec:engine.template(),base:engine.template().base,floor:engine.data.active.at(-1)?.floor??0};
    };
    const refreshBubbles=mountBubbles(pictures,ctl.signal);
    const sheet=mountPersonDialog(root);
    function updatePictures(){
        if(ctl.signal.aborted)return;
        lastState='';
        refreshBubbles();
        if(dialog.open&&tab===2)render();
        else sheet.refresh(engine.data,pictures());
    }
    function openPicture(target,button){
        openAvatarModal(root,{...pictures(),...target},button.querySelector('img')?.src,
            ()=>context().getRequestHeaders(),updatePictures);
    }
    document.addEventListener('click',e=>{
        const button=e.target.closest?.('.dl-bubble-avatar');
        if(!button||!engine.enabled())return;
        const target=bubbleTarget(button);
        if(!target)return;
        e.preventDefault();
        e.stopImmediatePropagation();
        openPicture(target,button);
    },{capture:true,signal:ctl.signal});
    bindModels(pane,engine,ctl.signal,switchSection);
    const prepareTemplate=bindTemplate(pane,context,engine,ctl.signal,()=>{
        syncCard();
    });
    dialog.addEventListener('close',sheet.close);
    ensureQuickConfig(cfg);
    const quick=mountQuick({
        paw:$('#paw'),menu:$('#quick-menu'),bubble:$('#pet-progress'),engine,signal:ctl.signal,
        openPage:i=>openDialog(i),getPetRect:()=>$('#pet').getBoundingClientRect()
    });
    const frame=mountFrame({
        dialog,header:$('header'),toggle:$('#frame-mode'),resizeHandle:$('#frame-resize'),
        config:cfg,save:engine.saved,signal:ctl.signal,onLayout:syncNavLayout,
        onEscape:()=>{
            if(!drawerOpen)return tab===7&&!library.leave();
            setDrawer(false,{restoreFocus:true});
            return true;
        }
    });
    refreshCardIdentity();
    function indicators(){
        const el=$('#connection'),d=engine.data;
        const on=cfg.masterEnabled!==false,power=$('#master-power');
        power.setAttribute('aria-checked',String(on));
        power.title=on?'关闭书页之间':'开启书页之间';
        const status=on?(d.connected?(cfg.storageMode==='local'?'本机 SQLite':'存档已连接'):'未连接')+' · '+(engine.enabled()?'已启用':'已暂停'):'书页之间已关闭';
        el.textContent=status;el.title=status;
        el.classList.toggle('ready',on&&d.connected);
        const drawerStatus=$('#drawer-connection');
        if(drawerStatus){
            drawerStatus.textContent=status;
            drawerStatus.title=status;
            drawerStatus.dataset.ready=String(on&&d.connected);
        }
        $('#warning').textContent=d.error||d.held||'';
    }
    $('#master-power').addEventListener('click',()=>{
        engine.setMaster(cfg.masterEnabled===false);
        refreshPreview?.();
        indicators();
        lastState='';
        if(tab!==6&&tab!==7)render();
    },{signal:ctl.signal});
    const renderedMemories=new WeakMap();
    const allEvents=()=>[...engine.data.events,...(engine.data.archived||[])].sort((a,b)=>a.floor-b.floor);
    function editView(e){
        const field=(key,label,value,max)=>'<label class="field"><span>'+label+'</span><input data-revision="'+key+'" maxlength="'+max+'" value="'+html(value||'')+'"></label>';
        const button=(action,label)=>'<button type="button" class="action" data-memory="'+action+'">'+label+'</button>';
        const history=(e.revisions||[]).map(({floor,actor,before})=>'<p class="wrap">#'+html(floor)+' · '+html(actor)+' 前　'+
            html([before.title,before.place,before.summary,before.people.join('、'),before.inactive?'已失效':''].filter(Boolean).join(' · '))+'</p>').join('');
        return '<div class="form">'+field('title','标题',e.title,45)+field('place','地点',e.place,48)+
            field('people','参与',e.people.join('、'),256)+field('knownBy','知情',e.knownBy.join('、'),256)+
            '<label class="field full"><span>摘要</span><textarea data-revision="summary" maxlength="'+summaryLimit+'" rows="3">'+html(e.summary)+'</textarea></label></div>'+
            '<div class="actions">'+button('save','保存')+button('toggle',e.inactive?'恢复召回':'标为失效')+
            (history?button('restore','恢复上一版'):'')+'</div>'+history;
    }
    function eventsView(){
        const kind=currentSection();
        const list=allEvents().filter(e=>(kind==='全部'||kind===memoryGroup(e.kind))&&[
            e.place,e.title,e.summary,e.kind,e.floor,
            ...(Array.isArray(e.people)?e.people:[]),...(Array.isArray(e.knownBy)?e.knownBy:[])
        ].join(' ').includes(search.trim())).reverse();
        return '<div class="result-count"><small>'+(list.length?list.length+' 件事':search.trim()?'没有匹配的记忆':'暂无记忆')+'</small></div>'+list.slice(0,count).map(e=>{
            const line=segments(context().chat[e.floor]?.mes)[e.part-1]?.text;
            const people=Array.isArray(e.people)?e.people:[],knownBy=Array.isArray(e.knownBy)?e.knownBy:[];
            const shared=knownBy.length===people.length&&knownBy.every(name=>people.includes(name));
            const parties=people.length?(shared?'参与并知情 ':'参与 ')+html(people.join('、')):'';
            const audience=shared&&knownBy.length?'':'知情 '+html(knownBy.join('、')||'未确认');
            return '<article class="memory-row row">'+
                '<div class="memory-head"><span class="floor-no">#'+html(String(e.floor))+'</span><b class="wrap">'+html(e.title)+'</b>'+tag(e.kind+(e.inactive?' · 已失效':''))+'</div>'+
                (e.summary&&e.summary!==e.title?'<p class="wrap">'+html(e.summary)+'</p>':'')+
                (e.clarification?'<p class="wrap">后续 · #'+html(String(e.clarification.floor))+'　'+html(e.clarification.quote)+'</p>':'')+
                '<small class="memory-context wrap">'+[html(e.place),parties,audience,e.correctedAt?'已修正 · #'+html(String(e.correctedAt)):''].filter(Boolean).join('　')+'</small>'+
                '<details class="source-details memory-editor" data-event="'+html(e.id)+'"><summary>原文与修正'+(e.revisions?' · 查看改动':'')+'</summary><p class="wrap">'+html(line?.includes(e.quote)?line:'当前回复已改变')+'</p></details></article>';
        }).join('')+(list.length>count?'<div class="actions">'+act('more','查看更多')+'</div>':'');
    }
    pane.addEventListener('toggle',ev=>{
        const panel=ev.target,event=renderedMemories.get(panel);
        if(event&&panel.open&&!panel.querySelector('[data-revision]'))panel.insertAdjacentHTML('beforeend',editView(event));
    },{capture:true,signal:ctl.signal});
    function bindEvents(){
        const data=new Map(allEvents().map(e=>[e.id,e]));
        for(const panel of pane.querySelectorAll('[data-event]'))renderedMemories.set(panel,data.get(panel.dataset.event));
    }
    function refreshEvents(){
        $('#result').innerHTML=eventsView();
        bindEvents();
    }
    function settings(){
        const progressMode=normalizeProgressMode(cfg.progress);
        const source='<div class="form" data-source>'+sourceHtml(context(),engine)+'</div>';
        const themePicker='<fieldset class="quick-mode-group"><legend>主题</legend><div class="theme-picker">'+
            [['auto','跟随系统'],['light','浅色'],['dark','深色']].map(([value,label])=>
                '<label class="theme-choice"><input type="radio" name="theme" value="'+value+'"'+(value===cfg.theme?' checked':'')+'>'+label+'</label>'
            ).join('')+'</div></fieldset>';
        const appearance=themePicker+'<div id="quick-settings" class="quick-settings">'+quickSettingsHtml(cfg.quick)+'</div>'+
            '<div class="form pet-form"><label class="field"><span>大小</span><input type="range" min="52" max="148" name="size" value="'+Number(cfg.size)+'"></label>'+
            '<label class="field"><span>任务气泡</span><select name="progress">'+option('off',progressMode,'关闭')+option('small',progressMode,'小')+option('standard',progressMode,'标准')+'</select></label>'+
            '<label class="check full"><input name="still" type="checkbox" '+(cfg.still?'checked':'')+'>静止模式</label></div>';
        const form=(id,content)=>'<form class="settings-group" id="'+id+'">'+content+
            '<div class="actions settings-submit"><button class="action primary" type="submit">保存设置</button><output></output></div></form>';
        return '<div class="settings-stack"><div class="settings-group" data-assignments>'+assignmentsHtml(cfg)+'</div>'+
            '<div class="settings-group" data-schemes>'+schemesHtml(cfg,engine.schemeKeys)+'</div>'+
            form('prefs',source)+form('appearance',appearance)+templatePanel(context(),engine)+backupHtml(cfg)+'</div>';
    }
    function showSetting(){
        const buttons=[...pane.querySelectorAll('[data-sub]')];
        const panels=pane.querySelectorAll('.settings-stack>.settings-group');
        for(const [i,btn] of buttons.entries()){
            const selected=btn.dataset.sub===currentSection();
            btn.setAttribute('aria-pressed',String(selected));
            panels[i].hidden=!selected;
        }
        prepareTemplate();
        prepareBackups();
    }
    function switchSection(name){
        navigation.select(tab,name);
        count=36;
        if(tab===6)showSetting();
        else render();
        $('main').scrollTop=0;
        pane.querySelector('[data-sub][aria-pressed=true]')?.focus({preventScroll:true});
    }
    function showPerson(name){
        refreshBubbles();
        sheet.show(name,engine.data,pictures());
        void engine.loadPowers();
    }
    function render(){
        indicators();
        if(tab===1&&currentSection()==='重新总结'){
            if(pane.dataset.view!=='replay'){
                pane.dataset.view='replay';
                pane.innerHTML='<h2>记忆</h2>'+sectionNav(1,'重新总结');
            }
            replay.open();return;
        }
        if(tab===7){pane.dataset.view='library';void library.open();return;}
        const d=engine.data,rows=Array.isArray(d.rows)?d.rows:[],active=new Set((Array.isArray(d.active)?d.active:[]).map(r=>r.id));
        let content='';
        if(tab===0)content=overviewHtml({data:d,enabled:engine.enabled(),master:cfg.masterEnabled!==false});
        if(tab===1)content='<div class="search-bar"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg><input type="search" id="find" aria-label="搜索记忆" placeholder="人物、地点、事件、楼层" value="'+html(search)+'"></div><div id="result">'+eventsView()+'</div>';
        const section=currentSection();
        if(tab===2){
            const spec=engine.template();
            content=section==='自定义'?sheetPanel(engine.workshop,d):section==='世界动态'?worldPage(d.active,engine.era(),d.events,d.state,spec):
                section==='物品'?inventoryHtml(d.state,spec):stateHtml(d.state,section,context().name1,spec.version===2?spec:spec.base,d.active);
        }
        if(tab===3)content=branchPage(rows,active,section,engine.enabled(),count);
        if(tab===4)content=section==='本轮注入'?
            info(d.preview||'暂无注入'):
            '<div class="plain-block">'+html(d.capture||'等待酒馆组装')+'</div><p class="catalog-line wrap">'+html(d.catalog||'')+'</p>';
        if(tab===5)content=taskPage(engine.tasks,{...labels,modules:'模块设计',retrieval:'记忆检索'},section)+
            (section==='全部'&&d.indexing?info(d.indexing):'');
        if(tab===6)content=settings();
        if(tab===8)content=logPage(engine.log.list(section));

        const markup=(tab===0?'':'<h2>'+html(pages[tab][0])+'</h2>')+sectionNav(tab,section)+content;
        // A task update shouldn't collapse a profile or reset where the reader stopped.
        const view=JSON.stringify([tab,section]);
        const floor=d.active.at(-1)?.floor??0;
        sheet.refresh(d,pictures());
        if(tab===2&&pane.dataset.view===view&&lastState===markup&&floor===lastFloor)return;
        lastState=tab===2?markup:'';
        lastFloor=floor;
        if([1,2,3,8].includes(tab)&&pane.dataset.view===view){
            const tree=document.createElement('template');
            tree.innerHTML=markup;
            const folds=new Map([...pane.querySelectorAll('[data-fold]')].map(el=>[el.dataset.fold,el.open]));
            for(const el of tree.content.querySelectorAll('[data-fold]')){
                if(folds.has(el.dataset.fold))el.open=folds.get(el.dataset.fold);
            }
            const top=$('main').scrollTop;
            pane.replaceChildren(tree.content);
            $('main').scrollTop=top;
        }else pane.innerHTML=markup;
        pane.dataset.view=view;
        if(tab===1)bindEvents();
        if(tab===6)showSetting();
        if(tab===2){
            refreshBubbles();
            void loadProfiles(pane,pictures());
        }
    }
    function page(i,{focusMain=false}={}){
        if(!Number.isInteger(i)||i<0||i>=pages.length)return;
        navigation.select(i);
        tab=navigation.tab;count=36;
        if(drawerOpen)setDrawer(false,{restoreFocus:false});
        navToggle.setAttribute('aria-label','打开书页目录，当前页面为'+pages[i][0]);
        for(const el of root.querySelectorAll('nav button[data-page]'))el.setAttribute('aria-current',String(Number(el.dataset.page)===i));
        $('main').scrollTop=0;
        render();
        if(focusMain){
            const heading=pane.querySelector('h2');
            if(heading){
                heading.tabIndex=-1;
                heading.focus({preventScroll:true});
            }
        }
    }
    function openDialog(i=navigation.tab){
        refreshCardIdentity();
        page(i);
        frame.open();
        if(engine.current())void engine.refresh().then(()=>{if(ctl.signal.aborted)return;engine.ensureAutoEnable();if(dialog.open&&tab!==6&&tab!==7)render();});
    }
    draw=mountPet($('#pet'),engine,()=>openDialog(),ctl.signal,quick);
    root.addEventListener('click',async e=>{
        const button=e.target.closest?.('button');
        if(button?.dataset.navScrim!==undefined){
            e.preventDefault();
            setDrawer(false,{restoreFocus:true});
            return;
        }
        if(button?.dataset.navClose!==undefined){
            setDrawer(false,{restoreFocus:true});
            return;
        }
        if(button?.id==='nav-toggle'){
            setDrawer(!drawerOpen,{restoreFocus:true});
            return;
        }
        if(!button)return;
        if(tab===7&&(button.dataset.page!==undefined||button.id==='close')&&!library.leave())return;
        if(button.dataset.page!==undefined){
            const fromDrawer=!!button.closest('#nav-drawer');
            page(Number(button.dataset.page),{focusMain:fromDrawer});
            return;
        }
        if(button.hasAttribute('data-edit-card')){page(6);switchSection('卡片模板');return;}
        if(button.dataset.sub){
            switchSection(button.dataset.sub);return;
        }
        if(button.dataset.memory){
            const panel=button.closest('[data-event]'),event=renderedMemories.get(panel);
            if(!event)return;
            const values=Object.fromEntries([...panel.querySelectorAll('[data-revision]')].map(x=>[x.dataset.revision,x.value]));
            button.disabled=true;
            try{
                await engine.editEvent(event,button.dataset.memory,values);
                if(tab===1)refreshEvents();
            }catch(e){engine.fail(e);}
            finally{button.disabled=false;}
            return;
        }
        if(button.dataset.removePerson){
            e.preventDefault();e.stopPropagation();
            const who=button.dataset.removePerson;
            if(!confirm('从当前存档删除人物「'+who+'」？（只影响当前分支，后续再次出场会重新记录）'))return;
            button.disabled=true;
            try{await engine.removePerson(who);sheet.close();lastState='';render();}
            catch(err){engine.fail(err);}
            finally{button.disabled=false;}
            return;
        }
        if(button.dataset.removeItem){
            e.preventDefault();e.stopPropagation();
            let target;
            try{target=JSON.parse(button.dataset.removeItem);}catch{return;}
            const label=target.childName||target.name||'该物品';
            if(!confirm('从随身物品中删除「'+label+'」？'))return;
            button.disabled=true;
            try{await engine.removeItem(target);lastState='';render();}
            catch(err){engine.fail(err);}
            finally{button.disabled=false;}
            return;
        }
        if(button.dataset.removeWorld!==undefined){
            e.preventDefault();e.stopPropagation();
            const floor=Number(button.dataset.removeWorld);
            const {worldPerson:person,worldThread:thread}=button.dataset;
            if(!confirm('从当前分支删除这条动向及其此前进展？'))return;
            button.disabled=true;
            try{await engine.removeWorld({floor,person,thread});lastState='';render();}
            catch(err){engine.fail(err);}
            finally{button.disabled=false;}
            return;
        }
        if(button.dataset.person){showPerson(button.dataset.person);return;}
        if(button.dataset.picture==='avatar'){
            const profile=button.closest('[data-profile]');
            openPicture({name:profile.dataset.profile,player:profile.hasAttribute('data-player')},button);
            return;
        }
        const quickAction=button.dataset.quickAction;
        if(quickAction){
            const id=button.dataset.quickId;
            if(quickAction==='add')cfg.quick.items=addQuickItem(cfg.quick,id);
            if(quickAction==='remove')cfg.quick.items=removeQuickItem(cfg.quick,id);
            if(quickAction==='up'||quickAction==='down')cfg.quick.items=moveQuickItem(cfg.quick,id,quickAction==='up'?-1:1);
            engine.saved();
            const box=$('#quick-settings');
            if(box)box.innerHTML=quickSettingsHtml(cfg.quick);
            draw?.();
            return;
        }
        if(button.id==='close')frame.close();
        const a=button.dataset.act;
        if(a==='toggle'){
            if(!engine.enabled()){
                if(!engine.current()||!engine.data.connected)return engine.fail(Error('请先打开聊天，等待存档连接'));
                if(!engine.configured())return page(6);
            }
            engine.cancel();
            engine.activateScope(!engine.enabled());
            refreshPreview?.();
            render();
            if(engine.enabled())void engine.recover();
        }
        if(a==='more'){count+=36;render();}
        if(a==='copy-log'||a==='copy-diagnostic'){
            const text=a==='copy-log'?logText(engine.log.list(currentSection())):diagnosticText(engine);
            await copyReport(button,text);
            return;
        }
        if(a==='clear-log'){
            if(confirm('清空当前聊天的全部运行日志？不会删除记忆、聊天或存档。')){
                engine.log.clear();
                render();
            }
            return;
        }
        if(a==='stop')engine.stop();
        if(a==='retry'){
            if(!engine.enabled())return engine.fail(Error('当前聊天未启用'));
            const i=context().chat.findLastIndex(m=>m.mes&&!m.is_hidden&&!m.is_system&&!m.is_user);
            if(i>=0&&confirm('将向已配置的模型请求本楼缺失的结果，继续？'))await engine.retry(i);
        }
        if(a?.startsWith('fill')&&confirm('只请求这个楼层缺少的结果，继续？')){
            button.disabled=true;
            try{await engine.retry(Number(a.slice(4)));}finally{if(dialog.open&&tab===3)render();}
        }
        if(a?.startsWith('fix')&&confirm('重新请求总结模型。核对成功后会替换这楼的事件，不改当前状态。')){
            await engine.retry(Number(a.slice(3)),true);render();
        }
    });
    root.addEventListener('input',e=>{
        if(e.target.id==='tree-scale')pane.querySelector('.story-tree').style.setProperty('--zoom',Number(e.target.value)/100);
        if(e.target.id==='find'){search=e.target.value;count=36;refreshEvents();}
        if(e.target.name==='size'){cfg.size=Number(e.target.value);draw();}
        if(e.target.name==='progress'){cfg.progress=normalizeProgressMode(e.target.value);draw();}
    });
    root.addEventListener('change',e=>{
        if(e.target.name==='theme')return saveTheme(e.target.value);
        if(e.target.name!=='quickMode')return;
        cfg.quick.mode=normalizeQuickConfig({...cfg.quick,mode:e.target.value}).mode;
        engine.saved();draw?.();
    });
    root.addEventListener('keydown',e=>{
        if(e.key!=='Tab'||!drawerOpen)return;
        const items=drawerFocusables();
        if(!items.length){e.preventDefault();return;}
        const first=items[0],last=items[items.length-1],active=root.activeElement;
        if(e.shiftKey&&(active===first||!navPanel.contains(active))){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&(active===last||!navPanel.contains(active))){e.preventDefault();first.focus();}
    });
    root.addEventListener('error',e=>{
        if(e.target?.tagName==='IMG'&&e.target.closest?.('.card-identity-avatar'))e.target.hidden=true;
    },true);
    root.addEventListener('click',async e=>{
        const button=e.target.closest?.('[data-detect-storage]');
        if(!button||button.disabled)return;
        const output=button.closest('form').querySelector('output');
        button.disabled=true;
        try{
            const next=await engine.detectStorage();
            if(next===cfg.storageMode){
                output.textContent=next==='server'?'酒馆存档已连接':'未安装服务端，继续用本机 SQLite';
                return;
            }
            const target=next==='server'?'酒馆服务端':'本机 SQLite';
            if(!confirm('下次刷新后切换到'+target+'？两边存档和密钥独立，原数据会保留。'))return;
            cfg.storageMode=next;
            engine.saved();
            output.textContent='已保存，当前任务结束后刷新页面即可切换';
        }catch(error){output.textContent=error.message;}
        finally{button.disabled=false;}
    });
    root.addEventListener('submit',e=>{
        const form=e.target;
        if(!['prefs','appearance'].includes(form.id))return;
        e.preventDefault();
        const data=new FormData(form);
        if(form.id==='prefs'){
            const override=(map,id,value)=>{
                if(!id)return;
                if(value)map[id]=value;
                else delete map[id];
            };
            if(data.has('rawScope')&&!engine.setRaw(data.get('rawScope'),data.get('semanticSource')==='raw')){
                form.querySelector('output').textContent='聊天已切换，请重新打开资料来源';
                return;
            }
            override(cfg.cardBooks??={},cardKey(context()),data.get('book'));
            cfg.historyTurns=Number(data.get('historyTurns'));
            syncCard();
            engine.saved();
            if(engine.ensureAutoEnable())void engine.recover();
            refreshPreview?.();
        }else{
            cfg.still=data.has('still');
            cfg.progress=normalizeProgressMode(data.get('progress'));
            saveTheme(data.get('theme'));
            draw(true);
        }
        form.querySelector('output').textContent='已保存';
    });
    let cardVersion='',connection=0;
    function syncCard(value){
        const era=engine.syncEra(value),book=engine.book();
        const next=JSON.stringify([engine.current(),era,book,cardKey(context())]);
        const changed=cardVersion!==next;
        cardVersion=next;
        if(changed||value)portraitVersion++;
        refreshCardIdentity();
        refreshBubbles();
        if(!dialog.open)return;
        if(tab===6){
            const panel=pane.querySelector('[data-template-card]');
            if(panel&&panel.dataset.templateCard!==cardKey(context())){
                render();
                return;
            }
            const source=pane.querySelector('[data-source]');
            if(source){
                const fresh=document.createElement('template');
                fresh.innerHTML=sourceHtml(context(),engine);
                if((source.querySelector('[name="rawScope"]')?.value||'')!==(engine.current()||'')){
                    source.replaceChildren(fresh.content);
                    return;
                }
                for(const select of source.querySelectorAll('select[name="book"]')){
                    const field=fresh.content.querySelector('[name="'+select.name+'"]');
                    select.options[0].text=field.options[0].text;
                }
            }
        }else if(tab===7){
            if(changed&&!library.dirty)render();
        }else if(changed||value){
            lastState='';
            render();
            if(tab===2)void engine.loadPowers();
        }
    }
    async function connect(){
        const version=++connection;
        syncCard();
        const {scope,cardKey:card}=pictures();
        const loaded=avatars.load([scope,card]);
        updatePictures();
        void loaded.then(ok=>{if(ok)updatePictures();}).catch(()=>{});
        if(!scope)return;
        await Promise.all([engine.refresh(),engine.secretsReady]);
        if(ctl.signal.aborted||version!==connection||scope!==engine.current())return;
        if(engine.ensureAutoEnable())refreshPreview?.();
        await engine.recover();
    }
    bindCardEvents(window,syncCard,ctl.signal);
    const {eventSource:bus,eventTypes:types}=context();
    const on=(key,f)=>{
        if(!types[key])return;
        const handler=(...args)=>f(...args);
        bus.on(types[key],handler);
        ctl.signal.addEventListener('abort',()=>bus.removeListener(types[key],handler),{once:true});
    };
    for(const event of ['MESSAGE_SENT','MESSAGE_RECEIVED','GENERATION_STARTED'])on(event,()=>syncCard());
    on('STREAM_TOKEN_RECEIVED',engine.stream);
    on('MESSAGE_RECEIVED',engine.receive);
    on('CHAT_COMPLETION_PROMPT_READY',engine.capture);
    on('CHAT_COMPLETION_SETTINGS_READY',engine.generationSettings);
    on('GENERATION_STOPPED',engine.stop);
    on('GENERATION_ENDED',engine.end);
    for(const k of ['MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED','CHAT_CHANGED'])on(k,()=>{
        if(k==='MESSAGE_DELETED')tail.deleted();
        else tail.reset();
        draw.reset?.();
        sheet.close();
        root.querySelector('.avatar-modal')?.close();
        engine.reset();search='';lastState='';
        if(dialog.open&&tab!==6&&(tab!==7||!library.dirty))page(navigation.tab);
        if(k==='CHAT_CHANGED'){
            scopeChanged();
            updateCardIdentity($('#current-card'),$('#drawer-card'),getCardIdentity(null));
            void connect();
        }else if(engine.current()){
            syncCard();
            void engine.refresh().then(()=>{if(!ctl.signal.aborted)engine.ensureAutoEnable();});
        }
    });
    void connect();
    globalThis.stStoryCoreRecall=engine.before;
    scopeChanged();
    teardown=()=>{
        frame.destroy();
        draw.reset?.();
        engine.reset();engine.closeStorage();ctl.abort();host.remove();
        if(globalThis.stStoryCoreRecall===engine.before){
            delete globalThis.stStoryCoreRecall;
            scopeChanged();
        }
    };
}
