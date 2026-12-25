import test from 'node:test';
import assert from 'node:assert/strict';
import {connectBubbles,mountBubbles,avatarSources} from '../lib/portraits.js';

const ctx={card:'四时长卷',era:'D2',name:'橘子'};
const pack={D2:{橘子:{source:'remote',avatar:'local',gal:'local-v6'},珂珂:{avatar:'new'}}};
test('本地包优先且保留远程备用，单张替换、清空和其他版本都正确',()=>{
    const api={avatarPool:p=>p.name==='珂珂'?[]:[p.avatar||'remote'],avatarSource:p=>p.avatar||'remote'};
    const undo=connectBubbles(api,()=>ctx,()=>pack,{});
    assert.deepEqual(api.avatarPool(ctx),['local','local-v6','remote']);
    assert.equal(api.avatarSource(ctx,false,2),'local-v6');
    assert.equal(api.avatarSource({...ctx,avatarRotation:false},false,2),'local');
    assert.equal(api.avatarSource({...ctx,avatar:'custom'}),'custom');
    assert.equal(api.avatarSource({name:'珂珂'}),'new');
    assert.deepEqual(api.avatarPool({name:'珂珂',avatarCleared:true}),[]);
    assert.equal(avatarSources({...ctx,name:'珂珂'},{DouluoMessageBubbles:api},pack)[0],'new');
    pack.D2.橘子.source='other';
    assert.equal(api.avatarSource(ctx),'remote');
    pack.D2.橘子.source='remote';
    undo();
});
test('扩展先挂载，卡片后挂载，首屏无需新消息即可重绘头像，卸载还原',async t=>{
    const ctl=new AbortController(),target=new EventTarget();
    const host=globalThis;
    const temp=(key,value)=>{
        const previous=Object.getOwnPropertyDescriptor(host,key);
        Object.defineProperty(host,key,{value,configurable:true,writable:true});
        t.after(()=>{if(previous)Object.defineProperty(host,key,previous);else delete host[key];});
    };
    temp('location',new URL('https://test.invalid/'));
    temp('addEventListener',target.addEventListener.bind(target));
    const pending=Promise.withResolvers(),loaded=Promise.withResolvers();
    t.mock.method(host,'fetch',()=>pending.promise);
    const original=()=>'',api={avatarPool:()=>[],avatarSource:original};
    const values=[];
    const refresh=mountBubbles(()=>ctx,ctl.signal);
    temp('__douluoMessageBubblesInst',{avatars:api,invalidateAvatars(){
        const url=api.avatarSource({name:'珂珂'});
        values.push(url);if(url)loaded.resolve();
    }});
    target.dispatchEvent(new Event('douluo:bubbles-ready'));
    assert.deepEqual(values,['']);
    const avatar='https://test.invalid/portraits.local/face.jpg';
    pending.resolve(Response.json({D2:{珂珂:{avatar}}}));
    await loaded.promise;
    refresh();
    assert.deepEqual(values,['',avatar]);
    ctl.abort();
    assert.equal(api.avatarSource,original);
    assert.deepEqual(values,['',avatar,'']);
});
test('旧图床的失效 V6 地址不能抢在可用头像之前',()=>{
    const api={avatarPool:()=>[],avatarSource:()=>''};
    const host={DouluoGalEngine:{matcher:{matchSprite:()=>({matched:true,character:'橘子',era:'D2',
        urls:['https://kwer615.github.io/douluo/sp/v6-d2-0036.webp','https://kwer615.github.io/douluo/sp/d2-0036.webp']})}}};
    const clear=connectBubbles(api,()=>ctx,()=>({}),host);
    assert.equal(api.avatarSource(ctx),'https://kwer615.github.io/douluo/sp/d2-0036.webp');
    clear();
});
