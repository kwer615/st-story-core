import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {lineage,liveScope,memoryResult,project,segments} from '../lib/ledger.js';
import {memoryNames} from '../lib/focus.js';
import {candidates,eventIndex,followup,materialize,rank,rankInBackground,worldRows} from '../lib/recall.js';
import {eventLinks} from '../lib/memory-links.js';
import {passageMemory} from '../lib/passage-memory.js';
import {associate} from '../lib/association.js';
import {createEngine} from '../lib/engine.js';
import {openStore} from '../server/store.mjs';

const item=(floor,quote,other={})=>({id:'E'+floor+'-0',floor,part:1,kind:'亲历',title:quote.slice(0,6),quote,
    summary:quote,people:['林冬'],knownBy:['林冬'],...other});
const link=(event,parent)=>({...event,follows:parent.id,previousQuote:parent.quote});
const promise=item(2,'林冬说好周三在北码头交还风铃。',{kind:'约定'});
const move=link(item(26,'风铃改到周五在南站交。',{kind:'计划'}),promise);
const close=link(item(56,'林冬把风铃退回给寄件人，南站不用去了。'),move);
const scene=events=>{
    const chat=[];
    for(const e of events)chat[e.floor]={mes:e.quote};
    return chat;
};
const choose=id=>({picks:[{id}]});
const menu=(events,query='北码头',options={})=>candidates(events,[],query,'',[],4200,eventIndex(events,query,options));

test('别名来自当前卡明确声明，通用物品和人物共用一套查询，重名不合并',()=>{
    const rows=worldRows({entries:[{comment:'林冬',content:'姓名：林冬\n外号：小雪团、船老大',key:['水手','北码头']},
        {comment:'云光灯',content:'简称：小月亮'},
        {comment:'陆谷',content:'姓名：陆谷\n别称：船老大'}]});
    const names=memoryNames([...rows,{foreign:true,body:'姓名：其他人\n别称：小雪团'}],[],['小雪团']);
    assert.equal(names.resolve('小雪团'),'林冬');
    assert.equal(names.resolve('小月亮'),'云光灯');
    assert.equal(names.resolve('船老大'),'船老大');
    assert.equal(names.resolve('北码头'),'北码头');
    assert.equal(names.resolve('水手'),'水手');
    assert.equal(names.expand('问小雪团').text,'林冬 问小雪团');
    assert.deepEqual([...names.mentioned('小雪团借了小月亮')].sort(),['云光灯','林冬']);
    assert.equal(memoryNames(rows,[{type:'人物',name:'小雪团',field:'在场',value:'是'}]).resolve('小雪团'),'小雪团');
});

test('旧存档没有关联字段，称呼能找到后续候选，同名不强行补进正文',()=>{
    const historical=item(10,'林冬退掉了预订。');
    const rows=[promise,historical,...Array.from({length:60},(_,i)=>item(i+12,'天气真好。',{people:['曹瑞']}))];
    const names=memoryNames([{body:'姓名：林冬\n昵称：阿凛'}]);
    const index=menu(rows,'阿凛呢？',{names});
    assert.ok(index.byId.has(historical.id));
    assert.deepEqual(materialize({picks:[]},index,scene(rows),'阿凛呢？'),[]);
    assert.doesNotMatch(materialize(choose(promise.id),index,scene(rows),'阿凛呢？').join(''),/退掉/);
});

test('资料表把地点混进当事人时，地点简称能搜到，不能挤到人物经历里',()=>{
    const names=memoryNames([{title:'白沙渡口',body:'俗称：渡口'}]);
    const events=[item(2,'船厂失火。',{place:'白沙渡口',people:['白沙渡口','周洋']})];
    const source=eventIndex(events,'渡口丢的那封信找到了吗？',{names});
    assert.match(source.text,/白沙渡口/);
    assert.equal(source.leads.size,0);
    assert.equal(source.intent,'渡口丢的那封信找到了吗？');
});

