import test from 'node:test';
import assert from 'node:assert/strict';
import {cardTemplate,saveTemplate,templateSource,defaultTemplate,parseTemplate} from '../lib/card-template.js';
import {cardRuntime} from '../lib/card-runtime.js';
import {linkedSearch} from '../lib/template-definition.js';
import {stateResult,project,segments,describeState,contextState} from '../lib/ledger.js';
import {stateHtml} from '../lib/layout.js';
import {personSheet} from '../lib/person-dialog.js';
import {inventoryHtml} from '../lib/bag.js';
import {channelFrame,channelResult} from '../lib/kcat.js';
import {taskPrompt} from '../lib/task-prompts.js';
import {authorInput,draftFrom} from '../lib/template-author.js';
import {createEngine} from '../lib/engine.js';
import {summarizeState} from '../lib/quick.js';
import {entriesOf,projectBook} from '../lib/library.js';

const def={version:2,name:'雾港',worldview:'两次潮汐算一天',inventory:'船票上船后剪角',relations:'引航员只知自己负责的航段',
    fields:[{id:'ship',target:'player',group:'船队',name:'船只',display:'tree',history:true,persistent:true,quick:true},
        {id:'meter',target:'people',group:'值守',name:'专注',display:'meter',max:120,unit:'点'},
        {target:'items',group:'保管',name:'油量',unit:'升',display:'number'},
        {target:'world',group:'港口',name:'戒严令'}],
    layout:[{target:'player',group:'当前位置',name:'位置',label:'停泊处',history:true},{target:'player',name:'备注',group:'备注',hidden:true}],
    links:[{terms:['灯塔','领航'],seek:'上次抛锚时的信号与潮位'}],
    prompts:{recall:'核对船号',delta:'先更新潮位',world:'码头的消息延迟传递',memory:'记录航线'}};
const t=parseTemplate(def);
const ctx=()=>({characters:[{avatar:'a.png',name:'雾港',data:{extensions:{story_template:t}}},
    {avatar:'b.png',name:'城市书店',data:{character_book:{name:'斗罗大陆',entries:[{comment:'D3|剧情|010|书目',content:'书名'}]}}},
    {avatar:'c.png',data:{extensions:{story_template:{version:9}}}}],
    characterId:0,chatId:'chat',chat:[],extensionSettings:{},setExtensionPrompt(){},saveSettingsDebounced(){}});
const record=(floor,delta)=>({id:'r'+floor,floor,delta});
const snapshot=rows=>project(rows,new Map(rows.map(r=>[r.floor,r.id])));
const quote='船长在港口修好了飞鱼号的桅杆。';
const facet=(path,value,extra)=>({target:'player',group:'船队',name:'船只',path,value,quote,...extra});
const delta=(facets,changes=[])=>stateResult({facets,changes},segments(quote+'雨燕号的桅杆是冷杉木。'),{},[],{template:t,state:[],seed:[]});

