import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retrieve,reserve} from '../server/retrieval.mjs';
import {openStore} from '../server/store.mjs';
const docs=Array.from({length:36},(_,i)=>({id:'E'+i+'-0',text:'旧事'+i}));
const options={scope:'a'.repeat(64),key:'test-key',query:'远方约定',vector:true,documents:docs};
function fixture(t){
    const store=openStore(':memory:');
    t.after(()=>store.close());
    const calls=[];
    async function api(route,data){
        calls.push([route,data]);
        if(route==='embeddings'){
            assert.equal(data.model,'Qwen3-Embedding-8B');
            return {data:data.input.map((s,index)=>({index,embedding:['远方约定','旧事33'].includes(s)?[3,0]:[0,1]})).reverse()};
        }
        assert.equal(data.model,'Qwen3-Reranker-8B');
        return {results:data.documents.slice(0,data.top_n).map((s,index)=>({index,relevance_score:s==='旧事33'?10:1/(index+1)})).reverse()};
    }
    return {calls,run:(changes={},call=api,signal)=>retrieve(store,{...options,...changes},signal,call)};
}
test('Cold start, batched warm-up, embedding reuse, edits, account scope and independent ranking',async t=>{
    const {calls,run}=fixture(t);
    const first=await run();
    assert.equal(first.stats.indexed,7);
    assert.equal(first.pending.length,29);
    assert.equal(calls[0][1].input.length,8);
    await run({warm:true,documents:docs.slice(7)});
    const both=await run({rerank:true});
    assert.deepEqual(calls[2][1].input,['远方约定']);
    assert.equal(calls[3][1].documents.length,24);
    assert.equal(both.selected[0],'E33-0');
    assert.equal((await run()).selected[0],'E33-0');
    const rerank=await run({vector:false,rerank:true});
    assert.equal(calls.length,6);
    assert.equal(rerank.selected[0],'E0-0');
    assert.equal(calls.at(-1)[0],'rerank');
    const switched=await run({documents:[...docs.slice(0,33),{id:'E33-0',text:'另一个分支'}]});
    assert.deepEqual(calls.at(-1)[1].input,['远方约定','另一个分支']);
    assert.ok(!switched.selected.includes('E33-0'));
    assert.equal((await run({scope:'b'.repeat(64)})).pending.length,29);
});
test('Reject ambiguous API indices, invalid vectors and malformed requests without storing them',async t=>{
    const {run}=fixture(t);
    for(const fail of [
        async()=>({data:Array(8).fill({index:0,embedding:[1]})}),
        async()=>({data:Array.from({length:8},(_,index)=>({index,embedding:[0,0]}))}),
        async()=>{throw Error(options.key)}
    ]){
        const result=await run({},fail);
        assert.deepEqual(result.selected,[]);
        assert.ok(!JSON.stringify(result).includes(options.key));
    }
    const bad=await run({rerank:true,vector:false},async()=>({results:Array(8).fill({index:100,relevance_score:4})}));
    assert.deepEqual(bad.selected,[]);
    await assert.rejects(run({documents:[docs[0],docs[0]]}),TypeError);
    await assert.rejects(run({key:''}),TypeError);
    await assert.rejects(run({vector:false}),TypeError);
    await assert.rejects(run({},undefined,AbortSignal.abort()),{name:'AbortError'});
});
test('Ranking borrows unused embedding time while both stages respect one deadline and cancellation',async t=>{
    const {run}=fixture(t);
    let now=0;
    const timers=[];
    t.mock.method(AbortSignal,'timeout',ms=>{
        const timer=new AbortController();
        timers.push({timer,at:now+ms});
        return timer.signal;
    });
    const advance=ms=>{
        now+=ms;
        for(const {timer,at} of timers)if(now>=at)timer.abort(new DOMException('expired','TimeoutError'));
    };
    const slow=(ms,stop)=>async(route,data,key,signal)=>{
        if(route==='embeddings'){
            advance(5000);
            return {data:data.input.map((_,index)=>({index,embedding:[1,0]}))};
        }
        advance(ms);
        stop?.abort();
        signal.throwIfAborted();
        return {results:Array.from({length:8},(_,index)=>({index,relevance_score:index}))};
    };
    const ok=await run({rerank:true},slow(11000));
    assert.equal(ok.stats.reranked,24);
    const late=await run({rerank:true},slow(12001));
    assert.match(late.report,/重排超时/);
    assert.ok(late.selected.length);
    const cancel=new AbortController();
    await assert.rejects(run({rerank:true},slow(8000,cancel),cancel.signal),{name:'AbortError'});
});
test('Mixed service failure preserves the working route and rolling request cap spans both routes',async t=>{
    const {run}=fixture(t);
    const result=await run({rerank:true},async route=>{
        if(route==='embeddings')throw Error('HTTP 429');
        return {results:Array.from({length:8},(_,index)=>({index,relevance_score:index}))};
    });
    assert.match(result.report,/429/);
    assert.equal(result.selected[0],'E7-0');
    for(let i=0;i<100;i++)assert.ok(reserve('limit',i));
    assert.equal(reserve('limit',59999),false);
    assert.equal(reserve('other',59999),true);
    assert.equal(reserve('limit',60000),true);
    assert.equal(reserve('limit',60000),false);
});

