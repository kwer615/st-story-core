import test from 'node:test';
import assert from 'node:assert/strict';
import {project,segments,stateResult,describeState} from '../lib/ledger.js';
import {worldRows} from '../lib/recall.js';
import {powerIndex,powerNotes} from '../lib/soul-skills.js';
import {personSheet} from '../lib/person-dialog.js';
import {roster} from '../lib/people.js';

const entry=(era,skill)=>({comment:era+'|人物·陆青禾',key:['青禾'],content:'武魂：冰镜。',
    extensions:{st_story_core:{skills:[{skill,spirit:'冰镜',aliases:['镜障']},{skill:'回声',spirit:'冰镜'}]}}});
const world=worldRows({entries:[entry('D2','镜护'),entry('D3','回溯')]},'D2');
const book=powerIndex(world);
const name='陆青禾',spirit='冰镜';
const passage=(skill,extra={})=>({name,skill,spirit,effect:'挡开来袭的飞石',quote:name+'使出了'+skill,...extra});
function delta(skills,state=[],user='我在看台上观战。',text=skills.map(x=>x.quote).join('。')){
    return stateResult({changes:[],soulSkills:skills},segments(text),{},[],{book,state,user});
}
const turn=(floor,delta,id=String(floor))=>({floor,id,delta});
const branch=rows=>project(rows,new Map(rows.map(t=>[t.floor,t.id]))).state;
test('Book names are era scoped and suggestions never teach an NPC a new ability',()=>{
    const notes=powerNotes(world,[],'我去找青禾。').join('');
    assert.match(notes,/镜护.*回声/);
    assert.doesNotMatch(notes,/回溯/);
    const person={name,items:[]};
    const html=personSheet(person,null,book.get(name));
    assert.match(html,/<h4>冰镜<\/h4>/);
    assert.doesNotMatch(html,/镜护|回声|aria-expanded="true"/);
});
test('Alias normalization, first-use names, multiple skills, repeated use and dialogue context',()=>{
    const d=delta([passage('镜障'),passage('回声'),passage('流光')]);
    const a=turn(2,d),b=turn(4,delta([passage('镜护')],branch([a])));
    const rows=branch([a,b]);
    assert.deepEqual(rows[0].skills.map(r=>r.skill),['镜护','回声','流光']);
    const text=describeState(rows);
    assert.match(text,/镜护.*回声.*流光/);
    assert.doesNotMatch(text,/镜障/);
    assert.doesNotMatch(powerNotes(world,rows,'青禾').join(''),/镜护|回声/);
});
test('Unnamed original skill can be named by narration, missing evidence and protagonist cannot create NPC skills',()=>{
    assert.equal(delta([passage('折光',{kind:'魂骨技'})]).soulSkills,undefined);
    const fresh=passage('守潮',{name:'新同学',spirit:'潮水',quote:'新同学发动守潮'});
    assert.equal(delta([fresh]).soulSkills[0].skill,'守潮');
    assert.equal(delta([fresh],[],'看着。','只看见一片水光。').soulSkills,undefined);
    assert.equal(delta([{...fresh,name:'主角'}]).soulSkills,undefined);
    assert.equal(delta([passage('未知新名',{quote:'只有一阵风吹过。'})]).soulSkills,undefined);
});
test('Only a witnessed change replaces that skill, rewinding or switching branches restores prior names',()=>{
    const original=turn(2,delta([passage('镜护'),passage('回声')]));
    const state=branch([original]);
    const evolved=passage('霜墙',{replaces:'镜护',intervention:'我把灵草给青禾',cause:'你给的灵草让镜护蜕变为霜墙'});
    assert.equal(delta([evolved],state).soulSkills,undefined);
    assert.equal(delta([evolved],state,'我继续看比赛。',evolved.cause+'。'+evolved.quote).soulSkills,undefined);
    const changed=turn(4,delta([evolved],state,'我把灵草给青禾。',evolved.cause+'。'+evolved.quote),'other');
    const after=branch([original,changed]);
    assert.deepEqual(after[0].skills.map(r=>r.skill),['回声','霜墙']);
    assert.equal(delta([passage('镜障')],after).soulSkills,undefined);
    assert.doesNotMatch(powerNotes(world,after,'青禾').join(''),/镜护/);
    const before=project([original,changed],new Map([[2,'2'],[4,'original']])).state;
    assert.deepEqual(before[0].skills.map(r=>r.skill),['镜护','回声']);
});
test('Character details keep skills under the spirit and escape labels and effects',()=>{
    const rows=branch([turn(2,delta([passage('回声',{effect:'<b>返音</b>'}),passage('折光',{spirit:'光'})]))]);
    const html=personSheet(roster(rows)[0],null,book.get(name));
    assert.match(html,/武魂.*<h4>冰镜<.*魂技.*回声.*&lt;b&gt;.*<h4>光<.*魂技.*折光/);
    assert.ok(!html.includes('<b>返音</b>'));
});

