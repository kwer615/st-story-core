import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,eventHistory} from '../lib/engine.js';
import {materialize,candidates} from '../lib/recall.js';
import {project} from '../lib/ledger.js';

test('The original event and a later recollection use the active year, including a narrated jump',()=>{
    const first={id:'E0-0',floor:0,part:1,title:'钟修好了',quote:'一起校准钟摆。',kind:'亲历',people:['阿青'],place:'街口',summary:'两人修钟',recordedAt:'南历8年12月31日'};
    const later={...first,id:'E1-0',floor:1,kind:'回忆',title:'提起修钟',quote:'记得去年修钟。',priorId:first.id,priorQuote:first.quote,recordedAt:'南历9年2月1日'};
    const events=[first,later],chat=events.map(e=>({mes:e.quote}));
    function evidence(value,query='提起修钟',id=later.id){
        const idx=candidates(events,[],query,'',[{type:'场景',field:'时间',value}],12000);
        return materialize({picks:[{id}]},idx,chat,query).join(' ');
    }
    const text=evidence('南历9年6月1日','直接跨到南历10年1月1日。我提起修钟。');
    assert.ok(text.includes('南历8年12月31日（前年）'));
    assert.ok(text.includes('南历9年2月1日（去年）'));
    assert.ok(text.includes(later.quote));
    assert.ok(evidence('南历9年1月1日','修钟',first.id).includes('南历8年12月31日（去年）'));
    for(const stamp of ['北历10年1月1日','南历1月1日','南历10年2月30日','南历7年1月1日']){
        assert.doesNotMatch(evidence(stamp),/（前年）|（去年）/u);
    }
});

test('Event dates follow the recorded floor even for ordinary dialogue without calendar words',()=>{
    const event={kind:'听闻',title:'听说船坞缺料',summary:'工匠说近日缺少材料',people:['阿明'],knownBy:['阿明'],place:'码头',quote:'工匠说近日缺少材料。',part:1};
    const row=(id,floor,value)=>({id,floor,memory:{events:[event]},delta:{changes:value?[{type:'场景',name:'场景',field:'时间',value}]:[]}});
    const rows=[row('a',2,'春历5月22日'),row('b',4,'春历9月1日'),row('c',6)];
    const current=project(rows,new Map(rows.map(r=>[r.floor,r.id])));
    assert.deepEqual(current.events.map(e=>e.recordedAt),['春历5月22日','春历9月1日',undefined]);
    assert.ok(!('recordedAt' in event));
    const idx=candidates(current.events,[],'工匠说起的船坞缺料','',current.state,12600);
    assert.match(idx.directory.find(x=>x.startsWith('E2-0 ')),/春历5月22日/);
    const chat=Array.from({length:7},()=>({mes:event.quote}));
    const text=materialize({picks:[{id:'E2-0'}]},idx,chat,'工匠的材料').join('\n');
    assert.match(text,/原楼结束于春历5月22日/);
});
import {packInjection} from '../lib/packing.js';

test('Pack six source headings before snippets and preserve the full venue and source quote',()=>{
    const place='大海东岸·第一公立工艺学院后山木作实习一号工场西侧四号工作台';
    const events=Array.from({length:10},(_,i)=>({id:'E'+i+'-0',part:1,floor:i,kind:'约定',title:'送来修理工具'+i,
        place,people:['小雨','小林'],summary:'约好下次再来修船，先排查发动机损伤。'.repeat(3),quote:'下次来修船'+i}));
    const refs=events.slice(0,4).map(e=>({id:e.id,text:e.quote,quote:e.quote}));
    const chat=events.map(t=>({mes:t.quote}));
    const result=eventHistory(events,10,{refs,chat,preview:refs.map(t=>t.text).join('\n')});
    assert.deepEqual(result.prior.map(e=>e.floor),[0,1,2,3,8,9]);
    assert.deepEqual(result.prior.map(e=>e.id),result.earlier.map(e=>e.id));
    assert.ok(JSON.stringify(result.earlier).length<=800);
    assert.ok(result.earlier.every(e=>e.place===place&&e.summary.length>0));
    assert.equal(result.prior[0].quote,events[0].quote);
});
test('An original passage with blank lines keeps its source through packing and budget accounting',async()=>{
    const event={id:'E1-0',floor:1,part:1,kind:'约定',title:'修钟',place:'北门',people:['阿明'],
        summary:'阿明请你下周带钟过来。',quote:'下周再带过来。'};
    const index={byId:new Map([[event.id,event]]),events:[event],roster:[]};
    const chat=[null,{mes:'阿明收拾好工具。\n\n下周再带过来。\n\n你点头答应。'}];
    const refs=[];
    const result=materialize({picks:[{id:event.id,original:true}]},index,chat,'修钟',3400,refs);
    const preview=await packInjection(result,{maxChars:5800,tokenBudget:9000});
    assert.equal(refs[0].text,preview);
    assert.equal(refs[0].quote,event.quote);
    assert.ok(preview.includes('阿明收拾好工具。'));
    assert.equal(result[0],preview);
});

