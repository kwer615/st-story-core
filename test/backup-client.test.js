import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backupClient,serverBackup} from '../lib/backup-client.js';
import {fault} from '../lib/archive-format.js';

function client(t,db){
    const events=[],config={storageMode:'server'};
    let busy=false;
    const api=backupClient({config,storage:{db},save(){},busy:()=>busy,
        record:(...args)=>events.push(args),onRestore:()=>events.push('restored'),delay:60000});
    t.after(()=>api.close());
    return {api,config,events,block:flag=>busy=flag};
}

test('旧插件不支持备份时停止自动请求，刷新列表可恢复，其他数据仍可保存',async t=>{
    let supported=false;
    const actions=[];
    const {api,events}=client(t,async(op,data)=>{
        if(op!=='backup')return {ok:true};
        actions.push(data.action);
        if(!supported)throw fault('old');
        return data.action==='list'?{records:[]}:{saved:true};
    });
    await api.db('write',{});
    await assert.rejects(api.flush(),{backupCode:'old'});
    assert.equal(api.error,'old');
    await api.flush();
    assert.ok((await api.db('write',{})).ok);
    await api.flush();
    assert.deepEqual(actions,['auto']);
    supported=true;
    await api.request({action:'list'});
    assert.equal(api.error,'');
    await api.flush();
    assert.deepEqual(actions,['auto','list','auto']);
    assert.deepEqual(events,[['failed','old'],['saved']]);
});
test('备份接口缺失、占用或故障分开提示，错误不回显接口正文',async t=>{
    let reply;
    t.mock.method(globalThis,'fetch',async()=>reply);
    for(const [status,raw,code] of [
        [404,'','old'],[400,'{"error":"Unsupported endpoint: /api/plugins/st-story-core/backup"}','old'],
        [409,'{"backupCode":"busy"}','busy'],[500,'sensitive','io'],[403,'{"backupCode":"secret"}','io'],
    ]){
        reply=new Response(raw,{status});
        await assert.rejects(serverBackup(()=>({getRequestHeaders:()=>({})}),{action:'auto'}),
            e=>e.backupCode===code&&!/sensitive|secret/.test(e.message));
    }
});
test('恢复与写入互斥，恢复后旧页面无法把原状态写回去',async t=>{
    const slowWrite=Promise.withResolvers(),slowRestore=Promise.withResolvers();
    const actions=[];
    const {api,block,events}=client(t,async(op,data)=>{
        actions.push(op);
        if(op==='write')return slowWrite.promise;
        if(data.action==='restore')return slowRestore.promise;
        return {saved:true};
    });
    const pending=api.db('write',{});
    const restore=()=>api.request({action:'restore'});
    await assert.rejects(restore(),{backupCode:'pending'});
    assert.equal(await api.flush(),undefined);
    slowWrite.resolve({ok:true});
    await pending;
    block(true);
    await assert.rejects(restore(),{backupCode:'pending'});
    block(false);
    const running=restore();
    assert.ok(api.locked);
    await assert.rejects(api.db('library',{items:[]}),{backupCode:'busy'});
    assert.equal(actions.length,2);
    slowRestore.resolve({restored:true});
    await running;
    assert.equal(api.stale,true);
    await assert.rejects(api.db('write',{}),{backupCode:'refresh'});
    assert.equal(await api.flush(),undefined);
    assert.deepEqual(events,['restored',['saved']]);
});
test('关闭自动备份不影响普通写入和手动备份',async t=>{
    const ops=[];
    const {api}=client(t,async(op,data)=>{ops.push(data.action||op);return {};});
    api.setAuto(false);
    await api.db('modules',{});
    await api.flush();
    await api.request({action:'export'});
    assert.deepEqual(ops,['modules','export']);
});
