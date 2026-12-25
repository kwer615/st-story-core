import {test} from 'node:test';
import assert from 'node:assert/strict';
import {branchText} from '../lib/branch-reference.js';
import {worldRows} from '../lib/recall.js';
import {locateStory,plotText} from '../lib/timeline.js';
import {evolutionInput,currentBranch,acceptWorld} from '../lib/evolution.js';

test('A removed subject never silently joins separated fragments, and untouched punctuation is preserved',()=>{
    const text='甲先出发，乙跟上，带了伞。同行的人落水，答应赔钱。原话是“慢点！”';
    assert.equal(branchText(text,{omit:['乙跟上','同行的人落水']}),'甲先出发，……带了伞。……答应赔钱。原话是“慢点！”');
    assert.equal(branchText('她说：“等等！！”他停下，马车走远。',{omit:['马车走远']}),'她说：“等等！！”他停下。');
});

const world=worldRows({entries:[
    {comment:'D2|剧情|020|灯会',content:'1. (历8年4月1日·桥头) 何川约大家去看花灯。人群挤上石桥，灯架倾倒。商家讨赔。夜里相约返程。'},
]},'D2');
const base={地点:'桥头',时间:'历8年4月1日'};
const state=Object.entries(base).map(([field,value])=>({type:'场景',name:'场景',field,value}));
const route=locateStory(world,base),anchor=route.current.code;
const event={floor:4,id:'E4-0',people:['叶子','何川'],knownBy:['叶子','何川'],kind:'约定',
    summary:'何川同意改走北巷',quote:'何川说：“好，我们从北巷走。”'};
const get=(active=[],events=[event],floor=4)=>evolutionInput({floor,world,era:'D2',body:'',events,active,state,previous:state,changes:[],player:'叶子'});
const plot={stage:'改道',basis:anchor,progress:'隐秘的猜想',step:2,changedBy:event.id,omit:['灯架倾倒。商家讨赔。','编造的分句']};
const result=(p=plot)=>acceptWorld({people:[],plot:p,developments:[]},get(),4);
const turn=w=>({floor:w.floor,delta:{world:w,changes:state}});
const show=(history,events=[event])=>plotText({...route,branch:currentBranch(route,history,'D2',events,world,'叶子')},route.current.chapter,1);
test('A branch projection keeps unrelated canon, never promotes a private prediction, and follows undo and corrections',()=>{
    const w=result(),before=show([]),after=show([turn(w)]);
    assert.match(before,/灯架倾倒。商家讨赔/);
    assert.match(after,/何川同意改走北巷/);
    assert.match(after,/夜里相约返程/);
    assert.doesNotMatch(after,/灯架倾倒|商家讨赔|隐秘的猜想|编造的分句/);
    for(const e of [{knownBy:['何川']},{quote:'改过'},{inactive:true},{clarification:{id:'E6-0'}},{kind:'听闻'}])
        assert.equal(show([turn(w)],[{...event,...e}]),before);
    assert.equal(show([turn(w),turn({floor:6,era:'D2',anchor:'D2·021#1',developments:[]})]),before);
    assert.equal(show([]),before);
    assert.ok(!result({...plot,changedBy:'E4-9'}).revision);
    assert.ok(!result({...plot,stage:'推进'}).revision);
    assert.match(show([turn(result({...plot,omit:[route.current.text]}))]),/商家讨赔/);
});
test('A legacy reroute is reviewed once, then silent through ordinary actions without new evidence',()=>{
    const legacy=result();delete legacy.revision;
    const active=[turn(legacy)];
    const input=get(active,[event],6);
    assert.deepEqual(input.reasons,['核对改道']);
    assert.equal(input.arc.branch.id,event.id);
    const r=acceptWorld({people:[],developments:[],plot:{...plot,stage:'推进',step:3}},input,6);
    active.push(turn(r));
    assert.equal(get(active,[event],8),null);
    assert.doesNotMatch(show(active),/商家讨赔/);
    const other={...event,floor:8,id:'E8-0',summary:'何川决定走回石桥',quote:'还是走石桥。'};
    const next=acceptWorld({people:[],developments:[],plot:{...plot,changedBy:other.id,omit:[]}},get(active,[event,other],8),8);
    assert.match(show([...active,turn(next)],[event,other]),/商家讨赔/);
});

