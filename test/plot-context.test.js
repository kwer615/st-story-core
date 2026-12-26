import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from './support/card-script.js';
import {request as modelRequest} from '../lib/models.js';
import {readPassages} from '../lib/novels.js';
import {lineage,liveScope} from '../lib/ledger.js';
import {openNovels} from '../server/novels.mjs';
import {plotReadings,preparePlot} from '../lib/plot-context.js';
import {pageMemory} from '../lib/sections.js';
import {currentBranch} from '../lib/evolution.js';
import {turnTimeline,worldRows,candidates} from '../lib/recall.js';

const id='D3·007#1',date='联邦历9年3月14日',scene={时间:date,地点:'东海公园'};
const story='林夏在东海公园找到了青铜铸钟。她想凭钟身上的旧铭文辨认当年离开故乡的同伴。随后林夏敲响了铜钟，守卫闻声赶来。';
const w='林夏在东海公园找到了青铜铸钟。守卫带她离开。';
const main={comment:'D3|剧情|007|04续 东海公园初现金鳞',content:'1. ('+date+'·东海公园) '+w};
const next={comment:'D3|剧情|008|05 天霜孤影铸零班（上）',content:'1. (联邦历9年3月15日·海湾) 码头的商船准备出航。'};
const raw='第44章 钟\n'+story+'\n第73章 海风\n码头的商船准备出航。帆布尚缺一角。';
const event={id:'E1-0',floor:1,part:1,title:'改走水路',people:['叶子','林夏'],knownBy:['叶子','林夏'],kind:'约定',
    summary:'林夏同意绕开守卫，从码头离开',quote:'林夏点头答应走水路'};
const history={era:'D3',floor:1,anchor:id,people:[],revision:{floor:1,id:event.id,quote:event.quote,omit:['守卫带她离开']},
    developments:[{stage:'改道',basis:id,step:2,source:'守卫带她离开。',progress:'私下的预测'}]};
const ct=[main,next];
const timeline=(history,events=[event])=>{
    const world=worldRows({entries:ct},'D3');
    const t=turnTimeline(world,history,events,'叶子',scene,'','');
    t.route.branch=currentBranch(t.route,history.map(world=>({delta:{world}})),'D3',events,world,'叶子');
    return t;
};
const library={books:[{era:'D3'}]};

for(const toolMode of ['required','auto','json'])test('记忆模型只选目录，旧版全跳过的返回也不能改动剧情 '+toolMode,async t=>{
    const data={query:'查找旧铭文',directory:Array.from({length:96},(_,i)=>'E'+i+' 回忆')};
    let calls=0;
    t.mock.method(globalThis,'fetch',async(_,opts)=>{
        calls++;
        const frame=JSON.parse(opts.body);
        assert.doesNotMatch(JSON.stringify(frame),/readings|clues|逐段核对|旧结局总表/);
        if(frame.tools){const sync=JSON.parse(frame.messages.at(-1).content);assert.equal(sync.user_input,data.query);assert.deepEqual(sync.directory,data.directory);}else assert.deepEqual(JSON.parse(frame.messages[1].content),data);
        const reply={picks:[{id:'E1'}],clues:['无关','无关','已知','依据不足'].map(decision=>({decision}))};
        const message=toolMode==='required'?{tool_calls:[{function:{name:'kmiao_reply',
            arguments:JSON.stringify({game_content:reply})}}]}:{content:JSON.stringify(reply)};
        return Response.json({choices:[{message}]});
    });
    const result=await modelRequest('recall',{url:'https://mock.invalid',model:'test',toolMode},'',data,new AbortController().signal);
    assert.equal(calls,1);
    assert.deepEqual(result,{picks:[{id:'E1'}]});
});

