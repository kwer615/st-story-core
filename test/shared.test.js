import test from 'node:test';
import assert from 'node:assert/strict';
import {reunions,participation,coveredContacts} from '../lib/shared.js';
import {materialize,candidates,worldRows} from '../lib/recall.js';
import {evolutionInput} from '../lib/evolution.js';
const book=worldRows({entries:[
    {comment:'D2|人物·岑青禾',key:['岑青禾','青禾'],content:'姓名 岑青禾。'},
    {comment:'D2|剧情|012|桥',content:'1. (历3年1月4日·南门) 岑青禾乘车离开。'}
]},'D2');
const people=['阿乔','岑青禾'];
const row=(id,quote,o={})=>({id:'E'+id+'-0',part:1,floor:id,people,knownBy:people,kind:'亲历',title:quote,summary:quote,quote,...o});
const events=[row(2,'两人修好了旧车'),row(4,'两人核对车票'),row(6,'委托门卫转交邀请',{kind:'约定',people:[...people,'门卫'],knownBy:['阿乔','门卫']}),
    row(8,'听路人说她换了行程',{kind:'听闻'}),row(10,'路过南门',{people:['阿乔'],knownBy:['阿乔']})];
const state=[{type:'场景',field:'时间',value:'历3年1月4日'},{type:'场景',field:'地点',value:'南门'},{type:'人物',name:people[1],field:'在场',value:'否'}];
const q='我要找青禾。';
test('An alias can reach an actual shared experience without promoting an indirect invitation or hearsay',()=>{
    const map=reunions(events,book,q,state,'阿乔');
    assert.deepEqual(map.get(people[1]).map(e=>e.floor),[4,2]);
    const menu=candidates(events,book,q,'',state,6000,undefined,[],'阿乔');
    const chat=Array.from({length:28},(_,i)=>({mes:events.find(e=>e.floor===i)?.quote||'别处。'}));
    const pick={picks:[{id:'E10-0'}]};
    const pack=answer=>materialize(answer,menu,chat,q,5000).join('\n');
    assert.match(pack(pick),/核对车票/);
    assert.doesNotMatch(pack(pick),/转交邀请|换了行程/);
    assert.doesNotMatch(pack({picks:[]}),/核对车票/);
    chat[4].mes='分支已换';assert.doesNotMatch(pack(pick),/核对车票/);
});
test('Addressing a present companion never forces reunion memories, but explicit recall still works',()=>{
    const together=[...state.slice(0,2),{...state[2],value:'是'}];
    const query='我坐到青禾旁边，摊开画纸。';
    const menu=candidates(events,book,query,'',together,6000,undefined,[],'阿乔');
    const chat=Array.from({length:28},(_,i)=>({mes:events.find(e=>e.floor===i)?.quote||'路上。'}));
    const run=id=>materialize({picks:[{id}]},menu,chat,query,5000).join('\n');
    assert.doesNotMatch(run('E10-0'),/核对车票|修好了旧车|共同经历/);
    assert.match(run('E4-0'),/核对车票/);
    assert.equal(reunions(events,book,query,state,'阿乔').size,1);
});
test('A selected report covers the speaker only, so the same visit is not recalled twice',()=>{
    const event=row(6,'邮差说她明日才到',{kind:'听闻',people:[...people,'邮差'],knownBy:['阿乔','邮差']});
    assert.deepEqual([...coveredContacts([{event}],'阿乔')],['邮差']);
});
test('Different player identifiers across memory fields do not change who participated',()=>{
    const joint=row(2,'一起修桥',{people:['我','岑青禾'],knownBy:['阿乔','岑青禾']});
    const group=row(4,'我在台下看他们比赛',{people:['岑青禾','顾星'],knownBy:['你','岑青禾','顾星']});
    const hearsay=row(6,'她说我也会去',{people:['你','岑青禾'],knownBy:['岑青禾']});
    assert.deepEqual(reunions([joint,group,hearsay],book,q,state,'阿乔').get('岑青禾'),[joint]);
    assert.deepEqual(participation({text:'岑青禾离开。'},[joint,group,hearsay],book,'阿乔',6,0).map(x=>x.id),['E2-0']);
});
test('Only shared events in this arc can prompt a review, and ordinary contact does not force a change',()=>{
    const node={text:'岑青禾乘车离开。'};
    assert.deepEqual(participation(node,events,book,'阿乔',10,2).map(x=>x.id),['E4-0']);
    const past={era:'D2',anchor:'D2·012#1',floor:10,people:[],developments:[],through:[]};
    const args={state,previous:state,events,world:book,player:'阿乔',era:'D2',active:[{floor:10,delta:{world:past}}],changes:[],floor:12,body:'交谈'};
    assert.equal(evolutionInput(args),null);
    const e=row(12,'两人约好改走北门',{kind:'约定'});
    const result=evolutionInput({...args,events:[...events,e]});
    assert.ok(result.reasons.includes('玩家参与'));assert.equal(result.shared.at(-1).quote,e.quote);
    assert.ok(!result.arc.last);
    assert.equal(evolutionInput({...args,events:[...events,{...e,knownBy:['阿乔']}]}),null);
});
