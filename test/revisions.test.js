import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manualEdit} from '../lib/revisions.js';
import {memoryResult,project} from '../lib/ledger.js';
import {materialize,candidates} from '../lib/recall.js';
import {searchClient} from '../lib/retrieval.js';

const event={title:'碰头',summary:'在塔下集合',quote:'明早塔下集合。',place:'塔下',part:1,kind:'约定',people:['小周'],knownBy:[]};
const rows=()=>[{floor:2,id:'a',memory:{events:[event]}},{floor:4,id:'b',memory:{events:[],edits:[]}}];
const path=new Map([[2,'a'],[4,'b']]);
test('Branch-local manual changes, reversible exclusion and automatic repair rollback',()=>{
    const data=rows(),current=()=>project(data,path),edits=data[1].memory.edits;
    const modify=(op,patch)=>edits.push(manualEdit(current().events[0]||current().archived[0],op,patch));
    modify('save',{...event,summary:'明早在塔下集合',people:'小周、阿白',knownBy:'阿白'});
    assert.equal(current().events[0].summary,'明早在塔下集合');
    assert.deepEqual(current().events[0].people,['小周','阿白']);
    modify('toggle');
    assert.equal(current().events.length,0);
    assert.equal(current().archived[0].inactive,true);
    assert.equal(project(data,new Map([[2,'a']])).events[0].summary,event.summary);
    modify('restore');
    assert.equal(current().events[0].inactive,false);
    assert.equal(current().events[0].revisions.length,3);
    data[0].memory.events=[{...event,quote:'另一楼的证据'}];
    assert.equal(current().events[0].revisions,undefined);
    assert.equal(current().archived,undefined);
});
test('A later cancellation accompanies the quote without erasing the original promise',()=>{
    const data=rows(),prior=project(data,path).events;
    const quote='明早的集合取消了。';
    data[1].memory=memoryResult({events:[{title:'取消集合',summary:quote,quote,part:1,refutes:'E2-0',kind:'亲历'}]},
        [{id:1,text:quote}],prior);
    const {events}=project(data,path);
    const chat=[{},{},{mes:event.quote},{},{mes:quote}];
    const pick=()=>materialize({picks:[{id:'E2-0'}]},candidates(events,[],'碰头','',[]),chat,'碰头').join('\n');
    assert.ok(pick().includes(quote));
    assert.ok(pick().includes(event.quote));
    chat[4].mes='另一条分支';
    assert.ok(!pick().includes(quote));
    assert.equal(project(data,new Map([[2,'a']])).events[0].clarification,undefined);
});
test('A slow batch shrinks without skipping events. A rate error waits until another turn.',async()=>{
    for(const [report,expected] of [['向量超时',[32,16,16]],['HTTP 429',[32]]]){
        const sizes=[],indexed=[];
        const ranked=Array.from({length:32},(_,i)=>({row:{id:'E'+i+'-0',label:'摘要'}}));
        const client=searchClient(async ({warm,documents})=>{
            if(!warm)return {pending:documents.map(d=>d.id)};
            sizes.push(documents.length);
            if(sizes.length===1)return {stats:{},report};
            indexed.push(...documents.map(d=>d.id));
            return {stats:{indexed:documents.length}};
        },()=>{});
        await client.find({vector:true},'x','a','query',ranked,fn=>fn(new AbortController().signal,{}));
        await new Promise(resolve=>setImmediate(resolve));
        assert.deepEqual(sizes,expected);
        if(indexed.length)assert.deepEqual(indexed,ranked.map(x=>x.row.id));
    }
});

