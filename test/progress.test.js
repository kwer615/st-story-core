import test from 'node:test';
import assert from 'node:assert/strict';
import {PROGRESS_TEXT,createProgressTracker,normalizeProgressMode} from '../lib/progress.js';

const input=(overrides={})=>({
    scope:'chat-a',action:'idle',tasks:[],finished:0,error:false,...overrides
});

test('bubble mode defaults to small and accepts only the three supported modes',()=>{
    assert.equal(normalizeProgressMode(undefined),'small');
    assert.equal(normalizeProgressMode('unexpected'),'small');
    assert.equal(normalizeProgressMode('off'),'off');
    assert.equal(normalizeProgressMode('small'),'small');
    assert.equal(normalizeProgressMode('standard'),'standard');
});

test('recall and parallel memory/status tasks show fixed progress with remaining count',()=>{
    const tracker=createProgressTracker();
    tracker.sync(input());

    let result=tracker.sync(input({action:'reading',tasks:[{role:'recall',status:'运行中'}]}));
    assert.equal(result.active,true);
    assert.equal(result.message.text,PROGRESS_TEXT.recall);

    result=tracker.sync(input({action:'writing',tasks:[
        {role:'memory',status:'运行中'},{role:'delta',status:'运行中'}
    ]}));
    assert.equal(result.message.text,'正在整理记忆和状态 · 剩 2 项');

    result=tracker.sync(input({action:'writing',tasks:[
        {role:'memory',status:'已返回'},{role:'delta',status:'运行中'}
    ]}));
    assert.equal(result.message.text,'正在整理状态 · 剩 1 项');
});

test('cancellation is never reported as success',()=>{
    const tracker=createProgressTracker();
    const running={role:'memory',status:'运行中'};
    tracker.sync(input());
    tracker.sync(input({action:'writing',tasks:[running]}));

    let result=tracker.sync(input({action:'idle',tasks:[running],finished:0}));
    assert.equal(result.active,false);
    assert.equal(result.message,null);

    running.status='已停止';
    result=tracker.sync(input({action:'idle',tasks:[running],finished:0}));
    assert.equal(result.message.kind,'stopped');
    assert.equal(result.message.text,PROGRESS_TEXT.stopped);
    assert.ok(!result.message.text.includes('保存'));
});

test('success is shown only after the engine finished counter advances',()=>{
    const tracker=createProgressTracker();
    const running={role:'delta',status:'运行中'};
    tracker.sync(input());
    tracker.sync(input({action:'writing',tasks:[running]}));
    let result=tracker.sync(input({action:'idle',tasks:[{role:'delta',status:'已返回'}],finished:0}));
    assert.equal(result.message,null);

    running.status='已返回';
    result=tracker.sync(input({action:'idle',tasks:[running],finished:1}));
    assert.equal(result.message.kind,'done');
    assert.equal(result.message.text,PROGRESS_TEXT.done);
});

test('errors use a fixed background-task hint and never echo error text',()=>{
    const tracker=createProgressTracker();
    tracker.sync(input());
    const secret='private-key chat text and provider error';
    let result=tracker.sync(input({error:secret}));
    assert.equal(result.message.kind,'error');
    assert.equal(result.message.text,PROGRESS_TEXT.failed);
    assert.ok(!result.message.text.includes(secret));

    result=tracker.sync(input({error:secret}));
    assert.equal(result.message,null);
});

test('save success plus a lingering error reports both without repeating',()=>{
    const tracker=createProgressTracker();
    tracker.sync(input());
    tracker.sync(input({error:'hidden failure'}));
    let result=tracker.sync(input({finished:1,error:'hidden failure'}));
    assert.equal(result.message.kind,'error');
    assert.equal(result.message.text,PROGRESS_TEXT.doneWithError);
    assert.ok(!result.message.text.includes('hidden failure'));
});

test('scope changes and explicit reset absorb stale progress and counters',()=>{
    const tracker=createProgressTracker();
    tracker.sync(input({finished:2}));
    let result=tracker.sync(input({scope:'chat-b',finished:5,error:'old chat error'}));
    assert.equal(result.reset,true);
    assert.equal(result.active,false);
    assert.equal(result.message,null);

    result=tracker.sync(input({scope:'chat-b',finished:5,error:'old chat error'}));
    assert.equal(result.message,null);

    tracker.reset();
    result=tracker.sync(input({scope:'chat-b',finished:9}));
    assert.equal(result.message,null);
});
