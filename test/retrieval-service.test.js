import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retrieve,reserve} from '../server/retrieval.mjs';
import {openStore} from '../server/store.mjs';
import {createRunLog,safeLogText} from '../lib/run-log.js';
import {searchClient} from '../lib/retrieval.js';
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
test('向量和重排分别记录失败原因，复制诊断不带接口原文',async t=>{
    const {run}=fixture(t);
    const res=await run({rerank:true},async route=>{
        if(route==='embeddings')throw Object.assign(Error('private'),{status:429});
        throw new DOMException('private','TimeoutError');
    });
    assert.equal(res.stats.vectorError,'HTTP 429');
    assert.equal(res.stats.rerankError,'超时');
    const log=createRunLog();
    log.add('retrieval','partial',res.stats);
    log.add('novels','partial',{vectorError:'private',rerankError:'HTTP 502 private'});
    const copied=safeLogText(log.list('异常'));
    assert.match(copied,/向量 HTTP 429/);
    assert.match(copied,/重排 超时/);
    assert.doesNotMatch(copied,/private/);
});
test('三楼七十个候选分清事件与原句，追查重用向量，改一段只算一段',async t=>{
    const {run,calls}=fixture(t);
    const documents=structuredClone(docs.slice(0,7)).concat(Array.from({length:63},(_,i)=>({
        id:'P'+(1+Math.floor(i/21))+'-1-'+(i%21)*150,text:'片段编号'+i,
    })));
    for(let start=0;start<70;start+=32)await run({documents:documents.slice(start,start+32),warm:true});
    const client=searchClient(payload=>run(payload),()=>{});
    const search=query=>client.find({vector:true,rerank:true},options.key,options.scope,query,
        documents.map(d=>({row:{id:d.id,label:d.text}})),task=>task(new AbortController().signal,{}));
    calls.length=0;
    for(const query of ['旧事','进一步追查']){
        const res=await search(query);
        assert.match(res.report,/向量 70\/70（事件 7、原句 63，复用 70、新算 0）/);
        assert.match(res.report,/重排 24 条/);
        assert.equal(res.stats.vectorReused,70);
        assert.equal(res.stats.vectorAdded,0);
        assert.deepEqual(calls.at(-2)[1].input,[query]);
        assert.equal(calls.at(-1)[1].documents.length,24);
    }
    assert.equal(calls.length,4);
    documents[1].text='改过的段落';
    assert.match((await search('更正')).report,/复用 69、新算 1/);
    assert.deepEqual(calls.at(-2)[1].input,['更正','改过的段落']);
    documents[2].text=documents[1].text;
    const dup=await search('重复材料');
    assert.match(dup.report,/复用 69、新算 0、同文 1/);
    assert.deepEqual(calls.at(-2)[1].input,['重复材料']);
});
test('旧服务端没有缓存数字时不猜测开销',async()=>{
    const client=searchClient(async()=>({stats:{indexed:1},report:'向量 1/1 · 重排 1 条',selected:[]}),()=>{});
    const r=await client.find({vector:true},'test-key',options.scope,'地点',[{row:{id:'E1-1',label:'地点'}}],
        task=>task(new AbortController().signal,{}));
    assert.equal(r.report,'向量 1/1（事件 1） · 重排 1 条');
});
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

