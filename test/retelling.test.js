import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryResult} from '../lib/ledger.js';
import {materialize} from '../lib/recall.js';
import {createEngine} from '../lib/engine.js';

test('memoryResult links only 回忆/听闻 to records supplied this run', () => {
    const parts=[{id:1,text:'阿明向小岚说：“我昨天独自在北门修好了铜钟。”随后阿明真的在南街买下了面包。小冬听说了修钟的事。阿明又提起那只旧篮子。'}];
    const earlier=[
        {id:'E2-0',kind:'亲历',quote:'我在北门修好了铜钟。'},
        {id:'E2-1',kind:'亲历',quote:'旧篮子早就丢了。'}
    ];
    const raw={events:[
        {title:'转述修钟',summary:'阿明向小岚提起修钟',kind:'听闻',place:'北门',people:['阿明'],knownBy:['小岚'],
            part:1,quote:'我昨天独自在北门修好了铜钟',priorId:'E2-0'},
        {title:'买面包',summary:'阿明新买了面包',kind:'亲历',place:'南街',people:['阿明'],
            part:1,quote:'阿明真的在南街买下了面包',priorId:'E2-0'},
        {title:'想起旧篮子',summary:'阿明又提起旧篮子',kind:'回忆',people:['阿明'],
            part:1,quote:'阿明又提起那只旧篮子',priorId:'E2-1'},
        {title:'无依据关联',summary:'小冬听说修钟',kind:'回忆',people:['小冬'],
            part:1,quote:'小冬听说了修钟的事',priorId:'E9-9'}
    ]};

    const got=memoryResult(raw,parts,earlier).events;
    assert.equal(got.length,4);
    assert.deepEqual({priorId:got[0].priorId,priorQuote:got[0].priorQuote},
        {priorId:'E2-0',priorQuote:'我在北门修好了铜钟。'});
    assert.equal(got[1].kind,'亲历');
    assert.equal('priorId' in got[1],false);
    assert.deepEqual({priorId:got[2].priorId,priorQuote:got[2].priorQuote},
        {priorId:'E2-1',priorQuote:'旧篮子早就丢了。'});
    assert.equal('priorId' in got[3],false);

    const oldFormat=memoryResult(raw,parts).events;
    assert.equal(oldFormat.length,4);
    assert.equal(oldFormat.some(e=>'priorId' in e),false);
});

test('materialize appends one verified original source for a retelling', () => {
    const root={
        id:'E0-0',floor:0,part:1,kind:'亲历',title:'更早的根事件',place:'西港',people:['老人'],
        summary:'更早发生的事',quote:'老人在西港遗失了口哨。',recordedAt:'寒冬'
    };
    const source={
        id:'E1-0',floor:1,part:1,kind:'亲历',title:'修好铜钟',place:'北门',people:['阿明','小月'],
        summary:'阿明和小月在北门修好了铜钟',quote:'阿明和小月在北门修好了铜钟。',recordedAt:'初春',
        priorId:'E0-0',priorQuote:root.quote
    };
    const retelling={
        id:'E2-0',floor:2,part:1,kind:'听闻',title:'向小岚转述修钟',place:'南城',people:['阿明','小岚'],
        summary:'阿明向小岚转述北门修钟',quote:'阿明说自己昨天在北门修好了铜钟。',
        priorId:source.id,priorQuote:source.quote
    };
    const events=[root,source,retelling];
    const index={byId:new Map([[retelling.id,retelling]]),events,pin:null};
    const chat=[{mes:root.quote},{mes:source.quote},{mes:retelling.quote}];
    const out=materialize({picks:[
        {id:retelling.id,original:true},
        {id:retelling.id,original:true},
        {id:source.id,original:true}
    ]},index,chat,'阿明在北门修钟');
    const text=out.join('\n');

    assert.match(text,/初始来源 亲历 原时间 初春 地点 北门 人物 阿明、小月/);
    assert.match(text,/修好铜钟：阿明和小月在北门修好了铜钟/);
    assert.equal(text.match(/初始来源/g)?.length,1);
    assert.equal(text.includes('更早的根事件'),false);
});

test('materialize ignores a relation when prior quote or original floor fails', () => {
    const source={
        id:'E1-0',floor:1,part:1,kind:'亲历',title:'修好铜钟',place:'北门',people:['阿明'],
        summary:'阿明在北门修好了铜钟',quote:'阿明在北门修好了铜钟。',recordedAt:'初春'
    };
    const retelling={
        id:'E2-0',floor:2,part:1,kind:'回忆',title:'回忆修钟',place:'南城',people:['阿明'],
        summary:'阿明回忆起修钟',quote:'阿明想起自己在北门修好了铜钟。',
        priorId:source.id,priorQuote:'另一件旧事的引文。'
    };
    const index={byId:new Map([[retelling.id,retelling]]),events:[source,retelling],pin:null};

    const mismatch=materialize({picks:[{id:retelling.id}]},index,
        [{mes:'开场。'},{mes:source.quote},{mes:retelling.quote}],'修钟');
    assert.equal(mismatch.join('\n').includes('初始来源'),false);
    assert.match(mismatch.join('\n'),/回忆修钟/);

    retelling.priorQuote=source.quote;
    const rewritten=materialize({picks:[{id:retelling.id}]},index,
        [{mes:'开场。'},{mes:'这一楼已经换成了别的正文。'},{mes:retelling.quote}],'修钟');
    assert.equal(rewritten.join('\n').includes('初始来源'),false);
    assert.match(rewritten.join('\n'),/回忆修钟/);
});

