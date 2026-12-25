import test from 'node:test';
import assert from 'node:assert/strict';
import {plotCalendar} from '../lib/plot-calendar.js';
import {turnTimeline,worldRows} from '../lib/recall.js';
import {preparePlot,plotReadings} from '../lib/plot-context.js';
import {storyPreview} from '../lib/timeline.js';
import {project} from '../lib/ledger.js';
import {plotScene} from '../lib/plot-window.js';

const entries=[
    {comment:'D1|剧情|002|海边',disable:true,content:[
        '1. (海历8年12月10日·海湾·船坞·上午) 船员进行绞盘检修。船长随后安排操帆训练。',
        '2. (海历8年12月25日·海湾) 老师通知下周举行冬季帆船赛。',
        '3. (海历9年1月2日·海湾·码头·下午) 冬季帆船赛首场，甲队对乙队。乙队意外获胜。'
    ].join('\n')},
    {comment:'D1|剧情|003|返航',content:[
        '1. (海历9年1月3日·海湾·码头·下午) 第二场对丙队。',
        '2. (海历9年1月3日·海湾·船坞·晚上) 船员开始检修。',
        '3. (海历14年6月1日·群岛·第二场) 另一年的活动。'
    ].join('\n')},
    {comment:'D2|剧情|002|另一卷',content:'1. (海历8年12月11日·海湾) 冬季帆船赛首场。'}
];
const world=worldRows({entries},'D1',true);
const old=Object.freeze({时间:'海历8年12月10日 10:30',地点:'海湾·船坞',阶段:'检修',剧情编号:'D1·002#1'});
const library={books:[{era:'D1'}]};
const turn=(query,state=old,history=[])=>turnTimeline(world,history,[],'玩家',state,query,'');
const rows=scene=>Object.entries(scene).map(([field,value])=>({type:'场景',name:'场景',field,value}));

test('按活动跳时跨年定位首场，不把通知、同名外卷或旧编号当成目的地',async()=>{
    for(const query of ['来到冬季帆船赛这天','时间到了冬季帆船赛的那一天','（直接跳到冬季帆船赛）','我来到冬季帆船赛现场']){
        const t=turn(query);
        assert.equal(t.preview.时间,'海历9年1月2日 下午',query);
        assert.equal(t.preview.地点,'海湾·码头');
        const refs=preparePlot(t,library);
        assert.equal(refs.center.code,'D1·002#3');
        const source='冬季帆船赛首场，甲队对乙队。船员已经就位。';
        const result=await plotReadings(refs,{route:t.route,scene:t.preview},{query,novelRadius:0,check(){},
            db:async(_,{action,requests})=>{
                const base={plot:'D1·002',era:'D1',rev:'1'};
                const right={seq:14,chapter:13,body:source};
                if(action==='read')return {results:[{...base,candidates:[
                    {seq:1,chapter:1,body:'船员进行绞盘检修。'},
                    {seq:12,chapter:11,body:'老师通知下周举行冬季帆船赛。'},right]}]};
                assert.equal(requests[0].chapter,13);
                return {results:[{...base,passages:[{...right,center:true}]}]};
            },rerank:async()=>({selected:['N0-1','N0-12','N0-14']})});
        assert.deepEqual(result.plots.map(p=>p.body),[source]);
    }
    assert.equal(old.时间,'海历8年12月10日 10:30');
});

test('只问日期、计划和转述不跳时，明确提前到当天上午也不重放下午比赛',()=>{
    for(const query of ['冬季帆船赛是哪天？','我打算等到冬季帆船赛当天。','“来到冬季帆船赛这天。”','如果顺利，来到冬季帆船赛这天。'])
        assert.equal(storyPreview(old,query,world),old);
    const side={...old,剧情编号:'支线'};
    assert.equal(storyPreview(side,'来到冬季帆船赛这天',world),side);
    const early=turn('来到冬季帆船赛当天上午');
    assert.equal(early.preview.时间,'海历9年1月2日 上午');
    assert.equal(preparePlot(early,library).center,undefined);
    assert.match(plotCalendar(early.route,early.preview).join('\n'),/码头·下午/);
});

