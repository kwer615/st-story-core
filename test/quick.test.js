import test from 'node:test';
import assert from 'node:assert/strict';
import {
    LONG_PRESS_MS,DRAG_CANCEL_PX,HOVER_CLOSE_MS,DEFAULT_QUICK_CONFIG,
    normalizeQuickConfig,ensureQuickConfig,addQuickItem,removeQuickItem,moveQuickItem,
    summarizeState,quickViewHtml,quickSettingsHtml,mountQuick
} from '../lib/quick.js';
import {mountPet} from '../lib/pet.js';

class FakeClassList{
    constructor(){this.values=new Set();}
    toggle(name,force){
        const next=force===undefined?!this.values.has(name):!!force;
        if(next)this.values.add(name);else this.values.delete(name);
        return next;
    }
}

class FakeTarget{
    constructor(){this.listeners=new Map();}
    addEventListener(type,fn,options={}){
        if(options?.signal?.aborted)return;
        const rows=this.listeners.get(type)||[];
        rows.push({fn});
        this.listeners.set(type,rows);
        if(options?.signal)options.signal.addEventListener('abort',()=>this.removeEventListener(type,fn),{once:true});
    }
    removeEventListener(type,fn){
        const rows=this.listeners.get(type);
        if(!rows)return;
        const next=rows.filter(row=>row.fn!==fn);
        if(next.length)this.listeners.set(type,next);else this.listeners.delete(type);
    }
    dispatch(type,event={}){
        const evt={target:this,currentTarget:this,type,preventDefault(){},stopPropagation(){},...event};
        for(const {fn} of [...(this.listeners.get(type)||[])])fn(evt);
    }
    count(type){return (this.listeners.get(type)||[]).length;}
    get total(){let total=0;for(const rows of this.listeners.values())total+=rows.length;return total;}
}

class FakeElement extends FakeTarget{
    constructor(){
        super();
        this.style={};
        this.dataset={};
        this.classList=new FakeClassList();
        this.attributes=new Map();
        this.hidden=false;
        this.innerHTML='';
        this.firstElementChild={style:{}};
        this.offsetWidth=90;
        this.offsetHeight=90;
        this.rectLeft=100;
        this.rectTop=100;
        this.root={querySelector:()=>null};
    }
    getRootNode(){return this.root;}
    setAttribute(name,value){this.attributes.set(name,String(value));}
    getAttribute(name){return this.attributes.get(name);}
    contains(target){return target===this;}
    setPointerCapture(){}
    getBoundingClientRect(){
        const left=Number.parseFloat(this.style.left)||this.rectLeft;
        const top=Number.parseFloat(this.style.top)||this.rectTop;
        const width=Number.parseFloat(this.style.width)||this.offsetWidth;
        const height=Number.parseFloat(this.style.height)||this.offsetHeight;
        return {left,top,width,height,right:left+width,bottom:top+height};
    }
}

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const restoreGlobals=original=>{
    for(const [key,value] of Object.entries(original)){
        if(value===undefined)delete globalThis[key];else globalThis[key]=value;
    }
};

test('config defaults, normalization, add, remove and reorder',()=>{
    assert.equal(LONG_PRESS_MS,450);
    assert.equal(DRAG_CANCEL_PX,5);

    const config={keep:true};
    const quick=ensureQuickConfig(config);
    assert.equal(config.keep,true);
    assert.equal(quick.mode,'longpress');
    assert.deepEqual(quick.items,[...DEFAULT_QUICK_CONFIG.items]);

    assert.deepEqual(normalizeQuickConfig({mode:'hover',items:['tasks','bad','lead','tasks']}),{mode:'hover',items:['tasks','lead']});
    assert.deepEqual(normalizeQuickConfig({items:[]}).items,[]);
    assert.deepEqual(normalizeQuickConfig({items:['bad']}).items,[...DEFAULT_QUICK_CONFIG.items]);

    const current={mode:'paw',items:['lead','scene','tasks']};
    assert.deepEqual(moveQuickItem(current,'scene',-1),['scene','lead','tasks']);
    assert.deepEqual(moveQuickItem(current,'lead',-1),['lead','scene','tasks']);
    assert.deepEqual(removeQuickItem(current,'scene'),['lead','tasks']);
    assert.deepEqual(addQuickItem(current,'memory'),['lead','scene','tasks','memory']);
    assert.deepEqual(addQuickItem(current,'lead'),['lead','scene','tasks']);
});