test('同日在别处、同处做别的事、个人支线都不按日历强塞原文，也不调向量重排',async()=>{
    const world=worldRows({entries:ct},'D3');
    for(const [state,query] of [[{...scene,地点:'小镇邮局'},'寄信给朋友。'],[scene,'摆好午饭，给桌上添一副碗筷。'],
        [{...scene,剧情编号:'支线'},'我去找青铜铸钟。']]){
        const t=turnTimeline(world,[],[],'测试',state,query,'');
        const refs=preparePlot(t,library);
        const result=await plotReadings(refs,{route:t.route,sources:[]},{query,check(){},
            db:async()=>assert.fail('不应读取小说'),rerank:async()=>assert.fail('不应请求重排')});
        assert.deepEqual(result.plots,[]);
    }
});
test('同一人、同一地点和常用词不能触发当前剧情，明确动作和接续仍能匹配',()=>{
    const world=worldRows({entries:[
        {comment:'D3|人物·林夏',content:'身份：工匠'},
        {...main,content:'1. ('+date+'·东海公园) 林夏随后自己取出青铜铸钟，查看钟身。'},
        {...next,content:'1. (联邦历9年3月15日·海湾) 林夏随后自己离开。'}
    ]},'D3');
    const select=(query,stage='')=>preparePlot(turnTimeline(world,[],[],'测试',{...scene,阶段:stage},query,''),library).center?.code;
    assert.equal(select('我在东海公园和林夏喝茶。'),undefined);
    assert.equal(select('我点了点头，随后自己回家。'),undefined);
    assert.equal(select('我找林夏聊晚饭。','拿起青铜铸钟'),undefined);
    assert.equal(select('我和林夏约好明天再去拿青铜铸钟。'),undefined);
    assert.equal(select('我回忆了一下上次拿起青铜铸钟的事。'),undefined);
    assert.equal(select('我用手拂过青铜铸钟。'),id);
    assert.equal(select('继续。','林夏举起青铜铸钟'),id);
});

test('阶段里的序数词不会单独锁定远处章节',()=>{
    const world=worldRows({entries:[{...main,content:'1. ('+date+'·东海公园) 第一次排练开始，林夏摇动青铜铃，检查舞台的暗门。'}]},'D3');
    const state={...scene,剧情编号:id,阶段:'第一次排练'};
    const refs=preparePlot(turnTimeline(world,[],[],'访客',state,'继续',''),library);
    assert.equal(refs.center.code,id);
    assert.ok(!refs.window[0].phrases.includes('第一次'));
});
test('本局已确定的场次不要求玩家再报一次剧情关键词，离开、过期和完结则不延用',()=>{
    const world=worldRows({entries:ct},'D3');
    const input='我退到一旁，等他把话说完。';
    const turn=(s,h=[])=>turnTimeline(world,h,[],'测试',s,input,'');
    const pinned={...scene,剧情编号:id};
    const active={era:'D3',anchor:id,developments:[{basis:id,stage:'推进'}]};
    assert.equal(preparePlot(turn(pinned),library).center?.code,id);
    assert.equal(preparePlot(turn(scene,[active]),library).center?.code,id);
    assert.equal(preparePlot(turn(pinned),{}).plots.length,1);
    for(const moved of [{地点:'邮局'},{时间:'联邦历9年3月15日'},{剧情编号:'支线'}])
        assert.equal(preparePlot(turn({...pinned,...moved},[active]),library).center,undefined);
    const done=turn(pinned,[active]);
    done.route.finished=new Set([id]);
    assert.equal(preparePlot(done,library).center,undefined);
});

test('上一楼仍在昨晚时，本轮行动定位下一场，单纯继续仍保留相邻场次，不代替玩家改档',()=>{
    const entries=[{...main,content:'1. ('+date+'·码头·晚上) 水手结束海上救援演练，返回宿舍休息。\n2. (联邦历9年3月15日·码头·上午) 水手集合，开始潮汐观测，登记水位。'}];
    const at={时间:date+' 20:00',地点:'码头',剧情编号:id};
    for(const [input,expected] of [
        ['我去做潮汐观测。',['D3·007#2']],
        ['继续。',[id,'D3·007#2']],
        ['明天我们去潮汐观测。',[id,'D3·007#2']]
    ]){
        const turn=turnTimeline(worldRows({entries},'D3'),[],[],'测试',at,input,'');
        const refs=preparePlot(turn,library);
        assert.equal(refs.center?.code,expected[0]);
        assert.deepEqual(refs.window.map(s=>s.node.code),expected);
        assert.equal(turn.route.current?.code,id);
        assert.equal(at.剧情编号,id);
    }
});

