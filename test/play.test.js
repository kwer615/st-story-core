import assert from 'node:assert/strict';
import test from 'node:test';
import {project,segments,stateResult} from '../lib/ledger.js';
import {candidates,worldRows,materialize} from '../lib/recall.js';
import {request} from '../lib/models.js';
const book={entries:[
 {comment:'D2|剧情|120|海岛',content:'1. (历7年3月2日·船坞) 工人要换舵。\n2. (历7年3月5日·海湾) 宁宁修好了船。'},
 {comment:'D2|人物·宁宁',content:'身份: 木工\n外貌: 金色短发。'},
 {comment:'D3|剧情|005|海岛',content:'1. (历7年3月5日·海湾) 百年后的造船厂。'}
]};
test('A dated scene can supply one same-era node even after an empty model pick',()=>{
 const catalog=worldRows(book,'D2',true);
 const idx=candidates([],catalog,'我进船舱看看','历7年3月5日，海湾。',[]);
 const text=materialize({picks:[]},idx,[],'').join('');
 assert.match(text,/120#2/);assert.match(text,/工人要换舵/);
 assert.doesNotMatch(text,/百年后/);
 assert.equal(idx.people[0].appearance,'金色短发。');
 const miss=candidates([],catalog,'还记得历7年3月5日海湾吗？','城里',[]);
 assert.equal(miss.pin,null);
 const alt=candidates([],catalog,'','历7年3月5日，海湾。',[{type:'场景',field:'剧情编号',value:'支线'}]);
 assert.equal(alt.pin,null);
});
test('Only confirmed presence evidence can change the cast',()=>{
 const a=stateResult({cast:[{name:'宁宁',presence:'附近',quote:'宁宁在隔壁'},{name:'风',presence:'是',quote:'来了'}],changes:[]},segments('宁宁在隔壁。'));
 assert.equal(a.changes.length,1);assert.equal(a.changes[0].field,'在场');assert.equal(a.omitted,1);
});
test('Empty output with reasoning exhaustion is distinguishable from invalid JSON',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});
 globalThis.fetch=async()=>Response.json({choices:[{message:{content:''},finish_reason:'length'}],usage:{completion_tokens:500,completion_tokens_details:{reasoning_tokens:500}}});
 await assert.rejects(request('memory',{url:'https://example.invalid',model:'offline'},'',{},new AbortController().signal),/推理用尽/);
});
test('A move invalidates stale attendance and keeps previous positions, plans do not prove arrival',()=>{
 const old={id:'a',floor:1,delta:{changes:[{type:'人物',name:'宁宁',field:'在场',value:'是'},{type:'人物',name:'宁宁',field:'位置',value:'船坞'}]}};
 const delta={sceneChanged:true,cast:[{name:'卢平',presence:'是',quote:'卢平接过船票'}],
  changes:[{type:'场景',field:'地点',value:'浮桥',quote:'到浮桥交票'}]};
 const changes=stateResult(delta,segments('浮桥上，卢平接过船票。'));
 assert.equal(changes.sceneChanged,true);
 const {state}=project([old,{id:'b',floor:2,delta:changes}],new Map([[1,'a'],[2,'b']]));
 assert.deepEqual(state.filter(s=>s.field==='在场').map(s=>s.name),['卢平']);
 assert.equal(state.find(s=>s.name==='宁宁').value,'船坞');
 assert.throws(()=>stateResult(delta,segments('我想去浮桥。')));
});
test('A fast summary becomes available while status still runs',async()=>{
 const {summarizeTurn}=await import('../lib/ledger.js');
 let unblock,started;
 const wait=new Promise(resolve=>unblock=resolve);
 const save=new Promise(resolve=>started=resolve);
 const finished=summarizeTurn(segments('夜航。'),{memory:async()=>({events:[]}),delta:async()=>{await wait;return {changes:[]}}},{},started);
 assert.equal(await save,'memory');
 unblock();
 assert.ok((await finished).out.delta);
});
