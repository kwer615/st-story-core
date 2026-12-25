import test from 'node:test';
import assert from 'node:assert/strict';
import {project,stateResult} from '../lib/ledger.js';
import {missingNotes} from '../lib/item-notes.js';
import {inventoryHtml} from '../lib/bag.js';
import {roster,profileGroups} from '../lib/people.js';
import {personSheet} from '../lib/person-dialog.js';
import {connectBubbles,avatarSources} from '../lib/portraits.js';
import {candidates} from '../lib/recall.js';

test('Old item notes stay on their owner and branch. No possession or evidence is fabricated.',()=>{
    const bag={type:'主角',name:'主角',field:'物品',value:'布袋（内含旧书、两枚铜币）',quote:'这段原文不显示'};
    const turns=[{floor:2,id:'a',delta:{changes:[bag]}}];
    const path=new Map([[2,'a'],[4,'b'],[6,'c'],[8,'d']]);
    const pending=missingNotes(project(turns,path).state);
    assert.deepEqual(pending.map(x=>x.name),['布袋','旧书','铜币']);
    const delta=stateResult({changes:[],itemNotes:{1:'收纳小件的布袋',2:'旧版图册',3:'零钱',4:'多余'}},[],{},pending);
    turns.push({floor:4,id:'b',delta});
    const state=project(turns,path).state;
    assert.equal(missingNotes(state).length,0);
    const html=inventoryHtml(state);
    assert.match(html,/summary class="bag-line".*布袋.*<\/summary><p class="wrap">收纳小件的布袋/);
    assert.doesNotMatch(html,/ open|原文|多余|最近变动/);
    assert.ok(missingNotes(project(turns,new Map([[2,'a']])).state).length===3);
    turns.push({id:'c',floor:6,delta:{changes:[{...bag,value:'无'}]}},{id:'d',floor:8,delta:{changes:[bag]}});
    assert.equal(missingNotes(project(turns,path).state).length,3);
});
test('New descriptions are independent of the inventory value and survive a quantity update',()=>{
    const quote='林夏收起了三支笔。';
    const delta=stateResult({changes:[],inventory:[{owner:'林夏',quote,add:[{name:'钢笔',quantity:3,description:'蓝墨水'}]}]},[{id:1,text:quote}]);
    assert.equal(delta.changes[0].value,'钢笔×3');
    const data=project([{floor:2,id:'a',delta},{floor:4,id:'b',delta:{changes:[{...delta.changes[0],value:'钢笔×2'}]}}],new Map([[2,'a'],[4,'b']]));
    const html=personSheet(roster(data.state)[0]);
    assert.match(html,/class="quantity">2</);
    assert.match(html,/蓝墨水/);
    assert.doesNotMatch(html,/林夏收起/);
});
test('Profile fields follow current records and fall back to the card without altering either',()=>{
    const rows=[{field:'衣着',value:'束袖外套，短靴'},{field:'袜履',value:'白袜'},{field:'武魂',value:'月弓'}];
    const sheet=Object.fromEntries(profileGroups(rows,{soul:'旧值',level:0,rings:'两黄',gender:'女'}).flatMap(pair=>pair[1]));
    assert.equal(sheet.鞋子,'短靴');assert.equal(sheet.衣着,'束袖外套');assert.equal(sheet.袜履,'白袜');
    assert.equal(sheet.胸乳,'未记录');assert.equal(sheet.蜜穴,'未记录');
    assert.equal(sheet.武魂,'月弓');assert.equal(sheet.魂环配比,'两黄');assert.equal(sheet.等级,'0');
    assert.equal(rows[0].value,'束袖外套，短靴');
});
test('Shared avatar rotation changes on even reply floors, preserves custom pictures and detaches cleanly',()=>{
    const ctx={card:'四时长卷',era:'D2',name:'阿远'};
    const pool=p=>p.avatars||['face'];
    const api={avatarPool:pool,avatarSource:p=>pool(p)[0]};
    const pack={D2:{阿远:{gal:'portrait'}}};
    const clear=connectBubbles(api,()=>ctx,()=>pack,{});
    const host={DouluoMessageBubbles:api};
    assert.deepEqual(api.avatarPool(ctx),['face','portrait']);
    assert.equal(api.avatarSource(ctx,false,2),'portrait');
    assert.equal(avatarSources({...ctx,floor:2},host,pack)[0],'portrait');
    assert.equal(avatarSources({...ctx,floor:4},host,pack)[0],'face');
    assert.deepEqual(api.avatarPool({...ctx,avatars:['custom']}),['custom']);
    ctx.card='另一张卡';assert.deepEqual(api.avatarPool(ctx),['face']);
    clear();assert.equal(api.avatarPool,pool);
});
test('A short title can compete with long unrelated summaries within the existing budget',()=>{
    const topic={title:'白鹭画册归还日期',kind:'约定',people:['林夏'],summary:'她把日期写在纸上',id:'E2-1',floor:2};
    const noise=Array.from({length:160},(_,i)=>({...topic,id:'E'+(4+i)+'-1',floor:4+i,title:'门外日常'+i,summary:'校门外的柳树旁等林夏，明早要去一趟图书馆还书。'}));
    const idx=candidates([topic,...noise],[],'我在校门外的柳树旁等林夏，明早要去一趟图书馆还书，顺便问问白鹭画册。','',[]);
    assert.ok(idx.byId.has(topic.id));
    assert.ok(idx.directory.join('\n').length<=4200);
});