test('quick menu uses only current state and escapes text',()=>{
    const state=[
        {type:'主角',name:'主角',field:'状态',value:'魂力充沛'},
        {type:'主角',name:'主角',field:'等级',value:'42级'},
        {type:'人物',name:'唐三',field:'在场',value:'是'},
        {type:'人物',name:'小舞',field:'在场',value:'是'},
        {type:'人物',name:'戴沐白',field:'在场',value:'否'},
        {type:'场景',name:'场景',field:'地点',value:'史莱克学院'},
        {type:'场景',name:'场景',field:'时间',value:'清晨'}
    ];
    const summary=summarizeState(state);
    assert.match(summary.lead,/魂力充沛/);
    assert.equal(summary.present,'唐三、小舞');
    assert.match(summary.scene,/史莱克学院/);
    assert.deepEqual(summarizeState([]),{lead:'暂无',present:'暂无',scene:'暂无'});

    const html=quickViewHtml(state,{mode:'longpress',items:['scene','memory','lead','tasks']});
    assert.ok(html.indexOf('data-quick-item="scene"')<html.indexOf('data-quick-item="memory"'));
    assert.ok(html.indexOf('data-quick-item="memory"')<html.indexOf('data-quick-item="lead"'));
    assert.ok(html.includes('史莱克学院'));
    assert.ok(html.includes('data-quick-page="1"'));
    assert.ok(html.includes('data-quick-page="5"'));
    assert.ok(!html.includes('戴沐白'));

    const escaped=quickViewHtml([{type:'主角',name:'主角',field:'状态',value:'<img src=x>'}],{items:['lead']});
    assert.ok(escaped.includes('&lt;img src=x&gt;'));
    assert.ok(!escaped.includes('<img src=x>'));
    assert.ok(quickViewHtml([],{items:[]}).includes('暂无快捷项'));
});

test('settings expose mode, add, remove and ordering controls',()=>{
    const html=quickSettingsHtml({mode:'hover',items:['memory','lead']});
    assert.match(html,/name="quickMode" value="hover" checked/);
    assert.ok(html.includes('data-quick-action="remove" data-quick-id="memory"'));
    assert.ok(html.includes('data-quick-action="add" data-quick-id="scene"'));
    assert.ok(html.includes('data-quick-action="up" data-quick-id="lead"'));
});

test('quick mount stays in viewport, opens pages, closes outside and cleans up',async()=>{
    const original={innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight,window:globalThis.window,document:globalThis.document,visualViewport:globalThis.visualViewport};
    const doc=new FakeTarget(),win=new FakeTarget();
    globalThis.innerWidth=320;globalThis.innerHeight=480;
    globalThis.document=doc;globalThis.window=win;delete globalThis.visualViewport;
    try{
        const paw=new FakeElement(),menu=new FakeElement(),bubble=new FakeElement(),pet=new FakeElement();
        paw.hidden=true;paw.offsetWidth=40;paw.offsetHeight=40;menu.hidden=true;menu.offsetWidth=280;menu.offsetHeight=180;bubble.hidden=true;
        const engine={config:{quick:{mode:'paw',items:['lead','memory']}},data:{state:[{type:'主角',name:'主角',field:'状态',value:'魂力充沛'}]}};
        const pages=[],controller=new AbortController();
        const quick=mountQuick({
            paw,menu,bubble,engine,signal:controller.signal,openPage:page=>pages.push(page),
            getPetRect:()=>({left:260,top:420,width:44,height:44,right:304,bottom:464})
        });

        assert.equal(paw.hidden,false);
        assert.equal(menu.hidden,true);
        assert.equal(doc.total,0);
        paw.dispatch('click');
        assert.equal(menu.hidden,false);
        assert.equal(paw.getAttribute('aria-expanded'),'true');
        assert.ok(menu.innerHTML.includes('魂力充沛'));
        assert.equal(doc.count('pointerdown'),1);
        const left=Number.parseFloat(menu.style.left),top=Number.parseFloat(menu.style.top);
        assert.ok(left>=8&&top>=8&&left+menu.offsetWidth<=312&&top+menu.offsetHeight<=472);

        menu.dispatch('click',{target:{closest:selector=>selector==='[data-quick-page]'?{dataset:{quickPage:'1'}}:null}});
        assert.deepEqual(pages,[1]);
        assert.equal(menu.hidden,true);
        assert.equal(menu.innerHTML,'');
        assert.equal(doc.total,0);

        engine.config.quick.mode='hover';
        quick.sync();
        assert.equal(paw.hidden,true);
        quick.open();
        quick.scheduleClose();
        quick.cancelClose();
        await wait(HOVER_CLOSE_MS+30);
        assert.equal(quick.isOpen(),true);
        doc.dispatch('pointerdown',{button:0,composedPath:()=>[pet]});
        assert.equal(quick.isOpen(),false);

        quick.open();
        quick.scheduleClose();
        controller.abort();
        assert.equal(menu.hidden,true);
        assert.equal(menu.innerHTML,'');
        assert.equal(paw.hidden,true);
        assert.equal(paw.total+menu.total+win.total+doc.total,0);
    }finally{
        restoreGlobals(original);
    }
});

