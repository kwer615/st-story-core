import assert from 'node:assert/strict';
import test from 'node:test';
import {candidates,worldRows,materialize} from '../lib/recall.js';
import {evolutionInput,acceptWorld,worldHints} from '../lib/evolution.js';
import {worldPage} from '../lib/sections.js';

const world=worldRows({entries:[
    {comment:'D2|剧情|004|进山',content:'1. (历8年4月8日·海湾) 收到来信。'},
    {comment:'D2|剧情|005|会面',content:'1. (历8年5月3日·钟楼学院) 木工与船主相识。'},
    {comment:'D2|剧情|006|离开',content:'1. (历8年8月1日·码头) 船主被捕。'},
    {comment:'D3|剧情|007|交换',content:'1. (历8年5月3日·钟楼学院) 属于另一个时代。'},
    {comment:'D2|地点·钟楼学院',content:'这所学院在山坡上。'},
    {comment:'D3|基础设定·动力装甲',key:['动力甲'],content:'外骨骼依靠液压驱动。'},
    {comment:'D3|人物·魂导师',content:'未来的陌生人。'},
    {comment:'D2|人物·小雨',content:'  日常与性格:\n    - 守时。'}
]},'D2');
const state=[
    {type:'场景',field:'时间',value:'历8年5月9日'},
    {type:'场景',field:'地点',value:'西城·钟楼学院食堂'},
    {type:'人物',field:'在场',name:'小雨',value:'否',floor:9},
    {type:'人物',field:'目标',name:'小雨',value:'为朋友修船',floor:9},
    {type:'人物',field:'在场',name:'老夏',value:'是',floor:9}
];
test('Confirmed action distinguishes scenes in one place on the same day. Plans do not.',()=>{
    const chapters=worldRows({entries:[
        {comment:'D2|剧情|001|学堂',content:'1. (历8年5月9日·钟楼学院) 小雨在操场练习长跑。\n2. (历8年5月9日·钟楼学院) 小雨借到木工手册，回去修理船板。'},
        {comment:'D2|剧情|002|下船',content:'1. (历8年5月9日·码头) 小雨坐船离开。'}
    ]},'D2');
    const ambiguous=candidates([],chapters,'明天再去修理船板。','小雨走出教室。',state);
    assert.equal(ambiguous.pin,null);
    assert.deepEqual(materialize({picks:[{id:'W1',node:1}]},ambiguous,[],''),[]);
    const active=candidates([],chapters,'现在去操场练习长跑。','小雨低头翻开木工手册，想知道如何修理船板。',state);
    assert.deepEqual(active.pin,{id:'W0',node:2});
    assert.match(materialize({picks:[]},active,[],'').join(''),/操场练习长跑/);
    const previous=candidates([],chapters,'','两人说起修理船板。',[...state,{type:'场景',field:'剧情编号',value:'D2·001#1'}]);
    assert.equal(previous.pin.node,1);
});
test('Past interval, adjacent chapters and named technology stay separate from the future',()=>{
    const menu=candidates([],world,'我想设计动力甲','',state);
    const text=materialize({picks:[]},menu,[],'').join('\n');
    assert.equal(menu.pin.id,'W1');
    assert.match(text,/收到来信/);assert.match(text,/木工与船主/);assert.match(text,/D2·006#1/);
    assert.match(text,/外骨骼/);assert.match(text,/学院在山坡上/);
    assert.doesNotMatch(text,/被捕|另一个时代|陌生人/);
    assert.ok(world.some(r=>r.label.includes('人物·魂导师')&&r.foreign));
    assert.ok(!menu.byId.has('W6'));
    const side=candidates([],world,'','',[...state,{type:'场景',field:'剧情编号',value:'支线'}]);
    assert.doesNotMatch(materialize({picks:[{id:'W1',node:1}]},side,[],'').join(''),/木工与船主/);
});
test('A future candidate cannot move the branch or turn a different location into the current one',()=>{
    const menu=candidates([],world,'我想去码头。','',state.filter(r=>r.field!=='地点'));
    assert.equal(menu.pin,null);
    assert.deepEqual(materialize({picks:[{id:'W2',node:1}]},menu,[],''),[]);
});
test('Offstage activity needs personal evidence. Plans only surface on relevant turns.',()=>{
    const init={world,state,previous:state,events:[],active:[],changes:[],era:'D2',body:''};
    const data=evolutionInput(init);
    assert.deepEqual(data.actors.map(a=>a.name),['小雨']);
    const w=acceptWorld({people:[
        {name:'小雨',activity:'错误',basis:'not-in-evidence'},
        {name:'老夏',activity:'错误',basis:'S9-目标'},
        {name:'小雨',activity:'正在检查船板',goal:'修船',basis:'S9-目标'}],
        developments:[{subject:'钟楼学院',progress:'商议分组',basis:'D2·005#1'}]},data,12);
    assert.equal(w.people.length,1);assert.equal(w.developments.length,1);
    const active=[{delta:{world:w}}];
    assert.equal(evolutionInput({...init,active}),null);
    assert.ok(evolutionInput({...init,active,previous:[{type:'场景',field:'时间',value:'历8年5月8日'}]}).elapsed===1);
    assert.match(worldPage(active,'D2'),/正在检查船板/);
    assert.deepEqual(worldHints(active,'D2',state,'吃完了。'),[]);
    assert.match(worldHints(active,'D2',state,'我去找小雨。').join(''),/船板/);
    const continued=[...active,{floor:13,memory:{events:[{kind:'计划',summary:'午饭后我想去东城修船厂找小雨。'}]}}];
    assert.match(worldHints(continued,'D2',state,'抵达东城修船厂，我敲了敲门。').join(''),/船板/);
    assert.deepEqual(worldHints(continued,'D2',state,'我在茶馆等人。'),[]);
    assert.deepEqual(worldHints([...continued,{floor:14}],'D2',state,'到了东城修船厂。'),[]);
    assert.deepEqual(worldHints(active,'D3',state,'小雨'),[]);
    assert.deepEqual(worldHints([], 'D2',state,'小雨'),[]);
});
test('Personal history follows the named character across chapters without becoming evidence or revealing future events',()=>{
    const records=worldRows({entries:[
        {comment:'D2|人物·小雨',content:'  日常与性格:\n    - 守时。'},
        {comment:'D2|剧情|001|邀请',content:'1. (历8年4月2日·船厂) 隔壁厂换了老板。小雨受邀出海修船。邻居收拾行李。'},
        {comment:'D2|剧情|002|过渡',content:'1. (历8年5月3日·城南) 李叔试车。'},
        {comment:'D2|剧情|003|学校',content:'1. (历8年5月9日·钟楼学院) 开放操场。\n2. (历8年5月9日·外港) 小雨发现密室。\n3. (历8年5月11日·外港) 小雨成为船长。'},
        {comment:'D3|剧情|001|别处',content:'1. (历8年4月1日·街口) 小雨学会了飞行。'}
    ]},'D2');
    const input={state,previous:state,era:'D2',world:records,events:[],active:[],changes:[],body:''};
    const now=evolutionInput(input),actor=now.actors.find(p=>p.name==='小雨');
    assert.match(JSON.stringify(actor.background),/受邀出海修船/);
    assert.doesNotMatch(JSON.stringify(actor.background),/邻居|密室|船长|飞行/);
    assert.deepEqual(actor.evidence.map(e=>e.id),['S9-目标']);
    const guessed=acceptWorld({people:[{name:'小雨',basis:'D2·001#1',activity:'已决定登船'}],developments:[]},now,10);
    assert.equal(guessed.people.length,0);
    const side=evolutionInput({...input,state:[...state,{type:'场景',field:'剧情编号',value:'支线'}]});
    assert.equal(side.actors[0].background,undefined);
});
test('Every candidate has a personal clock, with only witnessed facts and their own commitments',()=>{
    const onDay=value=>({type:'场景',field:'时间',value});
    const active=[
        {floor:8,delta:{changes:[onDay('历8年4月26日')]}},
        {floor:9,delta:{changes:[]}},
        {floor:12,delta:{changes:[onDay('历8年5月9日')]}}
    ];
    const event={floor:9,id:'A',kind:'亲历',people:['小雨'],summary:'在码头一起修船'};
    const events=[event,{...event,id:'B',kind:'回忆'},{...event,id:'C',kind:'听闻'}];
    const input={state,previous:state,era:'D2',world,events,active,changes:[],body:''};
    const data=evolutionInput(input);
    const [actor]=data.actors;
    assert.equal(data.elapsed,0);
    assert.equal(actor.awayDays,13);
    assert.equal(actor.lastSeen,'历8年4月26日');
    assert.deepEqual(actor.evidence.map(e=>e.id),['A','S9-目标']);
    const w=acceptWorld({people:[],developments:[{subject:'码头',progress:'已发生',basis:data.upcoming.id}]},data,12);
    assert.deepEqual(w.developments,[]);
    active[2].delta.world=w;
    assert.equal(evolutionInput(input),null);
    const next=evolutionInput({...input,state:[onDay('历8年5月10日'),...state.slice(1)]});
    assert.equal(next.elapsed,1);
    assert.equal(next.actors[0].awayDays,14);
});
test('The knowledge picker does not switch play modes or offer unrelated eras through shared words',()=>{
    const catalog=worldRows({entries:[
        {comment:'COMMON|【机制】隐藏主角',key:['小雨'],disable:true,content:'切换叙事模式'},
        {comment:'D2|基础设定·工坊',key:['工坊'],disable:true,content:'本地工坊'},
        {comment:'D3|基础设定·学院教育',key:['学院'],content:'未来教育'},
        {comment:'D3|基础设定·机甲与机械',key:['机甲','工坊'],content:'未来工厂'},
        {comment:'D3|基础设定·太空战舰',key:['战舰'],content:'战舰图纸'}
    ]},'D2',true);
    const a=candidates([],catalog,'我和小雨一起去学院工坊','战舰和机甲',[]);
    assert.ok(!a.byId.has('W0'));
    assert.ok(a.byId.has('W1'));
    assert.ok(!a.direct.some(hit=>hit.id==='W3'));
    assert.doesNotMatch(materialize({picks:[]},a,[],'').join(''),/未来工厂|战舰图纸|切换叙事模式/);
    const b=candidates([],catalog,'我想学做机甲','',[]);
    assert.ok(b.byId.has('W3'));
    assert.ok(!b.byId.has('W4'));
    assert.match(materialize({picks:[]},b,[],'').join(''),/未来工厂/);
});
test('A reunion retires the old intention without rolling every other offstage person again',()=>{
    const d={world,state,previous:state,events:[],active:[],changes:[],era:'D2',body:''};
    const w=acceptWorld({people:[{name:'小雨',basis:'S9-目标',activity:'修船'}],developments:[]},evolutionInput(d),12);
    const back={...state[2],value:'是',floor:13};
    const active=[{floor:12,delta:{world:w}}],roster=state.map(r=>r===state[2]?back:r);
    assert.equal(evolutionInput({...d,state:roster,active,changes:[back]}),null);
    assert.deepEqual(worldHints(active,'D2',roster,'小雨'),[]);
    const exit={...back,value:'否',floor:14};
    const next=evolutionInput({...d,active,previous:roster,state:roster.map(r=>r===back?exit:r),changes:[exit]});
    assert.equal(next.actors[0].plan,undefined);
});