const EMPTY_DELTA={sceneChanged:false,changes:[],cast:[],inventory:[]};
const PRIOR_FACTS=[
    {quote:'阿明在北门修好了铜钟。',title:'修好铜钟',summary:'阿明在北门修好了铜钟',place:'北门',people:['阿明']},
    {quote:'小冬在西街买了青菜。',title:'买青菜',summary:'小冬在西街买了青菜',place:'西街',people:['小冬']},
    {quote:'小岚在东港读完书册。',title:'读书册',summary:'小岚在东港读完书册',place:'东港',people:['小岚']},
    {quote:'石叔在南坡搭好木棚。',title:'搭木棚',summary:'石叔在南坡搭好木棚',place:'南坡',people:['石叔']},
    {quote:'阿明在河边洗了陶碗。',title:'洗陶碗',summary:'阿明在河边洗了陶碗',place:'河边',people:['阿明']},
    {quote:'阿明在驿站写下清单。',title:'写清单',summary:'阿明在驿站写下清单',place:'驿站',people:['阿明']},
    {quote:'阿明在屋后晾好衣服。',title:'晾衣服',summary:'阿明在屋后晾好衣服',place:'屋后',people:['阿明']},
    {quote:'阿明在院里收起木箱。',title:'收木箱',summary:'阿明在院里收起木箱',place:'院里',people:['阿明']}
];

function memoryFor(payload){
    const text=(payload.parts||[]).map(x=>x.text).join('\n');
    const fact=[...PRIOR_FACTS,
        {quote:'阿明提起北门铜钟，说修好后的钟声很稳。',title:'提起钟声',summary:'阿明提起北门铜钟',place:'北门',people:['阿明']},
        {quote:'小冬在渡口收起渔网。',title:'收渔网',summary:'小冬在渡口收起渔网',place:'渡口',people:['小冬']}
    ].find(x=>text.includes(x.quote));
    return {events:fact?[{...fact,kind:'亲历',knownBy:[],part:1}]:[]};
}

function installStore(t){
    const realFetch=globalThis.fetch,rows=[];
    globalThis.fetch=async (url,options)=>{
        const action=String(url).split('/').pop(),body=JSON.parse(options.body);
        if(action==='read')return {ok:true,json:async()=>structuredClone(rows)};
        if(action==='write'){
            let row=rows.find(x=>x.floor===body.floor);
            const {correct,memory,delta,version,...key}=body;
            if(!row){
                row={...key,version:0};
                rows.push(row);
            }else Object.assign(row,key);
            if(memory!==undefined)row.memory=memory;
            if(delta!==undefined)row.delta=delta;
            row.version++;
            return {ok:true,json:async()=>({version:row.version})};
        }
        throw Error('unexpected request '+action);
    };
    t.after(()=>{globalThis.fetch=realFetch;});
    return rows;
}

function makeContext(chat,{countTokens}={}){
    const prompts=[];
    const ctx={
        chat,getCurrentChatId:()=> 'history-test-chat',name2:'阿明',
        extensionSettings:{st_story_core:{profiles:{
            recall:{url:'https://example.invalid/recall',model:'r'},
            memory:{url:'https://example.invalid/memory',model:'m'},
            delta:{url:'https://example.invalid/delta',model:'d'}
        },era:'D2',book:'',size:8192}},
        saveSettingsDebounced(){},setExtensionPrompt(slot,text){prompts.push(text);},
        getRequestHeaders(){return {};},loadWorldInfo:async()=>({entries:{}}),
        getTokenCountAsync:countTokens||(async text=>Math.ceil(text.length/4))
    };
    return {context:()=>ctx,prompts};
}

async function runTurn(engine,chat,user,assistant,size=8192){
    chat.push({is_user:true,mes:user});
    await engine.before(chat.length-1,size,undefined,'normal');
    chat.push({is_user:false,mes:assistant});
    engine.receive(chat.length-1,'normal');
    await engine.settle();
}

