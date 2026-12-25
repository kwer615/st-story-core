import test from 'node:test';
import assert from 'node:assert/strict';
import {contextWindow,limitHistory} from '../lib/context-window.js';
import {sourceHtml} from '../lib/model-settings.js';
import {readPassages} from '../lib/novels.js';
import {createEngine} from '../lib/engine.js';
import {liveScope,lineage} from '../lib/ledger.js';

const user=mes=>({is_user:true,mes}),ai=mes=>({is_user:false,mes});
const history=n=>[ai('开场'),...Array.from({length:n},(_,i)=>[user('问题'+i),ai('回答'+i)]).flat(),user('本轮输入')];

test('仅缩短发给正文的副本，默认保留六轮和本轮，0 和原数组保持完整',()=>{
    const live=history(20),copy=structuredClone(live),original=structuredClone(live);
    assert.equal(contextWindow().historyTurns,6);
    assert.equal(limitHistory(copy,live,6).floor,29);
    assert.deepEqual(copy,live.slice(29));
    assert.equal(copy.length,13);
    assert.equal(limitHistory(live,live,1),undefined);
    assert.equal(limitHistory(live.slice(),live,0),undefined);
    assert.deepEqual(live,original);
    const form=sourceHtml({name2:'卡',getWorldInfoNames:()=>[]},{config:{historyTurns:0,novelRadius:8}});
    assert.match(form,/name="historyTurns"[^>]*value="0"/);
    assert.match(form,/name="novelRadius"[\s\S]*value="8" selected/);
});

test('相邻玩家追加、群聊与续写不拆轮，旧工具记录跟随旧轮隐藏，保留独立注入',()=>{
    const injected={is_injection:true,mes:'置顶'};
    const live=[user('早'),ai('旧'),{is_system:true,extra:{tool_invocations:[{}]}},
        {is_system:true,mes:'隐藏'},user('甲'),user('补充'),ai('回复一'),ai('回复二'),user('乙'),ai('未完')];
    const outgoing=[injected,...live.filter(m=>m.mes!=='隐藏')];
    assert.equal(limitHistory(outgoing,live,1,true).floor,4);
    assert.deepEqual(outgoing,[injected,...live.slice(4)]);
});

test('书页关闭不截聊天，换卡重置偏移，召回仍能取到窗口之外的原文',async t=>{
    const chat=history(10),initial=structuredClone(chat);
    const ctx={name2:'演示',characterId:0,characters:[{name:'演示',avatar:'demo.png'}],chatId:'测试',
        chat,extensionSettings:{},getRequestHeaders:()=>({}),setExtensionPrompt(){},saveSettingsDebounced(){}};
    const old=(await lineage(ctx)).turns.find(t=>t.floor===2);
    const event={kind:'亲历',title:'旧约',quote:'回答0',summary:'清明时在南山见',part:1,knownBy:['甲'],people:['甲']};
    t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/read')?
        [{...old,delta:{changes:[]},memory:{events:[event]}}]:[]));
    const engine=createEngine(()=>ctx,()=>{},async()=>({picks:[{id:'E2-0',original:true}]}));
    t.after(()=>engine.reset());
    engine.config.profiles.recall={url:'https://test.invalid/v1',model:'模拟'};
    engine.config.historyTurns=2;
    const request=chat.slice();
    await engine.before(request,65536,null,'normal');
    assert.equal(request.length,chat.length);
    engine.config.activeScope=liveScope(ctx);
    await engine.before(request,65536,null,'normal');
    assert.equal(engine.data.error,'');
    assert.deepEqual(request,chat.slice(-5));
    assert.equal(engine.before.historyStart(),17);
    assert.match(engine.data.preview,/清明时在南山见/);
    assert.match(engine.data.catalog,/最近 2 轮/);
    ctx.chatId='分支';
    assert.equal(engine.before.historyStart(),0);
    assert.deepEqual(chat,initial);
});

test('同场展开保留没有重复动作关键词的对话，不越过其他场景或断开处',async()=>{
    const node={node:1,where:'小院',text:'叶青和杜明在小院试剑。'};
    const other={node:2,where:'厨房',text:'午后厨师在厨房点火。'};
    const chapter={plot:'D3·001',nodes:[node,other],title:'习剑'};
    const rows=['叶青和杜明一起进了小院。','叶青和杜明试剑。','叶青和杜明各退一步。','叶青和杜明换了手。','午后厨师在厨房点火。','叶青和杜明又来了。']
        .map((body,i)=>({seq:i,chapter:2,body,center:i===1}));
    for(const radius of [1,4,8]){
        const {readings}=await readPassages({query:'试剑',novelRadius:radius,size:65536,check(){},
            sources:[{node,chapter,current:true,focus:'试剑',cues:['试剑']}],
            db:async(_,{action,requests})=>{
                if(action==='read')return {results:[{era:'D3',plot:chapter.plot,candidates:[{...rows[1]}]}]};
                assert.equal(requests[0].radius,radius);
                return {results:[{era:'D3',plot:chapter.plot,passages:rows.filter(p=>Math.abs(p.seq-1)<=radius).map(p=>({...p}))}]};
            }});
        assert.match(readings[0].text,/进了小院[\s\S]+试剑[\s\S]+各退/);
        assert.equal(readings[0].text.includes('换了手'),radius>1);
        assert.doesNotMatch(readings[0].text,/点火|又来了/);
    }
});

test('同一场可以跨章接读，后面跳段再提一次不跟过来',async()=>{
    const node={node:1,where:'小院',text:'甲乙两人配合试剑。'};
    const chapter={plot:'D3·001',nodes:[node],title:'习剑'};
    const rows=[{seq:23,chapter:7,body:'甲乙两人配合试剑。'},{seq:24,chapter:8,body:'试剑仍在继续。'},
        {seq:26,chapter:8,body:'过了很久，他们又提起试剑。'}];
    const {readings}=await readPassages({query:'配合试剑',novelRadius:4,size:65536,check(){},
        sources:[{node,chapter,current:true,focus:'配合 试剑',cues:['试剑']}],
        db:async(_,{action})=>({results:[{era:'D3',plot:chapter.plot,...(action==='read'?
            {candidates:rows}:{passages:[{...rows[0],center:true}]})}]})});
    assert.deepEqual(readings[0].chapters,[7,8]);
    assert.match(readings[0].text,/试剑仍在继续/);
    assert.doesNotMatch(readings[0].text,/过了很久/);
});
