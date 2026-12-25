import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../server/store.mjs';
import {segments,lineage,project,memoryResult,stateResult,summarizeTurn,describeState} from '../lib/ledger.js';

test('Repeated agreements retain their original date and never displace current facts',()=>{
 const rows=[2,4].map(floor=>({floor,id:String(floor),delta:{changes:[
    {type:'场景',field:'时间',value:floor===2?'五月三日':'五月四日'},
    {type:'人物',name:'小夏',field:'约定',value:'明早取书'},
    {type:'主角',field:'状态',value:floor===2?'回家':'已取书'}
 ]}}));
 const {state}=project(rows,new Map([[2,'2'],[4,'4']]));
 const s=describeState(state);
 assert.match(s,/小夏（五月三日） 明早取书/);
 assert.ok(s.indexOf('已取书')<s.indexOf('约定记录'));
 assert.doesNotMatch(describeState(state,'',26),/约定记录|明早取书/);
});
import {worldRows,candidates,materialize} from '../lib/recall.js';
import {createEngine} from '../lib/engine.js';

test('Reserved protagonist cannot become a second character in live or legacy state',()=>{
 const row={type:'人物',name:'主角',field:'状态',value:'睡觉',quote:'睡觉了'};
 const npc={...row,name:'小夏'};
 const delta=stateResult({cast:[{name:'主角',presence:'是',quote:'睡觉了'}],changes:[row,npc]},segments('睡觉了。'));
 assert.deepEqual(delta.changes.map(d=>d.type),['主角','人物']);
 const past={floor:2,id:'a',delta:{changes:[row,npc]}};
 const now={floor:4,id:'b',delta:{changes:[{...row,type:'主角',value:'上课'}]}};
 const path=new Map([[2,'a'],[4,'b']]);
 const {state}=project([past,now],path);
 assert.deepEqual(state.map(x=>[x.name,x.value]),[['主角','上课'],['小夏','睡觉']]);
 assert.equal(project([past],path).state[0].type,'主角');
 assert.equal(row.type,'人物');
});

