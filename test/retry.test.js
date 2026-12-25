import assert from 'node:assert/strict';
import {test} from 'node:test';
import {request} from '../lib/models.js';
import {repeatRequest,retries} from '../lib/retry.js';
import {retrieve} from '../server/retrieval.mjs';
import {openStore} from '../server/store.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const cfg={url:'https://example.invalid/v1/chat/completions',model:'fake',toolMode:'json',retries:2};
test('Attempts use exact extra count, cancellable delay, server wait and no duplicate completion',async()=>{
    const ctl=new AbortController();
    for(const v of [0,1,3]){
        let calls=0;const delays=[];
        await assert.rejects(repeatRequest(async()=>{calls++;throw Object.assign(Error('temporary'),{transient:true,after:750});},v,ctl.signal,undefined,async ms=>delays.push(ms)));
        assert.equal(calls,v+1);
        assert.equal(delays.length,v);
        if(v)assert.equal(delays[0],750);
    }
    assert.equal(retries(-1),0);assert.equal(retries('3'),3);assert.equal(retries(1.2),0);
    let calls=0;
    const r=repeatRequest(async()=>{calls++;throw new DOMException('expired','TimeoutError');},4,ctl.signal);
    await tick();ctl.abort();
    await assert.rejects(r,{name:'AbortError'});assert.equal(calls,1);
});
test('The actual channel retries transient HTTP and malformed JSON but not authentication, filtering, or length errors',async t=>{
    const status=[];
    const send=()=>request('recall',cfg,'',{},new AbortController().signal,x=>status.push(x));
    let calls=0;
    const reply=content=>Response.json({choices:[{finish_reason:'stop',message:{content}}]});
    const mock=t.mock.method(globalThis,'fetch',async()=>{
        calls++;
        if(calls===1)return new Response('',{status:503});
        if(calls===2)return reply('not-json');
        return reply('{"picks":[]}');
    });
    assert.deepEqual(await send(),{picks:[]});
    assert.equal(calls,3);assert.deepEqual(status.slice(0,2).map(x=>x.retries),[1,2]);
    for(const response of [new Response('',{status:401}),new Response('',{status:403}),
        Response.json({choices:[{finish_reason:'content_filter'}]}),Response.json({choices:[{finish_reason:'length'}]})]){
        calls=0;mock.mock.mockImplementation(async()=>{calls++;return response;});
        await assert.rejects(send());assert.equal(calls,1);
    }
});
test('Each model attempt uses the saved timeout up to 900 seconds and preserves the default',async t=>{
    const delays=[];
    t.mock.method(AbortSignal,'timeout',ms=>{delays.push(ms);return new AbortController().signal;});
    t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{finish_reason:'stop',message:{content:'{"picks":[]}'}}]}));
    for(const timeout of [undefined,5,301,900,901]){
        await request('recall',{...cfg,timeout},'',{},new AbortController().signal);
    }
    assert.deepEqual(delays,[90000,5000,301000,900000,900000]);
});
test('A temporary reranker failure does not repeat a completed embedding or lose its result',async t=>{
    const db=openStore(':memory:');t.after(()=>db.close());
    const body={scope:'f'.repeat(64),vector:true,rerank:true,rerankRetries:1,documents:[{id:'E2-0',text:'a'}],query:'ab',key:'local'};
    const calls=[];
    const res=await retrieve(db,body,undefined,async(route,d)=>{
        calls.push(route);
        if(route==='embeddings')return {data:d.input.map((x,index)=>({index,embedding:[1,0]}))};
        if(calls.length===2)throw new DOMException('expired','TimeoutError');
        return {results:[{index:0,relevance_score:1}]};
    });
    assert.deepEqual(calls,['embeddings','rerank','rerank']);assert.deepEqual(res.selected,['E2-0']);
    assert.equal(res.stats.rerankRetries,1);
});
