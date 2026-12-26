import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryOf} from '../lib/inventory.js';
import {stateResult,project,segments} from '../lib/ledger.js';
import * as inventory from '../lib/inventory.js';
import {taskPrompt} from '../lib/task-prompts.js';
import {channelFrame} from '../lib/kcat.js';
const quote='两人交出了信件。';
const parts=[{id:1,text:quote}];
const prior=inventoryOf([{name:'主角',type:'主角',field:'物品',value:'工具盒（扳手、锤子）、书（夹着信件）、铅笔'},{name:'李明',type:'人物',field:'物品',value:'信件、怀表'}],'李明');
test('Handing over items retains containers and unrelated inventory across owners',()=>{
 const {changes}=stateResult({changes:[],inventory:[{owner:'主角',remove:[2],add:['书'],quote},{owner:'李明',remove:[1],quote}]},parts,prior);
 assert.deepEqual(changes.map(r=>r.value),['工具盒（扳手、锤子）、书、铅笔','怀表']);
});
test('Reject unknown inventory slots and ungrounded transfers',()=>{
 for(const row of [{remove:[99],quote},{remove:[1],quote:'没有证据'}])assert.throws(()=>stateResult({changes:[],inventory:[{owner:'主角',...row}]},parts,prior));
});
const bag=value=>({name:'主角',type:'主角',field:'物品',value});
const record=(floor,...changes)=>({id:'turn-'+floor,floor,delta:{changes}});
const trace=rows=>project(rows,new Map(rows.map(r=>[r.floor,r.id])));
const start='车祸前他把钥匙和手机塞进衣袋。';
const into='醒来后他成了另一个世界的婴儿，只有一块玉坠随他而来。';
const added='门房发给他一枚令牌。';
const before=record(1,{...bag('手机、钥匙、玉坠'),quote:start});
const moved=record(2,{type:'主角',name:'主角',field:'体魄',value:'婴儿',quote:into});
test('归属以状态模型决断为准，同一段越界经历可保留、移除部分或全部，未交决定不擅自清包',()=>{
 const data=trace([before]), lists=inventoryOf(data.state,'');
 for(const [ids,end] of [[[],'手机、钥匙、玉坠'],[[1,2],'玉坠'],[[1,2,3],'无']]){
  const raw={changes:[],inventory:ids.length?[{owner:'主角',remove:ids,quote:into}]:[]};
  const delta=stateResult(raw,segments(into),lists,[],data);
  const rows=trace([before,{id:'a',floor:2,delta}]).state;
  assert.equal(rows.find(r=>r.field==='物品').value,end);
 }
});
test('同一持有人多条有依据的操作按原编号一起结算，名字与主角指向同一个包',()=>{
 const raw={changes:[],inventory:[
  {owner:'叶晴',remove:[1],quote:into},
  {owner:'主角',remove:[2],quote:into},
  {owner:'主角',add:[{name:'令牌'}],quote:added}
 ]};
 const delta=stateResult(raw,segments(into+added),{主角:{1:'手机',2:'钥匙',3:'玉坠'}},[],{playerName:'叶晴'});
 assert.equal(delta.changes.length,1);
 assert.equal(delta.changes[0].value,'令牌、玉坠');
 assert.equal(delta.omitted,0);
});
test('历史误记可在新楼由模型逐项纠正，旧证只许移除对应持有人当时已有且一直在包里的物件',()=>{
 const later=record(3,{...bag('手机、钥匙、玉坠、令牌'),quote:added});
 const data=trace([before,moved,later]);
 const lists=inventoryOf(data.state,'');
 const basis=inventory.inventoryBasis(data,lists);
 assert.ok(basis.some(r=>r.owner==='主角'&&r.floor===2&&r.quote===into&&r.slots.join(',')==='1,2,3'));
 const correction={owner:'主角',remove:[1,2],basisFloor:2,quote:into};
 const apply=edit=>stateResult({changes:[],inventory:[edit]},segments('我在走廊上站住。'),lists,[],{...data,inventoryBasis:basis});
 const result=apply(correction);
 assert.equal(result.changes[0].value,'玉坠、令牌');
 for(const wrong of [{owner:'李明'},{remove:[4]},{basisFloor:3},{quote:'凭空编的'},{add:['宝石']},{consume:{3:1}}])
  assert.throws(()=>apply({...correction,...wrong}),JSON.stringify(wrong));
 const gap=trace([before,moved,record(3,{...bag('无'),quote:'所有东西都已送人。'}),record(4,{...bag('手机'),quote:'后来我又买了手机。'})]);
 assert.ok(!inventory.inventoryBasis(gap,inventoryOf(gap.state,'')).some(r=>r.floor===2));
});
test('只更新了持有人状态的原句也能让模型纠正旧包，不把别人的交接混进来',()=>{
 const handed='他把东西交给了值班员。';
 const other='她把书交给了朋友。';
 for (const field of ['状态','近身状态']){
  const data=trace([before,record(2,{type:'主角',name:'主角',field,value:'留在门口',quote:handed},
    {type:'人物',name:'艾青',field,value:'在门厅',quote:other})]);
  const basis=inventory.inventoryBasis(data,inventoryOf(data.state,''));
  assert.deepEqual(basis.filter(r=>r.floor===2),[{owner:'主角',slots:[1,2,3],floor:2,quote:handed}]);
 }
});
test('纠旧账不能把旧证变成本楼的依据，用来删后来获得的物品',()=>{
 const later=record(3,{...bag('手机、钥匙、玉坠、令牌'),quote:added});
 const rows=[before,moved,later];
 const data=trace(rows), lists=inventoryOf(data.state,'');
 const correction={owner:'主角',remove:[1],basisFloor:2,quote:into};
 const delta=stateResult({changes:[],inventory:[correction]},segments('他在走廊站住了。'),lists,[],{...data,inventoryBasis:inventory.inventoryBasis(data,lists)});
 const next=trace([...rows,{id:'4',floor:4,delta}]);
 const present=inventoryOf(next.state,'');
 const basis=inventory.inventoryBasis(next,present);
 assert.deepEqual(basis.filter(b=>b.quote===into).map(b=>[b.floor,b.slots]),[[2,[1,2]]]);
 const removeNew={...correction,basisFloor:4,remove:[3]};
 assert.throws(()=>stateResult({changes:[],inventory:[removeNew]},segments('门外雪停了。'),present,[],{...next,inventoryBasis:basis}));
});
test('同名旧物交出、另收一件后，不继承前一件的旧依据',()=>{
 const data=trace([before,moved]), lists=inventoryOf(data.state,'');
 const received='他上交旧钥匙，领到了新钥匙。';
 const swap={owner:'主角',remove:[2],add:['钥匙'],quote:received};
 const delta=stateResult({changes:[],inventory:[swap]},segments(received),lists,[],data);
 const next=trace([before,moved,{id:'3',floor:3,delta}]);
 const basis=inventory.inventoryBasis(next,inventoryOf(next.state,''));
 assert.deepEqual(basis.find(b=>b.floor===2)?.slots,[1,3]);
});
test('多条操作有一条证据无效时不能合并进正确的删除里，也不能抹掉它',()=>{
 const delta=stateResult({changes:[],inventory:[{owner:'主角',remove:[1],quote},{owner:'主角',remove:[3],quote:'没有这句话'}]},parts,prior);
 assert.equal(delta.omitted,1);
 assert.equal(delta.changes[0].value,'书（夹着信件）、铅笔');
});
test('状态模型在直出和两个工具模式均可按持有关系纠错，记忆渠道不参与背包处理',()=>{
 const payload={inventories:{主角:{1:'旧物'}},inventoryBasis:[{owner:'主角',slots:[1],floor:2,quote:into}]};
 for(const mode of ['required','auto','json']){
  const frame=channelFrame('delta',mode,taskPrompt('delta',undefined,payload),payload);
  assert.match(JSON.stringify(frame.messages),/basisFloor/);
  assert.match(JSON.stringify(frame.messages),/并未随身|没有随身|持有关系/);
  if(mode!=='json'){
   const message=frame.messages.find(m=>m.content?.includes('【game_content JSON Schema】'));
   assert.match(message.content.split('【game_content JSON Schema】')[1],/"basisFloor"/);
  }
 }
 assert.doesNotMatch(taskPrompt('memory',undefined,payload),/inventoryBasis|basisFloor/);
});