test('只说他后来怎样时，回看前一轮玩家点过的外号，保持当前输入和新话题独立',()=>{
    const names=memoryNames([{body:'姓名：林冬\n昵称：阿凛'},{body:'姓名：陆谷\n昵称：小谷'}]);
    const rows=[promise,item(30,'林冬去山外开了新店。'),
        ...Array.from({length:350},(_,i)=>item(i+31,'市场的摊子收了。',{people:['胡路']}))];
    const previousExchange='我还记得阿凛。\n邻桌的客人都散了。';
    const query='他后来怎样了？';
    const source=eventIndex(rows,query,{names,previousExchange});
    assert.equal(source.text,query);
    assert.deepEqual(source.matches,[['阿凛','林冬']]);
    const found=candidates(rows,[],query,'邻桌的客人都散了。',[],4200,source);
    assert.ok(found.directory.slice(0,20).some(row=>row.startsWith('E30-0 ')));
    const switched=eventIndex(rows,'小谷搬家了吗？',{names,previousExchange});
    assert.deepEqual([...switched.leads],['陆谷']);
    assert.equal(switched.background,'');
});

test('取消同时标成后续与更正只出现一次，重新总结后同编号换了原话会解除旧关联',()=>{
    const prior={...promise,clarification:{...close}};
    const last=link(close,prior);
    const rows=[prior,last],index=menu(rows);
    for(const e of rows){
        const text=materialize(choose(e.id),index,scene(rows),'北码头').join('');
        assert.equal(text.match(/南站不用去了/g)?.length,1);
        assert.match(text,/北码头[\s\S]*南站不用去了/);
    }
    const changed=project([{floor:2,id:'a',memory:{events:[{...promise,quote:'另一件事'}]}},
        {floor:56,id:'b',memory:{events:[last]}}],new Map([[2,'a'],[56,'b']]));
    assert.equal(changed.events.at(-1).follows,undefined);
    assert.equal(last.follows,promise.id);
});

test('只承认提供过的旧记录，关联不给转述、篡改旧事或补写原文的权限',()=>{
    const save=(extra,connections=[promise])=>memoryResult({events:[{...move,...extra}],
        corrections:[{id:promise.id,quote:promise.quote,wrong:'风铃',right:'周三'}]},segments(move.quote),[],connections);
    const value=save({previousQuote:'由模型伪造'});
    assert.equal(value.events[0].previousQuote,promise.quote);
    assert.equal(value.corrections,undefined);
    assert.equal(save({follows:'E777-0'}).events[0].follows,undefined);
    assert.equal(save({kind:'听闻'}).events[0].follows,undefined);
    assert.equal(save({},[{...promise,inactive:true}]).events[0].follows,undefined);
    assert.throws(()=>save({quote:promise.quote,title:'借用旧原话'},[]),/没有可核对的原文/);
});

test('从约定或结局都能找回另一端，按时间放入一次，改楼和删除后不跨过去',()=>{
    const rows=[promise,move,close],chat=scene(rows),index=menu(rows);
    for(const e of rows){
        const refs=[];
        const text=materialize({picks:[{id:e.id},{id:close.id}]},index,chat,'北码头',4200,refs).join('\n');
        assert.match(text,/周三[\s\S]*周五[\s\S]*南站不用去了/);
        assert.deepEqual(refs.map(r=>r.id).sort(),rows.map(r=>r.id).sort());
        assert.equal(text.match(/南站不用去了/g).length,1);
    }
    assert.ok(!materialize(choose(promise.id),index,chat,'北码头',86).join('').includes('周三'));
    chat[26].mes='这楼已换。';
    assert.doesNotMatch(materialize(choose(promise.id),index,chat,'北码头').join(''),/南站/);
    assert.equal(eventLinks([promise,{...move,inactive:true},close]).related(promise.id).length,0);
    assert.equal(eventLinks([{...promise,quote:'同一楼号另一段话'},move,close]).related(promise.id).length,0);
});