test('同块中前一场更长，仍把当前段落交给重排和正文，不让扩展阅读带回前一场',async()=>{
    const prior='守卫返回东门，卸下盔甲，跟守门的士兵交接钥匙，盘点仓库里的货物。';
    const current='钟身的旧铭文上有两个缺口。';
    const entries=[{...main,content:'1. ('+date+'·东门·清晨) '+prior+'\n2. ('+date+'·东海公园·上午) '+current}];
    const world=worldRows({entries},'D3'),query='“嗯，我在听。”';
    const t=turnTimeline(world,[],[],'测试',{...scene,时间:'联邦历 9年 3月14日 09:35'},query,'');
    const refs=preparePlot(t,library);
    assert.equal(refs.center?.code,'D3·007#2');
    const p={chapter:42,seq:2,body:prior+'\n'+current};
    const result=await plotReadings(refs,{route:t.route,sources:[]},{query,check(){},
        rerank:async(_,rows)=>{assert.deepEqual(rows.map(r=>r.row.label),[current]);return {};},
        db:async(_,{action})=>({results:[{plot:'D3·007',era:'D3',...(action==='read'?
            {candidates:[{...p}]}:{passages:[{...p,center:true}]})}]})});
    assert.deepEqual(result.plots.map(x=>x.body),[current]);
});

test('同一场次跨多个活动：按当前场地选中连续原文，保留说明，重排不能换成昨日的活动',async()=>{
    const near='海上救援演练',current='潮汐观测';
    const rows=[
        {chapter:39,seq:7,body:'林夏和沈青昨晚完成了海上救援演练，两人回到宿舍休息。'},
        {chapter:40,seq:8,body:'林夏和沈青完成海上救援演练，换下救生衣。\n水手集合，船队拔锚起航。\n林夏和沈青开始潮汐观测，记下涨潮时刻。'},
        {chapter:40,seq:9,body:'潮汐观测的结果用来校准航线。\n这也是当天的最后一次观测。'}
    ];
    const world=worldRows({entries:[{...main,content:'1. ('+date+'·码头·上午) 林夏和沈青完成海上救援演练，随后开始潮汐观测。\n2. (联邦历9年3月15日·外港) 水手集合，船队拔锚起航。'}]},'D3');
    const query='我点点头。';
    const t=turnTimeline(world,[],[],'测试',{时间:date+' 09:35',地点:'码头潮汐观测室',阶段:'轮到林夏'},query,'');
    const refs=preparePlot(t,library);
    let offered;
    const {readings}=await plotReadings(refs,{route:t.route,sources:[]},{query,check(){},size:131072,
        rerank:async(_,batch)=>{
            offered=batch.map(x=>x.row.label);
            return {selected:['N3-7','N3-9','N3-8']};
        },
        db:async(_,{action,requests})=>({results:action==='read'?[{plot:'D3·007',era:'D3',candidates:structuredClone(rows)}]:
            requests.map(r=>({plot:r.plot,era:'D3',passages:rows.map(p=>({...p,center:r.seq===p.seq}))}))})});
    assert.ok(offered.length&&offered.every(s=>s.includes(current)&&!s.includes(near)));
    assert.deepEqual(readings.map(r=>r.chapters),[[40]]);
    assert.match(readings[0].text,/涨潮时刻[\s\S]*校准航线[\s\S]*最后一次观测/);
    assert.doesNotMatch(readings[0].text,/救援|起航/);
});

