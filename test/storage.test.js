import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createStorage,detectStorage} from '../lib/storage.js';
import {readFileSync} from 'node:fs';
import sha256 from '../vendor/sha256/sha256.js';

test('识别未安装插件的原生酒馆和不支持插件路由的客户端',async()=>{
    for (const status of [404,405,501]) {
        assert.equal(await detectStorage(()=>new Response('',{status})), 'local');
    }
    const message='Unsupported endpoint: /api/plugins/st-story-core/read';
    for (const status of [200,400,500]) {
        assert.equal(await detectStorage(()=>Response.json({error:message},{status})), 'local');
    }
    assert.equal(await detectStorage(()=>{throw Error(message);}), 'local');
    assert.equal(await detectStorage(()=>Response.json([])), 'server');
});
test('网络、登录及服务端异常不能让玩家误入新存档',async()=>{
    for (const status of [401,403,500,502,503]) {
        await assert.rejects(detectStorage(()=>new Response('',{status})));
    }
    await assert.rejects(detectStorage(()=>new Response('<html>Sign in</html>')));
    await assert.rejects(detectStorage(()=>{throw TypeError('offline');}));
});
test('首次并行读取共用无内容探测，已有服务端掉线不改存档位置',async t=>{
    const saved=globalThis.window;
    globalThis.window={};
    t.after(()=>{if(saved===undefined)delete globalThis.window;else globalThis.window=saved;});
    const cfg={},calls=[];
    const context=()=>({getRequestHeaders:()=>({})});
    let connected=true;
    t.mock.method(globalThis,'fetch',async(url,{body})=>{
        calls.push([url,JSON.parse(body)]);
        return connected?Response.json([]):new Response('',{status:404});
    });
    const api=createStorage(context,cfg);
    await Promise.all(['a','b','c'].map(x=>api.db('read',{scope:x.repeat(64)})));
    assert.equal(cfg.storageMode,'server');
    assert.equal(calls.length,4);
    assert.deepEqual(calls[0],['/api/plugins/st-story-core/read',{scope:'0'.repeat(64)}]);
    connected=false;
    const reloaded=createStorage(context,cfg);
    await assert.rejects(reloaded.db('read',{scope:'b'.repeat(64)}),{status:404});
    assert.deepEqual(cfg,{storageMode:'server'});
    reloaded.close();
    await assert.rejects(reloaded.db('read',{}),{name:'AbortError'});
});
test('内置 SQLite 为有效的本地 WASM 模块，浏览器检索键和服务端一致',()=>{
    const binary=readFileSync(new URL('../vendor/sqlite/sqlite3.wasm',import.meta.url));
    assert.ok(WebAssembly.validate(binary));
    for (const text of ['记录一','测试🚪','é','a'.repeat(1600)]) {
        assert.equal(sha256(text),createHash('sha256').update(text).digest('hex'));
    }
});
