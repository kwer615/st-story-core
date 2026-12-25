import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryOf} from '../lib/inventory.js';
import {project,stateResult,describeState} from '../lib/ledger.js';
import {inventoryHtml} from '../lib/bag.js';
import {missingNotes} from '../lib/item-notes.js';

const quote='她整理了桌上的东西。';
const parts=[{id:1,text:quote}];
const blank={changes:[]};
function edit(change,lists={}){
    return stateResult({changes:[],inventory:[{owner:'主角',quote,...change}]},parts,lists);
}
function history(...deltas){
    const rows=deltas.map((delta,i)=>({id:'r'+i,floor:i*7+1,delta}));
    return project(rows,new Map(rows.map(t=>[t.floor,t.id]))).state;
}
const add=edit({add:[
    {name:'凭证',kind:'常备',description:'出入仓库'},
    {name:'药剂',kind:'消耗',quantity:3,description:'恢复体力'},
    {name:'临时号牌',kind:'临时',description:'在窗口排队'}
]});
const lists=inventoryOf(history(add),'');
test('Doses, whole stacks, containers, invalid quantities and unrelated possessions',()=>{
    const less=edit({consume:{2:1}},lists);
    const state=history(add,less);
    assert.equal(state[0].value,'凭证、药剂×2、临时号牌');
    assert.equal(missingNotes(state).length,0);
    const end=edit({consume:{2:2}},inventoryOf(state,''));
    assert.equal(history(add,less,end)[0].value,'凭证、临时号牌');
    for(const consume of [{2:0},{2:-1},{2:1.5},{2:4},{99:1}]){
        assert.throws(()=>edit({consume},lists));
    }
    assert.throws(()=>edit({remove:[2],consume:{2:1}},lists));
    const old={主角:{1:'三瓶药水（止血）',2:'纸袋（内含笔、尺）'}};
    assert.equal(edit({consume:{1:2}},old).changes[0].value,'药水（止血）、纸袋（内含笔、尺）');
    assert.equal(edit({consume:{1:1}},{主角:{1:'药水×3（止血）'}}).changes[0].value,'药水（止血）×2');
});
test('Only temporary items disappear after three completed status turns. Reading does not advance time.',()=>{
    assert.equal(history(add,null,blank,null,blank)[0].value,add.changes[0].value);
    const state=history(add,blank,blank,blank);
    assert.equal(state[0].value,'凭证、药剂×3');
    assert.equal(missingNotes(state).length,0);
    assert.equal(state[0].itemNotes.length,2);
    assert.doesNotMatch(describeState(state)+inventoryHtml(state)+JSON.stringify(inventoryOf(state,'')),/号牌|排队/);
    assert.match(history(add,blank)[0].value,/临时号牌/);
    assert.equal(history(add,blank,blank,blank)[0].value,state[0].value);
});
test('Renumbering, simultaneous owners and choosing to retain an item cannot transfer its timer',()=>{
    const second=edit({owner:'小明',add:[{name:'临时号牌',kind:'常备'}]});
    const reduced=edit({remove:[1]},lists);
    const state=history(add,second,reduced,blank);
    assert.equal(state[0].value,'药剂×3');
    assert.equal(state[1].value,'临时号牌');
    const keep=stateResult({...blank,itemScope:{主角:{3:'保留'}}},parts,lists);
    assert.match(history(add,second,keep,blank,blank)[0].value,/临时号牌/);
});
test('A fresh reference renews a temporary item. Reserves cannot become clutter through a later classification.',()=>{
    const misclassified=stateResult({...blank,itemScope:{主角:{1:'临时',2:'临时'}}},parts,lists);
    const using={changes:[{name:'主角',type:'主角',field:'状态',value:'等候',quote:'举起临时号牌'}]};
    assert.match(history(add,misclassified,blank,using,blank,blank)[0].value,/临时号牌/);
    assert.equal(history(add,misclassified,blank,using,blank,blank,blank)[0].value,'凭证、药剂×3');
});
test('Legacy bags stay intact by default. Only valid existing slots can be flagged; contents stay safe.',()=>{
    const bag={changes:[{type:'主角',name:'主角',field:'物品',value:'盒子（内含票据）、空纸杯、备用钥匙'}]};
    const before=history(bag,blank,blank,blank);
    assert.equal(before[0].value,bag.changes[0].value);
    const mark=stateResult({...blank,itemScope:{主角:{1:'临时',2:'临时',5:'临时'},小明:{1:'临时'}}},parts,inventoryOf(before,''));
    assert.equal(mark.itemLife.length,2);
    assert.equal(history(bag,mark,mark,mark,mark)[0].value,'票据、备用钥匙');
});

