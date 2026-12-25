import test from 'node:test';
import assert from 'node:assert/strict';
import {entriesOf,projectBook,validateItems} from '../lib/library.js';
import {libraryRows} from '../lib/library-panel.js';
import {worldRows,candidates,materialize,bookContext} from '../lib/recall.js';
import {worldRecords} from '../lib/continuity.js';
import {createEngine} from '../lib/engine.js';

const book={entries:[
    {comment:'D1|人物·林夏',content:'武魂：长弓。\n外貌：短发。'},
    {comment:'D2|人物·林夏',content:'武魂：银铃。\n外貌：长发。'},
    {comment:'D3|人物·林夏',content:'武魂：青藤。\n外貌：白发。'},
    {comment:'D3|人物·林夏雪',content:'外貌：红发。'},
    {comment:'D3|地点·海港',content:'北岸灯塔。'},
    {comment:'D2|地点·海港',content:'南岸花园。'},
    {comment:'D3|基础设定·气象观测',key:['测风仪'],content:'测风仪使用风杯。'},
    {comment:'D2|剧情|001|开学',content:'1. (历8年5月4日·教室) 新学员入学。'},
    {comment:'D3|剧情|001|海潮节',content:'1. (历8年5月4日·教室) 学生准备花车。'},
]};
const world=worldRows(book,'D2',true);
const refs=(query,index,picks=[])=>materialize({picks},index,[],query).join('\n');
test('All volumes are searchable. Exact people precede mentions and an explicit source wins',()=>{
    const originals=entriesOf(book);
    assert.deepEqual(libraryRows(originals,[],'林夏','','D2').slice(0,3).map(e=>e.era),['D2','D1','D3']);
    assert.equal(libraryRows(originals,[],'斗三的林夏')[0].id,'D3|人物·林夏');
    const q='看看斗三的林夏';
    const idx=candidates([],world,q,'',[]);
    assert.deepEqual(idx.direct.map(x=>x.id),['W2']);
    assert.ok(!idx.byId.has('W0')&&!idx.byId.has('W1'));
    assert.deepEqual(idx.people,[]);
    assert.doesNotMatch(refs(q,idx,[{id:'W1'}]),/银铃|长弓/);
    assert.match(refs(q,idx),/斗三.*林夏.*青藤/);
    const normal=candidates([],world,'我找林夏','',[]);
    assert.equal(normal.people[0].appearance,'长发。');
    assert.ok(!normal.byId.has('W0')&&!normal.byId.has('W2'));
    assert.equal(bookContext(book,'D2',true).profiles.get('林夏').spirit,'银铃');
});
test('Full names beat substrings, locations retain their own sources, deliberate comparisons keep both versions',()=>{
    for(const [query,want,avoid] of [
        ['斗三的林夏雪',/红发/,/白发|长发|青藤/],
        ['在海港研究斗三的测风仪',/风杯/,/灯塔/],
        ['斗一和斗三的林夏有什么区别',/长弓[\s\S]*青藤/,/银铃/],
        ['林夏（斗三）',/青藤/,/银铃/]
    ]){
        const output=refs(query,candidates([],world,query,'',[]));
        assert.match(output,want);
        assert.doesNotMatch(output,avoid);
        if(query.includes('海港'))assert.match(output,/花园/);
    }
});
test('A keyword unique to a different edition stays searchable and an unqualified name alone cannot import foreign chapters',()=>{
    const other={entries:book.entries.map((e,i)=>i===2?{...e,key:['林夏','小林先生']}:e)};
    other.entries.push({comment:'D1|剧情|004|入学',key:['林夏'],content:'1. (历8年5月4日·小镇) 林夏入校。'});
    const all=worldRows(other,'D2',true);
    const alias='小林先生',index=candidates([],all,alias,'',[]);
    assert.ok(index.byId.has('W2')&&!index.byId.has('W1'));
    assert.match(refs(alias,index,[{id:'W1'},{id:'W2'}]),/斗三.*青藤/);
    assert.ok(!candidates([],all,'林夏','',[]).byId.has('W9'));
    assert.equal(libraryRows(entriesOf(other),[],'龙王传说的林夏')[0].id,'D3|人物·林夏');
    assert.equal(libraryRows(entriesOf({entries:[{comment:'战斗三式',content:'招式'}]}),[],'战斗三式').length,1);
});
test('With no clock, conflicting profiles stay separate and unique established traits disambiguate the person',()=>{
    const catalog=worldRows(book,'',true),q='林夏';
    const idx=candidates([],catalog,q,'',[]);
    assert.equal(idx.pin,null);
    assert.deepEqual(idx.people,[]);
    assert.equal(idx.direct.length,0);
    const chosen=refs(q,idx,[{id:'W1'},{id:'W0'}]);
    assert.match(chosen,/银铃/);
    assert.doesNotMatch(chosen,/长弓/);
    const state=[{type:'人物',field:'武魂',value:'青藤',name:'林夏'}];
    assert.match(refs(q,candidates([],catalog,q,'',state)),/青藤/);
});
test('Foreign plot text is a reference and never becomes the live route even on the same date and site',()=>{
    const q='讲讲海潮节的花车',idx=candidates([],world,q,'历8年5月4日，教室。',[]);
    assert.equal(idx.pin.id,'W7');
    assert.ok(idx.byId.has('W8'));
    const output=refs(q,idx,[{id:'W8',node:1}]);
    assert.match(output,/新学员入学/);
    assert.match(output,/资料参考 · 斗三.*花车/);
    assert.ok(!idx.route.nodes.some(n=>n.chapter.id==='W8'));
});
test('Ordinary, constant, unnamed and repeated titles remain separately searchable and editable',()=>{
    const bare={entries:[{uid:1,comment:'旧城',content:'蓝色小屋。'},{uid:2,comment:'旧城',content:'一排茶树。'},
        {keys:['港口'],content:'一座白色的钟楼。',enabled:false},{content:'随笔',constant:true}]};
    const originals=entriesOf(bare);
    assert.equal(originals.size,4);
    const target=libraryRows(originals,[],'茶树')[0];
    const versions=[{name:'自用',text:'柳树'}];
    const modified=projectBook(bare,validateItems([
        {id:target.id,base:target.content,active:'自用',versions},
        {id:'补充|私宅',base:'',active:'自用',versions}
    ]));
    assert.equal(modified.entries[0].content,'蓝色小屋。');
    assert.equal(modified.entries[1].content,'柳树');
    assert.equal(bare.entries[1].content,'一排茶树。');
    const rows=worldRows(modified,'',true);
    assert.ok(rows.some(r=>r.label.includes('私宅')));
    assert.ok(rows.some(r=>r.label.includes('港口')));
    const idx=candidates([],rows,'白色的钟楼','',[]);
    assert.match(refs('白色的钟楼',idx,[{id:'W2'}]),/港口.*白色的钟楼/);
    assert.equal(worldRecords([{delta:{world:{era:'D2'}}},{}],'').length,1);
});
test('The extension loads the card book and injects the requested profile without changing the scene profile',async t=>{
    const ctx={name2:'示例',chatId:'测试',characterId:0,characters:[{name:'示例',data:{extensions:{world:'人物资料'}}}],
        chatMetadata:{world_info:'本局记忆',variables:{douluo_era:'D2'}},chat:[{is_user:true,mes:'我想查斗三的林夏'}],
        extensionSettings:{st_story_core:{profiles:{recall:{url:'mock',model:'fixture'}},chatEras:{测试:'D1'}}},
        getWorldInfoNames:()=>['本局记忆','人物资料'],getRequestHeaders:()=>({}),setExtensionPrompt(){},saveSettingsDebounced(){}};
    const seen=[];
    ctx.loadWorldInfo=async name=>{seen.push(name);return book;};
    t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/library')?{items:[],rev:0}:[]));
    const engine=createEngine(()=>ctx,()=>{},async()=>({picks:[{id:'W1'},{id:'W2'}]}));
    t.after(()=>engine.reset());
    engine.config.activeScope=engine.current();
    await engine.before([],8192,null,'normal');
    assert.deepEqual(seen,['人物资料']);
    assert.match(engine.data.preview,/青藤/);
    assert.doesNotMatch(engine.data.preview,/银铃|长弓/);
    assert.equal(engine.data.powers.get('林夏').spirit,'银铃');
});