const chat=()=>({name2:'测试',chatId:'a',chat:[{is_user:true,mes:'查下航线。'},{mes:'在北湾见到黎青。黎青离开营地，准备修船。',swipe_id:0}]});
const memory={events:[{title:'修船',kind:'离场安排',people:['黎青'],knownBy:['黎青'],part:1,quote:'黎青离开营地',summary:'准备修船。',place:'北湾'}]};
const delta={changes:[{type:'人物',name:'黎青',field:'在场',value:'否',quote:'黎青离开营地'}]};
test('SQLite branches isolate edited responses and account scopes, a stale writer cannot revert the state',async()=>{
    const c=chat(),db=openStore(':memory:');
    const line=await lineage(c);
    const a={...line.turns[0],version:0,memory,delta};
    db.write(a);
    assert.throws(()=>db.write(a),/conflict/);
    c.chat[1].swipe_id=1;
    const b=await lineage(c);
    assert.notEqual(b.turns[0].id,a.id);
    db.write({...b.turns[0],version:0,memory:{events:[]}});
    const rows=db.read(a.scope);
    assert.equal(project(rows,b.path).state.length,0);
    assert.equal(project(rows,line.path).events[0].title,'修船');
    c.chat[1].swipe_id=0;
    c.chat[0].mes+='再来一次';
    assert.equal(project(rows,(await lineage(c)).path).events.length,0);
    c.chatId='另一段';
    assert.equal(db.read((await lineage(c)).scope).length,0);
    db.close();
});
test('Only exact quotes survive, correcting a segment leaves other lane untouched',()=>{
    const parts=segments('舟'.repeat(4104)+'。黎青离开营地。');
    assert.equal(memoryResult({...memory,changes:delta.changes},parts).events[0].part,7);
    assert.throws(()=>memoryResult(memory,segments('没有出现这件事。')));
    assert.deepEqual(stateResult({...delta,events:[]},parts).changes,delta.changes);
    assert.throws(()=>stateResult({changes:[{...delta.changes[0],field:'events'}]},parts));
});
test('Long turns preserve facts, bounded recall never sends the entire chapter',()=>{
    const c=[],events=[];
    for(let i=0;i<1000;i++){
        const place='观测点'+i+'号';
        const mes='风从桅杆上吹过。'.repeat(600)+place+'点亮了蓝灯。'+'岸边的灯都暗了。'.repeat(45);
        assert.ok(mes.length>4500);
        c.push({mes});
        const e=memoryResult({events:[{title:place,kind:'亲历',place,quote:place,part:1}]},segments(mes)).events[0];
        events.push({...e,floor:i,id:'E'+i});
    }
    const q='观测点188号发生了什么';
    const index=candidates(events,[],q,'',[]);
    assert.ok(index.byId.has('E188'));
    assert.ok(index.directory.join('\n').length<=18000);
    const out=materialize({picks:[{id:'E188',original:true},{id:'E188'},{id:'fake'}]},index,c,q);
    assert.equal(out.length,1);assert.ok(out[0].length<400);assert.match(out[0],/188号点亮了蓝灯/);
});
test('The catalog spans the book without moving the current story or activating control entries',()=>{
    const book={entries:['D3|基础设定·机甲','D3|剧情|077|机甲','D2|主线事件节点总表','D2|剧情|006|考试','D2|秘密'].map((comment,i)=>({comment,content:'1. (日期·场地) 考核开始\n2. (日期·场地) 考核结束',disable:i===4}))};
    const list=worldRows(book,'D2');
    assert.deepEqual(list.map(x=>x.id),['W0','W1','W2','W3']);
    const idx=candidates([],list,'查机甲、考试','',[]);
    const out=materialize({picks:[{id:'W0'},{id:'W3',node:1}]},idx,[],'');
    assert.ok(!idx.byId.has('W2'));
    assert.match(out[0],/资料参考 · 斗三/);assert.doesNotMatch(out[1],/结束/);
});
test('Parallel independent jobs, isolated partial failure and missing-lane retry',async()=>{
    let release,called=0;
    const wait=new Promise(r=>release=r);
    const a=summarizeTurn(segments(chat().chat[1].mes),{memory:async()=>{called++;await wait;return memory;},delta:async()=>{called++;throw Error('timeout');}});
    assert.equal(called,2);release();
    const b=await a;assert.ok(b.out.memory&&!b.out.delta);assert.match(b.errors[0],/timeout/);
    const retry=await summarizeTurn(segments(chat().chat[1].mes),{memory:()=>assert.fail(),delta:async()=>delta},b.out);
    assert.ok(retry.out.delta&&!retry.out.memory);
});
test('Generation binds recall to the input without modifying it, cancels stale turns and recovers a missing lane',async t=>{
    const c=chat(),db=openStore(':memory:'),calls=[];
    let prompt='';
    Object.assign(c,{extensionSettings:{},getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(k,v){prompt=v;}});
    const server=globalThis.fetch;
    globalThis.fetch=async(url,o)=>{
        const data=JSON.parse(o.body);
        return Response.json(url.endsWith('read')?db.read(data.scope):db.write(data));
    };
    t.after(()=>{globalThis.fetch=server;db.close();});
    const engine=createEngine(()=>c,()=>{},async role=>{
        calls.push(role);
        return {memory,delta,recall:{picks:[{id:'E1-0',original:true}]}}[role];
    });
    for(const role of ['memory','delta','recall'])engine.config.profiles[role]={model:'fixture',url:'mock'};
    engine.config.activeScope=engine.current();
    await engine.retry(1);
    c.chat.push({is_user:true,mes:'黎青之前去了哪里？'});
    await engine.before([],8192,null,'normal');
    assert.equal(c.chat[2].mes,'黎青之前去了哪里？');
    assert.match(prompt,/修船/);
    engine.capture({chat:[{content:prompt}]});
    assert.match(engine.data.capture,/已在/);
    engine.stop();assert.equal(prompt,'');
    c.chat.push({mes:'这一楼已停止。'});engine.receive(3);
    await engine.settle();
    assert.deepEqual(calls,['memory','delta','recall']);
});