test('主角报招与效果分段时，按本楼原文关联招名、环号和效果',()=>{
    const quote='细纹沿着金属表面扩散。';
    const parts=[{id:1,text:'【沈砚】第一魂技·静纹听裂——'},{id:2,text:quote}];
    const row={spirit:'铜尺',effect:'能探知金属裂纹',quote};
    const run=(skill,body=parts,user='',extra={})=>stateResult({changes:[],
        playerRings:['黄','黄','紫'].map((color,i)=>({spirit:row.spirit,ring:i+1,color,quote})),
        playerSkills:[{...row,skill,...extra}]},body,{},[],{playerName:'沈砚',user});
    for(const skill of ['静纹听裂','第一魂技·静纹听裂','第1魂技：静纹听裂']){
        const data=run(skill);
        assert.equal(data.playerRings.length,3);
        const [saved]=data.playerSkills;
        assert.equal(saved.skill,'静纹听裂');
        assert.equal(saved.ring,1);
        assert.equal(saved.effect,row.effect);
        assert.ok(parts[0].text.includes(saved.quote)&&saved.quote.includes('静纹听裂'));
        assert.equal(saved.effectQuote,quote);
        const [stored]=project([{id:'x',floor:2,delta:data}],new Map([[2,'x']])).state.find(s=>s.field==='魂技').skills;
        assert.equal(stored.skill,'静纹听裂');
    }
    assert.equal(run('第一魂技·静纹听裂',[{text:'静纹听裂。'+quote}]).playerSkills[0].ring,1);
    assert.equal(run('静纹听裂',[{text:quote}],'我使出第二魂技·静纹听裂。').playerSkills[0].ring,2);
    assert.equal(run('静纹听裂',parts,'',{quote:'静纹听裂'}).playerSkills[0].ring,1);
    assert.equal(run('第一魂技·凭空造招').playerSkills,undefined);
    assert.equal(run('静纹听裂',parts,'',{quote:'虚构的效果句'}).playerSkills,undefined);
    assert.equal(run('静纹听裂',parts,'',{ring:2}).playerSkills,undefined);
    assert.equal(run('静纹听裂',[{text:quote}]).playerSkills,undefined);
    assert.equal(run('静纹听裂',[{text:'【珂珂】第一魂技·静纹听裂！'},{text:quote}]).playerSkills,undefined);
});

test('内联魂环图案不占据正文分段，也不能成为招式证据',()=>{
    const svg='<svg><path d="'+'M0 1 '.repeat(120)+'"/><title>虚构招式</title></svg>';
    const parts=segments('<Thought>隐含招式</Thought>【沈砚】{'+svg+'<span>第一魂技·静纹听裂</span>——}\n细纹沿着箱沿扩散。');
    assert.equal(parts.length,1);
    assert.match(parts[0].text,/【沈砚】\{第一魂技·静纹听裂/);
    const playerSkills=['虚构招式','隐含招式','静纹听裂'].map(skill=>({skill,spirit:'听纹尺',quote:'细纹沿着箱沿扩散。'}));
    const data=stateResult({changes:[],playerSkills},parts,{},[],{playerName:'沈砚'});
    assert.deepEqual(data.playerSkills.map(s=>[s.skill,s.ring]),[['静纹听裂',1]]);
});
