import test from 'node:test';
import {bindCardEvents} from '../index.js';
import assert from 'node:assert/strict';
import {cardKey,resolveCardBook,detectCardEra,cardClock} from '../lib/card-sync.js';
import {libraryService} from '../lib/library.js';
import {sourceHtml} from '../lib/model-settings.js';

test('Card selection, binding, embedded name, exact title and version family never inherit a chat memory book',()=>{
    const char={avatar:'card.png',name:'四时长卷 v3.1',data:{extensions:{world:'主书'},character_book:{name:'内书'}}};
    const names=['主书','内书',char.name,'四时长卷 v3.0','聊天','四时长卷·记忆·123abc','四时长卷·记忆·123abc-1234'];
    const ctx={chatMetadata:{world_info:'聊天'},characters:[char],characterId:0,getWorldInfoNames:()=>names};
    const cfg={book:'原来的书',cardBooks:{[cardKey(ctx)]:'手选'}};
    assert.equal(resolveCardBook(ctx,cfg),'手选');
    cfg.cardBooks[cardKey(ctx)]='__none__';
    assert.equal(resolveCardBook(ctx,cfg),'');
    cfg.cardBooks={};
    while(names.length>3){
        assert.equal(resolveCardBook(ctx,cfg),names[0]);
        names.shift();
    }
    assert.equal(resolveCardBook(ctx,cfg),'');
    names.push('主书');
    const form=sourceHtml(ctx,{config:cfg,current:()=>'a',autoEra:()=>'D3'});
    assert.match(form,/自动匹配当前角色卡（当前：主书）/);
    assert.doesNotMatch(form,/当前纪元|自动同步角色卡|name="era"/);
});
test('The book displayed and the one read stay identical when the chat binding changes across branches',async()=>{
    const title='斗罗纪元·四时长卷 v3.1',memory='四时长卷·记忆·96b816',seen=[];
    const ctx={characters:[{name:title,avatar:'a.png',data:{extensions:{world:title}}}],characterId:0,
        chatMetadata:{world_info:memory},getWorldInfoNames:()=>[memory,title],
        loadWorldInfo:async name=>{seen.push(name);return {entries:[{comment:'人物',content:'资料'}]};}};
    const config={book:memory,chatEras:{a:'D4'}};
    const lib=libraryService(()=>ctx,config,async()=>({items:[],rev:0}),()=>{});
    const first=await lib.read();
    assert.ok(sourceHtml(ctx,{config}).includes('自动匹配当前角色卡（当前：'+title+'）'));
    ctx.chatMetadata.world_info=memory+'-2222';
    assert.equal((await lib.read()).scope,first.scope);
    assert.deepEqual(seen,[title,title]);
    config.cardBooks={'a.png':memory};
    assert.equal((await lib.read()).name,memory);
});
test('Knowledge service reads embedded entries with no separate book and handles a stale independent file list',async()=>{
    const inline={name:'内书',entries:[{comment:'D2|人物·甲',content:'甲'}]};
    const ctx={characters:[{name:'卡',data:{character_book:inline}}],characterId:0,getWorldInfoNames:()=>[]};
    const config={};
    const lib=libraryService(()=>ctx,config,async()=>({items:[],rev:0}),()=>{});
    assert.equal(await lib.load(),inline);
    ctx.getWorldInfoNames=()=>['内书'];
    ctx.loadWorldInfo=async()=>{throw Error('file unavailable');};
    assert.equal(await lib.load(),inline);
    config.cardBooks={'卡':'__none__'};
    assert.equal(lib.key(),'');
    await assert.rejects(lib.read());
});
test('Card scene hints can come from the card, newest scene or opening and never default an ordinary card to D2',t=>{
    const vars={douluo_state:{era:'D1'},douluo_era:'D2'};
    const ctx={name2:'四时长卷',chatMetadata:{variables:vars},chat:[{is_user:true,mes:'【进入纪元 · 神界】'},{mes:'<douluo_scene time="星海历1年">'}]};
    const old=globalThis.DouluoRuntime;
    globalThis.DouluoRuntime={getState:()=>({era:'D3'})};
    t.after(()=>{if(old)globalThis.DouluoRuntime=old;else delete globalThis.DouluoRuntime;});
    assert.equal(detectCardEra(ctx),'D1');
    assert.equal(detectCardEra({name2:'普通卡'}),undefined);
    delete vars.douluo_state;
    assert.equal(detectCardEra(ctx),'D2');
    delete vars.douluo_era;
    assert.equal(detectCardEra(ctx),'D3');
    delete globalThis.DouluoRuntime;
    assert.equal(detectCardEra(ctx),'D4');
    for(const [i,label] of ['斗魂历','魂导历','联邦历','星海历'].entries()){
        ctx.chat.push({mes:'<douluo_scene place="山" time="'+label+'12年">'});
        assert.equal(detectCardEra(ctx),'D'+(i+1));
    }
    for(const [i,label] of ['斗罗大陆','绝世唐门','龙王传说','终极斗罗','神界'].entries()){
        ctx.chat=[{is_user:true,mes:'【进入纪元 · '+label+'】'}];
        assert.equal(detectCardEra(ctx),i===4?'D2·神界':'D'+(i+1));
    }
    assert.equal(cardClock(()=>({}),()=>'b').era(),'');
});
test('Frontend hints apply before the variable write, respect manual selection and never move to another chat',()=>{
    const ctx={chatMetadata:{variables:{douluo_era:'D1'}}};
    let scope='a';
    const clock=cardClock(()=>ctx,()=>scope);
    assert.equal(clock.sync('D3'),'D3');
    assert.equal(clock.era(),'D3');
    ctx.chatMetadata.variables.douluo_era='D3';
    assert.equal(clock.era(),'D3');
    assert.equal(clock.sync('D4'),'D4');
    scope='b';ctx.chatMetadata={};
    assert.equal(clock.era(),'');
    scope='a';
    assert.equal(clock.era(),'');
});
test('Both era events and opening summaries update immediately and detach on teardown',()=>{
    const host=new EventTarget(),ctl=new AbortController(),values=[];
    bindCardEvents(host,value=>values.push(value),ctl.signal);
    host.dispatchEvent(new CustomEvent('douluo-era-changed',{detail:{era:'D1'}}));
    host.dispatchEvent(new CustomEvent('douluo:era-changed',{detail:{era:'D3'}}));
    for(const type of ['unrelated','douluo:commit-opening'])
        host.dispatchEvent(new MessageEvent('message',{data:{type,summary:{era:'D4'}}}));
    ctl.abort();
    host.dispatchEvent(new CustomEvent('douluo-era-changed',{detail:{era:'D2'}}));
    assert.deepEqual(values,['D1','D3','D4']);
});
