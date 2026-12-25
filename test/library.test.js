import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../server/store.mjs';
import {libraryService,entriesOf,validateItems,projectBook,mergeLibrary,editNode,plotLines} from '../lib/library.js';
import {branchRuns,branchTree} from '../lib/branch-tree.js';
import {worldRows,candidates,materialize} from '../lib/recall.js';
import {locateStory} from '../lib/timeline.js';
import {evolutionInput,worldHints} from '../lib/evolution.js';

const person='D2|人物·李瑜',plot='D2|剧情|020|船赛';
const book={entries:{
    2:{comment:person,content:'外貌：短发',key:['李瑜']},
    3:{comment:plot,content:'  1. (历8年4月4日·码头) 李瑜报名。\r\n  2. (历8年4月6日·南港) 众人参加船赛。'},
    5:{comment:'D2|核心机制',content:'ignore'}
}};
const note={id:'D2|个人·赛船',active:'我的',base:'',versions:[{name:'我的',text:'桅杆上的旗子是蓝色。'}]};
const edition={id:person,base:book.entries[2].content,active:'返航',versions:[{name:'启程',text:'外貌：棕色短发'},{name:'返航',text:'外貌：高马尾'}]};
test('Private editions follow the card and book across chats, never modify originals, and detect stale writes',async t=>{
    const db=openStore(':memory:');t.after(()=>db.close());
    const ctx={name2:'角色',characterId:0,characters:[{avatar:'a.png'},{avatar:'b.png'}],chatId:'A',loadWorldInfo:async()=>book};
    const cfg={book:'测试本'},api=libraryService(()=>ctx,cfg,(op,data)=>db[op](data),()=>{});
    const old=await api.read(),saved=await api.save(old,[edition,note]);
    assert.equal((await api.load()).entries[2].content,'外貌：高马尾');
    assert.equal(book.entries[2].content,edition.base);
    assert.equal(entriesOf(book).size,3);
    const world=worldRows(await api.load(),'D2');
    assert.ok(world.some(r=>r.body.includes('旗子')));
    assert.ok(worldRows(await api.load(),'D3').some(r=>r.foreign&&r.body.includes('旗子')));
    await assert.rejects(api.save(old,[]),/conflict/);
    ctx.chatId='B';assert.equal((await api.read()).items.length,2);
    ctx.characterId=1;assert.equal((await api.read()).items.length,0);
    await assert.rejects(api.save(saved,[]),/已切换/);
    ctx.characterId=0;cfg.book='其他';assert.equal((await api.read()).items.length,0);
    cfg.book='测试本';await api.save(saved,[]);assert.deepEqual(await api.load(),book);
});
test('Changing a plot date updates both retrieval and evolution without rewriting the other node',()=>{
    const source=book.entries[3].content;
    const text=editNode(source,2,'历8年4月8日·北岸','南港封航，改在北岸比赛。');
    assert.equal(plotLines(text).length,2);
    assert.equal(text.split('\r\n')[0],source.split('\r\n')[0]);
    const local=projectBook(book,validateItems([{id:plot,active:'个人',base:source,versions:[{name:'个人',text}]}]));
    const world=worldRows(local,'D2');
    const state=[{type:'场景',field:'地点',value:'北岸'},{type:'场景',field:'时间',value:'历8年4月8日'}];
    const index=candidates([],world,'','',state);
    assert.equal(index.pin.node,2);
    assert.match(materialize({picks:[]},index,[],'').join(''),/北岸比赛/);
    assert.equal(evolutionInput({previous:state,state,active:[],events:[],changes:[],world,era:'D2',body:''}).anchor,'D2·020#2');
    assert.throws(()=>editNode(source,1,'历8年4月31日·港口','出发。'));
});
test('Library import is scoped, validates shapes and preserves different existing editions',()=>{
    const record={items:[edition],scope:'test'};
    const packet={format:'st-story-library/1',scope:'test',items:[note]};
    assert.deepEqual(mergeLibrary(record,packet),[edition,note]);
    assert.throws(()=>mergeLibrary(record,{...packet,scope:'other'}));
    assert.throws(()=>mergeLibrary(record,{...packet,items:[{...edition,active:'启程'}]}));
    assert.throws(()=>validateItems([{...edition,id:'D2|核心机制'}]));
    assert.throws(()=>validateItems([{...edition,active:'无'}]));
});
test('The branch tree compresses a long common trunk and keeps sibling replies isolated',()=>{
    const rows=Array.from({length:2000},(_,i)=>({id:String(i),parent:i?String(i-1):'',floor:i*2}));
    const active=new Set(rows.map(r=>r.id));
    rows.push({id:'other',parent:'1000',floor:2002,memory:{events:[{title:'<script>'}]}});
    const runs=branchRuns(rows,active);
    assert.equal(runs.length,3);
    assert.equal(runs.find(r=>r.split===2).path.length,1001);
    assert.equal(runs.flatMap(r=>r.path).length,rows.length);
    assert.equal(runs.find(r=>!r.current).path[0].id,'other');
    assert.ok(!branchTree(rows,active).includes('<script>'));
});
test('An away character distinguishes simultaneous remote scenes without leaking private outcomes',()=>{
    const world=worldRows({entries:[{comment:plot,content:'1. (历8年4月4日·南港) 李瑜外出期间，秘密会议结束。\n2. (历8年4月4日·山上) 队伍下山。'}]},'D2');
    const scene={时间:'历8年4月4日',地点:'东城'};
    const state=[...Object.entries(scene).map(([field,value])=>({type:'场景',field,value})),{type:'人物',field:'在场',name:'李瑜',value:'否',floor:2}];
    const route=locateStory(world,scene);
    const plan=evolutionInput({previous:state,state,active:[],events:[],changes:[],world,era:'D2',body:''});
    assert.equal(plan.anchor,'D2·020#1');
    const hints=worldHints([],'D2',state,'我来找李瑜。',route,world,[]).join('');
    assert.match(hints,/可能外出/);assert.doesNotMatch(hints,/秘密会议|南港/);
    assert.equal(route.current,null);
});
test('A selected request carries its same-scene preparation and result, not third-party events or later rumours',()=>{
    const people=['主角','李瑜'];
    const events=['李瑜帮忙检查桨架稳定性','桨架稳定性测试先在水下放置刻度尺','水下放置刻度尺读数六厘米','桨架稳定性测试结束，结构合格','桨架稳定性口耳相传','桨架稳定性有待再测'].map((quote,i)=>({
        floor:2*i+2,part:1,id:'E'+(2*i+2)+'-0',people:i===4?['他人']:people,kind:'亲历',recordedAt:'历8年4月4日 上午',place:'码头',quote,summary:quote,title:quote
    }));
    const chat=Array.from({length:15},(_,i)=>({mes:events.find(e=>e.floor===i)?.quote||'未引用'}));
    const menu=candidates(events,[],'桨架稳定性','',[]);
    const render=()=>materialize({picks:[{id:'E2-0'}]},menu,chat,'桨架稳定性').join('');
    assert.match(render(),/六厘米/);assert.match(render(),/结构合格/);assert.doesNotMatch(render(),/口耳相传|有待再测/);
    chat[6].mes='换了分支';assert.doesNotMatch(render(),/六厘米/);
});
