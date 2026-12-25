import test from 'node:test';
import assert from 'node:assert/strict';
import {playerSeed} from '../lib/player.js';
import {project,stateResult,describeState,storyText,sceneFields} from '../lib/ledger.js';
import {profileGroups} from '../lib/people.js';
import {missingAppearance} from '../lib/appearance.js';
import {stateHtml} from '../lib/layout.js';

const sample={player:{name:'小晴',gender:'女',level:36,soulPowerPct:0,title:'魂尊',hp:88,age:22,
    origin:'南城',appearance:'黑发',outfit:'白衬衫，灰外套'},souls:[{name:'尺'},{name:'笔'}]};
const seed=data=>playerSeed({chatMetadata:{variables:{douluo_state:data}}});
const index=rows=>Object.fromEntries(rows.map(r=>[r.field,r.value]));

test('chat-local card values survive empty updates and never leak to an empty chat',()=>{
    const initial=seed(sample);
    assert.deepEqual(seed(JSON.stringify(sample)),initial);
    for(const data of [null,{},'{', {...sample,uninitialized:true}])assert.deepEqual(seed(data),[]);
    const {state}=project([],new Map(),initial);
    const values=index(state);
    assert.deepEqual([values.等级,values.魂力,values.武魂,values.衣着],['36级','0%','尺、笔','白衬衫，灰外套']);
    assert.ok(missingAppearance(state).主角.includes('鞋子'));
    const html=stateHtml(state,'主角','玩家');
    for(const term of ['小晴','<h3>修炼</h3>','魂尊','36级','0%','外貌与衣着','黑发','身份与经历'])assert.ok(html.includes(term),term);
    assert.doesNotMatch(html,/没有原文|#0|物品/);
    assert.match(describeState(state),/主角·魂力 0%/);
});
test('clothing by real name and ordinary deltas share the same player, including replays',()=>{
    const state=seed(sample),quote='小晴脱下灰外套，换好布鞋，恢复到六成魂力。';
    const delta=stateResult({changes:[{type:'主角',field:'剩余魂力',value:'60%',quote}],
        appearance:[{name:'小晴',衣着:'灰外套',remove:true,quote},{name:'主角',鞋子:'布鞋',quote}]},
        [{text:quote}],{},[],{state});
    const rows=[{floor:2,id:'a',delta},{floor:4,id:'b',delta:{changes:[{type:'人物',name:'小晴',field:'服装',value:'校服',quote}]}}];
    const current=project(rows,new Map([[2,'a']]),state).state;
    assert.deepEqual([index(current).衣着,index(current).魂力,index(current).鞋子],['白衬衫','60%','布鞋']);
    assert.ok(current.every(row=>row.type==='主角'));
    assert.equal(index(project(rows,new Map([[2,'a'],[4,'b']]),state).state).衣着,'校服');
    assert.equal(index(project(rows,new Map(),state).state).衣着,'白衬衫，灰外套');
});
test('card and status details retain separate columns and distinct sources',()=>{
    const base={gender:'女',胸乳:'记录甲',appearanceDetails:{privates:'记录乙'}};
    const table=rows=>Object.fromEntries(profileGroups(rows,base).flatMap(g=>g[1]));
    assert.equal(table([]).胸乳,'记录甲');
    assert.equal(table([]).蜜穴,'记录乙');
    const delta=stateResult({changes:[],appearance:[{name:'甲',胸乳:'条目一',蜜穴:'条目二',quote:'核对两条'}]},[{text:'已核对两条。'}]);
    assert.equal(table(delta.changes).胸乳,'条目一');
    assert.equal(table(delta.changes).蜜穴,'条目二');
});
test('a scene example inside notes is not the real scene or a memory',()=>{
    const body='<think><douluo_scene location="样例"/>测试</think><Thought>记录</Thought><!--</think>-->\n<douluo_scene location="南城"/>门开了。';
    assert.equal(storyText(body),'门开了。');
    assert.equal(sceneFields(body)[0].value,'南城');
    assert.equal(storyText('<!---->门开了。'),'门开了。');
});

test('开局整句分别保留碎发、肩背、衣裤和随身配饰',()=>{
    const appearance='墨黑碎发微垂额角，眼尾偏长，身量清瘦修长，肩背笔直，常穿深灰立领外衫与暗蓝长裤，腰间系着旧皮带和一只黄铜测距盒，脚踩软底黑布鞋。';
    const p=index(seed({player:{name:'沈砚',appearance}}));
    assert.equal(p.外貌,appearance);
    assert.equal(p.面容,'墨黑碎发微垂额角，眼尾偏长');
    assert.equal(p.身材,'身量清瘦修长，肩背笔直');
    assert.equal(p.衣着,'常穿深灰立领外衫与暗蓝长裤，腰间系着旧皮带和一只黄铜测距盒');
    assert.equal(p.鞋子,'软底黑布鞋');
    const other=index(seed({player:{appearance:'齐耳碎发，肩颈匀称，腰身纤细，娇小挺拔，颈间挂着铜哨，抬眼望向窗外，伸手拨开碎发，转身取下皮带，直起腰身。'}}));
    assert.equal(other.面容,'齐耳碎发');
    assert.equal(other.身材,'肩颈匀称，腰身纤细，娇小挺拔');
    assert.equal(other.衣着,'颈间挂着铜哨');
});
