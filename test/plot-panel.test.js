import test from 'node:test';
import assert from 'node:assert/strict';
import {nearbyPlot,plotHtml} from '../lib/plot-panel.js';
const chapter=(plot,days,foreign=false)=>({plot,foreign,title:'02 山路',nodes:days.map((day,i)=>({
    node:i+1,where:'联邦历9年3月'+day+'日·白塔广场·上午',text:'登塔看海 <img> '+day
}))});
const world=[chapter('D2·001',[16],true),chapter('D3·001',[14,15]),chapter('D3·002',[16,17,18,19,20,21])];
const input={时间:'联邦历9年3月16日上午',地点:'白塔广场'};
test('Plot reader spans adjacent entries in one era, escapes summaries and never writes the route',()=>{
    const before=structuredClone(world);
    const view=nearbyPlot(world,input);
    assert.equal(view.nodes[view.anchor].code,'D3·002#1');
    assert.equal(view.label,'场景对应');
    const dom=plotHtml(view);
    assert.match(dom,/D3·001#2/);
    assert.match(dom,/D3·002#3/);
    assert.match(dom,/&lt;img&gt;/);
    assert.doesNotMatch(dom,/D2·|<img>|D3·002#4/);
    assert.match(plotHtml(view,5),/D3·002#6/);
    assert.deepEqual(world,before);
});
test('Detours and gaps use reference time without forcing an active scene',()=>{
    const view=nearbyPlot(world,{...input,剧情编号:'支线'});
    assert.equal(view.label,'时间相近');
    assert.equal(view.nodes[view.anchor].node,1);
    assert.match(plotHtml(view),/本局 · 支线/);
    const last=nearbyPlot(world,{时间:'联邦历10年4月1日'});
    assert.equal(last.anchor,last.nodes.length-1);
    assert.equal(last.label,'时间相近');
});
test('No calendar, no compatible book, flashbacks and missing data',()=>{
    assert.equal(nearbyPlot(world,{}).label,'开篇');
    assert.match(plotHtml(nearbyPlot([],{})),/没有匹配/);
    const book=structuredClone(world);
    book[1].nodes[0].where+='·前世回溯';
    assert.equal(nearbyPlot(book,{}).nodes[0].code,'D3·001#2');
});
test('An ambiguous day keeps every scene reachable across chapter boundaries, without repeating it on the next page',()=>{
    const book=[chapter('D3·001',[14,15,16,16,16]),chapter('D3·002',[16,16,16,16,17,18])];
    const view=nearbyPlot(book,input);
    assert.equal(view.label,'地点相近');
    const html=plotHtml(view);
    assert.match(html,/同日稍后/);
    assert.match(html,/D3·002#4/);
    assert.doesNotMatch(html,/D3·002#5/);
    assert.match(plotHtml(view,view.end),/D3·002#5/);
    assert.doesNotMatch(plotHtml(view,view.end),/D3·002#4/);
});