test('排期独立于原文，日期空档不复用过期场次，保留通知与正式日期',()=>{
    const t=turn('还有几天到冬季帆船赛？',{...old,时间:'海历8年12月21日'});
    assert.equal(preparePlot(t,library).center,undefined);
    const schedule=plotCalendar(t.route,t.preview,t.subject).join('\n');
    assert.match(schedule,/12月25日.*通知/);
    assert.match(schedule,/9年1月2日.*下午.*冬季帆船赛首场/);
    assert.doesNotMatch(schedule,/意外获胜|12月11日|12月10日|14年/);
});

test('同系列可以按场次、次日继续，不把其他年份的场次当成地点',()=>{
    const first=turn('来到冬季帆船赛这天');
    for(const t of [turn('时间来到冬季帆船赛第二场'),turn('跳到冬季帆船赛第2场当天'),
        turn('第二天，我去打第二场。',first.preview)]){
        assert.match(t.preview.时间,/9年1月3日/);
        assert.equal(t.preview.地点,'海湾·码头');
        assert.equal(preparePlot(t,library).center?.code,'D1·003#1');
    }
});

test('按事件跳转也使用本局改期。撤回约定后恢复，已取消的场次不能重新读出',()=>{
    const event={kind:'约定',id:'E3-0',floor:3,people:['玩家','船长'],knownBy:['玩家','船长'],
        quote:'船长答应改期',summary:'船长同意推迟出发'};
    const source=n=>({id:'D1·002#'+n,where:world[0].nodes[n-1].where,text:world[0].nodes[n-1].text});
    const edit={source:source(3),when:'海历9年1月9日·海湾·码头·下午'};
    const receipt={floor:3,anchor:source(1).id,era:'D1',developments:[{basis:source(1).id,stage:'改道'}],
        revision:{floor:3,id:event.id,quote:event.quote,schedule:{origin:source(1),items:[edit]}}};
    const request=events=>turnTimeline(world,[receipt],events,'玩家',old,'来到冬季帆船赛这天','');
    const shifted=request([event]);
    assert.equal(shifted.preview.时间,'海历9年1月9日 下午');
    const schedule=plotCalendar(shifted.route,shifted.preview).join('\n');
    assert.match(schedule,/1月9日.*本局已改期/);
    assert.doesNotMatch(schedule,/1月2日/);
    assert.equal(request([]).preview.时间,'海历9年1月2日 下午');
    delete edit.when;
    edit.cancel=true;
    const stopped=request([event]);
    assert.equal(stopped.preview,old);
    assert.ok(!stopped.route.nodes.some(n=>n.code===source(3).id));
});

test('同一天跨章节的进度需原句核验，已结束的旧编号不能压住后续场次',()=>{
    const code=old.剧情编号;
    const follow=(step,source,stage='推进')=>turn('继续',old,[{anchor:code,developments:[{basis:code,step,source,stage}]}]);
    const step='船长随后安排操帆训练。';
    assert.equal(preparePlot(follow(2,step),library).window[0].focus,step);
    assert.equal(follow(2,'已被替换的旧句。').route.progress,undefined);
    assert.equal(preparePlot(follow(2,step,'结束'),library).center,undefined);
    const duplicate=worldRows({entries:[{...entries[0],content:entries[0].content+
        '\n4. (海历8年12月10日·海湾·船坞·上午) 参加新活动。'}]},'D1',true);
    const changed=turnTimeline(duplicate,[],[],'玩家',{...old,阶段:'参加新活动'},'继续','');
    assert.equal(changed.route.current?.code,'D1·002#4');
});

test('旧存档重建时清掉跨日阶段与编号，保留支线，较新的场景标签补漏但不覆盖同楼结尾',()=>{
    const projectScene=initial=>project([initial,{时间:'次日清晨'}].map((s,floor)=>({
        floor,id:String(floor),delta:{changes:rows(s)}
    })),new Map([[0,'0'],[1,'1']])).state;
    assert.ok(!projectScene(old).some(r=>['阶段','剧情编号'].includes(r.field)));
    assert.ok(projectScene({...old,剧情编号:'支线'}).some(r=>r.value==='支线'));
    const ctx={chat:[{mes:'旧'},{is_user:true,mes:'出门'},{mes:'<douluo_scene time="海历9年1月2日 下午" location="海湾·码头" />'}]};
    assert.equal(plotScene(ctx,rows(old).map(r=>({...r,floor:0}))).时间,'海历9年1月2日 下午');
    assert.equal(plotScene(ctx,rows(old).map(r=>({...r,floor:2}))).时间,old.时间);
});