test('materialize keeps string[] and tracks only returned event lines',()=>{
    const source={
        id:'E1-0',floor:1,part:1,kind:'亲历',title:'修好铜钟',place:'北门',people:['阿明'],
        summary:'阿明在北门修好了铜钟',quote:'阿明在北门修好了铜钟。',recordedAt:'初春'
    };
    const retelling={
        id:'E2-0',floor:2,part:1,kind:'听闻',title:'转述修钟',place:'南城',people:['阿明'],
        summary:'阿明向小岚转述修钟',quote:'阿明说自己昨天在北门修好了铜钟。',
        priorId:source.id,priorQuote:source.quote
    };
    const index={byId:new Map([[retelling.id,retelling]]),events:[source,retelling],pin:null};
    const chat=[{mes:'开场。'},{mes:source.quote},{mes:retelling.quote}];
    const refs=[];
    const out=materialize({picks:[{id:retelling.id}]},index,chat,'阿明在北门修钟',3400,refs);

    assert.ok(Array.isArray(out));
    assert.deepEqual(refs.map(x=>x.id),['E2-0','E1-0']);
    assert.deepEqual(refs.map(x=>x.quote),[retelling.quote,source.quote]);
    assert.ok(refs.every(x=>out.includes(x.text)));

    const limitedRefs=[];
    const limited=materialize({picks:[{id:retelling.id}]},index,chat,'阿明在北门修钟',out[0].length+1,limitedRefs);
    assert.deepEqual(limited,[out[0]]);
    assert.equal(limitedRefs.length,1);
    assert.equal(limitedRefs[0].text,limited[0]);
});

test('previewed recall enters earlier while retaining the two newest facts', async t => {
    const rows=installStore(t),chat=[],calls=[];
    const handler=async (role,payload)=>{
        if(role==='recall')return {picks:payload.query.includes('转述阿明')?[{id:'E1-0',original:true}]:[]};
        if(role==='delta')return EMPTY_DELTA;
        if(payload.parts.some(x=>x.text.includes('我昨天在北门修好了铜钟'))){
            return {events:[{title:'转述修钟',summary:'阿明向小岚转述修钟',kind:'听闻',place:'南城',
                people:['阿明'],knownBy:['小岚'],part:1,quote:'我昨天在北门修好了铜钟',priorId:'E1-0'}]};
        }
        return memoryFor(payload);
    };
    const model=async (role,config,key,payload)=>{
        calls.push({role,payload:structuredClone(payload)});
        return handler(role,payload);
    };
    const {context}=makeContext(chat);
    const engine=createEngine(context,()=>{},model);
    engine.config.activeScope=engine.current();
    for(const fact of PRIOR_FACTS)await runTurn(engine,chat,'继续行动。',fact.quote);
    await runTurn(engine,chat,'请转述阿明在北门修好铜钟的旧事。','阿明对小岚说：“我昨天在北门修好了铜钟。”');

    const memoryCalls=calls.filter(x=>x.role==='memory');
    const deltaCalls=calls.filter(x=>x.role==='delta');
    const earlier=memoryCalls.at(-1).payload.earlier;
    assert.equal(earlier.length,6);
    assert.ok(JSON.stringify(earlier).length<=800);
    assert.ok(earlier.some(x=>x.id==='E1-0'));
    assert.deepEqual(earlier.slice(-2).map(x=>x.id),['E13-0','E15-0']);
    assert.equal(earlier.some(x=>x.id==='E5-0'),false);
    assert.equal(Object.hasOwn(deltaCalls.at(-1).payload,'earlier'),false);
    const saved=rows.find(x=>x.floor===17).memory.events[0];
    assert.equal(saved.priorId,'E1-0');
    assert.equal(saved.priorQuote,'阿明在北门修好了铜钟。');
});

test('a recalled event dropped from the final preview is not prioritized', async t => {
    installStore(t);
    const chat=[],calls=[];
    const handler=async (role,payload)=>{
        if(role==='recall')return {picks:payload.query.includes('转述阿明')?[{id:'E1-0',original:true}]:[]};
        if(role==='delta'){
            const text=payload.parts.map(x=>x.text).join('\n');
            if(text.includes('阿明在院里收起木箱。')){
                return {sceneChanged:false,changes:[{type:'主角',name:'主角',field:'状态',value:'平稳',
                    quote:'阿明在院里收起木箱。'}],cast:[],inventory:[]};
            }
            return EMPTY_DELTA;
        }
        return memoryFor(payload);
    };
    const model=async (role,config,key,payload)=>{
        calls.push({role,payload:structuredClone(payload)});
        return handler(role,payload);
    };
    const {context}=makeContext(chat,{countTokens:async text=>text.includes('[#1 ')?1000:Math.ceil(text.length/4)});
    const engine=createEngine(context,()=>{},model);
    engine.config.activeScope=engine.current();
    for(const fact of PRIOR_FACTS)await runTurn(engine,chat,'继续行动。',fact.quote);
    chat.push({is_user:true,mes:'请转述阿明在北门修好铜钟的旧事。'});
    await engine.before(16,100,undefined,'normal');
    assert.match(engine.data.preview,/主角·状态 平稳/);
    assert.equal(engine.data.preview.includes('修好铜钟'),false);
    chat.push({is_user:false,mes:'阿明只简单应了一声。'});
    engine.receive(17,'normal');
    await engine.settle();

    const earlier=calls.filter(x=>x.role==='memory').at(-1).payload.earlier;
    assert.equal(earlier.length,6);
    assert.equal(earlier.some(x=>x.id==='E1-0'),false);
    assert.deepEqual(earlier.map(x=>x.id),['E5-0','E7-0','E9-0','E11-0','E13-0','E15-0']);
});

