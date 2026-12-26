import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from './support/card-script.js';
import {scopeName,lineage,liveScope} from '../lib/ledger.js';
import {openNovels} from '../server/novels.mjs';
import {openStore} from '../server/store.mjs';
import {retrieve} from '../server/retrieval.mjs';
import {readPassages} from '../lib/novels.js';
import {directPlot} from '../lib/plot-window.js';

const entries=[
    ['006','04 汽笛声远别故乡','西门守卫收起青铜门栓。'],
    ['007','04续 东海公园初现金鳞','林夏在东海公园找到了青铜铸钟。'],
    ['008','05 天霜孤影铸零班（上）','海湾渡船起锚返航。']
];
const title=entries[1][1],scope='a'.repeat(64);
const text=['第34章 西门','西门守卫收起青铜门栓。西门凭证。','第44章 门口','林夏在东海公园找到了青铜铸钟。默认段落。',
    '第46章 清晨','东海公园有一座青铜铸钟。向量段落。','第47章 入夜','东海公园有一座青铜铸钟。重排段落。',
    '第73章 回来','海湾渡船起锚返航。新码头的灯火。','第88章 外地','东海公园有一座青铜铸钟。无关篇章。'].join('\n');
function context(){
    return {name2:'斗罗纪元',chatId:'测试',characterId:0,characters:[{name:'斗罗纪元',avatar:'new.png',
        data:{character_book:{name:'斗罗纪元',entries:entries.map(([id,title,line],i)=>({
            comment:'D3|剧情|'+id+'|'+title,content:'1. (联邦历9年3月'+(13+i)+'日·东海公园) '+line
        }))}}}],chatMetadata:{variables:{douluo_era:'D3'}},extensionSettings:{st_story_core:{storageAliases:{'new.png':'old.png'}}},
        getWorldInfoNames:()=>[],getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(){},
        chat:[{mes:'<douluo_scene time="联邦历9年3月14日" location="东海公园" />林夏举手。'},{is_user:true,mes:'看看那口青铜铸钟。'}]};
}
for(const mode of ['local','vector','rerank','both','fail'])test('原著经当前方案选段，只发当前场次，保留独立缓存 '+mode,async t=>{
    const db=openNovels(':memory:'),store=openStore(':memory:'),ctx=context(),calls=[];
    t.after(()=>{db.close();store.close();});
    const remote=async(route,data,key,signal,url)=>{
        calls.push({route,count:data.input?.length});
        assert.ok(!JSON.stringify(data).includes('无关篇章'));
        if(mode==='fail')throw Error('故障样例');
        if(route==='embeddings'){
            assert.equal(url,'https://vector.test/v1/embeddings');
            assert.equal(key,'key-v');
            return {data:data.input.map((s,index)=>({index,embedding:index===0||s.includes('向量段落')?[1,0]:[0,1]}))};
        }
        assert.equal(url,'https://rank.test/v1/rerank');
        assert.equal(key,'key-r');
        return {results:data.documents.map((s,index)=>({index,relevance_score:s.includes('重排段落')?1:0}))};
    };
    const config=ctx.extensionSettings.st_story_core;
    config.schemes=[{id:'v',url:'https://vector.test/v1',model:'v'},{id:'r',url:'https://rank.test/v1',model:'r'}];
    const vector=['vector','both','fail'].includes(mode),rerank=['rerank','both','fail'].includes(mode);
    config.assignments={vector:vector?'v':'',rerank:rerank?'r':''};
    const requests=[];
    t.mock.method(globalThis,'fetch',async(url,options)=>{
        const data=JSON.parse(options.body);
        if(url.endsWith('/secrets'))return Response.json({secrets:{v:'key-v',r:'key-r'}});
        if(url.endsWith('/novels'))return Response.json(db.run(data));
        if(url.endsWith('/library'))return Response.json({items:[],rev:0,books:db.books(data.scope)});
        if(url.endsWith('/retrieve')){
            requests.push(data);
            return Response.json(await retrieve(store,data,options.signal,remote));
        }
        return Response.json([]);
    });
    const reads=[];
    const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,data)=>{
        reads.push({role,data});
        return {picks:[]};
    });
    config.profiles.recall={url:'https://mock.test/v1',model:'mock'};
    config.activeScope=liveScope(ctx);
    const {scope:chat}=await lineage(ctx);
    await engine.novels({era:'D3',action:'import',text},engine.library.key());
    await engine.before([],131072,null,'normal');
    const {preview,catalog}=engine.data;
    assert.deepEqual(reads,[],'只有剧情时不调用记忆模型');
    assert.doesNotMatch(preview,/西门凭证|新码头的灯火/);
    assert.match(preview,mode==='fail'||mode==='local'?/默认段落/:rerank?/重排段落/:/向量段落/);
    assert.match(preview,/原著整章/);
    assert.doesNotMatch(preview,/无关篇章|附近原著剧情|剧情线索/);
    assert.equal(requests.length,mode==='local'?0:1);
    if(requests.length){
        assert.equal(requests[0].source,'novel');assert.notEqual(requests[0].scope,chat);
        assert.ok(requests[0].documents.every(d=>d.id.startsWith('N')));
    }
    assert.deepEqual(calls.map(c=>c.route),[...(vector?['embeddings']:[]),...(rerank?['rerank']:[])]);
    if(vector&&mode!=='fail')assert.match(catalog,/原著检索 向量/);
    if(rerank&&mode!=='fail')assert.match(catalog,/重排 \d+ 条/);
    const history={role:'assistant',content:'先前正文<douluo_state>{"x":1}</douluo_state><UpdateVariable>旧块</UpdateVariable>'};
    const assembled={chat:[history,{role:'user',content:'找钟。'}]};
    engine.capture(assembled);
    assert.equal(assembled.chat[0].content,'先前正文');
    assert.match(history.content,/旧块/);
    assert.match(engine.data.capture,/原文注入 1\/1 章.*当前整章已注入/);
    assert.match(catalog,/当前整章 D3·007#1 第(?:44|46|47)章/);
    assert.doesNotMatch(JSON.stringify(assembled),/西门凭证|新码头的灯火/);
    assert.match(JSON.stringify(assembled),/青铜铸钟/);
    assert.doesNotMatch(JSON.stringify(assembled),/附近原著剧情/);
    if(mode==='both'){
        await engine.before([],131072,null,'normal');
        assert.equal(calls[2].count,1,'第二次只向量化查询');
    }
    engine.reset();
});

