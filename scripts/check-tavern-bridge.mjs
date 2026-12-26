// Exercise the installed host's actual router on loopback with an empty
// disposable account. Does not start SillyTavern or contact a provider.
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {modelList,chatRequest} from '../lib/model-connection.js';
import {request} from '../lib/models.js';
import {serverBackup} from '../lib/backup-client.js';
import {unpackArchive} from '../lib/archive-format.js';
import {init,exit} from '../server/index.mjs';

if(!process.argv[2])throw Error('请指定酒馆源码目录');
const host=resolve(process.argv[2]);
const base=mkdtempSync(join(tmpdir(),'interleaf-host-'));
const temp=join(base,'config.yaml');
writeFileSync(temp,'{}\n');
process.chdir(base);
globalThis.DATA_ROOT=base;
const load=file=>import(pathToFileURL(join(host,file)));
const require=createRequire(join(host,'package.json'));
const express=require('express');
const util=await load('src/util.js');
util.setConfigFilePath(temp);
const {router}=await load('src/endpoints/backends/chat-completions.js');
const app=express(),plugin=express.Router(),hits=[];
app.use(express.json({limit:'4mb'}));
app.use((req,res,next)=>{
    req.user={directories:{root:base},profile:{handle:'synthetic'}};
    next();
});
app.use('/api/backends/chat-completions',router);
init(plugin);
app.use('/api/plugins/st-story-core',plugin);
app.get('/fixture/v1/models',(req,res)=>{
    hits.push({path:req.path,auth:req.headers.authorization});
    res.json({data:[{id:'fake-model'}]});
});
app.post('/fixture/v1/chat/completions',(req,res)=>{
    hits.push({path:req.path,auth:req.headers.authorization,body:req.body});
    if(!req.body.stream)return res.json({choices:[{message:{content:'{"picks":[]}'},finish_reason:'stop'}]});
    res.set('content-type','text/event-stream');
    const emit=choice=>res.write('data: '+JSON.stringify({choices:[choice]})+'\n\n');
    emit({delta:{tool_calls:[{index:0,id:'id',type:'function',function:{name:'kmiao_reply',arguments:'{"game_content":'}}]}});
    setTimeout(()=>{
        emit({delta:{tool_calls:[{index:0,function:{arguments:JSON.stringify('{"picks":[]}')+'}'}}]},finish_reason:'tool_calls'});
        res.end('data: [DONE]\n\n');
    },20);
});
const http=app.listen(0,'127.0.0.1');
await once(http,'listening');
const self='http://127.0.0.1:'+http.address().port;
const ctx=()=>({getRequestHeaders:()=>({'Content-Type':'application/json','X-CSRF-Token':'fixture'})});
const url=self+'/fixture/v1';
const signal=AbortSignal.timeout(14000);
const nativeFetch=globalThis.fetch;
globalThis.fetch=(path,opts)=>{
    const target=new URL(path,self);
    assert.equal(target.origin,self);
    return nativeFetch(target,opts);
};
try {
    const cfg={url,model:'fake-model',connection:'tavern',toolMode:'required',stream:true};
    const token='unit-only';
    const listing=await modelList(ctx,assert.fail,{}, {...cfg,key:token},signal);
    assert.deepEqual(listing.models,['fake-model']);
    for(const options of [cfg,{...cfg,toolMode:'json',stream:false}]){
        const value=await request('recall',options,token,{directory:[]},signal,undefined,ctx);
        assert.deepEqual(value.picks,[]);
    }
    assert.equal(hits.length,3);
    assert.ok(hits.every(x=>x.auth==='Bearer '+token));
    assert.equal(hits[1].body.tools[0].function.name,'kmiao_reply');
    assert.equal(hits[1].body.tool_choice,'required');
    assert.ok(hits[1].body.toolConfig?.functionCallingConfig);
    assert.equal(hits[2].body.tools,undefined);
    const specs={model:'test',messages:[],stream:false,extra_body:{provider:'test'},include_reasoning:false};
    const prepared=chatRequest(ctx,cfg,'',specs);
    await fetch(prepared.url,{...prepared.options,signal});
    assert.deepEqual(hits[3].body,specs);
    assert.ok(!hits[3].auth);
    console.log('PASS /status, /generate, stream tool, JSON, provider fields, key isolation');
    const scope='a'.repeat(64);
    const api=async(action,data)=>{
        const resp=await fetch('/api/plugins/st-story-core/'+action,{method:'POST',headers:ctx().getRequestHeaders(),signal,body:JSON.stringify(data)});
        assert.ok(resp.ok,action+' HTTP '+resp.status);
        return resp.json();
    };
    const backup=(action,extra={})=>serverBackup(ctx,{action,...extra},signal);
    await api('library',{scope,rev:0,items:[{id:'a',name:'测试'}]});
    await api('write',{scope,id:'c'.repeat(64),floor:1,parent:'',version:0,memory:{events:[]}});
    await api('secrets',{action:'set',id:'scheme',value:'not-exported'});
    await api('novels',{scope,action:'import',era:'book',text:'第1章 落日\n光线暗了下去。'});
    const file=await backup('export');
    assert.doesNotMatch(JSON.stringify((await unpackArchive(file)).rows),/not-exported/);
    await api('library',{scope,rev:1,items:[]});
    const before=await backup('inspect',{file});
    const restored=await backup('restore',{file,expected:before.expected,incoming:before.meta.hash});
    assert.equal(restored.restored,true);
    assert.equal((await api('library',{scope})).items[0].name,'测试');
    assert.equal((await backup('list')).records[0].kind,'before');
    assert.equal((await api('secrets',{action:'list'})).secrets.scheme,'not-exported');
    console.log('PASS plugin API, binary upload, restore, retained safety copy, independent secrets');
} finally {
    globalThis.fetch=nativeFetch;
    await exit();
    http.closeAllConnections();
    http.close();
}
