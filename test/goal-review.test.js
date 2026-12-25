import {test} from 'node:test';
import assert from 'node:assert/strict';
import {memoryResult} from '../lib/ledger.js';
import {evolutionInput,acceptWorld,plannerRequest} from '../lib/evolution.js';
import {tracks,goalId,goalChecks} from '../lib/continuity.js';

const name='小晴';
const scene={type:'场景',name:'场景',field:'时间',value:'历1年5月2日'};
const person=(floor,value='是')=>({name,type:'人物',field:'在场',floor,value});
const own=(floor,quote,extra={})=>({id:'E'+floor+'-0',floor,quote,summary:quote,title:quote,
    people:[name],knownBy:[name],kind:'亲历',part:1,...extra});
const first=own(2,'小晴接了修灯的活。'),returned=own(4,'小晴来吃饭。');
const plan={name,goal:'修好街口的灯',activity:'寻找灯油',stage:'等待',origin:2,basis:first.id,rootBasis:first.id};
const entry=(floor,people=[])=>({floor,delta:{changes:[scene],world:{floor,era:'D2',through:[name],anchor:'',people,developments:[]}}});
const start=entry(2,[plan]),review=entry(4);
function setup(event,{through=[start,review],meeting=returned,leaving=false}={}){
    const at=person(event.floor,leaving?'否':'是');
    return evolutionInput({world:[],era:'D2',floor:event.floor,active:through,body:event.quote,
        events:[first,meeting,event],state:[scene,at],previous:[scene,person(4)],changes:[at]});
}
test('One personal check per reunion, without turning a routine meeting into a completed plan',()=>{
    const meal=own(6,'小晴端起汤碗。');
    assert.deepEqual(setup(meal,{through:[start]}).reasons,['核对个人计划']);
    assert.equal(setup(meal),null);
    assert.ok(setup(meal,{meeting:{...returned,knownBy:['别人']}}));
    assert.ok(setup(meal,{meeting:{...returned,kind:'听闻'}}));
    assert.ok(setup(meal,{through:[start,{floor:4,delta:{world:{...review.delta.world,through:[]}}}]}));
    const track=tracks([start.delta.world,review.delta.world],[first,returned]).get(name);
    assert.equal(track.reviewed,4);
    assert.equal(track.plan.stage,'等待');
});
test('A later witnessed result can still settle the original plan, never by hearsay or a bystander',()=>{
    const proof=own(6,'小晴接通了修好的路灯。',{outcomeFor:[goalId(plan),'G2·别人']});
    const extract=event=>memoryResult({events:[event]},[{id:1,text:proof.quote}]).events[0];
    assert.equal(extract({...proof,kind:'听闻'}).outcomeFor,undefined);
    assert.equal(extract({...proof,knownBy:[]}).outcomeFor,undefined);
    const event={...proof,...extract(proof)};
    assert.deepEqual(event.outcomeFor,[goalId(plan)]);
    assert.deepEqual(goalChecks([start,review],'D2',[first,returned],[],proof.quote),[{id:goalId(plan),goal:plan.goal}]);
    assert.equal(setup({...event,outcomeFor:['G1·小晴']}),null);
    const input=setup(event);
    const saved=acceptWorld({people:[{name,stage:'已落实',basis:event.id,resultId:event.id,activity:'路灯亮了'}],developments:[]},input,6);
    assert.equal(saved.people[0].resultId,event.id);
    assert.equal(saved.people[0].origin,2);
});
test('Later unrelated firsthand action cannot certify the wrong goal, including old receipts',()=>{
    const event=own(6,'小晴把一盘汤端上桌。');
    const input=setup(event,{through:[start]});
    const row={name,stage:'已落实',basis:event.id,resultId:event.id,goal:plan.goal,activity:event.quote};
    const saved=acceptWorld({people:[row],developments:[]},input,6);
    assert.deepEqual(saved.people,[]);
    const prior=tracks([start.delta.world,review.delta.world,entry(6,[{...plan,...row}]).delta.world],[first,returned,event]);
    assert.equal(prior.get(name).plan.stage,'等待');
    assert.equal(prior.get(name).reviewed,4);
    assert.deepEqual(goalChecks([start],'D2',[first],[],'邻居吃完晚饭。'),[]);
});
test('A fresh departure can start a different goal grounded in the new commitment without rewriting the old one',()=>{
    const leave=own(6,'小晴答应去河边接人。',{kind:'约定'});
    const input=setup(leave,{leaving:true});
    const actor=plannerRequest(input).actors[0];
    assert.equal(actor.previousPlan.goal,plan.goal);
    assert.equal(actor.plan,undefined);
    const update=basis=>acceptWorld({people:[{name,basis,goal:'接朋友下船',activity:'租了架马车'}],developments:[]},input,6).people[0];
    const next=update(leave.id);
    assert.equal(next.goal,'接朋友下船');
    assert.equal(next.origin,6);
    assert.equal(next.rootBasis,leave.id);
    assert.equal(next.resultId,undefined);
    assert.equal(update(first.id).goal,plan.goal);
    const old=tracks([start.delta.world,review.delta.world,entry(6,[next]).delta.world],[first,returned]).get(name);
    assert.equal(old.plan.origin,2);
    assert.equal(old.plan.stage,'等待');
});