test('改名只影响当前公开的启用标记，旧分支及暂停设置不迁移',async t=>{
    const ctx=context(),cfg=ctx.extensionSettings.st_story_core;
    const old=scopeName(ctx);
    cfg.activeScope=old;
    cfg.profiles=Object.fromEntries(['memory','delta','recall'].map(k=>[k,{url:'https://mock.test/v1',model:'mock'}]));
    t.mock.method(globalThis,'fetch',async()=>Response.json([]));
    const engine=createEngine(()=>ctx,()=>{},async()=>({}));
    await engine.refresh();
    engine.ensureAutoEnable();
    assert.equal(cfg.activeScope,JSON.stringify(['new.png','测试']));
    assert.equal(engine.current(),old);assert.ok(engine.enabled());
    engine.activateScope(false);engine.ensureAutoEnable();
    assert.equal(cfg.activeScope,'');assert.ok(cfg.pausedScopes.includes(old));
    engine.reset();
});

test('两段索引中间的章节也能定位和展开，跨卷和普通查阅的范围不变',async t=>{
    const db=openNovels(':memory:');t.after(()=>db.close());
    const plot='D3·063',title='50 无尽西山披血衣（中）',anchor='守卫换班时敲响了铜钟。';
    db.run({action:'import',scope,era:'D3',text:'第978章 守卫\n'+anchor+'\n第1001章 遥远的城镇\n雨落了下来。'});
    const read=scene=>db.run({action:'read',scope,alternatives:true,requests:[{plot,title,anchor,scene}]}).results;
    assert.deepEqual(read(false),[]);
    const [hit]=read(true);
    assert.equal(hit.era,'D3');
    const [{seq,chapter}]=hit.candidates;
    assert.equal(chapter,978);
    const req={plot,title,rev:hit.rev,seq,chapter,radius:4,scene:true};
    const expanded=db.run({action:'expand',scope,requests:[req]});
    assert.equal(expanded.results[0].passages.find(p=>p.center).body,anchor);
    assert.throws(()=>db.run({action:'expand',scope,requests:[{...req,scene:false}]}),/原著参数/);
});

test('已换书时拒绝用旧的候选序号读取新书',async t=>{
    const db=openNovels(':memory:');t.after(()=>db.close());
    const era='D3',book=db.run({action:'import',era,scope,text}).books[0];
    const chapter={plot:'D3·007',title,section:era,nodes:[{where:'东海公园',text:'青铜铸钟',node:1}]};
    const current={...chapter.nodes[0],chapter,compatible:true,code:'D3·007#1',distance:0};
    const timeline={route:{current,nodes:[current]},preview:{}};
    const plots=directPlot(timeline.route,{}),prior=structuredClone(plots);
    await assert.rejects(readPassages({scope,query:'青铜铸钟',sources:[{chapter,node:current,current:true}],check(){},
        db:async(_,data)=>db.run(data),rerank:async()=>{
            db.run({action:'import',era,scope,text,rev:book.rev});return {};
        }}),/conflict/);
    assert.deepEqual(plots,prior);
});
