import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from './support/card-script.js';
import {lineage,describeStateParts} from '../lib/ledger.js';
import {plotScene,projectPlot,directPlot} from '../lib/plot-window.js';
import {worldRows} from '../lib/recall.js';
import {locateStory} from '../lib/timeline.js';
import {calendarStamp,sceneTime,storyDays} from '../lib/story-days.js';
import {nearbyPlot} from '../lib/plot-panel.js';

const date=d=>'联邦历9年3月'+d+'日';
test('状态向正文提供场景事实，历史定位码只留在存档供脚本校验',()=>{
    const state=['时间','剧情编号'].map((field,i)=>({type:'场景',name:'场景',field,value:[date(14),'D3·099#2'][i]}));
    const {fields,text}=describeStateParts(state);
    assert.deepEqual(fields,['场景·时间 '+date(14)]);
    assert.doesNotMatch(text,/099|剧情编号/);
    assert.equal(state[1].value,'D3·099#2');
    assert.match(describeStateParts([{...state[1],value:'支线'}]).text,/支线/);
});
const entry=(d,i)=>({
    world:'测试书',disable:true,constant:false,comment:'D3|剧情|00'+(i+1)+'|路标'+(i+1),
    content:'1. ('+date(d)+'·'+(i===0?'山村旧钟楼':'星光广场')+') '+(i===0?'钟楼的木门被重新漆过。':'第'+(i+1)+'段的正文字样。')
});
const entries=[11,12,13,14,14,15,16].map(entry);
entries.push({...entry(14,7),comment:'D2|剧情|004|另一卷'});
const scene={时间:date(14),地点:'星光广场'};
const codes=['D3·003','D3·004','D3·005','D3·006'];
const reference=s=>directPlot(locateStory(worldRows({entries},'D3',true),s),s);

test('Existing save clock, scene preview and elapsed days agree despite spaces, floor labels and a future reminder',()=>{
    const expected=calendarStamp(date(14));
    for(const time of ['联邦历 9年 3月14日（明日：3月15日 东海学院新生报到日）','#16 联邦历 9年 3月14日',
        '联邦历　九 年　 三 月 十四 日','联邦历 ９ 年 ０３ 月 １４ 号','联邦历\u00a09年\u202f3月\u00a014日 上午']){
        const stamp=calendarStamp(time);
        assert.equal(stamp?.day,expected.day,time);
        assert.equal(stamp.before,'联邦历');
        assert.equal(stamp.explicit,true);
        assert.equal(sceneTime('次日清晨',time),'联邦历9年3月15日 清晨');
        const days=storyDays();
        days(date(13));
        assert.equal(days(time),1);
        const current={...scene,时间:time};
        const view=nearbyPlot(worldRows({entries},'D3',true),current);
        assert.equal(view.nodes[view.anchor].distance,0);
        assert.deepEqual(reference(current).map(s=>s.code),codes);
        assert.equal(view.scene.时间,time);
    }
    assert.equal(calendarStamp('联邦历 9年 2月 29日'),null);
    assert.equal(calendarStamp('9年\n3月14日').year,null);
    assert.equal(sceneTime('联邦历 1月 2日','联邦历 9年 12月31日'),'联邦历10年1月2日');
});
test('An undated gap between two equally near dates keeps both sides, without saying either is today',()=>{
    const book={entries:[9,10,11,13,14,15].map(entry)};
    const current={时间:'联邦历 9年 3月12日（明天：3月13日）',地点:'旅店'};
    const route=locateStory(worldRows(book,'D3',true),current);
    const direct=directPlot(route,current);
    assert.deepEqual(direct.map(s=>s.code),['D3·002','D3·003','D3·004','D3·005']);
    assert.doesNotMatch(direct.map(s=>s.text).join(''),/同日|对应场景/);
    assert.ok(!route.current);
});