test('a narrow quick menu avoids the pet and bubble and releases its height limit after resize',t=>{
    const original={innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight,window:globalThis.window,document:globalThis.document};
    const controller=new AbortController();
    t.after(()=>{controller.abort();restoreGlobals(original);});
    globalThis.innerWidth=390;globalThis.innerHeight=844;
    globalThis.window=new FakeTarget();globalThis.document=new FakeTarget();
    const paw=new FakeElement(),menu=new FakeElement(),bubble=new FakeElement();
    paw.offsetWidth=paw.offsetHeight=40;
    menu.offsetWidth=296;menu.offsetHeight=460;
    bubble.rectLeft=243;bubble.rectTop=425;bubble.offsetWidth=139;bubble.offsetHeight=34;
    const quick=mountQuick({
        paw,menu,bubble,engine:{config:{quick:{mode:'paw'}},data:{connected:true}},signal:controller.signal,
        getPetRect:()=>({left:265,top:467,right:377,bottom:579,width:112,height:112})
    });
    quick.open();
    assert.equal(menu.style.top,'8px');
    assert.equal(menu.style.maxHeight,'409px');
    globalThis.innerWidth=900;
    quick.sync();
    assert.equal(menu.style.maxHeight,'');
    assert.ok(menu.getBoundingClientRect().left>paw.getBoundingClientRect().right);
});

test('pet gestures keep click, cancel long press on 5px drag and clean timers',async()=>{
    const original={innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight,window:globalThis.window,matchMedia:globalThis.matchMedia};
    const win=new FakeTarget(),motion=new FakeTarget();
    globalThis.innerWidth=800;globalThis.innerHeight=600;globalThis.window=win;
    globalThis.matchMedia=()=>({matches:true,addEventListener:(...args)=>motion.addEventListener(...args)});
    try{
        const el=new FakeElement();
        const calls={open:0,saved:0,quickOpen:0,quickClose:0,schedule:0,reset:0};
        const engine={
            config:{size:90,x:.9,y:.5,still:true,progress:'off',quick:{mode:'longpress',items:[]}},
            finished:0,action:'idle',tasks:[],data:{error:false,state:[]},
            current:()=> 'scope',
            saved(){calls.saved++;}
        };
        const quick={
            open(){calls.quickOpen++;},close(){calls.quickClose++;},
            scheduleClose(){calls.schedule++;},cancelClose(){},
            sync(){},reset(){calls.reset++;}
        };
        const controller=new AbortController();
        mountPet(el,engine,()=>calls.open++,controller.signal,quick);

        el.dispatch('pointerdown',{button:0,isPrimary:true,pointerId:1,clientX:200,clientY:200});
        el.dispatch('pointerup',{isPrimary:true,pointerId:1});
        assert.equal(calls.open,1);
        assert.equal(calls.quickClose,1);

        el.dispatch('pointerdown',{button:2,isPrimary:true,pointerId:2,clientX:200,clientY:200});
        el.dispatch('pointerup',{isPrimary:true,pointerId:2});
        assert.equal(calls.open,1);

        el.dispatch('pointerdown',{button:0,isPrimary:true,pointerId:3,clientX:200,clientY:200});
        el.dispatch('pointermove',{isPrimary:true,pointerId:3,clientX:205,clientY:200});
        el.dispatch('pointerup',{isPrimary:true,pointerId:3});
        assert.equal(calls.saved,1);
        assert.equal(calls.quickOpen,0);
        assert.equal(calls.open,1);

        el.dispatch('pointerdown',{button:0,isPrimary:true,pointerId:4,clientX:220,clientY:220});
        await wait(LONG_PRESS_MS+30);
        assert.equal(calls.quickOpen,1);
        el.dispatch('pointerup',{isPrimary:true,pointerId:4});
        assert.equal(calls.open,1);

        engine.config.quick.mode='hover';
        el.dispatch('pointerenter',{pointerType:'mouse'});
        el.dispatch('pointerleave',{pointerType:'mouse'});
        assert.equal(calls.quickOpen,2);
        assert.equal(calls.schedule,1);
        el.dispatch('pointerenter',{pointerType:'touch'});
        assert.equal(calls.quickOpen,2);

        el.dispatch('pointerdown',{button:0,isPrimary:true,pointerId:5,clientX:220,clientY:220});
        controller.abort();
        assert.equal(el.total+win.total+motion.total,0);
        await wait(LONG_PRESS_MS+30);
        assert.equal(calls.quickOpen,2);
    }finally{
        restoreGlobals(original);
    }
});
