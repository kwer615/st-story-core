import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPreview} from '../lib/host-history.js';
import {limitHistory} from '../lib/context-window.js';

const ignore=Symbol.for('ignore');
const row=(mes,is_user=false)=>({mes,is_user,extra:{}});
const demo=()=>[row('开场'),...Array.from({length:35},(_,i)=>[row('问'+i,true),row('答'+i+'旧内容'.repeat(1500))]).flat()];
const setup=(chat,tryGenerate)=>{
    const manager={tryGenerate},engine={enabled:()=>true,config:{historyTurns:10}};
    const ctl=new AbortController();
    bindPreview(manager,()=>({chat,symbols:{ignore}}),engine,ctl.signal);
    return {manager,engine,ctl};
};
const visible=chat=>chat.filter(m=>!m.is_system&&!m.extra?.[ignore]);
test('预览、普通发送共用十轮；未回答输入独立保留；无可保存的标记',async()=>{
    const chat=demo();
    delete chat[1].extra;
    const {manager,engine,ctl}=setup(chat,async()=>visible(chat));
    for(const final of [false,true]){
        if(final)chat.push(row('本轮',true));
        const saved=JSON.stringify(chat);
        const messages=chat.slice();
        limitHistory(messages,chat,10);
        const preview=await manager.tryGenerate();
        assert.equal(preview.length,final?21:20);
        assert.deepEqual(preview,messages);
        assert.equal(JSON.stringify(chat),saved);
        assert.ok(!('extra' in chat[1]));
        assert.deepEqual(visible(chat),chat);
    }
    engine.config.historyTurns=0;
    assert.deepEqual(await manager.tryGenerate(),chat);
    engine.config.historyTurns=2;
    assert.equal((await manager.tryGenerate()).length,5);
    engine.enabled=()=>false;
    assert.deepEqual(await manager.tryGenerate(),chat);
    ctl.abort();
});
test('并发、异常、禁用均释放临时标记，保留其他脚本的标记',async()=>{
    const chat=demo(),saved=JSON.stringify(chat),callbacks=[];
    chat[0].extra[ignore]=true;
    const orig=()=>new Promise((ok,no)=>callbacks.push({ok,no}));
    const {manager,ctl}=setup(chat,orig);
    const first=manager.tryGenerate(),second=manager.tryGenerate();
    assert.equal(visible(chat).length,20);
    assert.equal(JSON.stringify(chat),saved);
    callbacks[0].ok();await first;
    assert.equal(visible(chat).length,20);
    callbacks[1].no(Error('end'));await assert.rejects(second,/end/);
    assert.equal(visible(chat).length,chat.length-1);
    const third=manager.tryGenerate();
    ctl.abort();
    assert.equal(manager.tryGenerate,orig);
    assert.equal(visible(chat).length,chat.length-1);
    callbacks[2].ok();await third;
    assert.equal(chat[0].extra[ignore],true);
});
test('前面另有裁剪时工具通道仍从保留范围的原楼层读取',()=>{
    const chat=demo(),copy=chat.slice(9);
    const bound=limitHistory(copy,chat,10);
    assert.equal(bound.floor,51);
    assert.deepEqual(copy,chat.slice(bound.floor));
});