test('Shared days expand across chapters, including a detour, without crossing editions or changing the book',()=>{
    const sections=reference({...scene,剧情编号:'支线'});
    assert.deepEqual(sections.map(p=>p.code),codes);
    const source=structuredClone(entries);
    const payload={characterLore:[...source],chatLore:[{...source[2],world:'个人记忆'}]};
    const sent=projectPlot(payload,'测试书',sections);
    assert.equal(sent.size,4);
    assert.deepEqual(source,entries);
    assert.equal(payload.chatLore[0].disable,true);
    assert.deepEqual(payload.characterLore.filter(e=>e.constant&&!e.disable&&e.ignoreBudget).map(e=>e.content),sections.map(p=>p.text));
    assert.equal(reference({时间:date(10)}).length,2);
    assert.equal(reference({时间:date(20)}).at(-1).code,'D3·007');
});
test('Fresh scene headers and the card clock work while state is missing or still being written',()=>{
    const ctx={chatMetadata:{variables:{douluo_state:{time:date(11),location:'山村旧钟楼'}}},chat:[]};
    const old=plotScene(ctx,[]);
    assert.equal(old.时间,date(11));
    ctx.chat.push({mes:'<douluo_scene time="'+date(14)+'" location="星光广场" />我在等人。'});
    const rows=Object.entries(old).map(([field,value])=>({type:'场景',field,value}));
    assert.deepEqual(plotScene(ctx,rows,0,true),scene);
    assert.deepEqual(plotScene(ctx,rows,0,false),old);
    ctx.chat.push({is_hidden:true,mes:'<douluo_scene time="'+date(16)+'" />'});
    assert.deepEqual(plotScene(ctx,[]),scene);
    ctx.chat[0].mes='<douluo_scene time="3月14日" location="星光广场" />';
    assert.deepEqual(plotScene(ctx,rows,0,true),scene);
});

async function setup(t,respond,query='我查看第4段的正文字样，又取出木盒，想起山村旧钟楼。'){
    let slot='',listener;
    const roles=[];
    const ctx={chatId:'synthetic',name2:'测试',characterId:0,characters:[{name:'测试',data:{character_book:{name:'测试书',entries}}}],
        chatMetadata:{variables:{douluo_era:'D3'}},extensionSettings:{},getWorldInfoNames:()=>[],getRequestHeaders:()=>({}),
        saveSettingsDebounced(){},setExtensionPrompt(k,v){slot=v;},
        eventTypes:{WORLDINFO_ENTRIES_LOADED:'wi'},eventSource:{makeLast(k,f){listener=f;},removeListener(k,f){if(f===listener)listener=null;}},
        chat:[{is_user:true,mes:'接过礼物。'},{mes:'<douluo_scene time="'+date(14)+'" location="星光广场" />随身的小木盒是朋友留给我的。'},
            {is_user:true,mes:query}]};
    const turn=(await lineage(ctx)).turns[0];
    const event={kind:'亲历',title:'朋友的赠礼',people:['林夏'],knownBy:['林夏'],quote:'随身的小木盒是朋友留给我的',summary:'临别赠礼存进随身行李',part:1};
    t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/library')?{items:[],rev:0}:
        url.endsWith('/read')?[{...turn,delta:{changes:[]},memory:{events:[event]}}]:[]));
    const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,payload)=>{roles.push(role);return respond(payload);});
    engine.config.profiles.recall={model:'fixture',url:'mock'};
    engine.config.activeScope=engine.current();
    t.after(()=>engine.reset());
    await engine.before([],65536,null,'normal');
    return {engine,ctx,roles,get slot(){return slot;},get onLoad(){return listener;}};
}

test('An unrelated turn still receives its memory but no calendar or native plot rows',async t=>{
    const run=await setup(t,()=>({picks:[{id:'E1-0',original:true},{id:'W3',node:1}]}),'我取出木盒，想起山村旧钟楼。');
    const payload={characterLore:entries.map(e=>({...e,disable:false,constant:true}))};
    run.onLoad(payload);
    assert.ok(payload.characterLore.every(e=>e.disable&&!e.content&&!e.constant));
    const request={chat:[{role:'system',content:run.slot},{role:'user',content:run.ctx.chat.at(-1).mes}]};
    run.engine.capture(request);
    const sent=request.chat.map(m=>m.content).join('\n');
    assert.match(sent,/临别赠礼存进随身行李/);
    assert.doesNotMatch(sent,/正文字样|附近原著剧情|原著片段/);
    assert.doesNotMatch(run.engine.data.catalog,/本轮未关联当前剧情|剧情未定位/);
});