test('明确的查阅没找到资料时不把脚下的场景当作查询结果',async()=>{
    const t=timeline([]),refs=preparePlot(t,library);
    const result=await plotReadings(refs,{route:t.route,reference:true,sources:[]},{
        query:'查阅高原塔楼的历史',check(){},db:async()=>assert.fail('不应读取脚下场景')});
    assert.deepEqual(result.plots,[]);
});

test('主动查阅只发目标场景，不搭送当前场景',async()=>{
    const t=timeline([]),refs=preparePlot(t,library);
    const other=t.world.find(r=>r.plot==='D3·008');
    const result=await plotReadings(refs,{route:t.route,sources:[{chapter:other,node:other.nodes[0],role:'另处资料',lookup:true}]},{
        query:'查阅商船出航',size:131072,check(){},db:async(_,{action,requests})=>{
            assert.deepEqual(requests.map(r=>r.plot),['D3·008']);
            const p={chapter:73,seq:1,body:'码头的商船准备出航。'};
            return {results:[{plot:'D3·008',era:'D3',...(action==='read'?{candidates:[p]}:{passages:[{...p,center:true}]})}]};
        }});
    assert.equal(result.plots.length,1);
    assert.match(result.plots[0].text,/商船/);
    assert.doesNotMatch(result.plots[0].text,/铸钟/);
});

test('共用原著章节的场次不能复活已改写的情节，重排前排除且扩展时复核',async()=>{
    const node={node:1,where:'九月·旧港',text:'林夏递出钥匙，示意门房打开仓库。'};
    const other={node:3,where:'九月·旧港',text:'林夏被守卫抓住，关进南门地牢。'};
    const chapter={plot:'D3·008',title:'旧港',nodes:[node]};
    const hit={seq:2,chapter:62,body:node.text};
    const retired={seq:1,chapter:62,body:other.text};
    const result=await readPassages({sources:[{chapter,node,current:true,blocked:[other]}],query:'林夏',size:65536,
        check(){},rerank:async(_,rows)=>{assert.equal(rows.length,1);return {};},
        db:async(_,{action})=>({results:[{plot:chapter.plot,era:'D3',...(action==='read'?{candidates:[retired,hit]}:
            {passages:[retired,{...hit,center:true}]})}]})});
    assert.equal(result.readings[0].text,node.text);
});

test('同一章跨场景，重排偏爱同名人物的后续战斗时仍优先匹配眼前的事',async()=>{
    const node={node:1,where:'九月·客栈',text:'顾明在客栈拿到封蜡的信件，准备查验署名。'};
    const other={node:2,where:'腊月·城楼',text:'顾明拔出长剑，在城楼击退敌人，随后追击逃兵。'};
    const chapter={plot:'D1·004',title:'重逢',nodes:[node,other]};
    const candidates=[{seq:2,chapter:12,body:'顾明拔出长剑，在城楼击退敌人。顾明随后追击逃兵。'},
        {seq:1,chapter:5,body:'客栈送来一封带封蜡的信件，顾明仔细查验署名。'}];
    const {readings}=await readPassages({sources:[{chapter,node,current:true,role:'同日'}],query:'我去找顾明。',size:65536,
        check(){},rerank:async(_,batch)=>({selected:batch.map(p=>p.row.id).reverse()}),
        db:async(_,{action,requests})=>{
            if(action==='read')return {results:[{plot:chapter.plot,era:'D1',candidates}]};
            assert.equal(requests[0].seq,1);
            return {results:[{plot:chapter.plot,era:'D1',passages:[{...candidates.find(c=>c.seq===1),center:true}]}]};
        }});
    assert.equal(readings[0].current,true);
    assert.equal(readings[0].where,node.where);
    assert.equal(readings[0].chapter,5);
});

