import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from '../lib/engine.js';
import {lineage,liveScope} from '../lib/ledger.js';
import {eventCalendar} from '../lib/recall.js';

const date=n=>'联邦历9年3月'+n+'日 19:25';
const scene=(n,stage)=>'<douluo_scene time="'+date(n)+'" location="学院" stage="'+stage+'" />';
const duel={floor:1,kind:'亲历',part:1,title:'实战考核',place:'大操场',people:['安宁'],knownBy:['安宁'],
    quote:'安宁在操场挡下了最后一剑。',summary:'安宁完成了考核。'};
const past={mes:scene(14,'实战考核')+duel.quote};
test('只为当前分支中可核验的亲历标注日期，不用转述日、跨日结尾或已删除的事件补齐',()=>{
    const chat=[{},past];
    const show=(events,archived=[])=>eventCalendar({events,archived,turns:[{floor:1}]},chat,date(18),'实战').join('\n');
    assert.match(show([duel]),/3月14日（4天前）.*大操场.*实战考核/);
    assert.match(show([]),/3月14日（4天前）.*实战考核/);
    assert.equal(show([], [duel]),'');
    for(const patch of [{inactive:true},{quote:'改写过的原句'},{kind:'回忆'},{kind:'听闻'},{kind:'计划'},
        {recordedAt:date(17)},{recordedAt:'其他历9年3月17日'},{recordedAt:date(19)}])
        assert.equal(show([{...duel,...patch}]),'');
});
test('多天同地、多次交手按各自的实际日期记，不把后来的提起当作新战斗',()=>{
    const events=[duel,{...duel,floor:2,title:'复赛'}, {...duel,floor:3,kind:'回忆'}];
    const text=eventCalendar({events},[{},past,{mes:scene(16,'复赛')+duel.quote},{mes:scene(17,'回忆')+duel.quote}],date(18),'考核').join('\n');
    assert.match(text,/14日（4天前）.*实战考核/);
    assert.match(text,/16日（前天）.*复赛/);
    assert.doesNotMatch(text,/17日|昨天/);
});
for(const picks of [[],[{id:'E1-0'}]])test('不论选择器是否选中，都能查到亲历日期。截断聊天、缺失部分注入和重复组装不影响日期 '+picks.length,async t=>{
    const chat=[{is_user:true,mes:'我参加考核。'},past];
    for(let i=0;i<14;i++)chat.push({is_user:true,mes:'继续。'},{mes:scene(18,'室内训练')+'训练仍在继续。'});
    chat.push({is_user:true,mes:'我转身接着练。'});
    let slot='';
    const ctx={name1:'我',name2:'学院',chatId:'synthetic',chat,extensionSettings:{st_story_core:{historyTurns:2}},
        getRequestHeaders:()=>({}),getWorldInfoNames:()=>[],saveSettingsDebounced(){},setExtensionPrompt(k,v){slot=v;}};
    const {turns}=await lineage(ctx);
    const records=turns.map((r,i)=>({...r,memory:{events:i?[]:[duel]},
        delta:{changes:[{type:'场景',name:'场景',field:'时间',value:date(i?18:14)}]}}));
    t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/read')?records:
        url.endsWith('/library')?{items:[],rev:0,books:[]}:[]));
    const calls=[];
    const engine=createEngine(()=>ctx,()=>{},async role=>{calls.push(role);return {picks};});
    t.after(()=>engine.reset());
    engine.config.activeScope=liveScope(ctx);engine.config.profiles.recall={url:'https://mock.invalid',model:'mock'};
    const history=structuredClone(chat);
    await engine.before(history,131072,null,'normal');
    assert.ok(!history.some(m=>m.mes.includes(duel.quote)));
    assert.deepEqual(calls,['recall']);
    for(const content of [slot,'','当前状态\n场景·时间 '+date(18)]){
        const req={chat:[{role:'system',content},{role:'user',content:'我转身接着练。'}]};
        engine.capture(req);engine.capture(req);
        const text=req.chat.map(m=>m.content).join('\n');
        assert.equal(text.split('3月14日（4天前）　大操场 · 实战考核').length,2);
        assert.match(engine.data.capture,/亲历日期 1\/1 天/);
        assert.doesNotMatch(text,/昨天|昨日/);
        assert.equal(text.includes(duel.quote),!!picks.length);
    }
    assert.equal(chat[1].mes,past.mes);
});
