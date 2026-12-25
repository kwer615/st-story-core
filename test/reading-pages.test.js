import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryHtml} from '../lib/bag.js';
import {avatarSources} from '../lib/portraits.js';
import {stateHtml} from '../lib/layout.js';
import {memoryGroup,sectionNav,taskPage,branchPage} from '../lib/sections.js';

test('One inventory row is one item by default. Counts are digits only, including nested items.',()=>{
    const state=[
        {type:'人物',name:'乙',field:'物品',value:'两张图纸（设备草图）'},
        {type:'主角',name:'主角',field:'物品',value:'书包、铁盒（内含三把锉刀、铜片）、纸×4、两块二锻精铁小样、弓（<b>旧</b>）'},
    ];
    const saved=JSON.stringify(state);
    const page=inventoryHtml(state);
    assert.deepEqual([...page.matchAll(/class="quantity">([^<]+)</g)].map(m=>m[1]),['1','1','3','1','4','2','1','2']);
    assert.match(page,/二锻精铁小样/);
    assert.match(page,/设备草图/);
    assert.doesNotMatch(page,/—|<b>旧|page-lead/);
    assert.equal(saved,JSON.stringify(state));
    assert.doesNotMatch(page,/>主角<|>物品<|>数量<|bag-labels/);
    assert.doesNotMatch(page,/最近变动|原文|class="quote|class="source-details/);
    assert.doesNotMatch(stateHtml(state,'人物'),/data-bag|>物品</);
    assert.doesNotMatch(stateHtml(state,'主角'),/铁盒/);
});
test('Dialogue avatar preference, rotation, manual removal and card separation',()=>{
    const pack={D2:{甲:{avatar:'./local.jpg'}}};
    const options={name:'甲',floor:9,card:'斗罗纪元·四时长卷',era:'D2'};
    const person={name:'甲',avatars:['x','y']};
    const host={DouluoMessageBubbles:{
        resolveSpeaker:()=>({person}),
        avatarSource:(p,_,floor)=>p.avatars[floor%p.avatars.length],
        avatarPool:p=>p.avatars
    }};
    assert.equal(avatarSources(options,host,pack)[0],'y');
    assert.equal(avatarSources(options,{},pack)[0],'./local.jpg');
    assert.deepEqual(avatarSources({...options,card:'别的卡'},host,pack),[]);
    assert.deepEqual(avatarSources({...options,era:'D3'},{},pack),[]);
    assert.deepEqual(avatarSources(options,{},pack,{relationships:[{name:'甲',avatarCleared:true}]}),[]);
    const html=stateHtml([{type:'人物',name:'甲',field:'状态',value:'读书'}],'人物');
    assert.equal(html.match(/data-picture=/g).length,1);
    assert.doesNotMatch(html,/sprite|select|立绘/);
});
test('Subpages stay in their own sections and preserve an empty state',()=>{
    assert.deepEqual([...sectionNav(2,'人物').matchAll(/data-sub="([^"]+)"/g)].map(m=>m[1]),['场景','主角','人物','物品','世界动态','自定义']);
    assert.equal(memoryGroup('回忆'),'听闻与回忆');
    assert.equal(memoryGroup('离场安排'),'计划与约定');
    assert.doesNotMatch(taskPage([{status:'已返回',role:'x'}],{x:'召回'},'异常'),/召回/);
    assert.doesNotMatch(branchPage([{id:'b',floor:5}],new Set(['a']),'其他分支',true,10),/data-act="fill/);
});