test('embedded templates are passive, per card and not keyed by chat name; a local copy wins until reset',()=>{
    const c=ctx(),cfg={};
    assert.deepEqual(cardTemplate(c,cfg),t);
    saveTemplate(c,cfg,'a.png',{...t,name:'本地'});
    c.characters[0].data.extensions.story_template={...t,name:'新版'};
    c.chatId='branch';
    assert.equal(templateSource(c,cfg).value.name,'本地');
    saveTemplate(c,cfg,'a.png',null);
    assert.equal(cardTemplate(c,cfg).name,'新版');
    c.characterId=1;
    assert.deepEqual(cardTemplate(c,cfg),defaultTemplate());
    assert.equal(cardRuntime(()=>c,()=>c.chatId,cfg).use().era(),'');
    c.characterId=2;
    assert.equal(templateSource(c,cfg).invalid,true);
    assert.equal(cardTemplate(c,cfg).base,'generic');
    c.characterId=0;c.groupId='g';
    assert.equal(cardTemplate(c,cfg).name,'通用');
});
test('malformed or executable metadata cannot provide code, CSS or invalid identifiers',()=>{
    assert.deepEqual(parseTemplate({...t,script:'x',url:'private',status:{},secret:'y'}),t);
    for(const change of [{color:'red;padding:3px'}, {links:[{terms:[],seek:'x'}]},
        {layout:[{...def.layout[0],display:'tree'}]}, {fields:[{...def.fields[0],display:'meter',min:3,max:2}]},
        {fields:[...t.fields,{...t.fields[0],name:'另一艘'}]},{fields:[{...t.fields[1],id:'<script>'}]}])
        assert.throws(()=>parseTemplate({...def,...change}));
});
test('generic books keep their own entry names even with a volume-like prefix',()=>{
    const b=ctx().characters[1].data.character_book;
    const row=[...entriesOf(b,false).values()][0];
    assert.equal(row.kind,'条目');assert.equal(row.era,'');
    assert.equal(projectBook(b,[{id:row.id,active:'a',versions:[{name:'a',text:'改'}]}],false).entries[0].content,'改');
});
test('world rules reach the proper channels, with independent association hints',()=>{
    assert.deepEqual(linkedSearch(t,'向灯塔打信号'),['上次抛锚时的信号与潮位']);
    assert.deepEqual(linkedSearch(t,'街边喝茶'),[]);
    for(const role of ['recall','memory','world','delta']){
        const prompt=taskPrompt(role,t);
        assert.ok(prompt.includes(t.worldview));
        assert.equal(prompt.includes(t.inventory),role==='delta');
        assert.equal(prompt.includes(t.relations),role==='world'||role==='delta');
        assert.equal(prompt.includes('戒严令'),role==='world');
        const out=JSON.stringify(channelFrame(role,'required',prompt,{},{template:t}));
        assert.doesNotMatch(out,/魂环|武魂|斗罗|斗铠|playerSkills|D3·|魂力/);
        if(role==='delta')assert.match(out,/对象路径/);
    }
});
test('branch-safe named children, distinct updates and deletions keep old evidence',()=>{
    const first=record(2,delta([facet('飞鱼号 > 桅杆','折断'),facet('雨燕号 > 桅杆','冷杉木',{quote:'雨燕号的桅杆是冷杉木。'}),facet('没有证据','无',{quote:'写错了'})]));
    const second=record(4,delta([facet('飞鱼号>桅杆','修好')]));
    const third=record(6,delta([facet('飞鱼号 > 桅杆','修好',{remove:true})]));
    const a=snapshot([first,second]),b=snapshot([first,second,third]);
    assert.equal(a.state.length,2);
    assert.equal(b.state.length,1);
    assert.equal(b.state[0].cardPath,'雨燕号 > 桅杆');
    assert.equal(contextState(a.state,true).length,2);
    assert.match(describeState(a.state),/飞鱼号.*修好/);
    const html=stateHtml(a.state,'主角','水手',t,a.active);
    assert.match(html,/飞鱼号/);assert.match(html,/折断/);assert.match(html,/修好/);
    assert.doesNotMatch(stateHtml(b.state,'主角','水手',t,b.active),/飞鱼号/);
    assert.match(summarizeState(a.state,t).lead,/桅杆/);
    assert.equal(snapshot([first]).state[0].value,'折断');
});
test('renamed fields do not lose their current value, group, history, or redirect to another person',()=>{
    const r=record(2,delta([facet('飞鱼号 > 船帆','收好')]));
    const rename=parseTemplate({...def,fields:[{...def.fields[0],group:'航运',name:'航船'}]});
    const a=snapshot([r]);
    assert.match(stateHtml(a.state,'主角','水手',rename,a.active),/航运/);
    const edited=stateResult({changes:[],facets:[{...facet('飞鱼号 > 船帆','升起'),group:'航运',name:'航船'}]},segments(quote),{},[],{template:rename});
    const b=snapshot([r,record(4,edited)]);
    assert.equal(b.state.length,1);
    assert.match(stateHtml(b.state,'主角','水手',rename,b.active),/收好/);
    const person={name:'甲',items:[{type:'人物',name:'甲',field:'值守 · 专注',cardGroup:'值守',cardLabel:'专注',value:'75'}]};
    const html=personSheet(person,null,null,[],t);
    assert.match(html,/<meter[^>]*max="120"/);assert.match(html,/75 点/);
    assert.doesNotMatch(html,/未记录|修炼|武魂/);
    const bag=inventoryHtml([{type:'主角',name:'主角',field:'物品',value:'油壶',cardDetails:[{item:'油壶',group:'保管',name:'油量',value:'8'}]}],t);
    assert.match(bag,/8 升/);
});
test('native layout aliases only change the view; history is escaped and does not read other branches',()=>{
    const rows=['<港口>','浮桥'].map((value,i)=>record(2+i*2,delta([],[
        {type:'主角',name:'主角',field:'位置',value,quote},{type:'主角',name:'主角',field:'备注',value:'不展示',quote}])));
    const active=snapshot(rows);
    const html=stateHtml(active.state,'主角','船长',t,active.active);
    assert.match(html,/停泊处/);assert.match(html,/&lt;港口&gt;/);assert.doesNotMatch(html,/<港口>|不展示/);
    assert.match(describeState(active.state),/不展示/);
});
test('AI draft uses only the chosen card and setting excerpts; no conversations, imported text, secrets or auto-save',async()=>{
    const c=ctx();c.characters[0].data.description='雾港弃船';
    c.chat=[{mes:'不可发送的旧聊天'}];
    const a=authorInput(c,{entries:[{content:'航线规则'},{storyPersonal:true,content:'私人条目'},{disable:true,content:'禁用'}],novelLibrary:{books:['原著内容']}},[]);
    assert.match(JSON.stringify(a),/航线规则/);assert.doesNotMatch(JSON.stringify(a),/私人条目|禁用|原著内容|旧聊天/);
    const input={fields:[{target:'people',group:'登记',name:'证件',description:'见到证件才登记'}],name:'船港'};
    const frame=channelFrame('author','required',taskPrompt('author',null),a,{template:null});
    assert.ok(frame.tools?.length);
    const result=channelResult('author','json',{content:JSON.stringify(input)},null);
    assert.equal(draftFrom(result,[]).name,'船港');
    const cfg=c.extensionSettings.st_story_core={profiles:{delta:{model:'fixture',url:'http://localhost/v1'}}};
    let runs=0;
    const engine=createEngine(()=>c,()=>{},async(role,config,key,payload)=>{
        assert.equal(role,'author');assert.equal(config.model,'fixture');
        assert.doesNotMatch(JSON.stringify(payload),/旧聊天/);runs++;return input;
    });
    try{
        assert.equal((await engine.authorTemplate([])).name,'船港');
        assert.equal(runs,1);assert.equal(cfg.cardTemplates,undefined);
    }finally{engine.stop();}
});

