import test from 'node:test';
import assert from 'node:assert/strict';
import {worldRows,candidates,materialize} from '../lib/recall.js';
import {evolutionInput,acceptWorld} from '../lib/evolution.js';
import {arcContext} from '../lib/arc.js';
import {storyOnPath} from '../lib/schedule.js';
import {locateStory} from '../lib/timeline.js';

const book=worldRows({entries:[
    {comment:'D2|剧情|003|远航',content:[
        '1. (历8年4月1日·码头) 何川系好缆绳。',
        '2. (历8年4月2日·码头) 何川决定启程。商船离港。',
        '3. (历8年4月3日·学校) 学校举办开放日。',
        '4. (历8年4月4日·南港) 众人卸货。水手跌伤，取消宴会。渔民唱歌。',
        '5. (历8年4月5日·医院) 水手住院。'
    ].join('\n')},
    {comment:'D3|剧情|003|同名',content:'1. (历8年4月4日·南港) 其他时代。'}
]},'D2');
const scene=(date,site='码头')=>[{field:'时间',value:'历8年4月'+date+'日'},{field:'地点',value:site}].map(r=>({...r,type:'场景'}));
const event={id:'E6-0',floor:6,people:['林岚','何川'],knownBy:['何川','林岚'],kind:'约定',
    quote:'何川点头，约定四号再出发，改用绞盘卸货。',summary:'改用绞盘并推迟两天'};
const day=scene(2);
const args={floor:6,previous:day,state:day,events:[event],player:'林岚',active:[],era:'D2',world:book,body:'',changes:day};
const first=evolutionInput(args);
const plot={basis:'D2·003#2',step:1,stage:'改道',progress:'秘密的猜测',changedBy:event.id,adjust:[
    {id:'D2·003#2',when:'8年4月4日'},
    {id:'D2·003#4',when:'历8年4月6日',omit:['水手跌伤','取消宴会']},
    {id:'D2·003#5',cancel:true}
]};
const receipt=(p=plot)=>acceptWorld({people:[],developments:[],plot:p},first,6);
const w=receipt();
const at=(d,site,history=[w],events=[event])=>candidates(events,book,'','',scene(d,site),5000,undefined,[],'林岚',history);
test('Only affected dates and consequences move on the active path, in both consumers',()=>{
    assert.equal(w.revision.schedule.items.length,3);
    const later=at(4),next=at(6,'南港');
    assert.equal(at(2).route.calendar,null);
    assert.equal(at(3,'学校').pin.node,3);
    assert.equal(later.pin.node,2);
    assert.equal(later.route.previous.node,3);
    assert.equal(later.route.next.node,4);
    assert.equal(at(5,'医院').route.calendar,null);
    const text=materialize({picks:[]},next,[],'').join('');
    assert.match(text,/改用绞盘并推迟两天/);
    assert.match(text,/历8年4月6日·南港/);
    assert.match(text,/渔民唱歌/);
    assert.doesNotMatch(text,/水手跌伤|取消宴会|水手住院|秘密的猜测/);
    assert.doesNotMatch(next.directory.join(''),/水手住院|4月4日·南港|4月2日·码头/);
    const plan=evolutionInput({...args,state:scene(6,'南港'),floor:8,active:[{floor:6,delta:{changes:day,world:w}}]});
    assert.equal(plan.anchor,next.route.current.code);
    assert.equal(plan.arc.cause.id,event.id);
    assert.doesNotMatch(plan.canon.at(-1).text,/水手跌伤|取消宴会/);
    assert.equal(at(2,'码头',[]).pin.node,2);
    assert.equal(book[0].nodes[3].where,'历8年4月4日·南港');
});
test('Unverifiable branch changes, invalid dates and targets outside the offered set cannot edit the timeline',()=>{
    for(const change of [{kind:'计划'},{inactive:true},{quote:'换了原文'},{knownBy:['林岚']},{clarification:{}}])
        assert.equal(at(2,'码头',[w],[{...event,...change}]).pin.node,2);
    const changed=structuredClone(book);
    changed[0].nodes[1].text='新版。';
    assert.equal(locateStory(storyOnPath(changed,[w],[event],'林岚'),{时间:'历8年4月2日',地点:'码头'}).current.text,'新版。');
    for(const when of ['8年4月1日','其他历8年4月4日','8年4月31日','8年4月5日以后','下个月']){
        assert.ok(!receipt({...plot,adjust:[{id:plot.basis,when}]}).revision.schedule);
    }
    assert.ok(!receipt({...plot,changedBy:'编的'}).revision);
    assert.ok(!receipt({...plot,adjust:[{id:'D3·003#1',cancel:true},{id:'D2·003#1',cancel:true}]}).revision.schedule);
    const early=receipt({...plot,adjust:[{id:'D2·003#4',when:'8年4月3日'}]});
    assert.equal(at(3,'南港',[early]).pin.node,4);
    assert.equal(at(3,'学校',[early]).pin.node,3);
});
test('A neutral planning round preserves progress, but an explicit side route or blocked actor breaks it',()=>{
    const canon=first.canon;
    const get=blank=>arcContext(w.anchor,canon,[w,blank,{anchor:w.anchor,developments:[]}]).last;
    assert.equal(get({anchor:'',developments:[]}).step,1);
    assert.ok(!get({anchor:'',waitingFor:['何川']}));
    assert.ok(!get({anchor:'',side:true}));
});

test('An actual meeting may postpone a remote trip without also playing it in the background',()=>{
    const state=[...scene(2,'山上'),{type:'人物',field:'在场',name:'何川',value:'是'}];
    const input=evolutionInput({...args,state});
    assert.deepEqual(input.waitingFor,['何川']);
    const accept=p=>acceptWorld({people:[],developments:[{basis:plot.basis,subject:'船',progress:'船已远去'}],plot:p},input,6);
    assert.equal(accept({...plot,stage:'推进'}).developments.length,0);
    assert.equal(accept({...plot,changedBy:'unknown'}).developments.length,0);
    assert.equal(accept(plot).revision.schedule.items.length,3);
    assert.equal(evolutionInput({...args,state,events:[]}).anchor,'');
});

test('An absent companion can make independent progress while the player keeps another participant here',()=>{
    const world=structuredClone(book);
    world[0].nodes[1].text='何川决定启程，苏晴备货。江亮掌舵。';
    const state=[...scene(2,'山上'),...['何川','苏晴','江亮'].map((name,i)=>({type:'人物',field:'在场',name,value:i?'否':'是'}))];
    const input=evolutionInput({...args,state,world,events:[]});
    assert.deepEqual(input.waitingFor,['何川']);
    assert.deepEqual(input.remoteActors,['苏晴','江亮']);
    const act=over=>acceptWorld({people:[],developments:[],plot:{basis:plot.basis,step:1,stage:'推进',
        actors:['苏晴'],progress:'苏晴备好货物，留下清单。',...over}},input,6).developments;
    assert.equal(act({}).length,1);
    for(const invalid of [{actors:[]},{actors:['何川']},{progress:'何川登船，苏晴清点货物。'},
        {actors:['江亮'],progress:'江亮来了。'},{step:2},{stage:'结束'},{actors:['旁人']}])
        assert.equal(act(invalid).length,0);
});

