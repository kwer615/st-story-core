import test from 'node:test';
import assert from 'node:assert/strict';
import {project,describeState} from '../lib/ledger.js';
import {inventoryHtml} from '../lib/bag.js';
import {inventoryOf} from '../lib/inventory.js';
import {stateHtml} from '../lib/layout.js';
import {roster} from '../lib/people.js';
import {personSheet} from '../lib/person-dialog.js';
import {worldPage} from '../lib/sections.js';
import {stateManualEdit} from '../lib/revisions.js';
import {locateStory} from '../lib/timeline.js';
import {worldRows} from '../lib/recall.js';
import {evolutionInput} from '../lib/evolution.js';
import {detectCardEra} from '../lib/card-sync.js';
import {createEngine} from '../lib/engine.js';
import {openStore} from '../server/store.mjs';

test('Manual deletion removes people, top-level items, nested container items and world records cleanly per branch',async t=>{
    const rows=[
        {id:'a',parent:'',floor:2,version:1,
            memory:{events:[{title:'借工具',summary:'林夏借来铁盒',quote:'林夏把铁盒放在桌上。',kind:'亲历',people:['林夏'],knownBy:['林夏']}]},
            delta:{
                changes:[
                    {type:'场景',name:'场景',field:'时间',value:'魂导历14年5月21日',quote:'傍晚'},
                    {type:'场景',name:'场景',field:'地点',value:'明都·食堂',quote:'食堂'},
                    {type:'主角',name:'主角',field:'物品',value:'书包、铁盒（内含锉刀、铜片）、纸×3',quote:'铁盒'},
                    {type:'人物',name:'林夏',field:'在场',value:'是',quote:'林夏'},
                    {type:'人物',name:'林夏',field:'状态',value:'整理图纸',quote:'林夏'},
                    {type:'人物',name:'林夏',field:'物品',value:'图纸',quote:'林夏'},
                    {type:'人物',name:'周舟',field:'在场',value:'否',quote:'周舟'}
                ],
                itemNotes:[{owner:'主角',name:'书包',note:'旧帆布包'},{owner:'主角',name:'锉刀',note:'细齿钢锉'}],
                world:{floor:2,era:'D2',anchor:'',time:'魂导历14年5月21日',reasons:['梳理近况'],
                    people:[{name:'周舟',origin:2,stage:'推进中',goal:'找图纸',activity:'去库房翻找',basis:'S2-状态'}],
                    developments:[{subject:'食堂',progress:'晚饭高峰',basis:'F0'}]}
            }
        }
    ];
    const path=new Map([[2,'a']]);
    const initial=project(rows,path);
    assert.equal(roster(initial.state).length,2);
    assert.match(stateHtml(initial.state,'人物'),/data-remove-person="林夏"/);
    assert.match(personSheet(roster(initial.state)[0]),/data-remove-person="林夏"/);
    assert.match(inventoryHtml(initial.state),/data-remove-item=/);
    assert.match(worldPage(initial.active,'D2',initial.events),/data-remove-world="2"/);

    // 1. Delete nested item 锉刀, then top-level item 书包
    rows[0].memory.stateEdits=[
        stateManualEdit('removeItem',{owner:'主角',index:1,raw:'铁盒（内含锉刀、铜片）',name:'铁盒',childIndex:0,childRaw:'锉刀',childName:'锉刀'}),
        stateManualEdit('removeItem',{owner:'主角',index:0,raw:'书包',name:'书包'})
    ];
    const afterItems=project(rows,path);
    const bag=afterItems.state.find(r=>r.type==='主角'&&r.field==='物品');
    assert.equal(bag.value,'铁盒（内含铜片）、纸×3');
    assert.equal(bag.itemNotes,undefined);
    assert.doesNotMatch(inventoryHtml(afterItems.state),/书包|锉刀/);
    assert.match(inventoryHtml(afterItems.state),/铜片/);
    assert.doesNotMatch(describeState(afterItems.state,''),/书包|锉刀/);
    assert.ok(!JSON.stringify(inventoryOf(afterItems.state,'')).includes('书包'));

    // 2. Delete character 周舟 & 林夏 + world record
    rows[0].memory.stateEdits.push(
        stateManualEdit('removePerson',{name:'周舟'}),
        stateManualEdit('removeWorld',{floor:2})
    );
    const afterDel=project(rows,path);
    assert.deepEqual(roster(afterDel.state).map(p=>p.name),['林夏']);
    assert.doesNotMatch(describeState(afterDel.state,''),/周舟/);
    assert.equal(worldPage(afterDel.active,'D2',afterDel.events),'<p class="empty-inline">暂无世界动态</p>');

    // 3. Full engine + in-memory SQLite roundtrip for removePerson, removeItem, removeWorld
    const db=openStore(':memory:'),origFetch=globalThis.fetch;
    t.after(()=>{globalThis.fetch=origFetch;db.close();});
    globalThis.fetch=async(url,opts)=>{
        const req=JSON.parse(opts.body);
        if(url.endsWith('/read'))return Response.json(db.read(req.scope));
        if(url.endsWith('/write'))return Response.json(db.write(req));
        return Response.json({});
    };
    const chat=[{mes:'开局'},{is_user:true,mes:'看看背包'},{mes:'<douluo_scene time="魂导历14年5月21日" location="明都·食堂" weather="晴" stage="日常"/>林夏放下书包和图纸，周舟已离去。'}];
    const ctx={chatId:'del-test',chat,name2:'测试卡',extensionSettings:{st_story_core:{}},getRequestHeaders:()=>({}),setExtensionPrompt(){}};
    const engine=createEngine(()=>ctx,()=>{},async role=>role==='memory'
        ?{events:[{title:'日常',summary:'林夏放下书包',quote:'林夏放下书包和图纸',kind:'亲历',people:['林夏'],knownBy:['林夏'],part:1}]}
        :{changes:[{type:'人物',name:'林夏',field:'状态',value:'放下书包',quote:'林夏放下书包'}],
            cast:[{name:'林夏',presence:'是',quote:'林夏放下书包'},{name:'周舟',presence:'否',quote:'周舟已离去'}],
            inventory:[{owner:'主角',add:[{name:'铜尺',quantity:1,description:'刻度尺'}],quote:'林夏放下书包和图纸'}]});
    for(const r of ['memory','delta'])engine.config.profiles[r]={model:'mock',url:'https://fixture.invalid/v1'};
    engine.config.activeScope=engine.current();
    await engine.retry(2);
    assert.ok(roster(engine.data.state).some(p=>p.name==='周舟'));
    assert.ok(inventoryHtml(engine.data.state).includes('铜尺'));
    await engine.removeItem({owner:'主角',index:0,raw:'铜尺',name:'铜尺'});
    assert.doesNotMatch(inventoryHtml(engine.data.state),/铜尺/);
    await engine.removePerson('周舟');
    assert.ok(!roster(engine.data.state).some(p=>p.name==='周舟'));
    // Re-read from SQLite confirms persistence
    await engine.refresh();
    assert.ok(!roster(engine.data.state).some(p=>p.name==='周舟'));
    assert.doesNotMatch(inventoryHtml(engine.data.state),/铜尺/);
});

