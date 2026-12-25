import test from 'node:test';
import assert from 'node:assert/strict';
import {project,stateResult,segments,describeState} from '../lib/ledger.js';
import {spiritGroups,spiritPanel} from '../lib/spirit-panel.js';
import {personSheet} from '../lib/person-dialog.js';
import {missingRingSkills} from '../lib/soul-skills.js';
import {ringLabel,ringSlots} from '../lib/soul-rings.js';
import {roster} from '../lib/people.js';

const name='海棠',quote='海棠张开双手，左手唤出花藤，右手激起水波，接连使出落英、引枝和分浪。';
const stateAt=(...turns)=>project(turns.map((delta,i)=>({id:String(i),floor:i+1,delta})),
    new Map(turns.map((_,i)=>[i+1,String(i)]))).state;
const npc=(field,value)=>({type:'人物',name,field,value});
const location=value=>({type:'场景',field:'地点',value});
const actor=value=>({type:'主角',field:'状态',value});
test('Twin souls own distinct first rings and one ring can have multiple detailed skills',()=>{
    const soulRings=['花藤','水波'].map((spirit,i)=>({name,spirit,ring:1,color:i?'红金':'白',years:i?100000:1000000,quote}));
    const soulSkills=['落英','引枝','分浪'].map((skill,i)=>({name,spirit:i<2?'花藤':'水波',skill,ring:'第一环',
        activation:'伸手',effect:'挡开飞石',limits:'近身',quote}));
    const delta=stateResult({changes:[],soulRings,soulSkills},segments(quote));
    const rows=stateAt(delta),groups=spiritGroups(rows);
    assert.deepEqual(groups.map(x=>[x.name,x.rings.map(r=>r.years),x.skills.map(s=>s.skill)]),
        [['花藤',['1000000'],['落英','引枝']],['水波',['100000'],['分浪']]]);
    const html=personSheet(roster(rows)[0]);
    assert.equal((html.match(/<svg/g)||[]).length,2);
    assert.equal((html.match(/<li>/g)||[]).length,3);
    assert.match(html,/花藤.*第一魂环.*伸手。挡开飞石。近身.*水波/);
    assert.doesNotMatch(html,/第一环|<span>(发动|效果|限制)<\/span>/);
    assert.match(html,/dl-ring-orbit-inner/);
});
test('Legacy soul arrays, compressed ring ratios and scoped labels never pool both owners',()=>{
    const legacy={souls:[{name:'花藤',rings:[{index:1,color:'黄',skills:[{name:'引枝',effect:'牵引'}]}]},
        {name:'水波',rings:[{index:1,color:'蓝黑',skill:'分浪'}]}]};
    const groups=spiritGroups([],legacy);
    assert.deepEqual(groups.map(x=>x.skills.map(y=>y.skill)),[['引枝'],['分浪']]);
    assert.match(spiritPanel(groups),/引枝.*牵引/);
    const ratio=spiritGroups([npc('武魂','花藤'),npc('魂环配比','两黄两紫一黑')]);
    assert.deepEqual(ratio[0].rings.map(x=>x.color),['黄','黄','紫','紫','黑']);
    const dual=[npc('武魂','花藤、海浪')];
    const labeled=spiritGroups([...dual,npc('魂环配比','花藤：白紫；海浪：红')]);
    assert.deepEqual(labeled.map(x=>x.rings.map(r=>r.color)),[['白','紫'],['红']]);
    assert.ok(spiritGroups([...dual,npc('魂环配比','黄紫')]).every(x=>x.rings.length===0));
    assert.doesNotMatch(spiritPanel(spiritGroups([],{
        souls:[{name:'<script>',rings:[{color:'"><svg onload=alert(1)>'}]}]})),/<script>|<svg onload/);
});
test('Reference skills do not become acquired skills and unsupported rings remain absent',()=>{
    const raw=stateResult({changes:[],soulRings:[{name,spirit:'花藤',ring:2,years:400,quote:'无据'}]},segments(quote));
    assert.equal(raw.soulRings,undefined);
    const profile={spirit:'花藤',skills:[{skill:'引枝',spirit:'花藤',ring:1,effect:'牵引'}]};
    assert.equal(spiritGroups([],null,profile)[0].skills.length,0);
    const groups=spiritGroups([{...npc('魂技','引枝'),skills:[{skill:'引枝'}]}],null,profile);
    assert.equal(groups[0].skills[0].effect,'牵引');
    assert.equal(groups[0].rings[0].ring,1);
});
test('Changing scenes or days expires the old player activity, including when a swapped subject invalidates its replacement',()=>{
    const from={changes:[location('大厅'),actor('正在吃面'),{type:'场景',field:'时间',value:'五月六日'}]};
    const invalid=stateResult({sceneChanged:true,changes:[{...location('书楼'),quote:'赶到书楼'},
        {...actor('停在门口'),quote:'你在离他两步远的地方停住'}]},segments('你赶到书楼。他在离你两步远的地方停住。'));
    assert.doesNotMatch(describeState(stateAt(from,invalid)),/吃面|停在门口/);
    assert.doesNotMatch(describeState(stateAt(from,{changes:[{type:'场景',field:'时间',value:'五月七日'}]})),/吃面/);
    assert.match(describeState(stateAt(from,{changes:[location('大厅窗边')]})),/吃面/);
    assert.match(describeState(stateAt(from)),/吃面/);
});
test('Departures keep last known positions until a new location is actually observed',()=>{
    const start={changes:[npc('在场','是'),npc('位置','西码头')]};
    const left={changes:[npc('状态','已经回家'),npc('在场','否')]};
    const back={changes:[npc('在场','是')]};
    const rows=stateAt(start,left);
    assert.match(personSheet(roster(rows)[0]),/上次位置.*西码头/);
    assert.match(describeState(stateAt(start,left,back)),/上次记录 · 海棠·位置 西码头/);
    const next=stateAt(start,left,back,{changes:[npc('位置','新桥')]});
    assert.doesNotMatch(personSheet(roster(next)[0]),/上次位置|西码头/);
});


test('武魂考据注记随标题保留，武魂名仍用于关联魂环和招式',()=>{
    for(const note of ['推定','待考','未明','存疑']){
        const groups=spiritGroups([npc('武魂','蓄力臂（'+note+'）'),
            {field:'魂技',skills:[{spirit:'蓄力臂',skill:'冲拳',ring:1}]},
            {field:'魂环',rings:[{spirit:'蓄力臂（'+note+'）',ring:1,color:'黄'}]}]);
        assert.equal(groups.length,1);
        assert.equal(groups[0].name,'蓄力臂');
        assert.equal(groups[0].note,undefined);
        const html=spiritPanel(groups);
        assert.ok(html.includes('蓄力臂（'+note+'）'));
        assert.match(html,/冲拳/);
        assert.doesNotMatch(html,/spirit-note/);
    }
    const pair=spiritGroups([npc('武魂','花藤（控制系）、海浪(可蓄力成浪)')]);
    assert.deepEqual(pair.map(g=>g.note),['控制系','可蓄力成浪']);
    assert.match(spiritPanel(pair),/spirit-note wrap">控制系/);
});
