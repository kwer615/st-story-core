import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../server/store.mjs';
import {createEngine} from '../lib/engine.js';

for(const mode of ['both','memory','delta','stop','edited','key'])test('Recovery '+mode,async t=>{
 const ctx={name2:'试读',chatId:'test',chat:[{is_user:true,mes:'谁在？'},{mes:'小林到了。'}],
    extensionSettings:{},getRequestHeaders:()=>({}),saveSettingsDebounced(){},setExtensionPrompt(){}};
 const db=openStore(':memory:'),storage=new Map(),old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
   setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),getItem:k=>storage.get(k)
 }});
 t.after(()=>{db.close();if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage});
 let queued;
 const recorded=new Promise(r=>queued=r);
 t.mock.method(globalThis,'fetch',async(url,o)=>{
   const d=JSON.parse(o.body);
   if(url.endsWith('read'))return Response.json(db.read(d.scope));
   const row=db.write(d);queued();return Response.json(row);
 });
 const response={memory:{events:[{part:1,quote:'小林到了',title:'到达'}]},
   delta:{changes:[{type:'人物',name:'小林',field:'在场',value:'是',quote:'小林到了'}]}};
 let start;
 const started=new Promise(r=>start=r);
 const original=createEngine(()=>ctx,()=>{},async(role,c,k,p,signal)=>{
   if(['delta','memory'].includes(mode)&&mode!==role)return response[role];
   start();return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 });
 for(const role of ['memory','delta'])original.config.profiles[role]={url:'test',model:'test'};
 original.config.activeScope=original.current();
 if(mode==='key')original.keys.memory='not-persisted';
 const task=original.retry(1);
 await started;
 if(['memory','delta'].includes(mode))await recorded;
 assert.equal(storage.size,1);
 assert.ok(!JSON.stringify([...storage]).includes('not-persisted'));
 if(mode==='stop')original.stop();else original.reset();
 await task;
 const calls=[];
 const reopened=createEngine(()=>ctx,()=>{},async role=>{calls.push(role);return response[role]});
 if(mode==='edited')ctx.chat[1].mes='改过的楼层';
 await reopened.recover();
 if(mode==='key'){assert.equal(calls.length,0);reopened.keys.memory='session';await reopened.recover()}
 await reopened.recover();
 const expected=['edited','stop'].includes(mode)?[]:['memory','delta'].includes(mode)?[mode]:['delta','memory'];
 assert.deepEqual(calls.sort(),expected);
 if(expected.length){assert.equal(storage.size,0);assert.ok(reopened.data.active[0].memory&&reopened.data.active[0].delta)}
});