test('一场戏跨章节时只选本轮提及的细节，顺序合并，隔章重提与无关收尾不混入',async()=>{
    const node={node:1,where:'仓库',text:'开封检查账簿。推开货架，暗门背后传来叩门声。伙计归还钥匙。'};
    const chapter={plot:'D2·019',section:'D2',title:'查账',nodes:[node,{node:2,text:'在东街找守卫打听商队下落。'}]};
    const rows=[
        {seq:14,chapter:30,body:'伙计归还钥匙。'},
        {seq:74,chapter:40,body:'很久之后，伙计归还钥匙。'},
        {seq:2,chapter:28,body:'开封检查账簿。'},
        {seq:9,chapter:29,body:'推开货架，暗门背后传来叩门声。'}
    ];
    let batches=0;
    const {readings}=await readPassages({sources:[{chapter,node,current:true,role:'场景对应'}],query:'从开封检查账簿到推开货架，暗门后是什么？',
        size:65536,check(){},rerank:async()=>{batches++;return {selected:['N1-74']};},
        db:async(_,{action,requests})=>{
            if(action==='read')return {results:[{plot:chapter.plot,era:'D2',candidates:rows}]};
            return {results:requests.map(req=>({plot:req.plot,era:'D2',
                passages:[{...rows.find(x=>x.seq===req.seq),center:true}]}))};
        }});
    assert.equal(batches,1);
    assert.equal(readings.length,1);
    assert.deepEqual(readings[0].chapters,[28,29]);
    assert.match(readings[0].text,/开封检查账簿[\s\S]*暗门/);
    assert.doesNotMatch(readings[0].text,/归还钥匙/);
});

test('角色称呼不能盖过本轮动作，同章节无关段落在重排和扩段时都不进入正文',async()=>{
    const node={node:1,where:'院内',text:'老师用短棍和队员配合演示，随后收起短棍去读报。'};
    const chapter={plot:'D1·014',section:'D1',title:'院内练习',nodes:[node]};
    const rows=[
        {seq:1,chapter:4,body:'老师的短棍放在一边，老师的外套在桌上。'},
        {seq:2,chapter:4,body:'队员上前配合演示，短棍抵住了剑鞘。'},
        {seq:3,chapter:4,body:'老师和队员在院内读报。'},
        {seq:4,chapter:5,body:'老师的短棍已经收好。'}
    ];
    const source={chapter,node,current:true,cues:['短棍'],focus:'短棍 配合 演示'};
    const {readings}=await readPassages({sources:[source],query:'我上前配合演示，接住老师的短棍。',size:1e6,check(){},
        rerank:async(_,batch)=>{
            assert.ok(batch.every(r=>!r.row.label.includes('读报')));
            return {selected:batch.map(b=>b.row.id).reverse()};
        },db:async(_,{action,requests})=>{
            if(action==='read')return {results:[{plot:chapter.plot,era:'D1',candidates:rows}]};
            assert.deepEqual(requests.map(r=>r.seq),[2]);
            return {results:[{plot:chapter.plot,era:'D1',passages:[{...rows[1],center:true},rows[2]]}]};
        }});
    assert.deepEqual(readings.map(r=>r.text),[rows[1].body]);
});

