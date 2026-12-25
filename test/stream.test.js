import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from '../lib/engine.js';
import {openStore} from '../server/store.mjs';

const scene='<douluo_scene location="学院">';
test('Hold a truncated stream across refresh, then accept a complete continuation once',async t=>{
 const db=openStore(':memory:'),calls=[],ctx={name2:'测试',chatId:'hold',chat:[{is_user:true,mes:'走吧。'}],
    extensionSettings:{},getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(){}};
 const prev=globalThis.fetch;
 globalThis.fetch=async(url,o)=>{
    const data=JSON.parse(o.body);
    return Response.json(url.endsWith('read')?db.read(data.scope):db.write(data));
 };
 t.after(()=>{globalThis.fetch=prev;db.close()});
 const engine=createEngine(()=>ctx,()=>{},async role=>{
    calls.push(role);
    return role==='memory'?{events:[{title:'见面',summary:'见到黎青',people:['黎青'],knownBy:['黎青'],place:'学院',part:1,kind:'亲历',quote:'见到黎青'}]}:
        {changes:[{type:'人物',name:'黎青',field:'在场',value:'是',quote:'见到黎青'}]};
 });
 for(const k of ['memory','delta'])engine.config.profiles[k]={model:'fixture',url:'stub'};
 engine.config.activeScope=engine.current();
 await engine.before([],8192,null,'normal');
 ctx.streamingProcessor={generator:{finishReason:'eof'}};
 ctx.chat.push({mes:scene+'在学院见到黎青。'});
 engine.receive(1);await engine.settle();await engine.refresh();
 assert.match(engine.data.held,/暂未写入/);
 assert.equal(engine.data.active.length,0);assert.deepEqual(calls,[]);
 await engine.before([],8192,null,'continue');
 engine.generationSettings({model:'playground-gemini-4-hydrogen'});
 ctx.streamingProcessor.generator.finishReason='done';
 engine.receive(1);await engine.settle();
 assert.deepEqual(calls,[]);
 await engine.before([],8192,null,'continue');
 ctx.streamingProcessor.generator.finishReason='length';
 engine.receive(1);await engine.settle();
 assert.deepEqual(calls,[]);
 await engine.before([],8192,null,'continue');
 ctx.streamingProcessor.generator.finishReason='stop';
 const saved=ctx.chat[1].mes;
 ctx.chat[1].mes='<Thought>未闭合的测试段。';
 engine.receive(1);await engine.settle();await engine.refresh();
 assert.match(engine.data.held,/没有可识别的正文/);
 await engine.recover();
 assert.equal(engine.data.active.length,0);assert.deepEqual(calls,[]);
 await engine.before([],8192,null,'continue');
 ctx.chat[1].mes=saved+'她在桥头';
 engine.receive(1);engine.receive(1);await engine.settle();
 assert.deepEqual(calls.sort(),['delta','memory']);
 assert.ok(!engine.data.held);
 assert.ok(engine.data.active[0]?.memory&&engine.data.active[0]?.delta);
});

test('No automatic story regeneration, deletion or extraction for empty replies with old settings',async t=>{
 const user={is_user:true,mes:'走吧。'},ctx={name2:'测试',chatId:'empty',chat:[user],
    extensionSettings:{st_story_core:{mainRetries:3}},getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(){}};
 t.mock.method(globalThis,'fetch',async url=>{
    assert.ok(url.endsWith('/read'));
    return Response.json([]);
 });
 const generate=ctx.generate=t.mock.fn();
 const engine=createEngine(()=>ctx,()=>{},async()=>assert.fail('no extraction for empty replies'));
 engine.config.activeScope=engine.current();
 t.after(()=>engine.reset());
 for(const body of ['', '<think></think>']){
    ctx.chat=[user];
    await engine.before([],8192,null,'normal');
    ctx.streamingProcessor={generator:{finishReason:'stop'}};
    ctx.chat.push({mes:body});
    engine.receive(1);
    await engine.settle();
    assert.equal(ctx.chat.length,2);
    assert.equal(ctx.chat[1].mes,body);
    assert.doesNotMatch(engine.data.held,/正在重试/);
    assert.equal(engine.data.active.length,0);
 }
 assert.match(engine.data.held,/没有可识别的正文/);
 assert.equal(generate.mock.callCount(),0);
});
