import test from 'node:test';
import assert from 'node:assert/strict';
import {project,stateResult,describeState,mergeScene,sceneFields} from '../lib/ledger.js';
import {inventoryOf} from '../lib/inventory.js';
import {inventoryHtml} from '../lib/bag.js';
import {missingNotes} from '../lib/item-notes.js';
import {storyDays} from '../lib/story-days.js';

const time=value=>({type:'场景',name:'场景',field:'时间',value,quote:value});
const bag=(value,name='主角')=>({type:name==='主角'?'主角':'人物',field:'物品',name,value});
const when=(value,...items)=>({changes:[time(value),...items]});
const first='魂导历14年5月22日 清晨';
const open=when(first);
const quote='她清点了随身带着的物资。';
function edit(change,lists={}){
    return stateResult({changes:[],inventory:[{owner:'主角',quote,...change}]},[{text:quote}],lists);
}
function state(...deltas){
    const rows=deltas.map((delta,i)=>({id:'r'+i,floor:i*4,delta}));
    return project(rows,new Map(rows.map(r=>[r.floor,r.id]))).state;
}
const value=(...ds)=>state(...ds).find(r=>r.field==='物品')?.value;

test('Food disappears after an unmentioned season, even offscreen and in nested old bags',()=>{
    const initial=when(first,bag('铁皮饼干盒（内含两个面包、圆规）、三瓶药剂、纸质饭票、面包刀'),bag('烤鱼、钥匙','同伴'));
    const result=state(initial,when('魂导历14年9月1日 下午'));
    assert.deepEqual(result.filter(r=>r.field==='物品').map(r=>r.value),['三瓶药剂、纸质饭票、面包刀','钥匙']);
    assert.doesNotMatch(describeState(result)+inventoryHtml(result)+JSON.stringify(inventoryOf(result,'同伴')),/两个面包|烤鱼|饼干盒|圆规/);
    assert.equal(value(initial,when('几个月后')),result[1].value);
    assert.equal(value(initial),initial.changes[1].value);
});
test('Per owner daily consumption is shared across stacks and only follows the story date',()=>{
    const init=when(first,bag('干粮×5、鲜食×2、汤勺'));
    const same=when('魂导历14年5月22日 夜晚');
    const next=when('魂导历14年5月23日 清晨');
    assert.equal(value(init,...Array(5).fill(same)),init.changes[1].value);
    assert.equal(value(init,...Array(20).fill(same)),'干粮×5、鲜食×2'); // A loose utensil is not a reserve.
    assert.equal(value(init,next,next),'干粮×5、鲜食、汤勺');
    assert.equal(value(init,next,same,next),'干粮×5、鲜食、汤勺');
    assert.equal(value(init,when('三天后')),'干粮×4、汤勺');
    assert.equal(value(init,when('两个月后')),'无');
});
test('New items after a jump start today, leftovers lose their notes at expiry, protected items stay',()=>{
    const arrival=edit({add:[
        {name:'鲜果拼盘',kind:'食物',quantity:9,description:'新鲜果品'},
        {name:'压缩口粮',kind:'干粮',quantity:5,description:'备用粮食'},
        {name:'金苹果',kind:'常备',description:'任务信物'}
    ]});
    arrival.changes.push(time('三个月后'));
    assert.equal(value(open,arrival),'鲜果拼盘×9、压缩口粮×5、金苹果');
    const result=state(open,arrival,when('三天后'));
    assert.equal(result.find(r=>r.field==='物品').value,'压缩口粮×5、金苹果');
    assert.equal(missingNotes(result).length,0);
    assert.doesNotMatch(inventoryHtml(result),/鲜果拼盘|新鲜果品/);
    assert.equal(value(open,arrival,when('半年后')),'金苹果');
});
test('Scheduled medicine is consumed by interval, expiry is independent, unscheduled medicine stays',()=>{
    const stock=edit({add:[
        {name:'蓝瓶',quantity:5,kind:'药剂',everyDays:2},
        {name:'草药',quantity:6,kind:'药剂',expiresDays:4},
        {name:'备用药剂',quantity:2,kind:'药剂'}
    ]});
    assert.equal(value(open,stock,when('三天后')),'蓝瓶×4、草药×6、备用药剂×2');
    assert.equal(value(open,stock,when('三天后'),when('翌日')),'蓝瓶×3、备用药剂×2');
    assert.equal(value(open,stock,when('半年后')),'备用药剂×2');
});
test('Explicit consumption credits the elapsed interval. Refresh, branch switch and repeated raw bags do not restore stock',()=>{
    const stock=edit({add:[{name:'口粮',kind:'干粮',quantity:6},{name:'药剂',kind:'药剂',quantity:6,everyDays:1}]});
    const used=edit({consume:{1:1,2:1}},inventoryOf(state(open,stock),''));
    used.changes.push(time('次日'));
    assert.equal(value(open,stock,used),'口粮×5、药剂×5');
    assert.equal(value(open,stock,used,when('次日')),'口粮×4、药剂×4');
    const stale=when(first,bag('面包×8、干粮×5'));
    const jump=when('两个月后');
    const repeated={changes:[bag('面包×8、干粮×5、尺子')]};
    assert.equal(value(stale,jump,when('次日'),repeated),'尺子');
    assert.equal(value(stale),stale.changes[1].value);
    assert.equal(value(stale,jump),'无');
});
test('Old slots can receive a schedule without rewriting the item or resetting the start',()=>{
    const initial=when(first,bag('调配液×6'));
    const mark=stateResult({changes:[],itemScope:{主角:{1:{kind:'药剂',everyDays:2}}}},[],{主角:{1:'调配液×6'}});
    assert.equal(value(initial,mark,when('四天后')),'调配液×4');
});
test('An idle container retires independently of the tools in it and a later use renews only the used item',()=>{
    const initial=when(first,bag('面包盒（内含面包、圆规、备用钥匙）、直尺'));
    const lists=inventoryOf(state(initial),'');
    const touched=stateResult({changes:[time('六天后')]},[{text:'六天后，她取出圆规画图。'}],lists);
    assert.equal(value(initial,touched,when('次日')),'圆规、备用钥匙');
    assert.equal(value(initial,touched,when('七天后')),'备用钥匙');
    const kept=stateResult({changes:[],itemScope:{主角:{2:'保留'}}},[],lists);
    assert.equal(value(initial,kept,when('三个月后')),'备用钥匙、直尺');
    assert.equal(value(initial,when('三个月后')),'备用钥匙');
});
test('An explicit daily carry item eventually leaves, a permanent tool stays, short props retain their three-turn clock',()=>{
    const start=edit({add:[
        {name:'号牌',kind:'杂物'}, {name:'圆规',kind:'常备'}, {name:'空纸杯',kind:'临时'}
    ]});
    const later=state(open,start,when(first),when(first),when(first));
    assert.equal(later.find(r=>r.field==='物品').value,'号牌、圆规');
    assert.equal(value(open,start,when('七天后')),'圆规');
});
test('Short years, leap days, end of month, relative headings and backwards corrections',()=>{
    const next=storyDays();
    assert.equal(next('历14年12月31日'),0);
    assert.equal(next('1月1日'),1);
    assert.equal(next('两个月后'),60);
    assert.equal(next('历15年3月1日'),60);
    assert.equal(next('历15年2月29日'),60);
    const leap=storyDays();
    leap('2024-01-31');
    assert.equal(leap('一个月后'),29);
    assert.equal(leap('2024-03-01'),30);
    const merged=mergeScene(when('三个月后'),sceneFields('<douluo_scene time="历14年5月22日 清晨" />'));
    assert.equal(merged.changes[0].value,'三个月后');
    assert.equal(value(when(first,bag('口粮×9')),merged),'无');
});

