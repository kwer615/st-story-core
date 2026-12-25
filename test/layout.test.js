import {test} from 'node:test';
import assert from 'node:assert/strict';
import {navHtml,overviewHtml,sceneSnapshot,stateHtml} from '../lib/layout.js';
const value='<i>原文</i>';
const state=[
 {type:'场景',field:'地点',value:'湖畔'},
 {type:'人物',field:'在场',name:'晓雨',value:'否'},
 {type:'人物',field:'在场',name:'小乔',value:'是'},
 {type:'人物',field:'在场',name:'小满',value:'附近'},
 {type:'人物',field:'状态',name:'小乔',value,quote:value,floor:8},
];
test('Overview shows scene and current cast before the event history without repeated header or navigation',()=>{
 const data={state,events:[{title:'旧事',floor:1},{title:'刚刚',floor:8,summary:value}]};
 const page=overviewHtml({data,chatId:'存档编号'+value});
 assert.deepEqual(sceneSnapshot(state).present,['小乔']);
 assert.deepEqual(sceneSnapshot(state).nearby,['小满']);
 assert.ok(page.indexOf('湖畔')<page.indexOf('小乔')&&page.indexOf('小乔')<page.indexOf('刚刚'));
 assert.ok(page.indexOf('刚刚')<page.indexOf('旧事'));
 assert.doesNotMatch(page,/晓雨|<i>|存档编号|chat-name|模型与设置|刷新存档|data-act="(?:prefs|refresh)"/);
});
test('The roster shows only names and avatars, in attendance order',()=>{
 const html=stateHtml(state);
 assert.ok(html.includes('小乔')&&html.indexOf('小乔')<html.indexOf('晓雨'));
 assert.doesNotMatch(html,/data-fold|&lt;i&gt;|<summary/);
 assert.match(html,/>在场<.*>附近<.*>离场</);
 assert.equal((html.match(/aria-haspopup="dialog"/g)||[]).length,3);
 assert.match(html,/data-profile="小乔"/);
 assert.deepEqual([...html.matchAll(/data-profile="([^"]+)"/g)].map(m=>m[1]),['小乔','小满','晓雨']);
 assert.doesNotMatch(html,/<select|roster|person-picker/);
 assert.doesNotMatch(html,/<i>/);
});
test('Each management page has exactly one target in either navigation layout',()=>{
 const nav=navHtml(Array.from({length:7},(_,i)=>['选项'+i,'M1 2']));
 for(let i=0;i<7;i++)assert.equal(nav.split('data-page="'+i+'"').length,2);
 assert.doesNotMatch(nav,/data-more-toggle/);
 assert.match(nav,/id=.nav-drawer./);
 assert.equal(nav.split('data-nav-scrim').length,2);
});