test('亲历只改变了一个步骤，原著当前场次其余部分仍可送达，但完结后不能借此复活',async()=>{
    const active=timeline([]);
    const n=active.route.current;
    assert.equal(n.code,id);
    active.route.changes=new Map([[id,{...event,kind:'亲历',step:2,omit:[]}]]);
    const refs=preparePlot(active,library);
    assert.equal(refs.excluded.has(id),false);
    const {plots,report}=await plotReadings(refs,{route:active.route,sources:[]},{
        scope:'x',query:'看这口铜钟',size:65536,check(){},
        db:async(_,{action,requests})=>{
            const row={seq:2,chapter:44,body:w};
            if(action==='read')assert.ok(requests.every(r=>!r.anchor.includes('守卫带她离开')));
            return {results:[{plot:'D3·007',era:'D3',...(action==='read'?{candidates:[row]}:{passages:[{...row,center:true}]})}]};
        }});
    assert.match(report,/当前选段 D3·007#1 第44章/);
    assert.ok(plots[0].current);
    assert.match(plots[0].text,/当前剧情.*\n.*青铜铸钟/);
    assert.doesNotMatch(plots[0].text,/守卫带她离开/);
    active.route.finished=new Set([id]);
    assert.ok(preparePlot(active,library).excluded.has(id));
});

test('撤销或纠正分歧恢复可查原著，已取消的当日事件不从同书其他候选复活',async()=>{
    const normal=preparePlot(timeline([]),library);
    assert.equal(normal.affected.size,0);
    const corrected=preparePlot(timeline([history],[{...event,clarification:{}}]),library);
    assert.equal(corrected.affected.size,0);
    const origin={id,where:date+'·东海公园',text:w};
    const cancelled=timeline([{...history,revision:{...history.revision,schedule:{origin,items:[{source:origin,cancel:true}]}}}]);
    const data=preparePlot(cancelled,library);
    assert.ok(data.affected.has('D3·007'));
    assert.deepEqual(data.facts.map(f=>f.text),[event.summary]);
    const index=candidates([event],cancelled.world,'去找林夏','',[],9000,undefined,[],'叶子',[],cancelled);
    assert.doesNotMatch(index.directory.join(''),/守卫带她离开|剧情\|007/);
    const req=[];
    await plotReadings(data,index,{scope:'x',query:'码头',check(){},db:async(_,d)=>{req.push(...d.requests);return {results:[]};}});
    assert.deepEqual(req,[],'取消后不能用次日剧情填空');
});

test('同章另一场景仍能定位，已取消的现场不作为相邻正文扩展',async()=>{
    const world=worldRows({entries:[{...main,content:main.content+'\n2. (联邦历9年3月15日·钟楼) 工匠修理钟楼。'}]},'D3');
    const scene2={时间:'联邦历9年3月15日',地点:'钟楼'};
    const view=turnTimeline(world,[],[],'叶子',scene2,'','');
    view.route.changes=new Map([[id,event]]);
    const refs=preparePlot(view,library);
    const input={scope:'x',query:'钟楼',check(){},size:131072,db:async(_,req)=>{
        const [r]=req.requests;
        if(req.action==='read'){
            assert.equal(r.anchor,'工匠修理钟楼。');
            assert.equal(r.adjacent,'');
            return {results:[{plot:r.plot,era:'D3',candidates:[{seq:3,chapter:46,body:'钟楼原文'}]}]};
        }
        assert.equal(req.action,'expand');
        assert.ok(r.radius>0);
        return {results:[{plot:r.plot,era:'D3',passages:[{seq:2,chapter:46,body:w},
            {seq:3,center:true,chapter:46,body:'钟楼原文'}]}]};
    }};
    const {readings}=await plotReadings(refs,{route:view.route,sources:[]},input);
    assert.deepEqual(readings.map(r=>r.id),['D3·007#2']);
    assert.equal(readings[0].text,'钟楼原文');
});

test('普通动作不会带入远处章节，提到确切旧事仍可独立查阅，点名作品时排除别卷',()=>{
    const world=worldRows({entries:[...ct,
        {comment:'D3|剧情|006|前日',content:'1. (联邦历9年3月13日·钟楼) 钟楼的门开了。'},
        {comment:'D3|剧情|001|很久以前',content:'1. (联邦历4年3月1日·山里) 两人决定离开，绕道回家。'},
        {comment:'D3|剧情|002|远行',key:['白鹭渡'],content:'1. (联邦历5年3月1日·白鹭渡) 渡口火灾，船被冻住。'},
        {comment:'D1|剧情|001|远行',content:'1. (斗魂历4年2月1日·渡口) 渡口火灾的经过。'},
        {comment:'D2|剧情|001|远行',content:'1. (魂导历4年2月1日·渡口) 渡口火灾的经过。'},
        {comment:'D2|剧情|002|重访',content:'1. (魂导历4年2月2日·渡口) 渡口火灾的经过被重提。'},
        {comment:'D3|剧情|011|新学期',content:'1. (联邦历12年3月1日·学堂) 同学介绍了一下今天发生的事。'},
        {comment:'D3|剧情|012|白鹭渡之战',key:['白鹭渡之战'],content:'1. (联邦历12年3月2日·山路) 商队停留休息。\n2. (联邦历12年3月3日·白鹭渡) 两岸发生激战。'},
        {comment:'D3|剧情|010|购买装备',content:'1. (联邦历12年3月1日·商会) 林夏买了新的斗铠。'}
    ]},'D3');
    const src=q=>{
        const view=turnTimeline(world,[],[],'叶子',scene,q,'');
        preparePlot(view,library);
        return candidates([],world,q,'',[],9000,undefined,[],'叶子',[],view).sources.map(s=>s.chapter.plot);
    };
    assert.deepEqual(src('我拉着两人从入口离开，再回家。'),[]);
    assert.deepEqual(src('给同学讲讲今天发生的事。'),[]);
    assert.deepEqual(src('我介绍了一下自己的同学。'),[]);
    assert.deepEqual(src('查阅原著白鹭渡之战。'),['D3·012']);
    assert.deepEqual(src('我想打造斗三的斗铠。'),[]);
    assert.deepEqual(src('在白鹭渡呢。'),['D3·002']);
    assert.deepEqual(src('给他讲讲斗二渡口火灾的经过。'),['D2·001']);
});

async function fixture(t,{branch=false,offline=false,reply}={}){
    const db=openNovels(':memory:');
    const sent=[],listeners=new Map();
    let slot='';
    const ctx={name1:'叶子',name2:'测试',chatId:'合成',characterId:0,characters:[{name:'测试',data:{character_book:{name:'测试书',entries:ct}}}],
        chatMetadata:{variables:{douluo_era:'D3'}},extensionSettings:{},getWorldInfoNames:()=>[],getRequestHeaders:()=>({}),
        saveSettingsDebounced(){},setExtensionPrompt(key,value){slot=value;},
        eventTypes:{WORLDINFO_ENTRIES_LOADED:'wi'},eventSource:{makeLast(k,f){listeners.set(k,f);},removeListener(k){listeners.delete(k);}},
        chat:[{is_user:true,mes:'我们坐船去吧。'},{mes:'<douluo_scene time="'+date+'" location="东海公园" />'+event.quote+'。'},
            {is_user:true,mes:'我按住钟槌，示意林夏不要惊动守卫。'}]};
    const turn=(await lineage(ctx)).turns[0];
    t.mock.method(globalThis,'fetch',async(url,opt)=>{
        const req=JSON.parse(opt.body);
        if(url.endsWith('/library'))return Response.json({items:[],rev:0,books:db.books(req.scope)});
        if(url.endsWith('/read'))return Response.json([{...turn,memory:{events:[event]},delta:{changes:[],...(branch?{world:history}:{})}}]);
        if(url.endsWith('/novels'))return Response.json(db.run(req));
        return Response.json([]);
    });
    const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,data)=>{
        sent.push({role,data});
        if(offline)throw Error('离线');
        if(reply)return reply(data);
        return {picks:[{id:'W0',node:1},{id:event.id}]};
    });
    t.after(()=>{engine.reset();db.close();});
    engine.config.activeScope=liveScope(ctx);
    engine.config.profiles.recall={url:'https://mock.test/v1',model:'mock'};
    await engine.novels({action:'import',era:'D3',text:raw},engine.library.key());
    await engine.before([],131072,null,'normal');
    function request(keep=true){
        const entry={...main,world:'测试书',disable:false,constant:true};
        const other={...entry,world:'个人资料'};
        const directory={world:'测试书',name:'D3|主线事件节点总表（目录）',content:'旧结局总表',disable:false};
        const lore={characterLore:[entry,directory],chatLore:[entry,other],globalLore:[entry],personaLore:[entry]};
        listeners.get('wi')(lore);
        for(const list of Object.values(lore)){
            assert.equal(list[0].disable,true);assert.equal(list[0].content,'');
        }
        assert.equal(lore.characterLore[1].disable,true);assert.equal(lore.characterLore[1].content,'');
        assert.equal(lore.chatLore[1],other);assert.equal(entry.content,main.content);
        const content=keep==='fold'?slot.replaceAll('。','。\n  '):slot;
        const assembled={chat:[...(keep?[{role:'system',content}]:[]),{role:'user',content:'按住钟槌。'}]};
        engine.capture(assembled);engine.capture(assembled);
        const text=assembled.chat.map(m=>m.content).join('\n');
        assert.doesNotMatch(text,/带她离开|私下的预测|剧情\||附近原著剧情|剧情线索/);
        return text;
    }
    return {sent,request,ctx,engine};
}