test('same-floor quote replacement makes an earlier preview reference unusable', async t => {
    const rows=installStore(t),chat=[],calls=[];
    const handler=async (role,payload)=>{
        if(role==='recall')return {picks:payload.query.includes('告诉小岚')?[{id:'E1-0',original:true}]:[]};
        if(role==='delta')return EMPTY_DELTA;
        if(payload.parts.some(x=>x.text.includes('我昨天在北门修好了铜钟'))){
            return {events:[{title:'转述修钟',summary:'阿明向小岚转述修钟',kind:'听闻',place:'南城',
                people:['阿明'],knownBy:['小岚'],part:1,quote:'我昨天在北门修好了铜钟',priorId:'E1-0'}]};
        }
        return memoryFor(payload);
    };
    const model=async (role,config,key,payload)=>{
        calls.push({role,payload:structuredClone(payload)});
        return handler(role,payload);
    };
    const {context}=makeContext(chat);
    const engine=createEngine(context,()=>{},model);
    engine.config.activeScope=engine.current();
    await runTurn(engine,chat,'继续行动。',PRIOR_FACTS[0].quote);
    chat.push({is_user:true,mes:'把修钟的事告诉小岚。'});
    await engine.before(2,8192,undefined,'normal');
    assert.ok(engine.data.preview.includes('阿明在北门修好了铜钟'));

    chat[1].mes='这一楼已经换成了别的正文。';
    chat.push({is_user:false,mes:'阿明对小岚说：“我昨天在北门修好了铜钟。”'});
    engine.receive(3,'normal');
    await engine.settle();

    const earlier=calls.filter(x=>x.role==='memory').at(-1).payload.earlier;
    assert.equal(earlier.some(x=>x.id==='E1-0'),false);
    const saved=rows.find(x=>x.floor===3).memory.events[0];
    assert.equal(Object.hasOwn(saved,'priorId'),false);
    assert.equal(Object.hasOwn(saved,'priorQuote'),false);
});

test('no-preview retry ranks earlier firsthand candidates but never auto-links them', async t => {
    const rows=installStore(t),chat=[],calls=[];
    let retrying=false;
    const handler=async (role,payload)=>{
        if(role==='recall')return {picks:[]};
        if(role==='delta')return EMPTY_DELTA;
        if(retrying){
            return {events:[{title:'听闻修钟',summary:'阿明向小岚提起修钟旧事',kind:'听闻',place:'北门',
                people:['阿明'],knownBy:['小岚'],part:1,quote:'阿明提起北门铜钟'}]};
        }
        return memoryFor(payload);
    };
    const model=async (role,config,key,payload)=>{
        calls.push({role,payload:structuredClone(payload)});
        return handler(role,payload);
    };
    const {context}=makeContext(chat);
    const engine=createEngine(context,()=>{},model);
    engine.config.activeScope=engine.current();
    const facts=[...PRIOR_FACTS.slice(0,7),
        {quote:'阿明提起北门铜钟，说修好后的钟声很稳。',title:'提起钟声',summary:'阿明提起北门铜钟',place:'北门',people:['阿明']},
        {quote:'小冬在渡口收起渔网。',title:'收渔网',summary:'小冬在渡口收起渔网',place:'渡口',people:['小冬']}
    ];
    for(const [index,fact] of facts.entries()){
        await runTurn(engine,chat,index===7?'回忆北门修钟的事。':'继续行动。',fact.quote);
    }
    retrying=true;
    await engine.retry(15,true);

    const memoryCalls=calls.filter(x=>x.role==='memory');
    const earlier=memoryCalls.at(-1).payload.earlier;
    assert.deepEqual(earlier.map(x=>x.id),['E1-0','E5-0','E7-0','E9-0','E11-0','E13-0']);
    assert.equal(earlier.some(x=>x.id==='E15-0'||x.id==='E17-0'),false);
    assert.equal(earlier.some(x=>x.id==='E3-0'),false);
    assert.ok(JSON.stringify(earlier).length<=800);
    const saved=rows.find(x=>x.floor===15).memory.events[0];
    assert.equal(saved.kind,'听闻');
    assert.equal(Object.hasOwn(saved,'priorId'),false);
    assert.equal(Object.hasOwn(saved,'priorQuote'),false);
});