test('分批预联想与整批检索的命中、评分和顺序完全一致',async()=>{
    const rows=Array.from({length:900},(_,i)=>({id:i,floor:i,label:i%2?'苏秋带走第'+i+'件雕塑。':'访客又在讨论船期。'}));
    const query='苏秋带走第701件雕塑的时候，访客们在做什么？';
    assert.deepEqual(await rankInBackground(rows,query,()=>true),rank(rows,query,true));
});

test('预联想只在本地进行，已经播出的草稿被改写时，最终结果跟着定稿走',async()=>{
    const other=item(8,'陆谷答应交出琥珀戒指。',{people:['陆谷']});
    const events=[promise,other],names=memoryNames();
    const a=associate(events,names);
    a.preview(promise.quote.repeat(51)+'\n');
    await wait(205);
    const selected=await a.finish('陆谷交出琥珀戒指。',events,[],()=>true);
    assert.deepEqual(selected.map(e=>e.id),[other.id]);
    assert.deepEqual(await a.finish(other.quote,events,[other],()=>true),[]);
    assert.deepEqual(await a.finish(other.quote,events,[],()=>false),[]);
});

function archiveFixture(){
    const scope='one', active=[{floor:2,id:'x',memory:{events:[]}}],chat=[];
    chat[2]={mes:'<think>不存在的暗语词</think>他看了看松针，掏出铜锈斑驳的珐琅盒。盒底藏着第七枚白棋。'};
    const data={scope,active,path:new Map([[2,'x']]),events:[]};
    return {data,chat,db:passageMemory()};
}
test('遗漏原话可单独入选，排除隐藏楼、用户消息、私有块、撤回以及分支切换',async()=>{
    const {data,chat,db}=archiveFixture();
    const text='珐琅盒的盒底';
    await db.sync(data,chat);
    assert.equal(db.find('不存在的暗语词',data,chat).length,0);
    const passages=db.find(text,data,chat);
    assert.equal(passages.length,1);
    const index=menu([],text,{passages});
    assert.match(materialize(choose(passages[0].id),index,chat,text).join(''),/第七枚白棋/);
    for(const flag of ['is_hidden','is_user','is_system']){
        chat[2][flag]=true;
        assert.equal(db.find(text,data,chat).length,0);
        assert.deepEqual(materialize(choose(passages[0].id),index,chat,text),[]);
        delete chat[2][flag];
    }
    assert.equal(db.find(text,{...data,scope:'another'},chat).length,0);
    assert.equal(db.find(text,{...data,archived:[{floor:2,part:1,inactive:true}]},chat).length,0);
    assert.equal(db.find(text,{...data,path:new Map([[2,'y']])},chat).length,0);
    chat[2].mes='新回复没有这件事。';
    await db.sync(data,chat);
    assert.equal(db.find(text,data,chat).length,0);
    assert.deepEqual(materialize(choose(passages[0].id),index,chat,text),[]);
});

test('模型第二次按新关键词追查时也能单独查到缺失原话',async()=>{
    const {data,chat,db}=archiveFixture();
    await db.sync(data,chat);
    const source=eventIndex([],'他带的是什么？'),index=menu([]);
    const step=followup({picks:[],search:'珐琅盒'},index,chat,'旧物',source,[],q=>db.find(q,data,chat));
    assert.match(step.directory[0],/第七枚白棋/);
    assert.match(materialize(step.accept(choose('P2-1')),index,chat,'旧物').join(''),/第七枚白棋/);
});

