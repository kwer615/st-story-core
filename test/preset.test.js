import test from 'node:test';
import assert from 'node:assert/strict';
import {minimumPG,request} from '../lib/models.js';
import {storyText,segments} from '../lib/ledger.js';
const model='playground-gemini-4-hydrogen';
test('The custom ST backend forwards PG options inside the custom body without losing other fields',()=>{
 const p={model,chat_completion_source:'custom',custom_include_body:'{"seed":8,"extra_body":{"google":{"key":"existing"}}}',reasoning_effort:'max'};
 assert.ok(minimumPG(p));
 const b=JSON.parse(p.custom_include_body);
 assert.equal(b.seed,8);
 assert.equal(b.reasoning_effort,'none');
 assert.equal(b.extra_body.google.key,'existing');
 assert.deepEqual(b.extra_body.google.thinking_config,{include_thoughts:false,thinking_budget:0});
 const other={model:'other'};
 assert.equal(minimumPG(other),false);assert.deepEqual(other,{model:'other'});
});
test('PG Helium and the fallback use the same streaming and auxiliary settings',()=>{
 for(const model of ['playground-gemini-helium','playground-gemini-4-neon']){
    const p={model};
    assert.equal(minimumPG(p),true);
    assert.equal(p.reasoning_effort,'none');
    assert.equal(p.extra_body.google.thinking_config.thinking_budget,0);
 }
 assert.equal(minimumPG({model:'build-gemini-helium'}),false);
});
test('Only actual reported reasoning counts are displayed',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});
 let count;
 globalThis.fetch=async(_,opts)=>{
  const req=JSON.parse(opts.body);
  assert.equal(req.extra_body.google.thinking_config.thinking_budget,0);
  return Response.json({choices:[{message:{content:'{"events":[]}'}}],usage:{completion_tokens_details:{reasoning_tokens:13}}});
 };
 await request('memory',{url:'https://example.invalid',model,toolMode:'json',effort:'none'},'',{},new AbortController().signal,x=>count=x.reasoning);
 assert.equal(count,13);
});
test('Split only the manuscript, excluding unchosen branches and alternate scenes',()=>{
 const text='屋里只剩两个人。'.repeat(600);
 const b='<Thought>标签示例</Thought><douluo_scene time="中午"/>'+text+'<douluo_choices>去码头</douluo_choices><parallel_world>别处</parallel_world><douluo_state>{}</douluo_state>';
 assert.equal(storyText(b),text);
 assert.equal(segments(b).map(x=>x.text).join(''),text);
 assert.equal(storyText('正文<douluo_choices>未封闭的选项'),'正文');
 assert.equal(storyText('<Thought>未完成'),'');
});
test('Scene clock carries the date while the ending takes precedence over its opening location',async()=>{
 const {sceneFields,mergeScene}=await import('../lib/ledger.js');
 const raw='<douluo_scene time="历7年5月3日 上午" location="船坞" weather="雨" /><span class="em">到海湾。</span>';
 const merged=mergeScene({changes:[{type:'场景',field:'地点',value:'海湾'},{type:'场景',field:'时间',value:'中午'}]},sceneFields(raw));
 assert.deepEqual(merged.changes.map(x=>x.value),['海湾','历7年5月3日 中午','雨']);
 assert.equal(storyText(raw),'到海湾。');
});
test('A pending turn cannot inject the previous attendance, location or temporary inventory',async()=>{
 const {contextState}=await import('../lib/ledger.js');
 const state=[{type:'场景',field:'地点',value:'船坞'},{type:'人物',field:'在场',value:'是'},
 {type:'主角',field:'物品',value:'旧钥匙'},{type:'人物',field:'面容',value:'棕色长发'}];
 assert.deepEqual(contextState(state,true),[state[3]]);
 assert.equal(contextState(state,false),state);
});
test('Old pacing preferences cannot reorder or rewrite the preset, PG suppression stays automatic',async t=>{
 const {createEngine}=await import('../lib/engine.js');
 const ctx={name2:'测试',chatId:'preset',chat:[{mes:'给我讲讲。',is_user:true}],extensionSettings:{st_story_core:{pacingAtEnd:true}},
    getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(){}};
 t.mock.method(globalThis,'fetch',async()=>Response.json([]));
 const engine=createEngine(()=>ctx,()=>{});
 engine.config.activeScope=engine.current();
 t.after(()=>engine.reset());
 await engine.before([],8192,null,'normal');
 const text='<word_count_and_pacing>dl_wordcount_target\n本轮纯小说正文 4000~5000字\n- 开篇切入（约 25%）\n- 核心展开（约 55%）\n- 自然收束（约 20%）\n</word_count_and_pacing>';
 const chat=[{role:'system',content:text},{role:'user',content:ctx.chat[0].mes}];
 const original=structuredClone(chat);
 engine.capture({chat});
 assert.deepEqual(chat,original);
 const req={chat_completion_source:'custom',model,messages:chat};
 engine.generationSettings(req);
 assert.equal(req.reasoning_effort,'none');
 assert.deepEqual(chat,original);
 const other={chat_completion_source:'custom',model:'other',messages:chat};
 engine.generationSettings(other);
 assert.ok(!('reasoning_effort' in other));
});