test('World dynamics matching blocks cross-calendar, stale-date, multi-city facility, macro-faction connects and uninitialized era drift',()=>{
    const world=worldRows({entries:[
        {comment:'D2|地点·白虎公爵府',content:'白虎公爵府位于星罗城附近。'},
        {comment:'D2|组织·星罗帝国',content:'星罗帝国依托白虎公爵镇守同日月帝国接壤的明斗山脉防线。'},
        {comment:'D2|剧情|001|初出',content:'1. (魂导历11年5月1日·星罗帝国官道) 霍雨浩启程。'},
        {comment:'D2|剧情|018|森战',content:'1. (魂导历12年9月2日·星斗大森林) 霍雨浩大战银英兽。'},
        {comment:'D3|组织·传灵塔',content:'传灵塔总部设于史莱克城外、紧邻星斗大森林，全国有十八座分塔，各地分塔如傲来城与明都均设联络点。'},
        {comment:'D3|地点·傲来城',content:'傲来城是东海沿岸小城。'},
        {comment:'D3|地点·明都',content:'明都是联邦首都，传灵塔亦在明都设有联络代表与分部。'},
        {comment:'D3|剧情|004|魂灵',content:'1. (联邦历9年3月1日·傲来城) 唐舞麟攒钱准备买魂灵。\n2. (联邦历9年3月1日·传灵塔) 传灵师帮唐舞麟抽取草蛇魂灵。'},
        {comment:'D3|剧情|033|入堂',content:'1. (联邦历14年5月17日·史莱克学院) 唐舞麟通过考验。'},
        {comment:'D1|剧情|001|开端',content:'1. (斗魂历6年4月1日·圣魂村·前世回溯) 唐三跳崖。\n2. (斗魂历6年4月1日·圣魂村) 唐三打铁。'}
    ]},'D3');

    // 1. Cross-calendar: 魂导历 must NEVER match 联邦历 nodes
    assert.equal(locateStory(world,{时间:'魂导历14年5月21日',地点:'明都·学院'}).calendar,null);

    // 2. Multi-city facility: 明都·传灵塔总部 must NOT match 傲来城's 传灵塔 node
    const mingduTower=locateStory(world,{时间:'联邦历9年3月1日',地点:'明都·传灵塔总部'});
    assert.equal(mingduTower.current,null);
    assert.equal(mingduTower.background,null);

    // 3. Stale dates: 272 days ago off-site or 160 days ago same-site must NOT attach as active anchor
    const d2World=worldRows({entries:[
        {comment:'D2|剧情|018|森战',content:'1. (魂导历12年9月2日·星斗大森林) 霍雨浩大战银英兽。'}
    ]},'D2');
    const staleState=[{type:'场景',field:'时间',value:'魂导历13年6月1日'},{type:'场景',field:'地点',value:'明都·明德堂'}];
    assert.equal(locateStory(d2World,{时间:'魂导历13年6月1日',地点:'明都·明德堂'}).calendar,null);
    assert.equal(evolutionInput({previous:staleState,state:staleState,events:[],active:[],changes:[],world:d2World,era:'D2',body:'',floor:2})?.anchor||'', '');

    // 4. Prologue node (前世回溯) does not block day-1 real scene
    const d1World=worldRows({entries:[
        {comment:'D1|剧情|001|开端',content:'1. (斗魂历6年4月1日·圣魂村·前世回溯) 唐三跳崖。\n2. (斗魂历6年4月1日·圣魂村) 唐三打铁。'}
    ]},'D1');
    assert.equal(locateStory(d1World,{时间:'斗魂历6年4月1日',地点:'圣魂村'}).current?.code,'D1·001#2');

    // 5. Uninitialized douluo_state (default D3) never masks actual <douluo_scene time="魂导历...">
    assert.equal(detectCardEra({
        name2:'四时长卷',
        chatMetadata:{variables:{douluo_state:{era:'D3',uninitialized:true}}},
        chat:[{mes:'<douluo_scene time="魂导历14年5月21日" location="明都"/>'}]
    }),'D2');

    // 6. Substring character names (古月 vs 古月娜) do not collide in offstageRoute / characterHistory
    const nameWorld=worldRows({entries:[
        {comment:'D3|人物·古月',content:'性格：外冷内热。'},
        {comment:'D3|人物·古月娜',content:'性格：银龙王威严。'},
        {comment:'D3|剧情|010|会面',content:'1. (联邦历10年5月1日·史莱克城) 古月娜现身议事。'}
    ]},'D3');
    const st=[
        {type:'场景',field:'时间',value:'联邦历10年5月2日'},
        {type:'场景',field:'地点',value:'东海城'},
        {type:'人物',name:'古月',field:'在场',value:'否',floor:4},
        {type:'人物',name:'古月',field:'状态',value:'冥想',floor:4}
    ];
    const plan=evolutionInput({previous:st,state:st,events:[],active:[],changes:[],world:nameWorld,era:'D3',body:'',floor:5});
    assert.equal(plan.actors[0].name,'古月');
    assert.equal(plan.actors[0].background,undefined);
    assert.doesNotMatch(plan.actors[0].profile||'',/银龙王/);
});
