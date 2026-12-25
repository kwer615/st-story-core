import {taskDefinition} from './channel-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from '../lib/engine.js';
import {openStore} from '../server/store.mjs';
import {sheet,projectSheets,readExtras,highlights,directory} from '../lib/modules.js';
import {proposal,template} from '../lib/design.js';
import {channelFrame,channelResult} from '../lib/kcat.js';
import {project,stateResult} from '../lib/ledger.js';
import {outstanding} from '../lib/agreements.js';
import {sheetPanel} from '../lib/sheet-panel.js';
import {quickViewHtml} from '../lib/quick.js';
const quote='工坊交给你长期打理，账上有八十金，每月支出六十金。';
const design={name:'工坊账簿',group:'东区',rule:'按月结算',quote,cells:[
    {id:'cash',name:'存款',kind:'资源',value:'80'},
    {id:'cost',name:'月支出',kind:'数值',value:'60'},
    {id:'net',name:'结余',kind:'计算',left:'cash',op:'-',right:'cost'}
]};
async function setup(t,designer,mode='complex',vote=()=>true){
    const db=openStore(':memory:'),calls=[];
    const ctx={name2:'卡',chatId:'手工',chat:[{is_user:true,mes:'我接手。'},{mes:quote}],extensionSettings:{},
        saveSettingsDebounced(){},getRequestHeaders:()=>({}),setExtensionPrompt(){}};
    t.mock.method(globalThis,'fetch',async(url,o)=>{
        const data=JSON.parse(o.body),action=url.split('/').at(-1);
        return Response.json(action==='read'?db.read(data.scope):db[action](data));
    });
    t.after(()=>db.close());
    const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,payload,signal)=>{
        calls.push({role,payload});
        if(role==='modules')return designer(signal);
        if(role==='memory')return {events:[]};
        return {design:vote(),changes:[{type:'主角',field:'资金',value:'八十金',quote}],extras:payload.attributes?
            [{id:payload.attributes[0].id,cell:'cash',change:-5,quote}]:[]};
    });
    for(const k of ['delta','memory'])engine.config.profiles[k]={url:'mock',model:'fake'};
    engine.config.activeScope=engine.current();await engine.refresh();
    if(mode)engine.workshop.configure({mode});
    return {calls,engine,api:engine.workshop,db,ctx};
}
test('default turn uses no designer or design inputs, even after a manual addition',async t=>{
    const {calls,api,engine,ctx}=await setup(t,()=>assert.fail(),null);
    await engine.retry(1);await api.change(design);
    ctx.chat.push({is_user:true,mes:'支出'},{mes:quote});
    await engine.retry(3);
    assert.equal(engine.data.modules[0].cells[2].value,15);
    assert.deepEqual(calls.map(x=>x.role),['memory','delta','memory','delta']);
    assert.ok(calls.every(x=>!('catalog'in x.payload)&&!('reviewStructure' in x.payload)));
    assert.ok(engine.data.state.find(x=>x.field==='资金'));
});
test('Complex mode leaves routine changes to the status pass, and still handles a later structure change',async t=>{
    const choices=[true,false,undefined,'false',true];
    const {api,engine,calls,ctx}=await setup(t,()=>({modules:[design]}),'complex',()=>choices.shift());
    for(let i=0;i<5;i++){
        if(i)ctx.chat.push({is_user:true,mes:'第'+i+'次'},{mes:quote});
        await engine.retry(2*i+1);await api.settle();
        assert.equal(calls.filter(x=>x.role==='modules').length,i===4?2:1);
        const head=engine.data.active.at(-1);
        assert.ok(head.memory&&head.delta&&!('design' in head.delta));
        assert.equal(engine.data.modules[0].cells[0].value,80-5*i);
    }
    assert.ok(calls.filter(x=>x.role==='delta').every(x=>x.payload.reviewStructure===true));
    assert.ok(calls.filter(x=>x.role==='memory').every(x=>!('reviewStructure' in x.payload)));
});
test('The design signal is optional in both tool and JSON channels and never changes the ordinary schema',()=>{
    const schema=reviewStructure=>taskDefinition(channelFrame('delta','required','',{reviewStructure}));
    assert.ok(!schema(false).properties.design);
    assert.equal(schema(true).properties.design.type,'boolean');
    assert.deepEqual(schema(true).required,['changes']);
    assert.ok(!schema(false).properties.design);
    const result={changes:[],design:true};
    assert.deepEqual(channelResult('delta','json',{content:JSON.stringify(result)}),result);
    assert.deepEqual(channelResult('delta','required',{tool_calls:[{function:{name:'kmiao_reply',
        arguments:JSON.stringify({game_content:result})}}]}),result);
});
test('base receipts and core queue finish even when creation never returns, switch aborts only design',async t=>{
    const {api,engine}=await setup(t,signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))));
    await engine.retry(1);await engine.settle();
    const head=engine.data.active.at(-1);
    assert.ok(head.delta&&head.memory);assert.equal(head.version,2);
    assert.equal(engine.tasks[0].status,'运行中');
    api.configure({mode:'normal'});await api.settle();
    assert.equal(engine.tasks[0].status,'已停止');assert.equal(engine.finished,1);
});
test('design writes a separate revision, never changes base version, no duplicate jobs on replay',async t=>{
    const {api,engine,db,calls,ctx}=await setup(t,()=>({modules:[design]}));
    await engine.retry(1);await api.settle();
    const [m]=engine.data.modules;
    assert.equal(m.cells[2].value,20);
    const [head]=db.read(engine.data.scope);
    assert.equal(head.version,2);
    assert.throws(()=>db.modules({scope:engine.data.scope,id:head.id,version:2,rev:0,items:[]}),/conflict/);
    await engine.retry(1);assert.equal(calls.length,3);
    api.configure({mode:'normal'});
    await api.change({...m,stage:'归档'});
    assert.deepEqual(highlights(engine.data.modules,'工坊账簿'),[]);
    await api.change({...m,pinned:true,name:'账房'});
    assert.match(quickViewHtml([],{},engine.data.modules),/账房/);
    assert.match(highlights(engine.data.modules,'工坊账簿').join(''),/账房/);
    ctx.chat[1].swipe_id=1;await engine.refresh();assert.equal(engine.data.modules.length,0);
    ctx.chat[1].swipe_id=0;await engine.refresh();assert.equal(engine.data.modules[0].name,'账房');
    await api.change({id:m.id,deleted:true});
    assert.equal(engine.data.modules.length,0);assert.equal(engine.data.state[0].value,'八十金');
});
test('malformed response or design failure cannot invalidate regular status',async t=>{
    const {api,engine}=await setup(t,()=>({modules:[{...design,quote:'没有这个证据'}]}));
    await engine.retry(1);await api.settle();
    assert.equal(engine.tasks[0].status,'失败');assert.equal(engine.data.error,'');
    assert.equal(engine.data.modules.length,0);assert.equal(engine.data.active[0].version,2);
});
test('manual edit wins over a late design',async t=>{
    let answer;
    const {api,engine}=await setup(t,()=>new Promise(resolve=>answer=resolve));
    await engine.retry(1);await api.change({...design,name:'手工'});
    answer({modules:[design]});await api.settle();
    assert.deepEqual(engine.data.modules.map(m=>m.name),['手工']);
});
test('disabled optional call, authored structure, escaped layout, ordinary field receipts',async t=>{
    const {api,engine,calls}=await setup(t,()=>assert.fail());
    api.configure({auto:false});await engine.retry(1);
    assert.ok(calls.every(c=>!('reviewStructure' in c.payload)));
    assert.equal(calls.length,2);
    const row={name:'<b>',group:'个人',value:'8',quote},part={id:1,text:quote};
    const delta=stateResult({changes:[],extras:[row,{...row,name:'假',quote:'虚假'}]},[part]);
    const [a]=projectSheets([{id:'abc',delta}]);
    assert.equal(a.cells[0].value,8);
    const add={id:a.id,change:3,quote};
    const [b]=projectSheets([{id:'abc',delta},{id:'def',delta:{extras:readExtras([add,add],[quote])}}]);
    assert.equal(b.cells[0].value,11);
    assert.match(sheetPanel(api,{modules:[b]}),/&lt;b&gt;/);
    assert.equal(template(sheet(design)).cells[0].value,undefined);
    assert.equal(template(sheet(design),true).cells[0].value,80);
});
test('cyclic and nonfinite formulas fail, anonymous duplicates and edits to core cannot enter a sheet',()=>{
    const bad=f=>sheet({...design,cells:[...design.cells.slice(0,2),{...design.cells[2],...f}]});
    assert.throws(()=>bad({left:'net'}),/循环/);assert.throws(()=>bad({op:'eval'}));
    assert.throws(()=>bad({right:'主角'}));assert.throws(()=>sheet({...design,cells:[{...design.cells[0],value:'Infinity'}]}));
    const old=sheet(design);
    const [fresh]=proposal({modules:[{...design,id:'designer_name'}]},[],[{text:quote}]);
    assert.ok(fresh&&fresh.id!=='designer_name');
    assert.deepEqual(proposal({modules:[{...design,extend:'unknown'}]},[],[{text:quote}]),[]);
    assert.deepEqual(proposal({modules:[design,{...design,id:'main'}]},[old],[{text:quote}]),[]);
});
test('optional context has its own ceiling and prioritizes the mentioned field, never a sliced table',()=>{
    const list=Array.from({length:90},(_,i)=>sheet({...design,name:'工坊'+i,cells:[...design.cells,
        {id:'data',kind:'表格',name:'当前工单',value:[{任务:'抛光'.repeat(1100)}]}]}));
    const rows=directory(list,'查询工坊89的存款');
    assert.equal(rows[0].name,'工坊89');assert.equal(rows[0].cells[0].id,'cash');
    assert.ok(JSON.stringify(rows).length<=3200);
    for(const row of rows)for(const f of row.cells)if(f.kind==='表格')assert.ok(Array.isArray(JSON.parse(f.value)));
});
test('fulfillment needs the exact owner, promise and later source; history is retained',()=>{
    const pact={type:'人物',name:'阿文',field:'约定',floor:4,value:'周末交稿'};
    const e={kind:'亲历',quote:'阿文把定稿放到了桌上',people:['阿文'],floor:6};
    const promises=outstanding([pact],[e],'见到阿文');
    const close={name:'阿文',floor:4,result:'已履行',quote:e.quote};
    const parse=x=>stateResult({changes:[],closed:[x]},[{id:1,text:'见到阿文'}],{},[],{promises});
    for(const x of [{name:'别人'},{floor:5},{quote:'其他人完成了交稿'}])assert.ok(!parse({...close,...x}).closed);
    const seq=[{floor:4,id:'a',delta:{changes:[pact]}},{floor:6,id:'b',memory:{events:[e]}},{floor:8,id:'c',delta:parse(close)}];
    const data=project(seq,new Map(seq.map(r=>[r.floor,r.id])));
    assert.equal(data.state.length,0);assert.equal(data.events.length,1);
});
