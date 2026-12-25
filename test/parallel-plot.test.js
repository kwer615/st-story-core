import assert from 'node:assert/strict';
import test from 'node:test';
import {worldRows,candidates,materialize} from '../lib/recall.js';
import {evolutionInput,acceptWorld,worldHints} from '../lib/evolution.js';
import {locateStory} from '../lib/timeline.js';
import {storyDays} from '../lib/story-days.js';

const book=worldRows({entries:[
 {comment:'D2|地点·石城',content:'石城包括南港和钟楼学院。'},
 {comment:'D2|组织·南港',content:'南港的管理机构设在钟楼学院。'},
 {comment:'D2|剧情|005|起航',content:'1. (历8年2月1日·钟楼学院) 院长批准船队试航。\n2. (历8年4月3日·南港) 老船长安排试航。桅杆被风吹折，港口关闭。'},
 {comment:'D2|剧情|006|救援',content:'1. (历8年4月4日·山村) 救援队找到了钥匙。'},
 {comment:'D3|剧情|007|错时',content:'1. (历8年4月3日·钟楼学院) 另一个朝代。'}
]},'D2');
const place='石城·钟楼学院的食堂';
test('On a day with a distant main scene, preserve adjacent local context without moving the player or predicting outcomes',()=>{
 const local=worldRows({entries:[
    {comment:'D2|地点·石城',content:'石城有北港和学院。'},
    {comment:'D2|剧情|001|来信',content:[
        '1. (历8年4月2日·北港) 老信使留下一只木箱。',
        '2. (历8年4月2日·外海) 海船起航。',
        '3. (历8年4月3日·学院) 学院举行开学典礼。',
        '4. (历8年4月4日·北港) 信使打开箱子，找出钥匙。'
    ].join('\n')},
    {comment:'D3|剧情|001|异代',content:'1. (历8年4月2日·北港) 机甲入港。'}
 ]},'D2');
 const scene=state('石城·北港内仓库');
 const preview=rows=>candidates([],local,'看看四周。','',rows);
 const idx=preview(scene);
 const content=menu=>materialize({picks:[]},menu,[],'看看四周。').join('\n');
 assert.equal(idx.route.calendar.code,'D2·001#3');
 assert.equal(idx.route.current,null);
 assert.match(content(idx),/老信使留下一只木箱/);
 assert.match(content(idx),/开学典礼/);
 assert.doesNotMatch(content(idx),/海船|找出钥匙|机甲/);
 const plan=evolutionInput({previous:scene,state:scene,world:local,active:[],events:[],changes:[],era:'D2',body:''});
 assert.equal(plan.anchor,'D2·001#3');
 assert.ok(plan.canon.some(x=>x.id==='D2·001#1'));
 idx.route.finished=new Set(['D2·001#1']);
 assert.doesNotMatch(content(idx),/木箱/);
 for(const rows of [state('外城'),[...scene,{type:'场景',field:'剧情编号',value:'支线'}],state('石城·北港','历8年4月1日')])
    assert.doesNotMatch(content(preview(rows)),/木箱/);
});
test('A local lead across a longer interval needs the same site on both sides, not an unrelated old scene',()=>{
 const make=site=>worldRows({entries:[{comment:'D2|剧情|009|航海',content:[
   '1. (历8年4月1日·村口) 村长托人送信。',
   '2. (历8年4月5日·外港) 渔民出海。',
   '3. (历8年4月8日·'+site+') 发现了失踪的船。'
 ].join('\n')}]},'D2');
 const rows=state('村口树下','历8年4月5日');
 const view=world=>materialize({picks:[]},candidates([],world,'看看。','',rows),[],'').join('');
 assert.match(view(make('村口')),/村长托人送信/);
 assert.doesNotMatch(view(make('村口')),/发现了失踪|4月8日/);
 assert.doesNotMatch(view(make('山村')),/村长托人送信/);
 const tied=make('村口');
 tied[0].nodes.push({...tied[0].nodes[0],node:4,text:'两人走散。'});
 assert.doesNotMatch(view(tied),/村长托人送信|两人走散/);
});
const state=(地点=place,时间='历8年4月3日')=>[{type:'场景',field:'时间',value:时间},{type:'场景',field:'地点',value:地点}];
test('The offstage opening waits for its cast to leave, while unrelated local stories and later departure still work',()=>{
 const arrival={type:'人物',name:'老船长',field:'在场',value:'是',floor:8};
 const rows=[...state('荒野'),arrival];
 const run=(state,active=[],changes=[],floor=8)=>evolutionInput({world:book,previous:rows,state,active,events:[],changes,floor,era:'D2',body:''});
 const input=run(rows);
 assert.equal(input.arc,undefined);
 assert.deepEqual(input.waitingFor,['老船长']);
 assert.ok(!input.canon.some(x=>x.text.includes('港口关闭')));
 const basis='D2·005#2',progress='港口已关闭';
 const w=acceptWorld({people:[],plot:{basis,step:2,stage:'结束',progress},developments:[{basis,subject:'南港',progress}]},input,8);
 assert.equal(w.developments.length,0);
 const left={...arrival,value:'否',floor:10};
 const after=run([...state('荒野'),left],[{floor:8,delta:{world:w,changes:rows}}],[left],10);
 assert.equal(after.arc.anchor,basis);
 assert.ok(!after.arc.last);
 assert.equal(run([...state('南港'),arrival]).arc.anchor,basis);
 assert.equal(run([...state('荒野'),{...arrival,name:'小林'}]).arc.anchor,basis);
});
test('One remote story schedules its cast once, without replaying earlier side tasks or suppressing other people',()=>{
 const away=name=>[{type:'人物',name,field:'在场',value:'否',floor:1},{type:'人物',name,field:'状态',value:'修风筝',floor:1}];
 const rows=[...state('荒野'),...away('老船长'),...away('林师傅')];
 const former={floor:2,era:'D2',anchor:'',through:[],developments:[],people:[{name:'老船长',activity:'院里修风筝'}]};
 const active=[{floor:2,delta:{world:former,changes:rows}}];
 const run=(state=rows)=>evolutionInput({state,previous:rows,world:book,era:'D2',changes:[],active,events:[],floor:4,body:''});
 const now=run();
 assert.deepEqual(now.actors.map(a=>a.name),['林师傅']);
 assert.equal(now.arc.anchor,'D2·005#2');
 const route=locateStory(book,{时间:'历8年4月3日',地点:'荒野'});
 assert.deepEqual(worldHints(active,'D2',rows,'去找老船长。',route,book,[]),[]);
 // A source can refer to the other passenger by pronoun. Once the
 // planner identifies them in this journey, keep a single whereabouts.
 const plot={basis:now.anchor,stage:'推进',step:1,progress:'老船长带林师傅乘船出港。'};
 const side={name:'林师傅',basis:now.actors[0].evidence[0].id,activity:'正在小院修风筝',goal:'补好风筝',stage:'推进中'};
 const sideHistory={...former,people:[side]};
 const answer=acceptWorld({people:[side],plot,developments:[]},now,4);
 assert.equal(answer.people.length,0);
 assert.equal(answer.developments[0].progress,plot.progress);
 const both=[{floor:2,delta:{world:sideHistory}},{floor:4,delta:{world:answer}}];
 assert.deepEqual(worldHints(both,'D2',rows,'去找林师傅。',route,book,[]),[]);
 assert.equal(acceptWorld({people:[side],plot:{...plot,basis:'invalid'},developments:[]},now,4).people.length,1);
 const next=run([...state('荒野','历8年4月4日'),...away('老船长')]);
 assert.ok(next.actors.some(a=>a.name==='老船长'));
});
test('The world calendar can advance across locations without teleporting the player or leaking the outcome',()=>{
 const menu=candidates([],book,'吃完饭再回去。','',state());
 assert.equal(menu.route.current,null);
 assert.equal(menu.route.background.code,'D2·005#2');
 const text=materialize({picks:[]},menu,[],'').join('\n');
 assert.match(text,/原著异地动向 D2·005#2/);
 assert.match(text,/老船长安排试航/);
 assert.doesNotMatch(text,/桅杆|钥匙|另一个朝代/);
 const remote=state('荒野');
 const input=evolutionInput({world:book,previous:remote,state:remote,active:[],events:[],changes:[],era:'D2',body:''});
 assert.equal(input.anchor,'D2·005#2');
 assert.equal(input.scene.地点,'荒野');
 assert.ok(input.canon.some(n=>n.text.includes('港口关闭')));
 const isolated=candidates([],book,'到处看看。','',remote);
 assert.equal(isolated.pin,null);
 assert.deepEqual(materialize({picks:[{id:menu.pin.id,node:2}]},isolated,[],''),[]);
 assert.equal(locateStory(book,{地点:place,时间:'历8年4月3日',剧情编号:'支线'}).background,undefined);
});
test('An unrelated local move keeps the validated same-day offstage arc private',()=>{
 const extra={plot:'D2·005b',nodes:[{node:1,where:'历8年4月3日·山顶',text:'巡山人点起火把。'}]};
 const world=[...book,extra];
 const before=state('南港'),remote=state('远方田野');
 const previous=evolutionInput({world,previous:before,state:before,active:[],events:[],changes:[],era:'D2',body:''});
 const plot={basis:previous.anchor,step:1,stage:'推进',progress:'试航尚未结束',signal:'码头有人等待'};
 const result=acceptWorld({people:[],developments:[],plot},previous,2);
 const row=w=>({floor:w.floor,delta:{changes:before,world:w}});
 const active=[row(result)];
 const run=(scene=remote,history=active)=>evolutionInput({world,previous:remote,state:scene,active:history,events:[],
     changes:[{type:'人物',name:'路人甲',field:'在场',value:'否',quote:'告别'}],era:'D2',body:'在田里喝茶。',floor:6});
 const continuation=run();
 assert.equal(continuation.anchor,plot.basis);
 assert.equal(continuation.arc.last.progress,plot.progress);
 assert.equal(continuation.proximity,'无已知联系');
 assert.equal(continuation.scene.地点,'远方田野');
 assert.equal(run(state('山顶')).anchor,extra.plot+'#1');
 assert.equal(run([...remote,{type:'场景',field:'剧情编号',value:'支线'}]).anchor,'');
 assert.equal(run(state('远方田野','历8年4月4日')).anchor,'D2·006#1');
 assert.equal(run(remote,[]).anchor,'');
 assert.equal(run(remote,[row({...result,era:'D3'})]).anchor,'');
 const replaced={...result,developments:result.developments.map(d=>({...d,source:'改版旧资料。'}))};
 assert.equal(run(remote,[row(replaced)]).anchor,'');
 assert.deepEqual(worldHints(active,'D2',remote,'看麦田',locateStory(world,{地点:'远方田野',时间:'历8年4月3日'}),world,[]),[]);
});
test('Only the observable consequence of a connected offstage arc reaches the narrator',()=>{
 const rows=state(),input=evolutionInput({world:book,previous:rows,state:rows,active:[],events:[],changes:[],era:'D2',body:''});
 assert.equal(input.proximity,'相关地点');
 const d={subject:'南港',progress:'船上有间谍',condition:'核查舱室',signal:'校工接到封港通知，改送陆路。'};
 const w=acceptWorld({people:[],developments:[{...d,basis:input.anchor}]},input,8);
 const active=[{floor:8,delta:{world:w}}];
 const hints=place=>worldHints(active,'D2',rows,'我去问问南港的情况。',locateStory(book,{地点:place,时间:'历8年4月3日'}));
 assert.match(hints('石城·钟楼学院').join(''),/改送陆路/);
 assert.doesNotMatch(hints('石城·钟楼学院').join(''),/间谍|舱室/);
 assert.deepEqual(hints('远方雪山'),[]);
 // Uncommitted retries see the same hint. A later completed turn owns the scene,
 // while returning to the original branch restores the original cue.
 const local=locateStory(book,{地点:'石城·钟楼学院',时间:'历8年4月3日'});
 const next=[...active,{floor:10,memory:{events:[]},delta:{changes:[]}}];
 assert.deepEqual(worldHints(next,'D2',rows,'我去问问南港的情况。',local),[]);
 assert.match(hints('石城·钟楼学院').join(''),/改送陆路/);
 assert.equal(w.developments[0].signal,d.signal);
 assert.deepEqual(worldHints(active,'D2',rows,'我在南港。',{side:true}),[]);
});
test('Shared location passes the public cue once and retains progress through a quiet turn',()=>{
 const rows=state('南港'),input=evolutionInput({world:book,previous:rows,state:rows,active:[],events:[],changes:[],era:'D2',body:''});
 assert.equal(input.proximity,'同一地点');
 const dev={subject:'巡船',basis:input.anchor,progress:'秘密换岗',signal:'码头亮起灯。'};
 const w=acceptWorld({people:[],developments:[dev]},input,2);
 const active=[{floor:2,delta:{world:w}}];
 const local=locateStory(book,{地点:'南港',时间:'历8年4月3日'});
 const hints=()=>worldHints(active,'D2',rows,'去看巡船',local).join('');
 assert.match(hints(),/亮起灯/);assert.doesNotMatch(hints(),/秘密/);
 active.push({floor:4,delta:{world:{...w,floor:4,developments:[]}}});
 assert.equal(hints(),'');
 const again=evolutionInput({world:book,previous:rows,state:rows,active,events:[],changes:[{type:'人物',name:'旅人',field:'在场',value:'否'}],era:'D2',body:''});
 assert.equal(again.ongoing[0].progress,dev.progress);
});
test('An ambient location or organization does not carry its later history into the current scene',()=>{
 const entries=[
     {comment:'D2|地点·湖城',content:'湖城在海边。\n\n多年后湖城被淹没。'},
     {comment:'D2|组织·船会',content:'船会负责发证。\n\n船会最后被旧王解散。'},
     {comment:'D2|基础设定·自动机',content:'自动机由发条驱动。\n\n更换齿轮时注意卡簧位置。'}
 ];
 const catalog=worldRows({entries},'D2');
 const menu=candidates([],catalog,'去船会修自动机','',state('湖城'));
 const text=materialize({picks:[]},menu,[],'去船会修自动机').join('\n');
 assert.match(text,/湖城在海边/);
 assert.match(text,/船会负责发证/);
 assert.match(text,/注意卡簧/);
 assert.doesNotMatch(text,/淹没|解散/);
 assert.match(entries[0].content,/淹没/);
});
test('Only a narrated change of date advances the reference at send time',()=>{
 const old=state(place,'历8年2月6日');
 const route=q=>candidates([],book,q,'',old);
 assert.equal(route('转眼到了4月3日，我照常去学院上课。').pin.node,2);
 for(const q of ['“到了4月3日，我们还能去吗？”','我打算4月3日去南港。','等到了4月3日再去。','听说4月3日要试航。'])assert.equal(route(q).pin.node,1);
 assert.equal(old[0].value,'历8年2月6日');
});
test('Written Chinese dates select the same chapter before and after scene commit',()=>{
 const old=state(place,'历8年2月6日');
 const route=(q,s=old)=>candidates([],book,q,'',s).route.calendar?.code;
 const next=route('转眼到了4月3日，我照常去学院。');
 assert.equal(next,'D2·005#2');
 for(const stamp of ['四月三日','4月三号','八年四月3日']){
    assert.equal(route('这几天我照常上课。转眼到了'+stamp+'清晨，我出门了。'),next);
 }
 assert.equal(route('吃完再去。',state(place,'历八年四月三日')),next);
 for(const q of ['“到了四月三日，我们还能去吗？”','等到了四月三日再去。','到了四月三日再去。','到了四月三十一日。','一晃到了去年。','转眼到了七年四月三日。'])assert.equal(route(q),'D2·005#1');
 assert.equal(old[0].value,'历8年2月6日');
});
test('A named branch calendar distinguishes a current event from an earlier one',()=>{
 const old=state(place,'航海历8年4月3日');
 const preview=q=>candidates([],book,q,'',old).route;
 const route=q=>preview(q).calendar;
 assert.deepEqual(preview('又过三天，到了航海历8年4月6日下午，我去港口。').transition,{from:'航海历8年4月3日',to:'航海历8年4月6日 下午'});
 assert.equal(preview('我打算航海历8年4月6日出门。').transition,undefined);
 assert.equal(route('又过三天，到了航海历8年4月6日下午，我去港口。').code,'D2·006#1');
 assert.equal(route('转眼到了航海历八年四月六日。').distance,2);
 assert.equal(route('到了旧历八年四月六日。').distance,0);
 assert.equal(route('我说：“到了航海历八年四月六日。”').distance,0);
 assert.equal(route('到了航海历八年四月六日再走。').distance,0);
});
test('Consequences at the end of a long event reach both narration and the world planner',()=>{
 const story=worldRows({entries:[{comment:'D2|剧情|005|修港',content:'1. (历8年4月3日·南港) '+ '港口正在清淤。'.repeat(80)+'船闸本月关闭。'}]},'D2');
 const saved=state('南港','历8年4月6日');
 const menu=candidates([],story,'我走到堤坝边。','',saved);
 assert.ok(materialize({picks:[]},menu,[],'我走到堤坝边。').some(t=>t.includes('船闸本月关闭。')));
 const plan=evolutionInput({previous:saved,state:saved,events:[],active:[],changes:[],world:story,era:'D2',body:''});
 assert.ok(plan.canon.at(-1).text.endsWith('船闸本月关闭。'));
});
test('Offscreen clocks and supplies count written and numeric dates on a single calendar',()=>{
 const days=storyDays();
 assert.equal(days('历十四年九月五日'),0);
 assert.equal(days('历14年9月8日'),3);
 assert.equal(days('九月二十一号傍晚'),16);
 assert.equal(days('九月三十一日'),16);
 assert.equal(days('九月十七日'),16);
 assert.equal(days('两天后'),18);
 const years=storyDays();
 years('二〇二四年十二月三十一日');
 assert.equal(years('2025年1月1日'),1);
});

