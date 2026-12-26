import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from '../server/store.mjs';
import {novelService,parseNovel} from '../server/novels.mjs';
import {createEngine} from './support/card-script.js';
import {decodeBook} from '../lib/novels.js';
import {lineage} from '../lib/ledger.js';
import {combineState,eligible,replyFloors,replyRange,createReplay} from '../lib/rebuild.js';

const scope='a'.repeat(64);
const title='04续 东海公园初现金鳞';
const text='前言\r\n第四十四章 门口（一）\r\n晨雨淋湿了门柱。\r\n第四十四章 门口（二）\r\n东海公园的林夏找到了青铜铸钟，钟下有一柄断剑。{{setvar::a::1}}\n第45章 异地\n隔壁港口有一只海鸥。';
test('分章不丢同号分篇，兼容 UTF-16 与 GBK，纯目录和无章节不入库',()=>{
    assert.equal(decodeBook(Buffer.from([0xff,0xfe,45,78])),'中');
    assert.equal(decodeBook(Buffer.from([0xd6,0xd0])),'中');
    const {count,chunks}=parseNovel(text);
    assert.equal(count,2);assert.deepEqual(chunks.map(c=>c.chapter),[44,44,45]);
    assert.throws(()=>parseNovel('第1章 目录\n第2章 目录'));
    assert.throws(()=>parseNovel('没有章名'));
});
test('原著库按账号目录与资料版本隔离，替换失败不丢书，原文直入且不执行宏',async t=>{
    const dir=mkdtempSync(join(tmpdir(),'st-test-')),service=novelService(join(dir,'novels.sqlite'));
    t.after(async()=>{await service.close();rmSync(dir,{recursive:true,force:true});});
    const ctx={chatId:'synthetic',name2:'测试',characterId:0,characters:[{name:'测试',data:{character_book:{name:'测试书',entries:[
        {comment:'D3|剧情|007|'+title,content:'1. (联邦历9年3月14日·东海公园) 林夏找到了青铜铸钟。\n2. (联邦历9年3月15日·城门) 城门关闭。'}
    ]}}}],chatMetadata:{variables:{douluo_era:'D3'}},extensionSettings:{},getWorldInfoNames:()=>[],
        getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(){},
        chat:[{mes:'<douluo_scene time="联邦历9年3月14日" location="东海公园" />林夏举手。'},{is_user:true,mes:'找那口青铜铸钟。'}]};
    t.mock.method(globalThis,'fetch',async(url,o)=>{
        const data=JSON.parse(o.body);
        if(url.endsWith('/novels'))return Response.json(await service.run(data));
        if(url.endsWith('/library'))return Response.json({items:[],rev:0,books:service.books(data.scope)});
        return Response.json([]);
    });
    const calls=[];
    const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,data)=>{
        calls.push(data);
        return {picks:[]};
    });
    engine.config.profiles.recall={url:'https://mock.test/v1',model:'mock'};
    engine.config.activeScope=engine.current();
    const key=engine.library.key();
    const post=data=>engine.novels({era:'D3',...data},key);
    const {books:[book]}=await post({action:'import',text});
    assert.equal(book.chapters,2);
    assert.equal(service.books(scope).length,0);
    await assert.rejects(post({action:'import',text:'无章',rev:book.rev}));
    await assert.rejects(post({action:'delete',rev:'changed'}),/conflict/);
    await engine.before([],65536,null,'normal');
    const out=engine.data.preview;
    assert.equal(calls.length,0);
    assert.match(out,/原著整章.*第44章/);
    assert.match(out,/晨雨淋湿了门柱。[\s\S]*一柄断剑/);
    assert.match(out,/一柄断剑/);
    assert.match(out,/｛｛setvar/);
    assert.doesNotMatch(out,/城门关闭|隔壁港口|\{\{setvar|附近原著剧情/);
    const payload={chat:[{role:'user',content:'找那口青铜铸钟。'}]};
    engine.capture(payload);
    assert.match(payload.chat[0].content,/一柄断剑/);
    assert.doesNotMatch(payload.chat[0].content,/城门关闭/);
    await post({action:'delete',rev:book.rev});
    await engine.before([],65536,null,'normal');
    assert.doesNotMatch(engine.data.preview,/一柄断剑/);
    assert.match(engine.data.preview,/青铜铸钟/);
    engine.reset();
});
test('选中物品不会改主角与人物，选中人物不会重置物品时间',()=>{
    const previous={changes:[{type:'主角',field:'武魂'},{type:'人物',field:'状态'}],world:{a:1},itemLife:[1],playerSkills:[2],soulSkills:[3]};
    const delta={changes:[{type:'主角',field:'物品'},{type:'人物',field:'身份'}],itemLife:[4],playerSkills:[5],soulSkills:[6]};
    const a=combineState(previous,delta,new Set(['items']));
    assert.deepEqual(a.changes.map(r=>r.field),['武魂','状态','物品']);
    assert.deepEqual(a.itemLife,[4]);assert.deepEqual(a.playerSkills,[2]);
    const b=combineState(previous,delta,new Set(['people']));
    assert.deepEqual(b.changes.map(r=>r.field),['武魂','身份']);assert.deepEqual(b.itemLife,[1]);
    assert.deepEqual(b.world,{a:1});assert.deepEqual(b.soulSkills,[6]);
});
test('区间只看当前可见回复，同一条改写后重新判断',()=>{
    const chat=[{mes:'首句。'},{mes:'系统',is_system:true},{mes:'玩家',is_user:true},{mes:'隐藏',is_hidden:true}];
    assert.deepEqual(eligible(chat,0,3),[0]);
    chat[0].mes='<think>test</think>';
    assert.deepEqual(eligible(chat,0,3),[]);
    chat[0].mes='又有正文。';
    assert.deepEqual(eligible(chat,0,0),[0]);
    assert.deepEqual(eligible(chat,3,1),[]);
});
test('按 AI 回复连续编号，跳过开场、输入、手动消息、空回复、旁白、隐藏消息；只用当前 swipe',async()=>{
    const ctx={chatId:'mock',name2:'测试卡',characterId:0,characters:[{first_mes:'开场',data:{alternate_greetings:['另一个开场']}}],
        chat:[{mes:'开场'},{mes:'玩家',is_user:true},{mes:'回复甲'},{mes:'系统',is_system:true},
            {mes:'插入',extra:{api:'manual'}},{mes:'旁白',extra:{type:'narrator'}},{mes:'隐藏',is_hidden:true},
            {mes:'<think>空</think>'},{mes:'回复乙',swipe_id:1,swipes:['旧版','回复乙']},{mes:'玩家乙',is_user:true},{mes:'回复丙'}]};
    const floors=replyFloors(ctx);
    assert.deepEqual(floors,[2,8,10]);
    assert.deepEqual(replyRange(floors,2,3),{from:8,to:10,count:2});
    assert.deepEqual(replyRange(floors,1,1),{from:2,to:2,count:1});
    for(const range of [[0,1],[2,1],[1,4],[1.5,2],[NaN,1]])assert.equal(replyRange(floors,...range),undefined);
    const jobs=[];
    const api=createReplay({context:()=>ctx,current:()=>ctx.chatId,enabled:()=>true,notify(){},enqueue:run=>run(),
        prepare:async()=>({}),apply:async(key,text)=>jobs.push([key.floor,text])});
    await api.start({...replyRange(floors,2,3),lanes:['memory']});
    assert.deepEqual(jobs,[[8,'回复乙'],[10,'回复丙']]);
    assert.equal(api.status.reply,3);
    ctx.chat[0].mes='另一个开场';
    assert.deepEqual(replyFloors(ctx),floors);
    ctx.chat[0].gen_started=1;
    assert.equal(replyFloors(ctx)[0],0);
    assert.deepEqual(replyFloors({chat:[]}),[]);
});
test('全部状态分组独立重建，主角和人物的物品由物品栏统一决定',()=>{
    const input=n=>({changes:[{type:'场景',field:'地点'},{type:'主角',field:'体魄'},{type:'人物',field:'在场'},
        {type:'主角',field:'物品'},{type:'人物',field:'物品'}].map(r=>({...r,value:n})),
        playerSkills:[n],soulSkills:[n],extras:[n],openingDate:n,itemMentions:[n]});
    const keys=['scene','player','people','items','items'];
    for(let mask=0;mask<32;mask++){
        const chosen=new Set(['scene','player','people','items','modules'].filter((_,i)=>mask&(1<<i)));
        const next=combineState(input(1),input(2),chosen);
        const expect=key=>chosen.has(key)?2:1;
        for(const [i,r] of input(1).changes.entries())
            assert.equal(next.changes.find(v=>v.field===r.field&&v.type===r.type).value,expect(keys[i]));
        assert.deepEqual([next.openingDate,next.playerSkills[0],next.soulSkills[0],next.itemMentions[0],next.extras[0]],
            ['scene','player','people','items','modules'].map(expect));
    }
});
test('模块与状态一起写入，模块已有手动编辑时整楼拒绝覆盖',t=>{
    const db=openStore(':memory:');t.after(()=>db.close());
    const key={scope,id:'c'.repeat(64),floor:1,parent:''};
    const row=db.write({...key,version:0,delta:{changes:[]},sheets:[{id:'book'}],revision:0},true);
    assert.ok(row.sheet.rev>0);
    db.modules({...key,version:1,rev:row.sheet.rev,items:[{id:'manual'}]});
    assert.throws(()=>db.write({...key,version:1,memory:{events:[]},sheets:[],revision:row.sheet.rev},true),/conflict/);
    const latest=db.read(scope)[0];
    assert.equal(latest.memory,null);assert.equal(latest.version,1);assert.equal(latest.sheet.items[0].id,'manual');
});
for(const mode of ['memory','people','both','fail','stop','swipe','modules','world'])test('重算区间与单楼事务 '+mode,async t=>{
    const db=openStore(':memory:');t.after(()=>db.close());
    const ctx={chatId:'test',name2:'测试',extensionSettings:{},getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(){},
        chat:[{mes:'小林到了。'},{is_user:true,mes:'好'},{mes:'小林坐下。'},{mes:'隐去',is_hidden:true},{is_user:true,mes:'谢谢'},{mes:'小林离开。'},{mes:'小林回家。'}]};
    const line=await lineage(ctx);
    for(const key of line.turns)db.write({...key,version:0,memory:{events:[],stateEdits:[]},delta:{changes:[{type:'人物',name:'小林',field:'状态',value:'旧状态'+key.floor}],world:{people:[],developments:[]}}});
    let reads=0;
    t.mock.method(globalThis,'fetch',async(url,o)=>{
        const data=JSON.parse(o.body);
        if(url.endsWith('/read')){reads++;return Response.json(db.read(data.scope));}
        assert.ok(url.endsWith('/rebuild'));
        return Response.json(db.write(data,true));
    });
    const calls=[];
    const engine=createEngine(()=>ctx,()=>{},async(role,c,k,p)=>{
        calls.push(role);
        if(mode==='stop')engine.replay.stop();
        if(mode==='swipe')ctx.chat[2].swipe_id=1;
        if(mode==='fail'&&role==='delta')throw Error('失败样本');
        const quote=p.parts?.[0]?.text.slice(0,4);
        if(role==='memory')return {events:[{part:1,quote,title:'见闻'}]};
        if(role==='modules')return {modules:[]};
        if(role==='world')return {people:[],developments:[]};
        if(mode==='people'&&calls.length===1)assert.doesNotMatch(p.current,/旧状态2/);
        return {changes:[{type:'人物',name:'小林',field:'状态',value:quote,quote}]};
    });
    for(const role of ['memory','world','delta'])engine.config.profiles[role]={model:'test',url:'mock'};
    engine.config.activeScope=engine.current();
    assert.deepEqual(eligible(ctx.chat,1,5),[2,5]);
    await engine.replay.start({from:1,to:5,lanes:['memory','people','world','modules'].includes(mode)?[mode]:['memory','people']});
    assert.equal(reads,2,'整段重算只需开始和结束两次读取');
    const result=db.read(line.scope);
    assert.equal(result[0].version,1);assert.equal(result.at(-1).version,1);
    if(['fail','stop','swipe'].includes(mode)){
        assert.equal(engine.replay.status.done,0);assert.ok(result.every(r=>r.version===1));return;
    }
    assert.equal(engine.replay.status.done,2,engine.replay.status.message);
    if(mode==='world'){assert.ok(calls.every(x=>x==='world'));return;}
    assert.deepEqual(calls,mode==='both'?['memory','delta','memory','delta']:mode==='modules'?['delta','modules','delta','modules']:Array(2).fill(mode==='memory'?'memory':'delta'));
    for(const r of result.slice(1,-1)){
        assert.equal(r.version,2);assert.deepEqual(r.memory.stateEdits,[]);
        assert.equal(r.memory.events.length,['memory','both'].includes(mode)?1:0);
        assert.equal(r.delta.changes[0].value.startsWith('旧状态'),['memory','modules'].includes(mode));
        assert.deepEqual(r.delta.world,{people:[],developments:[]});
    }
});

