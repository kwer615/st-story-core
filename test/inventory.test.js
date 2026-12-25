import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryOf} from '../lib/inventory.js';
import {stateResult} from '../lib/ledger.js';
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
