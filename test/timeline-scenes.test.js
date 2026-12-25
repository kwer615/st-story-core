import test from 'node:test';
import assert from 'node:assert/strict';
import {worldRows,candidates,materialize} from '../lib/recall.js';
import {locateStory,storyPreview} from '../lib/timeline.js';
import {calendarEra} from '../lib/card-sync.js';
import {project} from '../lib/ledger.js';
import {sceneTime} from '../lib/story-days.js';
import {evolutionInput} from '../lib/evolution.js';

const world=worldRows({entries:[
    {comment:'D1|剧情|001|灯会',enabled:false,content:[
        '1. (历8年3月1日·灯城·码头·清晨) 船夫整理缆绳。',
        '2. (历8年3月1日·灯城·西门·上午) 青年给门卫递信。',
        '3. (历8年3月1日·灯城·广场·上午) **表演开始**',
        '4. (历8年3月1日·灯城·广场·上午) 杂技团正在铺地毯。演员入场。',
        '5. (历8年3月1日·灯城·广场·上午) 老船长参加游行。孩子们挥手。',
        '6. (历8年3月1日·灯城·广场·晚上) 小船员点燃烟花。',
        '7. (历8年3月2日·东岛·清晨) 渔民出发。'
    ].join('\n')},
    {comment:'D2|剧情|001|新城',content:'1. (历8年3月1日·灯城·广场·上午) 电车进站。'}
]},'D1',true);
const state=s=>Object.entries(s).map(([field,value])=>({type:'场景',name:'场景',field,value}));
const scene={时间:'历8年3月1日 上午九点',地点:'灯城·广场'};
test('Clock and scene resolution are shared and a numbered heading cannot become an event',()=>{
    assert.deepEqual(world[0].nodes.map(n=>n.node),[1,2,4,5,6,7]);
    assert.equal(locateStory(world,scene).current,null);
    const input={...scene,阶段:'杂技团正在铺地毯'};
    const menu=candidates([],world,'我等一会儿。','',state(input));
    assert.equal(menu.route.current.node,4);
    const text=materialize({picks:[{id:'W0',node:6},{id:'W1',node:1}]},menu,[],'').join('');
    assert.match(text,/杂技团正在铺地毯/);
    assert.doesNotMatch(text,/表演开始|点燃烟花|老船长参加|电车进站/);
    const rows=state(input);
    const plan=evolutionInput({state:rows,previous:rows,active:[],events:[],changes:[],body:'',world,era:'D1'});
    assert.equal(plan.anchor,menu.route.current.code);
    assert.equal(locateStory(world,{...scene,时间:'历8年3月1日 20:30'}).current.node,6);
    assert.equal(locateStory(world,{...scene,时间:'历8年3月1日清晨'}).current,null);
    assert.equal(locateStory(world,{...scene,地点:'灯城'}).current,null);
    assert.equal(calendarEra('神界历1年1月1日'),'D2·神界');
});
test('Completed arrivals change the preview, plans and recalled journeys leave it intact',()=>{
    const old={...scene,地点:'灯城·西门',阶段:'交信',剧情编号:'D1·001#2'};
    assert.deepEqual(storyPreview(old,'我和朋友从西门走进了灯城广场。',world),scene);
    assert.equal(storyPreview(old,'次日清晨，我来到东岛。',world).时间,'历8年3月2日 清晨');
    assert.equal(storyPreview(old,'晚上，我走到广场。',world).时间,'历8年3月1日 晚上');
    for(const q of ['“我们走进广场。”','我想起当年从西门走进广场。','如果他来了，我走进广场。','我打算走进广场。','他们走进广场。','我说：“次日清晨，我到了东岛。”'])
        assert.equal(storyPreview(old,q,world),old,q);
    const late=locateStory(world,{时间:'历8年3月3日上午',地点:scene.地点,阶段:'杂技团正在铺地毯'});
    assert.equal(late.current.node,4);
    assert.equal(locateStory(world,{时间:'历8年2月28日',地点:scene.地点,阶段:'杂技团正在铺地毯'}).current,null);
    assert.equal(locateStory(world,{...scene,剧情编号:'支线',阶段:'杂技团正在铺地毯'}).current,undefined);
});
test('Use a verified step for a quiet continuation, never a stale step from a previous edition',()=>{
    const history=[{anchor:'D1·001#4',time:scene.时间,developments:[{basis:'D1·001#4',stage:'推进',step:1,source:'杂技团正在铺地毯。'}]}];
    assert.equal(locateStory(world,scene,'',history).current.node,4);
    const step=history[0].developments[0];
    step.source='旧版，已经改写。';
    assert.equal(locateStory(world,scene,'',history).current,null);
    Object.assign(step,{stage:'结束',step:2,source:'演员入场。'});
    assert.equal(locateStory(world,scene,'',history).current.node,5);
});
test('An exact relative clock survives projection and replay without editing the source records',()=>{
    const rows=['联邦历9年12月31日 晚上','次日清晨','下午','三天后上午'].map((时间,floor)=>({
        id:String(floor),floor,delta:{changes:state({时间})}
    }));
    const path=new Map(rows.map(r=>[r.floor,r.id]));
    const read=n=>project(rows.slice(0,n),path).state[0].value;
    assert.equal(read(2),'联邦历10年1月1日 清晨');
    assert.equal(read(3),'联邦历10年1月1日 下午');
    assert.equal(read(4),'联邦历10年1月4日 上午');
    assert.equal(rows[1].delta.changes[0].value,'次日清晨');
    assert.equal(sceneTime('数月后',read(4)),'数月后');
    assert.equal(sceneTime('次日清晨',read(4),'联邦历10年2月28日'),'联邦历10年3月1日 清晨');
});
