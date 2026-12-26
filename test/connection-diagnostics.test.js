import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chatRequest,modelList} from '../lib/model-connection.js';
import {request} from '../lib/models.js';
import {makeScheme,resolveRetrievalConfig,resolveRoleConfig} from '../lib/schemes.js';
import {schemesHtml} from '../lib/model-settings.js';
import {diagnosticText} from '../lib/diagnostics.js';
import {createRunLog,logPage} from '../lib/run-log.js';

const addr='http://127.0.0.1:30111/proxy/v1';
const config={url:addr,model:'local-model',name:'测试',connection:'tavern',secret:'sensitive'};
const headers=()=>({getRequestHeaders:()=>({'X-CSRF-Token':'csrf'})});
const signal=()=>new AbortController().signal;
const reply={choices:[{message:{role:'assistant',content:'{"picks":[]}'},finish_reason:'stop'}]};

test('只有明确选择的方案才转发，模型列表与副模型共用方案密钥和地址，不借用酒馆正文设置',async t=>{
    const chosen=makeScheme(config,'a'),defaultScheme=makeScheme({...config,connection:'invalid'},'b');
    const cfg={schemes:[chosen,defaultScheme],assignments:{recall:'a',vector:'a',rerank:'b'}};
    const keys={'scheme:a':'sensitive'};
    assert.ok(!JSON.stringify(cfg).includes('sensitive'));
    assert.match(schemesHtml(cfg,keys),/value="tavern" selected/);
    assert.equal(resolveRoleConfig(cfg,keys,'recall').connection,'tavern');
    assert.equal(defaultScheme.connection,undefined);
    assert.equal(resolveRetrievalConfig(cfg,keys).vectorUrl,addr+'/embeddings');
    const seen=[];
    t.mock.method(globalThis,'fetch',async(url,opts)=>{
        const body=JSON.parse(opts.body);
        assert.equal(opts.credentials,'same-origin');
        assert.equal(opts.headers.get('X-CSRF-Token'),'csrf');
        assert.equal(opts.headers.get('Authorization'),null);
        assert.equal(body.custom_url,addr);
        assert.equal(body.chat_completion_source,'custom');
        assert.equal(body.secret_id,'interleaf-explicit-scheme');
        assert.equal(JSON.parse(body.custom_include_headers).Authorization,'Bearer sensitive');
        seen.push(url);
        return Response.json(url.endsWith('status')?{data:[{id:'b'},{id:'a'},{id:'b'}]}:reply);
    });
    const found=await modelList(headers,assert.fail,keys,{...chosen,schemeId:'a'},signal());
    assert.deepEqual(found,{models:['a','b']});
    await request('recall',{...chosen,toolMode:'json'},'sensitive',{},signal(),undefined,headers);
    assert.deepEqual(seen,['/api/backends/chat-completions/status','/api/backends/chat-completions/generate']);
    const db=async(op,data)=>{assert.equal(op,'models');assert.deepEqual(data,{url:addr,schemeId:'b',key:''});return {models:['direct']};};
    assert.deepEqual(await modelList(headers,db,keys,{...defaultScheme,schemeId:'b',key:''},signal()),{models:['direct']});
});
test('转发保留消息、流、工具和附加参数，不能接受会更改目标地址的自定义路径',()=>{
    const source={messages:[{role:'user',content:'你好'}],model:'local',stream:true,tools:[{type:'function'}],
        tool_choice:'required',toolConfig:{mode:'ANY'},reasoning_effort:'none',extra_body:{a:1},include_reasoning:false};
    const direct=chatRequest(headers,{...config,connection:''},'secret',source);
    assert.equal(direct.url.href,addr+'/chat/completions');
    assert.equal(direct.options.credentials,'omit');
    assert.equal(direct.options.headers.Authorization,'Bearer secret');
    const {custom_include_body,custom_include_headers,custom_url,chat_completion_source,secret_id,...shape}=
        JSON.parse(chatRequest(headers,config,'',source).options.body);
    assert.deepEqual({...shape,...JSON.parse(custom_include_body)},JSON.parse(direct.options.body));
    assert.deepEqual(JSON.parse(custom_include_headers),{Authorization:''});
    assert.equal(custom_url,addr);
    assert.throws(()=>chatRequest(headers,{...config,url:addr+'/nonstandard'},'a',source),{code:'relayPath'});
    assert.throws(()=>chatRequest(undefined,config,'a',source),{code:'relay'});
});
test('连接失败不暗中改线路，重试预算为零时只请求一次，错误不带上游原文',async t=>{
    let tries=0;
    t.mock.method(globalThis,'fetch',async()=>{tries++;throw new TypeError('private-host-and-key');});
    for(const connection of ['tavern','']){
        const call=request('recall',{...config,connection,toolMode:'json',retries:0},'secret',{},signal(),undefined,headers);
        await assert.rejects(call,e=>!e.message.includes('private')&&e.code===(connection?'relayNetwork':'network'));
    }
    assert.equal(tries,2);
    await assert.rejects(modelList(headers,assert.fail,{},config,signal()),{code:'relayNetwork'});
    assert.equal(tries,3);
});
test('复制诊断只含当前聊天的白名单字段，空日志也能排查',()=>{
    const log=createRunLog();
    log.open('b'.repeat(64));
    log.add('world','failed',{issue:'wrongTool',http:444});
    log.open('a'.repeat(64));
    const actor={storageDriver:'images',config:{storageMode:'local',schemes:[{...config,id:'private-id'}],
        assignments:{recall:'private-id'},secret:'secret-foo',name:'private-card'},
        backups:{error:'private-host'},data:{connected:true,error:'private-text',preview:'private-story'},
        enabled:()=>true,log};
    assert.match(logPage([]),/复制诊断/);
    assert.doesNotMatch(diagnosticText(actor,{}),/444|private-|secret|127\.0|local-model|sensitive/);
    log.add('recall','failed',{issue:'network',channel:'private-key',http:502,raw:'private-story'});
    log.add('assembly','assembled',{count:4});
    const text=diagnosticText(actor,{});
    assert.match(text,/IndexedDB/);
    assert.match(text,/酒馆转发 召回/);
    assert.match(text,/HTTP 502/);
    assert.match(text,/已找到旧记忆 4 条/);
    assert.doesNotMatch(text,/444|private-|secret|127\.0|local-model|sensitive|[ab]{64}/);
});