test('materialize keeps the existing total length limit', () => {
    const source={
        id:'E1-0',floor:1,part:1,kind:'亲历',title:'修好铜钟',place:'北门',people:['阿明'],
        summary:'阿明在北门修好了铜钟',quote:'阿明在北门修好了铜钟。',recordedAt:'初春'
    };
    const retelling={
        id:'E2-0',floor:2,part:1,kind:'听闻',title:'转述修钟',place:'南城',people:['阿明'],
        summary:'阿明向别人转述修钟',quote:'阿明说起自己在北门修好了铜钟。',
        priorId:source.id,priorQuote:source.quote
    };
    const index={byId:new Map([[retelling.id,retelling]]),events:[source,retelling],pin:null};
    const out=materialize({picks:[{id:retelling.id,original:true}]},index,
        [{mes:'开场。'},{mes:source.quote},{mes:retelling.quote}],'修钟',90);
    assert.ok(out.join('\n').length<=90);
});

test('memory retries receive only earlier branch events, and only memory receives them', async t => {
    const realFetch=globalThis.fetch;
    const rows=[];
    const calls=[];
    globalThis.fetch=async (url,options)=>{
        const action=String(url).split('/').pop();
        const body=JSON.parse(options.body);
        if(action==='read')return {ok:true,json:async()=>structuredClone(rows)};
        if(action==='write'){
            let row=rows.find(x=>x.floor===body.floor);
            const {correct,memory,delta,version,...key}=body;
            if(!row){
                row={...key,version:0};
                rows.push(row);
            }
            if(memory!==undefined)row.memory=memory;
            if(delta!==undefined)row.delta=delta;
            row.version++;
            return {ok:true,json:async()=>({version:row.version})};
        }
        throw Error('unexpected request '+action);
    };
    t.after(()=>{globalThis.fetch=realFetch;});

    const chat=[{is_user:true,mes:'去北门修钟。'}];
    const ctx=()=>({
        chat,getCurrentChatId:()=> 'retelling-test-chat',name2:'阿明',
        extensionSettings:{st_story_core:{profiles:{
            memory:{url:'https://example.invalid/memory',model:'m'},
            delta:{url:'https://example.invalid/delta',model:'d'}
        },era:'D2',book:'',size:90}},
        saveSettingsDebounced(){},setExtensionPrompt(){},getRequestHeaders(){return {};},
        loadWorldInfo:async()=>({entries:{}}),getTokenCountAsync:async text=>Math.ceil(text.length/4)
    });
    const model=async (role,config,key,payload)=>{
        calls.push({role,payload:structuredClone(payload)});
        if(role==='delta')return {changes:[],cast:[],inventory:[]};
        if(payload.parts.some(x=>x.text.includes('我昨天在北门修好了铜钟'))){
            return {events:[{title:'转述修钟',summary:'阿明向小岚转述修钟',kind:'听闻',place:'南城',
                people:['阿明'],knownBy:['小岚'],part:1,quote:'我昨天在北门修好了铜钟',priorId:'E1-0'}]};
        }
        return {events:[{title:'修好铜钟',summary:'阿明在北门修好了铜钟',kind:'亲历',place:'北门',
            people:['阿明'],knownBy:[],part:1,quote:'阿明在北门修好了铜钟。'}]};
    };

    const engine=createEngine(ctx,()=>{},model);
    engine.config.activeScope=engine.current();
    await engine.before(0,8192,undefined,'normal');
    chat.push({is_user:false,mes:'阿明在北门修好了铜钟。'});
    engine.receive(1,'normal');
    await engine.settle();

    chat.push({is_user:true,mes:'把修钟的事告诉小岚。'});
    await engine.before(0,8192,undefined,'normal');
    chat.push({is_user:false,mes:'阿明对小岚说：“我昨天在北门修好了铜钟。”'});
    engine.receive(3,'normal');
    await engine.settle();

    const memoryCalls=()=>calls.filter(x=>x.role==='memory');
    const deltaCalls=()=>calls.filter(x=>x.role==='delta');
    assert.equal(memoryCalls().length,2);
    assert.equal(rows[1].memory.events[0].priorId,'E1-0');
    assert.deepEqual(memoryCalls()[1].payload.earlier.map(x=>({id:x.id,kind:x.kind,title:x.title,
        place:x.place,people:x.people,summary:x.summary})),[{
        id:'E1-0',kind:'亲历',title:'修好铜钟',place:'北门',people:['阿明'],summary:'阿明在北门修好了铜钟'
    }]);
    assert.ok(JSON.stringify(memoryCalls()[1].payload.earlier).length<=800);
    assert.equal(Object.hasOwn(memoryCalls()[1].payload,'earlier'),true);
    assert.equal(Object.hasOwn(deltaCalls()[0].payload,'earlier'),false);

    const deltaCount=deltaCalls().length;
    await engine.retry(3,true);
    assert.equal(memoryCalls().length,3);
    assert.equal(deltaCalls().length,deltaCount);
    assert.deepEqual(memoryCalls()[2].payload.earlier.map(x=>x.id),['E1-0']);
    assert.equal(memoryCalls()[2].payload.earlier.some(x=>x.id==='E3-0'),false);
});
