import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeTheme,resolveTheme,toggleTheme,themeToggleMeta} from '../lib/theme.js';
import {createEngine} from '../lib/engine.js';
import {mountPet} from '../lib/pet.js';

test('theme values are strict and invalid preferences follow the system',()=>{
    for(const v of ['auto','light','dark'])assert.equal(normalizeTheme(v),v);
    for(const v of [undefined,null,false,0,'','Dark',' dark ',['light'],{},'system']){
        assert.equal(normalizeTheme(v),'auto');
        assert.equal(resolveTheme(v,true),'dark');
        assert.equal(resolveTheme(v,false),'light');
    }
});

test('theme toggle always inverts the effective color scheme into an explicit choice',()=>{
    for(const dark of [true,false]){
        for(const mode of ['auto','light','dark']){
            const expected=mode==='auto'?(dark?'dark':'light'):mode;
            assert.equal(resolveTheme(mode,dark),expected);
            const next=toggleTheme(mode,dark);
            assert.equal(next,expected==='dark'?'light':'dark');
            assert.equal(resolveTheme(next,!dark),next);
        }
    }
});

test('toggle labels describe the next action while pressed describes the current theme',()=>{
    assert.deepEqual(themeToggleMeta('light'),{label:'切换到深色模式',pressed:false});
    assert.deepEqual(themeToggleMeta('dark'),{label:'切换到浅色模式',pressed:true});
});

test('engine initializes new, legacy and malformed theme preferences in place',()=>{
    const extensionSettings={};
    const load=()=>createEngine(()=>({extensionSettings}),()=>{}).config;
    assert.equal(load().theme,'auto');
    for(const [initial,expected] of [[{},'auto'],[{theme:1},'auto'],[{theme:'dark'},'dark'],[{theme:'light'},'light']]){
        const old={...initial,profiles:{memory:{model:'test'}},era:'D3',size:82,custom:{keep:true}};
        const before=structuredClone(old);
        extensionSettings.st_story_core=old;
        assert.equal(load(),old);
        assert.deepEqual(old,{...before,theme:expected});
    }
});

test('both theme palettes define the shared tokens and the sprite and controls have matching selectors',()=>{
    const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
    const light=css.match(/:host\s*\{([^}]+)\}/)[1];
    const dark=css.match(/:host\(\[data-theme="dark"\]\)\s*\{([^}]+)\}/)[1];
    assert.match(light,/color-scheme:\s*light/);
    assert.match(dark,/color-scheme:\s*dark/);
    const tokens=s=>new Map([...s.matchAll(/--([\w-]+):\s*([^;]+)/g)].map(([,key,value])=>[key,value]));
    const a=tokens(light),b=tokens(dark);
    for(const key of ['bg','surface','text','text-secondary','text-muted','input-bg','border','accent','btn-primary-bg','btn-primary-text','backdrop','shadow-pet']){
        assert.ok(a.has(key)&&b.has(key),key);
        assert.notEqual(a.get(key),b.get(key),key);
    }
    for(const selector of ['#theme-toggle .icon-sun',':host([data-theme="dark"]) #theme-toggle .icon-moon',
        ':host([data-theme="dark"]) #theme-toggle .icon-sun','.theme-picker','.theme-choice:has(input:checked)',
        '#pet[data-still="true"] .sprite','#pet.is-dragging','prefers-reduced-motion: reduce',
        ...['idle','reading','writing','done'].map(mode=>'#pet[data-motion="'+mode+'"] .sprite')]){
        assert.ok(css.includes(selector),selector);
    }
});

function petFixture(t){
    const motion=Object.assign(new EventTarget(),{matches:false});
    const previous={};
    for(const [key,value] of Object.entries({window:new EventTarget(),innerWidth:800,innerHeight:600,matchMedia:()=>motion})){
        previous[key]=Object.getOwnPropertyDescriptor(globalThis,key);
        globalThis[key]=value;
    }
    const ctl=new AbortController();
    t.after(()=>{
        ctl.abort();
        for(const [key,descriptor] of Object.entries(previous)){
            if(descriptor)Object.defineProperty(globalThis,key,descriptor);
            else delete globalThis[key];
        }
    });
    const classes=new Set(),icon={style:{}};
    const el=Object.assign(new EventTarget(),{
        style:{},dataset:{},firstElementChild:icon,offsetWidth:90,offsetHeight:90,
        classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name)},
        getBoundingClientRect:()=>({left:50,top:80}),setPointerCapture(){}
    });
    const engine={config:{quick:{mode:'paw'}},data:{},action:'idle',finished:0,saved(){}};
    const draw=mountPet(el,engine,()=>{},ctl.signal);
    const pointer=(type,x=50)=>el.dispatchEvent(Object.assign(new Event(type),{button:0,isPrimary:true,pointerId:1,clientX:x,clientY:80}));
    return {el,icon,classes,engine,motion,draw,pointer,ctl};
}

test('pet freezes and resumes in the same action for either source of reduced motion',t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const {el,icon,motion,engine,draw}=petFixture(t);
    assert.equal(el.dataset.still,'false');
    engine.config.still=true;
    draw();
    assert.equal(el.dataset.still,'true');
    motion.matches=true;
    engine.config.still=false;
    motion.dispatchEvent(new Event('change'));
    assert.equal(el.dataset.still,'true');
    t.mock.timers.tick(2600);
    assert.equal(icon.style.backgroundPosition,'0% 0%');
    motion.matches=false;
    motion.dispatchEvent(new Event('change'));
    assert.equal(el.dataset.still,'false');
    t.mock.timers.tick(2600);
    assert.notEqual(icon.style.backgroundPosition,'0% 0%');
});

test('drag styling begins at the movement threshold and clears on release, cancellation, reset and teardown',t=>{
    const {classes,pointer,draw,ctl}=petFixture(t);
    for(const finish of [()=>pointer('pointerup'),()=>pointer('pointercancel'),draw.reset,()=>ctl.abort()]){
        pointer('pointerdown');
        pointer('pointermove',54);
        assert.equal(classes.has('is-dragging'),false);
        pointer('pointermove',55);
        assert.equal(classes.has('is-dragging'),true);
        finish();
        assert.equal(classes.has('is-dragging'),false);
    }
});

test('all 16 sprite frames use the requested exposure times and celebration returns to idle',t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const {engine,draw,el,icon}=petFixture(t);
    for(const [mode,frames] of Object.entries({
        idle:[[0,2600],[1,85],[2,115],[1,80],[0,1400],[3,1350],[0,950],[2,420],[0,1100]],
        reading:[[4,420],[5,160],[6,190],[7,480],[4,220]],
        writing:[[8,190],[9,180],[10,210],[9,150],[10,190],[11,440]],
        done:[[12,160],[13,115],[14,340],[13,130],[15,360],[15,360]]
    })){
        engine.action=mode==='done'?'idle':mode;
        if(mode==='done')engine.finished++;
        draw();
        for(const [pos,ms] of frames){
            const point=(pos%4*100/3)+'% '+(Math.floor(pos/4)*100/3)+'%';
            assert.equal(el.dataset.motion,mode);
            assert.equal(icon.style.backgroundPosition,point);
            t.mock.timers.tick(ms-1);
            assert.equal(icon.style.backgroundPosition,point);
            t.mock.timers.tick(1);
        }
    }
    assert.equal(el.dataset.motion,'idle');
    assert.equal(icon.style.backgroundPosition,'0% 0%');
});
