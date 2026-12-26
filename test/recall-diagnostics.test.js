import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request} from '../lib/models.js';
import {createEngine} from '../lib/engine.js';
import {createRunLog,logPage,logText} from '../lib/run-log.js';
import {taskPage} from '../lib/sections.js';
const cfg={url:'https://test.invalid/v1',model:'playground-gemini-4-hydrogen',stream:true,toolMode:'required',retries:10,timeout:900};
const call=(data,name='kmiao_reply')=>({function:{name,arguments:JSON.stringify(data)}});
const result=(game_content)=>({tool_calls:[call({think_nya:'',game_content})]});
const packet=message=>({choices:[{message,finish_reason:'stop'}]});
const send=(report,extra={},signal=new AbortController().signal)=>request('recall',{...cfg,...extra},'fake-secret',{query:'private-query'},signal,report);
const ok=()=>result(JSON.stringify({picks:[{id:'W0'}]}));
const sse=m=>'data: '+JSON.stringify({choices:[{delta:m,finish_reason:'tool_calls'}]})+'\n\ndata: [DONE]\n\n';
for(const [name,msg,code] of [
    ['工具缺失',{content:'{"picks":[]}'},'noTool'],
    ['错调上下文',{tool_calls:[call({query:'sync'},'context')]},'context'],
    ['多个结果',{tool_calls:[call({}),call({})]},'multiple'],
    ['缺少外层',{tool_calls:[call({picks:[]})]},'wrapper'],
    ['错任务',result({events:[]}), 'picks'],
    ['清单类型错误',result({picks:'not-array'}), 'picks'],
])test('上游 HTTP 200 · '+name+'，本地明确拒收且不连发 10 次',async t=>{
    const mock=t.mock.method(globalThis,'fetch',async()=>new Response(sse(msg),{headers:{'content-type':'text/event-stream'}}));
    await assert.rejects(send(),{code,http:200});
    assert.equal(mock.mock.callCount(),1);
});
test('拒收 HTML 响应，解析错误不带回原文或凭据',async t=>{
    const mock=t.mock.method(globalThis,'fetch',async()=>new Response('<html>fake-secret private-query</html>'));
    await assert.rejects(send(),e=>e.code==='body' && !/private|secret/.test(e.message));
    assert.equal(mock.mock.callCount(),1);
});
test('HTTP 200 普通报错文字不能误判成可重试的断流',async t=>{
    const mock=t.mock.method(globalThis,'fetch',async()=>new Response('invalid request body'));
    await assert.rejects(send(),{code:'body',http:200});
    assert.equal(mock.mock.callCount(),1);
});
test('不同中转的响应头与正文不一致，包含双重序列化内容时仍只认完整正确的工具',async t=>{
    const responses=[
        new Response(sse(ok()),{headers:{'content-type':'application/json'}}),
        Response.json(packet(ok()),{headers:{'content-type':'text/event-stream'}}),
        Response.json(packet(result(JSON.stringify(JSON.stringify({picks:[{id:'W0'}]}))))),
    ];
    t.mock.method(globalThis,'fetch',async()=>responses.shift());
    while(responses.length)assert.deepEqual(await send(null,{retries:0}),{picks:[{id:'W0'}]});
});
test('反复无效 JSON 只再生成一次，用户关闭重试时一次也不重发',async t=>{
    const mock=t.mock.method(globalThis,'fetch',async()=>Response.json(packet(result('{"picks": private-query'))));
    const attempts=[];
    await assert.rejects(send(x=>attempts.push(x)),{code:'syntax'});
    assert.equal(mock.mock.callCount(),2);
    assert.deepEqual(attempts,[{retries:1,limit:10,http:200,issue:'syntax',wait:500}]);
    await assert.rejects(send(null,{retries:0}),{code:'syntax'});
    assert.equal(mock.mock.callCount(),3);
});
test('连接中断仍按设置重试，完成后不渲染成正在重试',async t=>{
    let n=0;const events=[];
    t.mock.method(globalThis,'fetch',async()=>++n===1?new Response('data: {"choices":[]}\n\n'):Response.json(packet(ok())));
    assert.deepEqual(await send(x=>events.push(x)),{picks:[{id:'W0'}]});
    assert.equal(n,2);
    assert.equal(events[0].issue,'stream');
    const page=taskPage([{role:'recall',status:'已返回',retries:1,limit:10,retryCause:events[0],...events[1]}],{recall:'召回'},'全部');
    assert.match(page,/曾重试 1 次.*HTTP 200.*中断/);
    assert.doesNotMatch(page,/1 \/ 10/);
});
function fixture(t,answer,notify=()=>{}) {
    const ctx={name2:'信箱',chatId:'private-chat',characterId:0,characters:[{name:'信箱',data:{extensions:{world:'邮局'}}}],
        chat:[{is_user:true,mes:'邮局开门了吗？'}],extensionSettings:{},chatCompletionSettings:{stream_openai:true},
        getWorldInfoNames:()=>['邮局'],getRequestHeaders:()=>({}),setExtensionPrompt(){},saveSettingsDebounced(){},
        loadWorldInfo:async()=>({entries:[{comment:'邮局',content:'邮局早上八点开门。'}]})};
    t.mock.method(globalThis,'fetch',async(url,opts)=>String(url).startsWith('/api/') ?
        Response.json(String(url).endsWith('/library')?{items:[],rev:0}:[]) : answer(opts));
    const e=createEngine(()=>ctx,notify);
    e.config.profiles.recall=cfg;
    e.config.activeScope=e.current();
    t.after(()=>e.reset());
    return e;
}
test('实际发送前流程在 HTTP 200 错任务时使用本地候选，拒收原因保留在日志和后台任务',async t=>{
    let n=0;
    const e=fixture(t,()=>{n++;return Response.json(packet(result({events:[]})));});
    await e.before([],32000,null,'normal');
    assert.equal(n,1);
    assert.match(e.data.error,/picks/);
    assert.match(logText(e.log.list('召回')),/HTTP 200.*picks/);
    assert.match(logText(e.log.list('异常')),/改用本地检索/);
    assert.match(taskPage(e.tasks,{recall:'召回'},'异常'),/HTTP 200.*picks/);
    assert.equal(e.log.list('重试').length,0);
});
test('重试等待期间发起下一轮，旧请求不能继续发或中断新请求',async t=>{
    let wake,n=0,aborted=0;
    const ready=new Promise(r=>wake=r);
    const e=fixture(t,()=>++n===1?new Response('',{status:503}):Response.json(packet(ok())),
        ()=>{if(e.tasks[0]?.retries)wake();});
    const first=e.before([],32000,()=>aborted++,'normal');
    await Promise.race([ready,first]);
    assert.equal(e.log.list('重试').length,1);
    const next=e.before([],32000,null,'normal');
    await Promise.all([first,next]);
    assert.equal(n,2);
    assert.equal(aborted,0);
    assert.equal(e.data.error,'');
    assert.equal(e.tasks[0].status,'已返回');
    assert.equal(e.tasks[1].status,'已停止');
    assert.match(logText(e.log.list('重试')),/HTTP 503/);
});
test('单独区分正常二次核对、向量重排重试和任务失败。只保存白名单数据，切换与清空均按聊天隔离',t=>{
    const original=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
    const store=new Map();
    Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
        getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
    t.after(()=>{if(original)Object.defineProperty(globalThis,'sessionStorage',original);else delete globalThis.sessionStorage;});
    const a='1'.repeat(64),b='2'.repeat(64);
    const log=createRunLog();log.open(a);
    const end=log.begin('followup',{items:5,query:'private-query'});
    log.add('retrieval','returned',{rerankRetries:2,channel:'fake-secret',indexed:4});
    log.open(b);
    end('returned',{http:200,count:2,error:'<script>private-query</script>'});
    assert.equal(log.list().length,0);
    log.add('delta','failed',{issue:'private-query',headers:'fake-secret'});
    const other=createRunLog();other.open(a);
    assert.equal(other.list('重试').length,1);
    assert.match(logText(other.list('召回')),/二次核对.*已返回/);
    assert.match(logPage(other.list('重试')),/重排重试 2 次/);
    assert.doesNotMatch([...store.values()].join(''),/private-query|fake-secret|<script>/);
    other.clear();other.open(b);
    assert.equal(other.list('异常').length,1);
    for(let i=0;i<240;i++)other.add('assembly','assembled',{count:i});
    assert.equal(other.list().length,200);
    assert.equal(other.list()[0].count,239);
});