test('Recall carries old memories and distant references alongside direct scenes, never replacing or duplicating them',async t=>{
    let menu;
    const run=await setup(t,({directory})=>{
        menu=directory.join('\n');
        return {picks:[{id:'W3',node:1},{id:'E1-0',original:true},{id:'W0',node:1},{id:'W7',node:1}]};
    });
    const {ctx,engine}=run;
    assert.equal(engine.data.error,'');
    assert.deepEqual(run.roles,['recall']);
    assert.doesNotMatch(menu,/D3\|剧情\|00[3-6]\|/);
    assert.match(menu,/D3\|剧情\|001\|/);
    assert.match(menu,/E1-0/);
    assert.match(run.slot,/临别赠礼存进随身行李/);
    assert.match(run.slot,/资料参考 · 斗三.*钟楼的木门/);
    assert.doesNotMatch(run.slot,/另一卷/);
    assert.equal(run.slot.split('D3·004】').length,2);
    assert.doesNotMatch(run.slot,/D3·00[356]】/);
    const payload={characterLore:[...entries]};
    run.onLoad(payload);
    assert.doesNotMatch(run.slot,/附近原著剧情/);
    assert.match(run.slot,/临别赠礼存进随身行李/);
    assert.match(payload.characterLore[3].content,/D3·004】/);
    assert.equal(payload.characterLore[2].content,'');
    // A preset that dropped the relevant native row needs exactly one copy restored.
    const user={role:'user',content:ctx.chat.at(-1).mes};
    const request={chat:[{role:'system',content:run.slot+'\n'+payload.characterLore[2].content},user]};
    engine.capture(request);engine.capture(request);
    const sent=request.chat.map(m=>m.content).join('\n');
    assert.equal(request.chat.at(-1),user);
    assert.equal(sent.split('D3·004】').length,2);
    assert.doesNotMatch(sent,/D3·00[356]】/);
    assert.match(engine.data.capture,/剧情 1\/1/);
    assert.match(engine.data.capture,/旧记忆 1 条/);
    assert.equal(ctx.chat.length,3);
    engine.stop();
    assert.equal(run.slot,'');
    assert.equal(run.onLoad,null);
});
test('Request assembly restores an omitted recall slot once and respects dry runs and branch changes',async t=>{
    const run=await setup(t,()=>({picks:[{id:'E1-0'},{id:'W0',node:1}]}));
    const request={chat:[{role:'user',content:'我取出木盒。'}]};
    run.engine.capture({...request,dryRun:true});
    assert.equal(request.chat.length,1);
    run.engine.capture(request);run.engine.capture(request);
    const text=request.chat.map(m=>m.content).join('\n');
    assert.equal(text.split('临别赠礼存进随身行李').length,2);
    assert.equal(text.split('钟楼的木门被重新漆过').length,2);
    assert.match(run.engine.data.capture,/旧记忆 1 条/);
    run.ctx.chatId='another';
    run.engine.config.activeScope=run.engine.current();
    const next={chat:[request.chat.at(-1)]};
    run.engine.capture(next);
    assert.equal(next.chat.length,1);
});
test('An empty recall is distinct from a successful plot injection in the receipt',async t=>{
    const run=await setup(t,()=>({picks:[]}));
    run.engine.capture({chat:[{role:'system',content:run.slot}]});
    assert.match(run.engine.data.capture,/剧情 1\/1 · 旧记忆 0 条/);
    assert.match(run.engine.data.catalog,/召回模型选中 0 项/);
});
test('An unavailable selector does not suppress nearby entries. Continue follows the new day with no extra model call',async t=>{
    const run=await setup(t,()=>{throw Error('offline');});
    assert.match(run.engine.data.error,/offline/);
    assert.match(run.slot,/D3·004】/);
    assert.doesNotMatch(run.slot,/D3·00[356]】/);
    run.ctx.chat.push({mes:'<douluo_scene time="'+date(16)+'" location="星光广场" />天亮了。'});
    await run.engine.before([],65536,null,'continue');
    assert.deepEqual(run.roles,['recall']);
    assert.match(run.slot,/D3·007】/);
    assert.doesNotMatch(run.slot,/D3·004】/);
});