test('A completed scene stops replaying while staying on site, and preserves only the next lead',()=>{
    const book=worldRows({entries:[{comment:'D2|剧情|020|灯会',content:
        '1. (历8年4月1日·桥头) '+route.current.text+'\n2. (历8年4月2日·码头) 何川到码头坐船。'}]},'D2');
    const at=locateStory(book,base);
    const finish=turn(result({stage:'结束',basis:anchor,step:4,progress:'不能公开的推演'}));
    const quiet=turn({floor:6,era:'D2',anchor,developments:[],people:[]});
    const render=(history,where=at)=>{
        where.branch=currentBranch(where,history,'D2',[],book,'叶子');
        return plotText(where,where.current.chapter,where.current.node);
    };
    const view=render([finish,quiet]);
    assert.doesNotMatch(view,/灯架倾倒|商家讨赔|不能公开|何川到码头坐船/);
    assert.match(view,/后续线索 D2·020#2/);
    assert.match(render([]),/灯架倾倒/);
    assert.match(render([turn({...finish.delta.world,era:'D3'})]),/灯架倾倒/);
    const other=turn({...finish.delta.world,developments:finish.delta.world.developments.map(d=>({...d,source:'旧版本的结尾。'}))});
    assert.match(render([other]),/灯架倾倒/);
    assert.match(render([finish,turn(result())]),/灯架倾倒/);
    const next=locateStory(book,{时间:'历8年4月2日',地点:'码头'});
    assert.doesNotMatch(render([finish,quiet],next),/灯架倾倒/);
    assert.match(render([finish,quiet],next),/何川到码头坐船/);
    assert.match(render([],next),/灯架倾倒/);
});
test('Yesterday’s superseded consequences stay out of both the next scene and offstage history',()=>{
    const book=worldRows({entries:[{comment:'D2|剧情|020|灯会',content:
        '1. (历8年4月1日·桥头) '+route.current.text+'\n2. (历8年4月2日·码头) 何川到码头坐船。'}]},'D2');
    const today={地点:'码头',时间:'历8年4月2日'};
    const now=state.map(r=>({...r,value:today[r.field]}));
    const past=turn(result());
    const next=locateStory(book,today),other=turn({floor:6,era:'D2',anchor:next.current.code,developments:[],people:[]});
    const active=[past,other];
    next.branch=currentBranch(next,active,'D2',[event],book,'叶子');
    const view=plotText(next,next.current.chapter,2);
    assert.match(view,/夜里相约返程/);
    assert.doesNotMatch(view,/灯架倾倒|商家讨赔/);
    assert.match(locateStory(book,today).previous.text,/灯架倾倒/);
    const input=evolutionInput({floor:6,world:book,era:'D2',body:'',events:[event],active:[past],state:now,previous:state,changes:now,player:'叶子'});
    assert.doesNotMatch(input.canon[0].text,/灯架倾倒|商家讨赔/);
});

test('Reaffirming a change uses the original agreement even when witnesses observe a new outcome',()=>{
    const legacy=result();delete legacy.revision;
    const active=[turn(legacy)];
    const other={...event,floor:6,id:'E6-0',kind:'亲历',summary:'一起看灯',quote:'我们在巷子里坐下看灯。'};
    const events=[event,other],input=get(active,events,6);
    const report={people:[],developments:[],plot:{...plot,step:3,progress:'大家已到北巷'}};
    const r=acceptWorld(report,input,6);
    assert.equal(r.revision?.floor,4);
    assert.equal(r.revision?.id,event.id);
    const output=show([...active,turn(r)],events);
    assert.match(output,/何川同意改走北巷/);
    assert.doesNotMatch(output,/商家讨赔|一起看灯/);
    assert.equal(get([...active,turn(r)],events,8),null);
    delete r.revision;
    const review=get([...active,turn(r)],events,8);
    assert.equal(review.arc.branch.id,event.id);
    const invalid=acceptWorld({...report,plot:{...report.plot,changedBy:'E6-99'}},input,6);
    assert.ok(!invalid.revision);
    assert.doesNotMatch(show([...active,turn(invalid)],events),/一起看灯/);
});
