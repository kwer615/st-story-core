import {taskDefinition} from './channel-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {project,segments,stateResult} from '../lib/ledger.js';
import {missingRingSkills} from '../lib/soul-skills.js';
import {ringSlots,ringLabel} from '../lib/soul-rings.js';
import {spiritGroups,spiritPanel} from '../lib/spirit-panel.js';
import {channelFrame} from '../lib/kcat.js';
const name='小棠';
const ring=(spirit,years)=>({name,spirit,years,ring:1,quote:name+'的'+spirit+'亮起第一魂环，年限为'+years+'。'});
const a=ring('海棠','百万年'),b=ring('潮水','十万年');
const seed=[a,b],parts=segments(a.quote+b.quote);
const skill=(parent,skill)=>({...parent,skill,effect:'展开枝叶，将靠近的飞石弹回原处。'});
const read=(soulSkills,soulRings=seed,options={},body=parts)=>stateResult({changes:[],soulSkills,soulRings},body,{},[],options);
const at=(...turns)=>project(turns.map((delta,floor)=>({floor,id:String(floor),delta})),new Map(turns.map((_,i)=>[i,String(i)]))).state;
test('Age parsing and labels are shared by UI, record and model',()=>{
    assert.deepEqual(['九万年','99999','十万年','10万','四十万年','99万9999年','百万年','100万','1000000'].map(years=>ringSlots({years})),[1,1,2,2,2,2,4,4,4]);
    assert.equal(ringSlots({color:'白金'}),0);
    assert.equal(ringLabel(1),'第一魂环');
    assert.equal(ringLabel(11),'第十一魂环');
    const frame=channelFrame('delta','required','规则',{});
    const skill=taskDefinition(frame).properties.soulSkills.items;
    assert.equal(skill.properties.effect.type,'string');
    assert.ok(!skill.properties.activation&&!skill.properties.limits);
});
test('Four plus two, names unique within each spirit, no duplicates or spillover on retry',()=>{
    const rows=[...['春风','花雨','引枝','回护','多余'].map(x=>skill(a,x)),...['回护','波澜','重复'].map(x=>skill(b,x))];
    const first=read(rows);
    assert.equal(first.soulSkills.length,6);
    const state=at(first,read(rows,seed,{state:at(first)}));
    const groups=spiritGroups(state);
    assert.deepEqual(groups.map(g=>[g.name,g.rings.length,g.skills.length]),[['海棠',1,4],['潮水',1,2]]);
    assert.deepEqual(groups[1].skills.map(x=>x.skill),['回护','波澜']);
    assert.equal(missingRingSkills(state,name),undefined);
    assert.match(state.find(x=>x.field==='魂技').value,/海棠·第一魂环/);
    assert.ok(!state.find(x=>x.field==='魂技').value.includes('多余'));
    const html=spiritPanel(groups);
    assert.equal((html.match(/第一魂环/g)||[]).length,2);
    assert.equal((html.match(/<details class="ring-line"/g)||[]).length,2);
    assert.equal((html.match(/<details class="skill-entry"/g)||[]).length,6);
    assert.equal(new Set([...html.matchAll(/data-fold="([^"]+)"/g)].map(m=>m[1])).size,8);
    assert.doesNotMatch(html,/<strong>[^<]*<\/strong>[^<]*<small>|skill-toggle|<details[^>]* open/);
});
test('Each numbered ring opens its own skill list, with a different key for each skill',()=>{
    const rows=spiritGroups([],{souls:[{name:'潮音螺',rings:[
        {index:1,color:'黄',skills:[{name:'潮声',effect:'以水声定位。'}]},
        {index:2,color:'紫',skills:[{name:'回音',effect:'扰乱听觉。'}]}
    ]}]});
    const html=spiritPanel(rows);
    const [,one,two]=html.split('<details class="ring-line"');
    assert.match(one,/第一魂环.*<details class="skill-entry".*潮声.*以水声定位/);
    assert.doesNotMatch(one,/第二魂环|回音/);
    assert.match(two,/第二魂环.*<details class="skill-entry".*回音.*扰乱听觉/);
    assert.doesNotMatch(two,/第一魂环|潮声/);
    assert.equal(new Set([...html.matchAll(/data-fold="([^"]+)"/g)].map(x=>x[1])).size,4);
});
test('Unfilled ring skills use the original confirmed ring, never another spirit or a different branch',()=>{
    const first=read([skill(a,'春风')]),state=at(first);
    assert.deepEqual(missingRingSkills(state,name).map(x=>x.missing),[3,2]);
    const later=segments('小棠喝了口茶。');
    const rest=[skill(a,'花雨'),skill(a,'回护'),skill(a,'引枝')];
    assert.equal(read(rest,[],{},later).soulSkills,undefined);
    assert.equal(read([{...rest[0],spirit:b.spirit}],[],{state},later).soulSkills,undefined);
    const next=read(rest,[],{state},later);
    assert.equal(next.soulSkills.length,3);
    assert.deepEqual(missingRingSkills(at(first,next),name).map(x=>x.missing),[2]);
    assert.equal(missingRingSkills(at(first,next),'他人'),undefined);
});
test('A new skill may cite its own observed effect and the other the acquisition of that same ring',()=>{
    const splash='河面随她的手势升起，水下的石子跟着浮出水面。';
    const raised={...skill(b,'浮潮'),quote:splash,effect:'卷起一股上升的水流，将水底的物件托出水面。'};
    const fresh=read([raised,skill(b,'海鸣')],[b],{},segments(b.quote+splash));
    assert.deepEqual(fresh.soulSkills.map(x=>x.skill),['浮潮','海鸣']);
    assert.equal(fresh.soulSkills[0].quote,splash);
    assert.equal(read([raised],[b]).soulSkills,undefined);
    assert.equal(read([raised],[a],{},segments(a.quote+splash)).soulSkills,undefined);
});
test('Known ring names are reserved, but the model writes prose and a future ring is not granted',()=>{
    const profile={skills:[skill(b,'波澜'),skill(b,'月潮'),{...skill(b,'潮涌'),ring:2}]};
    const book=new Map([[name,profile]]);
    const effect='水波贴地向前滑去，脚下失去借力点的人会向后滑开。';
    const d=read([{...skill(b,'波澜'),effect},skill(b,'杜撰')],[b],{book});
    assert.deepEqual(d.soulSkills.map(x=>x.skill),['波澜','月潮']);
    assert.equal(d.soulSkills[0].effect,effect);
    assert.equal(d.soulSkills[1].source,'同环原著');
    assert.equal(read([],[],{book}).soulSkills,undefined);
    assert.ok(!spiritPanel(spiritGroups(at(d),null,profile)).includes('潮涌'));
});