test('通用卡走 SQLite、流式结束、关联保存、下一次请求组装，长档内的原话不依赖事件摘要',async t=>{
    const store=openStore(':memory:');
    t.after(()=>store.close());
    const config={},calls=[],chat=[{mes:'旅店开张。'}],slots=new Map();
    const ctx={chat,chatId:'新档',characterId:0,name2:'山谷旅店',characters:[{
        name:'山谷旅店',avatar:'hotel.png',data:{character_book:{name:'山谷旅店',entries:[
            {comment:'林冬',content:'姓名：林冬\n昵称：阿凛'}
        ]}}}],extensionSettings:{st_story_core:config},getRequestHeaders:()=>({}),getWorldInfoNames:()=>[],
        setExtensionPrompt:(id,content)=>slots.set(id,content),saveSettingsDebounced(){}};
    const length=500;
    for(let i=1;i<=length;i++){
        chat.push({mes:'看登记本第'+i+'页。',is_user:true});
        chat.push({mes:i===1?promise.quote:i===2?'客人退房。珐琅盒底藏着第七枚白棋。':'第'+i+'张收据已经开好。'});
    }
    const {scope,turns}=await lineage(ctx);
    for(const row of turns){
        const e=row.floor===2?promise:item(row.floor,row.floor===4?'客人退房。':chat[row.floor].mes,{people:['胡路']});
        store.write({...row,version:0,memory:{events:[e]},delta:{changes:[]}});
    }
    t.mock.method(globalThis,'fetch',async(url,options)=>{
        const q=JSON.parse(options.body);
        if(url.endsWith('/read'))return Response.json(store.read(q.scope));
        if(url.endsWith('/write'))return Response.json(store.write(q));
        if(url.endsWith('/library'))return Response.json({items:[],rev:0,books:[]});
        if(url.endsWith('/secrets'))return Response.json({secrets:{}});
        throw Error('未预期的接口 '+url);
    });
    const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,data)=>{
        calls.push({role,data});
        if(role==='delta')return {changes:[]};
        if(role==='memory')return {events:[{...close,follows:promise.id}]};
        if(data.query==='继续整理房间。')return {picks:[]};
        const picks=data.directory.filter(line=>/^(?:E2-0|P4-1) /u.test(line)).map(line=>({id:line.split(' ')[0]}));
        return {picks};
    });
    for(const role of ['recall','memory','delta'])config.profiles[role]={url:'https://mock.invalid/v1',model:'stub'};
    config.activeScope=liveScope(ctx);
    chat.push({mes:'继续整理房间。',is_user:true});
    await engine.before([],65536,null,'normal');
    assert.equal(engine.data.error,'');
    engine.stream('墙上的日历翻了一页。\n'.repeat(60)+'\n');
    assert.deepEqual(calls.map(c=>c.role),['recall']);
    chat.push({mes:close.quote});
    engine.receive(chat.length-1,'normal');
    await engine.settle();
    assert.equal(engine.data.error,'');
    assert.equal(engine.finished,1);
    assert.deepEqual(calls.map(c=>c.role).sort(),['delta','memory','recall']);
    const memory=calls.find(c=>c.role==='memory').data;
    assert.ok(memory.connections?.some(e=>e.id===promise.id));
    assert.ok(!calls.find(c=>c.role==='delta').data.connections);
    const saved=store.read(scope).at(-1).memory.events[0];
    assert.equal(saved.previousQuote,promise.quote);
    chat.push({is_user:true,mes:'问阿凛北码头那件事，翻翻珐琅盒底。'});
    await engine.before([],65536,null,'normal');
    assert.equal(engine.data.error,'');
    const {catalog,preview}=engine.data;
    assert.match(catalog,/旧楼原话候选/);
    assert.deepEqual(calls.at(-1).data.aliases,[['阿凛','林冬']]);
    assert.match(preview,/北码头[\s\S]*南站不用去了/);
    assert.match(preview,/第七枚白棋/);
    assert.ok([...slots.values()].some(s=>s.includes('第七枚白棋')));
    const request={chat:[{role:'system',content:[...slots.values()].join('\n')},{role:'user',content:chat.at(-1).mes}]};
    engine.capture(request);
    assert.match(engine.data.capture,/已在酒馆组装的请求中找到.*旧记忆 3 条/);
    engine.cancel();
});

