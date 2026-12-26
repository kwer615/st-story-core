import test from 'node:test';
import assert from 'node:assert/strict';
import {endpointUrl,makeScheme,putScheme,removeScheme,migrateLegacyProfiles,resolveRoleConfig,resolveRetrievalConfig} from '../lib/schemes.js';
import {schemesHtml,assignmentsHtml} from '../lib/model-settings.js';
import {sectionNav} from '../lib/sections.js';
import {createEngine} from '../lib/engine.js';
import {searchClient} from '../lib/retrieval.js';
import {retrieve} from '../server/retrieval.mjs';
import {openStore} from '../server/store.mjs';

const base='https://example.com';
const chat={name:'日常',url:base,model:'m',timeout:121,retries:2,effort:'low',toolMode:'auto'};
test('Base, versioned, custom and complete model URLs share one validator',()=>{
    for(const [kind,path] of Object.entries({chat:'chat/completions',vector:'embeddings',rerank:'rerank',models:'models'})){
        const full=base+'/v1/'+path;
        for(const url of [base,base+'/',base+'/v1/',full])assert.equal(endpointUrl(url,kind),full);
        assert.equal(endpointUrl(full+'/','models'),base+'/v1/models');
        assert.equal(endpointUrl(base+'/proxy/v1',kind),base+'/proxy/v1/'+path);
        for(const suffix of ['chat/completions','embeddings','rerank','models']){
            assert.equal(endpointUrl(base+'/proxy/'+suffix+'/',kind),base+'/proxy/'+path);
            assert.equal(endpointUrl(base+'/'+suffix,kind),base+'/'+path);
        }
        for(const bad of ['http://example.com','ftp://localhost','https://user:pass@server','https://server/?key=x',base+'#',base+'?',base+'#bad','file:///tmp','//x'])
            assert.throws(()=>endpointUrl(bad,kind),TypeError);
    }
    for(const host of ['localhost','127.0.0.1','[::1]'])assert.equal(endpointUrl('http://'+host+':5000','chat'),'http://'+host+':5000/v1/chat/completions');
    assert.equal(endpointUrl(base+'/playtest/recall','chat'),base+'/playtest/recall');
    assert.equal(endpointUrl(base+'/proxy','models'),base+'/proxy/models');
});
test('One picker and one editor preserve the selected scheme and never print credentials or inactive details',()=>{
    const cfg={};
    migrateLegacyProfiles(cfg);
    assert.match(assignmentsHtml(cfg),/新建方案/);
    assert.deepEqual([...sectionNav(6).matchAll(/data-sub="([^"]+)"/g)].map(x=>x[1]),['模型分配','模型方案','资料来源','外观与快捷','卡片模板','备份与恢复']);
    const a=makeScheme({...chat,secret:'private-value'}),keys={['scheme:'+a.id]:'private-value',delta:'old'};
    putScheme(cfg,a);
    cfg.assignments.delta=a.id;
    assert.equal(resolveRoleConfig(cfg,keys,'delta').key,'private-value');
    assert.equal(resolveRoleConfig(cfg,{delta:'old'},'delta').key,'');
    putScheme(cfg,makeScheme({...a,name:'<rename>'},a.id));
    const copy=makeScheme({...a,model:'other-model',url:'https://other.invalid'});
    putScheme(cfg,copy);
    assert.equal(cfg.schemes.length,2);
    assert.notEqual(a.id,copy.id);
    const page=assignmentsHtml(cfg),editor=schemesHtml(cfg,keys,copy.id);
    assert.equal(page.match(/class="allocation"/g).length,5);
    assert.equal(page.match(/data-assign=/g).length,6);
    assert.doesNotMatch(page,/example\.com|other\.invalid|密钥|other-model/);
    assert.match(schemesHtml(cfg,keys),/type="password".*留空保持不变/);
    assert.equal(editor.match(/<select data-scheme-picker/g).length,1);
    assert.equal(editor.match(/<form /g).length,1);
    assert.ok(editor.includes('value="'+copy.id+'" selected>日常</option>'));
    assert.match(editor,/other-model/);
    assert.doesNotMatch(editor,/example\.com|用途类型|name="kind"|scheme-item|data-edit|留空保持不变/);
    assert.doesNotMatch(schemesHtml(cfg,keys,''),/example\.com|other\.invalid|other-model|删除方案/);
    assert.match(editor,/拉取模型/);
    assert.doesNotMatch(JSON.stringify(cfg)+page+editor,/private-value/);
    assert.doesNotMatch(page+editor,/<rename>/);
    assert.match(editor,/&lt;rename&gt;/);
    assert.equal(cfg.assignments.delta,a.id);
    cfg.assignments.world=cfg.assignments.recall=copy.id;
    removeScheme(cfg,copy.id);
    assert.equal(cfg.assignments.world,'');
    assert.equal(cfg.assignments.recall,'');
    assert.match(editor,/name="timeout" min="5" max="900"/);
    assert.equal(makeScheme({...a,timeout:'900'}).timeout,900);
    for(const timeout of [4,900.1,901])assert.throws(()=>makeScheme({...a,timeout}));
});
test('Old schemes keep all role selections and the task picks the endpoint even after editing',()=>{
    const old={...chat,id:'old',kind:'vector',url:base+'/v1/embeddings'};
    const cfg={schemes:[old],assignments:{memory:old.id,rerank:old.id,vector:old.id}};
    const keys={'scheme:old':'test'};
    assert.equal(migrateLegacyProfiles(cfg),true);
    assert.equal(migrateLegacyProfiles(cfg),false);
    assert.ok(!('kind' in old));
    const html=assignmentsHtml(cfg);
    assert.equal(html.match(/value="old"/g).length,6);
    assert.equal(html.match(/value="old" selected/g).length,3);
    putScheme(cfg,makeScheme({...old,kind:'chat',name:'新名字'},old.id));
    assert.ok(!('kind' in cfg.schemes[0]));
    assert.equal(resolveRoleConfig(cfg,keys,'memory').url,base+'/v1/chat/completions');
    const c=resolveRetrievalConfig(cfg,keys);
    assert.equal(c.vectorUrl,base+'/v1/embeddings');
    assert.equal(c.rerankUrl,base+'/v1/rerank');
    assert.equal(c.rerankKey,'test');
});
test('Migration deduplicates equivalent endpoints without combining different secrets or reviving disabled roles',()=>{
    const cfg={profiles:{recall:chat,memory:{...chat,url:base+'/v1/chat/completions'},delta:chat,world:{model:'stub',url:'mock'}},
        retrieval:{vector:true,rerank:true,vectorRetries:3,rerankRetries:1}};
    const keys={recall:'one',memory:'one',delta:'two',retrieval:'other'};
    assert.equal(resolveRoleConfig(cfg,keys,'world').url,'mock');
    assert.equal(resolveRetrievalConfig(cfg,keys).key,'other');
    assert.ok(migrateLegacyProfiles(cfg,keys));
    assert.equal(cfg.schemes.length,4);
    assert.equal(cfg.assignments.memory,cfg.assignments.recall);
    assert.notEqual(cfg.assignments.delta,cfg.assignments.recall);
    assert.equal(resolveRoleConfig(cfg,keys,'memory').timeout,121);
    assert.equal(resolveRoleConfig(cfg,keys,'delta').key,'two');
    assert.equal(resolveRetrievalConfig(cfg,keys).vectorRetries,3);
    assert.equal(resolveRetrievalConfig(cfg,keys).rerankKey,'other');
    assert.doesNotMatch(JSON.stringify(cfg),/"one"|"two"|"other"/);
    assert.equal(migrateLegacyProfiles(cfg,keys),false);
    cfg.assignments.vector='';
    assert.ok(!resolveRetrievalConfig(cfg,keys).vector);
    removeScheme(cfg,cfg.assignments.memory);
    assert.ok(!resolveRoleConfig(cfg,keys,'memory').url);
    assert.equal(resolveRoleConfig(cfg,keys,'world').url,'mock');
});
test('Connected engine loads and changes local keys, validates assignments, respects manual pauses and emits scope changes',async t=>{
    const cfg={schemes:[makeScheme(chat,'s')],assignments:{recall:'s',memory:'s'},
        autoEnable:false,disabledBooks:false,mainRetries:4,mainEffort:'none',pacingAtEnd:true};
    const ctx={chat:[],chatId:'a',name2:'卡',getRequestHeaders:()=>({}),extensionSettings:{st_story_core:cfg},saveSettingsDebounced(){},setExtensionPrompt(){}};
    const events=[],db={s:'initial-private'};
    const original=globalThis.dispatchEvent;
    globalThis.dispatchEvent=e=>events.push(e.type);
    t.after(()=>{if(original)globalThis.dispatchEvent=original;else delete globalThis.dispatchEvent;});
    t.mock.method(globalThis,'fetch',async(url,o)=>{
        if(url.endsWith('/read'))return Response.json([]);
        assert.ok(url.endsWith('/secrets'));
        const {action,id,value}=JSON.parse(o.body);
        if(action==='set')db[id]=value;
        if(action==='delete')delete db[id];
        return Response.json({secrets:db});
    });
    const engine=createEngine(()=>ctx,()=>{});
    for(const key of ['autoEnable','disabledBooks','mainRetries','mainEffort','pacingAtEnd'])assert.ok(!(key in cfg));
    assert.equal(engine.ensureAutoEnable(),false);
    await engine.secretsReady;
    assert.equal(engine.schemeKeys['scheme:s'],'initial-private');
    await engine.setSecret('s','updated-private');
    assert.equal(db.s,'updated-private');
    await engine.setSecret('s','');
    assert.deepEqual(db,{});
    assert.doesNotMatch(JSON.stringify(cfg),/private/);
    await engine.refresh();
    assert.equal(engine.ensureAutoEnable(),false);
    cfg.assignments.delta='s';
    cfg.schemes[0].url='http://remote.invalid';
    assert.equal(engine.ensureAutoEnable(),false);
    cfg.schemes[0].url=base;
    assert.ok(!engine.enabled());
    assert.equal(engine.ensureAutoEnable(),true);
    assert.equal(engine.ensureAutoEnable(),false);
    assert.equal(engine.enabled(),true);
    engine.activateScope(false);
    assert.deepEqual(cfg.pausedScopes,[engine.current()]);
    assert.equal(engine.ensureAutoEnable(),false);
    ctx.chatId='b';engine.reset();await engine.refresh();
    assert.equal(engine.ensureAutoEnable(),true);
    ctx.chatId='a';engine.reset();await engine.refresh();
    assert.equal(engine.ensureAutoEnable(),false);
    engine.activateScope(true);
    assert.deepEqual(cfg.pausedScopes,[]);
    assert.deepEqual(events,Array(4).fill('st-story-core:scope-changed'));
});
test('Separate retrieval URLs, models, keys, cache identities and warm-up flow through both layers',async t=>{
    const db=openStore(':memory:');t.after(()=>db.close());
    const cfg={schemes:['vector','rerank'].map(kind=>makeScheme({...chat,timeout:900,model:kind,url:'https://'+kind+'.example/v1'},kind)),
        assignments:{vector:'vector',rerank:'rerank'}};
    const c=resolveRetrievalConfig(cfg,{'scheme:vector':'v-key','scheme:rerank':'r-key'});
    const calls=[],requests=[];
    t.mock.method(globalThis,'fetch',async(url,o)=>{
        const data=JSON.parse(o.body);
        calls.push([url,data.model,o.headers.Authorization,data.input?.length]);
        return Response.json(data.input?{data:data.input.map((_,index)=>({index,embedding:[1,2]}))}:
            {results:Array.from({length:data.top_n},(_,index)=>({index,relevance_score:index}))});
    });
    const done=Promise.withResolvers();
    const client=searchClient(async(body,signal)=>{
        requests.push(body);
        return retrieve(db,body,signal);
    },msg=>{if(msg)done.resolve(msg);});
    const docs=Array.from({length:9},(_,i)=>({row:{id:'E'+i+'-0',label:'记录'+i}}));
    const run=()=>client.find(c,'','a'.repeat(64),'问题',docs,f=>f(new AbortController().signal,{}));
    await run();
    assert.match(await done.promise,/记忆向量索引 · 已处理 \d+ \/ \d+ 条/);
    assert.deepEqual(calls,[
        ['https://vector.example/v1/embeddings','vector','Bearer v-key',8],
        ['https://rerank.example/v1/rerank','rerank','Bearer r-key',undefined],
        ['https://vector.example/v1/embeddings','vector','Bearer v-key',2]
    ]);
    assert.equal(requests[0].rerankTimeout,900);
    assert.equal(requests[1].vectorTimeout,900);
    await assert.rejects(retrieve(db,{...requests[0],vectorTimeout:901}),TypeError);
    await assert.rejects(retrieve(db,{...requests[0],rerankTimeout:901}),TypeError);
    assert.equal(requests[1].vectorRetries,2);
    assert.equal(requests[1].rerankKey,undefined);
    c.rerank=false;
    await run();
    assert.equal(calls.at(-1)[3],1);
    c.vectorModel='changed';c.vectorKey='';
    await run();
    assert.deepEqual(calls.at(-2).slice(1),['changed',undefined,8]);
    await assert.rejects(retrieve(db,{...requests[0],rerankUrl:'http://outside'}),TypeError);
});
