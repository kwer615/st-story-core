import {test} from 'node:test';
import assert from 'node:assert/strict';
import {memoryResult,project,scopeName,lineage} from '../lib/ledger.js';
import {searchClient} from '../lib/retrieval.js';
import {createEngine} from '../lib/engine.js';
import {candidates,eventIndex,followup} from '../lib/recall.js';

const quote='她和我在东门约好明早见。';
const event={id:'E2-0',floor:2,kind:'约定',title:'西门约定',summary:'约在西门碰头。',place:'西门',people:[],knownBy:[],quote,part:1};
const change={id:event.id,quote,wrong:'西门',right:'东门'};
test('Repairs require original evidence and stay on their branch without altering the stored source',()=>{
    const repair=c=>memoryResult({events:[],corrections:[c]},[],[event]);
    for(const bad of [{id:'E9-0'},{quote:'有人说过东门'},{wrong:'明早'},{right:'北门'},{right:'西门'}])
        assert.equal(repair({...change,...bad}).corrections,undefined);
    const memory=repair(change);
    const rows=[{floor:2,id:'a',memory:{events:[event]}},{floor:4,id:'b',memory}];
    const path=new Map([[2,'a'],[4,'b']]);
    const corrected=project(rows,path).events[0];
    assert.equal(corrected.summary,'约在东门碰头。');
    assert.equal(corrected.place,'东门');
    assert.equal(corrected.title,'东门约定');
    assert.equal(corrected.correctedAt,4);
    assert.equal(event.place,'西门');
    assert.equal(project(rows,new Map([[2,'a']])).events[0].place,'西门');
    rows[0].memory.events=[{...event,summary:'改在别处。'}];
    assert.equal(project(rows,path).events[0].place,'西门');
});
test('Search switches are independent. No request with both off or no key. Rerank-only sends a shortlist.',async()=>{
    const requests=[],client=searchClient(async x=>{requests.push(x);return {selected:[]}},()=>{});
    const ranked=Array.from({length:60},(_,i)=>({row:{id:'E'+i+'-0',label:'摘要'}}));
    const find=(cfg,key)=>client.find(cfg,key,'a','查询',ranked,f=>f(new AbortController().signal,{}));
    await find({},'x');
    assert.match((await find({vector:true},'')).report,/本地/);
    assert.equal(requests.length,0);
    await find({rerank:true},'x');
    await find({vector:true},'x');
    assert.deepEqual(requests.map(r=>[r.vector,r.rerank,r.documents.length]),[[false,true,24],[true,false,60]]);
});
test('Cancelling a session stops background indexing at the active batch',async()=>{
    const calls=[];
    const client=searchClient(async (data,signal)=>{
        calls.push(signal);
        if(data.warm)await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
        return {pending:data.documents.map(d=>d.id),stats:{indexed:data.documents.length}};
    },()=>assert.fail());
    const ranked=Array.from({length:64},(_,i)=>({row:{id:'E'+i+'-0',label:'摘要'}}));
    await client.find({vector:true},'x','a','查询',ranked,f=>f(new AbortController().signal,{}));
    client.cancel();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls.length,2);assert.equal(calls[1].aborted,true);
});
test('A retrieved event can enter a menu but a foreign branch ID cannot. Group expansion checks its quote.',()=>{
    const old={...event,id:'E1-0',floor:1,title:'一件旧事',summary:'一件旧事',quote:'没有这句话。'};
    const source=eventIndex([old,event],'明早');
    const index=candidates([old,event],[],'明早','',[],4000,source,['E501-0']);
    assert.ok(!index.byId.has('E501-0'));
    index.byId.set('C0',{id:'C0',group:source.rows});
    const second=followup({picks:[{id:'C0'}]},index,[{}, {mes:'完全不同'}, {mes:quote}],'明早',source);
    assert.equal(second.directory.length,1);
    assert.deepEqual(second.accept({picks:[{id:'E501-0'},{id:'E1-0'},{id:'E2-0'}]}).picks,[{id:'E2-0'}]);
});
test('Looking inside a chapter adds verified evidence without erasing a separate topic',()=>{
    const second={...event,id:'E4-0',floor:4,title:'修好护罩',quote:'我把护罩修好了。'};
    const chat=[{},{},{mes:quote},{},{mes:second.quote}];
    const source=eventIndex([event,second],'核对旧约和护罩');
    const index=candidates([event,second],[],'核对旧约和护罩','',[],4000,source);
    index.byId.set('C3',{id:'C3',group:source.rows});
    const first={id:event.id,original:true,focus:'旧约'};
    const more=followup({picks:[first,{id:'C3',focus:'护罩'}]},index,chat,'核对旧约和护罩',source);
    assert.deepEqual(more.accept({picks:[{id:second.id},{id:second.id},{id:'E99-0'}]}).picks,[first,{id:second.id}]);
    assert.deepEqual(more.accept({picks:[]}).picks,[first]);
    assert.deepEqual(more.accept({picks:[{id:event.id}]}).picks,[first]);
});
test('A follow-up cannot recurse or discard the first answer during an outage',async t=>{
    const chat=[{mes:'开始。'},{is_user:true,mes:'约定地点。'},{mes:quote},{is_user:true,mes:'之前那件事呢？'}];
    const config={profiles:{recall:{model:'local',url:'https://example.invalid'}},era:'D2'};
    const context={extensionSettings:{st_story_core:config},chat,chatId:'isolated',name2:'甲',getRequestHeaders(){return {}},setExtensionPrompt(){}};
    config.activeScope=scopeName(context);
    const line=await lineage(context);
    const realFetch=globalThis.fetch;
    t.after(()=>{globalThis.fetch=realFetch;});
    globalThis.fetch=async url=>{
        assert.ok(url.endsWith('/read'));
        return {ok:true,json:async()=>[{...line.turns.at(-1),memory:{events:[event]},delta:{changes:[]}}]};
    };
    for(const mode of ['local','full','outage']){
        const calls=[];
        const engine=createEngine(()=>context,()=>{},async(role,cfg,key,payload)=>{
            calls.push(payload);
            if(payload.followup){
                if(mode==='outage')throw Error('offline');
                return {picks:[{id:'E2-0'}],search:'东门'};
            }
            return {picks:mode==='full'?[]:[{id:'E2-0'}],search:mode==='local'?'':'东门'};
        });
        await engine.before(3,16000,undefined,'normal');
        assert.equal(calls.length,mode==='local'?1:2);
        assert.ok(engine.data.preview.includes(quote),engine.data.error||engine.data.preview);
        if(mode==='outage')assert.match(engine.data.catalog,/保留首次/);
    }
});