test('card currency, food and time limits are stored in the turn itself',()=>{
    const spec=parseTemplate({...def,items:{currency:['渡币'],keep:['契约盒'],foodDays:2,temporaryDays:5}});
    const text='我收好两块面包、契约盒、票根和十二枚渡币。';
    const raw={changes:[],inventory:[{owner:'主角',add:[
        {name:'面包',quantity:2,kind:'食物'},{name:'契约盒',kind:'临时'},
        {name:'票根',kind:'临时'},{name:'渡币',quantity:12}],quote:text}]};
    const out=stateResult(raw,segments(text),{},[],{template:spec,state:[],seed:[]});
    assert.doesNotMatch(out.changes[0].value,/渡币/);
    assert.equal(out.itemLife.find(r=>r.label.includes('面包')).expiresDays,2);
    assert.equal(out.itemLife.find(r=>r.label==='契约盒').kind,'常备');
    assert.equal(out.itemLife.find(r=>r.label==='票根').expiresDays,5);
    assert.throws(()=>parseTemplate({...t,items:{temporaryDays:-2}}));
});
test('template matches only add grounded evidence as background, not an event or primary match',async()=>{
    const {linkTerms}=await import('../lib/template-definition.js');
    const {relatedEvidence}=await import('../lib/turn-recall.js');
    const terms=linkTerms(t,'看灯塔');
    assert.deepEqual(terms,['领航']);
    const archive={find(){return [{floor:2,part:1,offset:0,id:'test',quote:'领航员吹了一声哨子。'},{floor:4,quote:'无关的句子'}];}};
    const items=relatedEvidence(terms,archive);
    assert.equal(items.length,1);assert.equal(items[0].background,true);
    assert.equal(items[0].quote,'领航员吹了一声哨子。');
});
