import test from 'node:test';
import assert from 'node:assert/strict';
import {describeState} from '../lib/ledger.js';
import {candidates,materialize} from '../lib/recall.js';
test('A witness to the payment is distinct from a present companion and the private balance',()=>{
 const state=[{type:'主角',name:'主角',field:'资金',value:'二十枚'},
    {type:'人物',name:'小雨',field:'在场',value:'是'},{type:'人物',name:'阿雪',field:'在场',value:'否'}];
 const quote='小满付了三枚。';
 const event={id:'E2-0',floor:2,part:1,kind:'亲历',title:'付钱',people:['小满'],knownBy:['阿雪'],quote,summary:quote};
 function run(){
   const index=candidates([event],[],'付钱','',state);
   return materialize({picks:[{id:event.id}]},index,[{},{},{mes:quote}],'付钱')[0];
 }
 assert.match(run(),/知情人 阿雪 在场人物中有知情记录的：暂无/);
 event.knownBy.push('小雨');
 assert.match(run(),/在场人物中有知情记录的：小雨/);
 assert.match(describeState(state),/个人账册.*二十枚/);
});
test('An old, specific subject survives a long move with familiar scenery and several errands',async()=>{
 const {rank}=await import('../lib/recall.js');
 const opening=Array.from({length:140},(_,i)=>String.fromCharCode(0x5200+i)).join('');
 const routine='我拿起书包走过街角的小店';
 const familiar=Array.from({length:60},(_,i)=>({floor:100+i,label:routine+'，一路向东。'}));
 const old={floor:1,label:'托我留意榉木雕花窗棂的下落'};
 const rows=[...familiar,old];
 for(const query of [opening+'，'+routine+'，打听榉木雕花窗棂的下落。','先找榉木雕花窗棂的下落。'+opening+'，'+routine]){
   const first=rank(rows,query,true)[0];
   assert.equal(first.row,old);
   assert.ok(first.pairs>=6);
 }
 assert.equal(rank(rows,opening+'榉木雕花窗棂')[0].row,old);
});
test('Quantity ties distinguish fifteen from fifty-five with identical units',async()=>{
 const {rank}=await import('../lib/recall.js');
 const ranked=rank([{label:'尾款五十五枚铜币'},{label:'尾款十五枚铜币'}],'还记得十五枚铜币',true);
 assert.equal(ranked[0].row.label,'尾款十五枚铜币');
 assert.ok(ranked[0].score>ranked[1].score);
});