test('四段全被模型跳过时，原著和旧记忆仍各自送达一次。续写不重放小说',async t=>{
    const {sent,request,ctx,engine}=await fixture(t,{reply:()=>({picks:[{id:event.id}],
        clues:['无关','无关','已知','依据不足'].map(decision=>({decision}))})});
    assert.deepEqual(sent.map(v=>v.role),['recall']);
    assert.match(sent[0].data.query,/按住钟槌/);
    assert.doesNotMatch(JSON.stringify(sent[0].data),/readings|旧铭文|守卫带她离开/);
    for(const text of [request(),request(false),request('fold').replace(/\s+/gu,'')]){
        assert.equal(text.split(story).length,2);
        assert.doesNotMatch(text,/帆布尚缺一角/);
        assert.equal(text.split(event.summary).length,2);
        assert.match(engine.data.capture,/原文注入 1\/1 章.*旧记忆 1 条/);
        assert.match(engine.data.capture,/已在酒馆组装的请求中找到/);
    }
    ctx.chat.push({mes:'林夏放下钟槌。'});
    await engine.before([],131072,null,'continue');
    assert.equal(sent.length,1);assert.doesNotMatch(request(),/原著整章|原著片段|剧情线索/);
});

test('改道后保留本局依据，不补无关的下一场，伪造的旧引用不生效',async t=>{
    const {sent,request}=await fixture(t,{branch:true});
    assert.doesNotMatch(JSON.stringify(sent),/readings|守卫带她离开/);
    const text=request();
    assert.doesNotMatch(text,/旧铭文|闻声赶来/);
    assert.doesNotMatch(text,/帆布尚缺一角/);
    assert.equal(text.split(event.summary).length,2);
});
for(const mode of ['empty','offline'])test('目录选择无结果或模型离线，都不影响原文直入 '+mode,async t=>{
    const {sent,request}=await fixture(t,{offline:mode==='offline',reply:()=>({picks:[]})});
    assert.equal(sent.length,1);
    const text=request();
    assert.match(text,/旧铭文/);
    assert.doesNotMatch(text,/帆布尚缺一角/);
});

test('导航记录按页面名称恢复，刷新后保留多个分页，失效项回到有效默认值',()=>{
    const pages=['概览','记忆','状态','存档分支','本轮请求','后台任务','模型与设置','知识库'].map(n=>[n]);
    let writes=0;
    const cfg={navigation:{page:'不存在',sections:{'记忆':'失效'}}},save=()=>writes++;
    let page=pageMemory(pages,cfg,save);
    assert.equal(page.tab,0);
    assert.equal(page.section(1),'全部');
    page.select(1,'剧情');page.select(2,'人物');page.select(2);page.select(17);
    assert.equal(writes,2);
    page=pageMemory(pages,structuredClone(cfg),save);
    assert.equal(page.tab,2);assert.equal(page.section(),'人物');
    page.select(1);assert.equal(page.section(),'全部');
    page.select(6,'模型方案');assert.equal(page.section(),'模型方案');
    page.select(7);assert.equal(page.section(),'');
});
