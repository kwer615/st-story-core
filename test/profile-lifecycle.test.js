import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from '../lib/engine.js';
import {openStore} from '../server/store.mjs';
import {stateResult,project,describeState} from '../lib/ledger.js';
import {stateManualEdit} from '../lib/revisions.js';
import {profileReview,currentRoles,roster} from '../lib/people.js';
import {favorText} from '../lib/favor.js';
import {personSheet} from '../lib/person-dialog.js';
import {bookPowers,powerNotes} from '../lib/soul-skills.js';
import {worldRecords,worldThread} from '../lib/continuity.js';
import {evolutionInput} from '../lib/evolution.js';
import {worldPage} from '../lib/sections.js';
import {stateHtml} from '../lib/layout.js';

const hero=(field,value)=>({type:'主角',name:'主角',field,value});
const npc=(field,value)=>({type:'人物',name:'林岚',field,value});
const delta=(...changes)=>({changes});
const scene=(field,value)=>({type:'场景',name:'场景',field,value});
function replay(...deltas){
    const rows=deltas.map((d,i)=>({floor:i+1,id:String(i),delta:d,memory:d?.manual}));
    return project(rows,new Map(rows.map(r=>[r.floor,r.id]))).state;
}
const item=state=>state.find(r=>r.field==='物品')?.value;
const idle=n=>Array.from({length:n},()=>delta());

test('短状态可替换长伤情，换场不带入旧姿势，伤情不会因换场自动痊愈',()=>{
    const old=delta(hero('体魄','重伤，左侧胸腔肋骨多处断裂，有大面积淤血，呼吸艰难'),
        hero('近身状态','坐在木凳上离老师只有半步的距离'),scene('地点','诊所'));
    const next=delta(hero('体魄','轻度疲劳'),hero('近身状态','独处'));
    const value=describeState(replay(old,next));
    assert.match(value,/轻度疲劳/);
    assert.match(value,/独处/);
    assert.doesNotMatch(value,/重伤|木凳/);
    const away=describeState(replay(old,next,delta(scene('地点','操场'))));
    assert.doesNotMatch(away,/独处/);
    assert.match(away,/轻度疲劳/);
    assert.doesNotMatch(describeState(replay(old,delta(hero('近身状态','无')))),/木凳/);
    assert.match(describeState(replay(old,delta(hero('体魄','正常')))),/重伤/);
});
test('上一段死亡记录与后来的主动动作和生命迹象冲突，回忆不会改变生死',()=>{
    const old=delta(hero('体魄','已死亡（重度失血）'));
    const activity='蹲在同伴身边，左臂肌肉发麻轻颤';
    const recovered=replay(old,delta(hero('状态',activity)));
    assert.doesNotMatch(describeState(recovered),/死亡/);
    assert.equal(recovered.find(r=>r.field==='体魄').value,'左臂肌肉发麻轻颤');
    assert.match(describeState(replay(old,delta(hero('状态','回忆生前'+activity)))),/已死亡/);
    assert.match(describeState(replay(old,delta(hero('状态',activity),hero('体魄','手麻')))),/体魄 手麻/);
});
test('旧背包自动清理临时外包装、零散食物和文具，信物和备用药独立保留',()=>{
    const quote='我把提篮收好，带走里面的物资。';
    const d=stateResult({changes:[],inventory:[{owner:'主角',quote,add:[
        {name:'竹编提篮（内含牛乳、糕点、圆规、钥匙）',kind:'临时'},
        {name:'备用药剂',kind:'药剂'},{name:'银杯',kind:'常备',description:'遗物'}
    ]}]},[{text:quote}]);
    assert.match(item(replay(d,...idle(2))),/提篮/);
    assert.equal(item(replay(d,...idle(3))),'牛乳、糕点、圆规、钥匙、备用药剂、银杯');
    assert.equal(item(replay(d,...idle(6))),'钥匙、备用药剂、银杯');
    assert.equal(item(replay(d,delta(scene('时间','三个月后')))),'钥匙、备用药剂、银杯');
});
test('常用穿戴、货币、当场吃掉的东西不入包，任务凭证不受影响',()=>{
    const quote='他穿着校服，将糕点和牛乳分给同学，留下任务凭证。';
    const add=['校服','金魂币','糕点','牛乳','餐盘','任务凭证'].map(name=>({name,kind:'常备'}));
    const d=stateResult({changes:[],inventory:[{owner:'主角',quote,add}]},[{text:quote}]);
    assert.equal(item(replay(d)),'任务凭证');
    assert.equal(item(replay(d,...idle(9))),'任务凭证');
});
test('手删后经过时钟结算不会把已删除物品从旧缓存放回来',()=>{
    const d=delta(hero('物品','钥匙、纸杯、备用药剂'));
    const manual={stateEdits:[stateManualEdit('removeItem',{owner:'主角',raw:'钥匙',index:0})]};
    assert.equal(item(replay(d,{changes:[],manual},...idle(7))),'备用药剂');
    assert.equal(item(replay(d,...idle(7))),'钥匙、备用药剂');
});
test('八阶段按分数计算，旧档文字更新不抹掉分数，教师保持师生分寸',()=>{
    for(const [n,title] of [[-100,'死敌'],[-60,'死敌'],[-59,'敌视'],[-20,'敌视'],[-19,'疏离'],[-1,'疏离'],
        [0,'初识'],[19,'初识'],[20,'友善'],[44,'友善'],[45,'信赖'],[69,'信赖'],[70,'倾心'],[89,'倾心'],[90,'生死相随'],[100,'生死相随']]){
        assert.equal(favorText(n),n+'（'+title+'）');
    }
    const rows=replay(delta(npc('好感度','45（初识） · 旧交'),npc('关系','老师'),npc('在场','是')),delta(npc('好感','愿意亲自指点')));
    assert.match(personSheet(roster(rows)[0]),/45（信赖） · 愿意亲自指点/);
    assert.match(describeState(rows),/45（信赖）.*师徒分寸/);
    assert.match(favorText('旧交',0),/^0（初识）/);
    assert.equal(favorText('仅有文字'),'仅有文字');
});
test('整篇传记不是眼下身份，旧档缺项随状态请求重核',()=>{
    const role='女，南港船匠。后来升任会长。';
    const book=new Map([['林岚',{identity:role}]]);
    const rows=currentRoles([npc('在场','是'),npc('身份',role),npc('好感','感激'),npc('武魂','花藤')],book);
    assert.deepEqual(profileReview(rows),[{name:'林岚',missing:['身份','好感总分','武魂说明']}]);
    const quote='林岚在南港修船。';
    const data=stateResult({changes:[{...npc('身份',role),quote},{...npc('状态','修船'),quote}]},[{text:quote}],{},[],{book});
    assert.equal(data.omittedReasons.biography,1);
    assert.equal(currentRoles([npc('身份','南港船匠')],book).length,1);
});
test('武魂有说明且不重复，不把别的武魂特性移到变异武魂下，推定保留',()=>{
    const entry={comment:'D3|人物·林岚',content:'武魂（推定）：花藤。藤须能缠绕。藤叶坚韧。'};
    const ref=bookPowers(entry);
    const book=new Map([['林岚',ref]]);
    const items=[npc('在场','是'),npc('武魂','花藤'),npc('等级','21级'),npc('状态','练习')];
    const sheet=rows=>personSheet(roster(rows)[0],null,ref);
    assert.match(sheet(items),/藤须能缠绕。藤叶坚韧。/);
    assert.match(sheet([npc('在场','是')]),/花藤（推定）/);
    assert.match(powerNotes([],items,'',book).join(''),/藤叶坚韧/);
    assert.doesNotMatch(sheet([npc('武魂','花火')]),/藤须能缠绕/);
    const html=sheet([...items,npc('武魂说明','已进化为金色藤须')]);
    assert.equal(html.split('已进化为金色藤须').length,2);
    assert.doesNotMatch(html,/藤叶坚韧/);
    assert.match(html,/<h3>修炼<\/h3>/);
    const twin=sheet([npc('武魂','飞鸟、花藤'),npc('武魂说明','飞鸟：高空盘旋；花藤：藤叶坚韧')]);
    assert.match(twin,/<h4>飞鸟<\/h4>.*高空盘旋.*<h4>花藤<\/h4>.*藤叶坚韧/);
    const player=stateHtml([hero('武魂','冰镜'),hero('武魂说明','可折射亮光'),hero('等级','12级')],'主角');
    assert.match(player,/<h3>修炼<\/h3>/);
    assert.doesNotMatch(player,/修炼与装备/);
});
test('动态按人物、原著节点和本地事项分别归并，删一条不删同楼其他条目',()=>{
    const row=(floor,time,progress)=>({floor,delta:{world:{floor,time,era:'D2',anchor:'D2·111#1',
        people:[{name:'林岚',activity:progress,goal:'修船',origin:1}],developments:[
            {step:floor,basis:'D2·111#1',subject:'旧港'+floor,progress},
            {subject:'码头',progress:'封航'+floor}
        ]}}});
    const active=[row(1,'早晨','备料'),row(2,'中午','补帆'),{floor:3,delta:{world:{floor:3,time:'傍晚',people:[],developments:[]}}}];
    const before=worldPage(active,'D2');
    assert.equal((before.match(/world-box/g)||[]).length,3);
    assert.doesNotMatch(before,/备料|封航1|傍晚|早晨|暂无新动向/);
    assert.match(before,/补帆/);
    const w=active[1].delta.world;
    const thread=worldThread(w,w.developments[0]);
    active.push({floor:4,memory:{stateEdits:[stateManualEdit('removeWorld',{floor:2,thread})]}});
    assert.doesNotMatch(worldPage(active,'D2'),/旧港/);
    assert.match(worldPage(active,'D2'),/封航2/);
    assert.equal(worldRecords(active,'D2')[0].people.length,1);
    assert.match(worldPage(active.slice(0,2),'D2'),/旧港2/);
});
test('仅主角状态变化不单独推演世界',()=>{
    const changes=[{...hero('状态','散步'),quote:'我在街上散步。'}];
    assert.equal(evolutionInput({previous:[],state:changes,changes,events:[],active:[],world:[],era:'',body:'我在街上散步。',floor:2}),null);
});
test('好感从 SQLite 读回后进入酒馆正文提示，可见档案和注入使用同一阶段',async t=>{
    const db=openStore(':memory:');
    t.after(()=>db.close());
    t.mock.method(globalThis,'fetch',async(url,opts)=>{
        const input=JSON.parse(opts.body);
        return Response.json(url.endsWith('/read')?db.read(input.scope):db.write(input));
    });
    let prompt='';
    const quote='林岚带我上船。';
    const ctx={name2:'演示卡',chatId:'fixture',chat:[{is_user:true,mes:'去码头。'},{mes:quote}],
        setExtensionPrompt(k,v){prompt=v;},extensionSettings:{},getRequestHeaders:()=>({}),saveSettingsDebounced(){}};
    const e=createEngine(()=>ctx,()=>{},async role=>({
        delta:{changes:[{...npc('好感度',45),quote}],cast:[{name:'林岚',presence:'是',quote}]},
        memory:{events:[]},recall:{picks:[]}
    })[role]);
    for(const role of ['memory','delta','recall'])e.config.profiles[role]={model:'fixture',url:'mock'};
    e.config.activeScope=e.current();
    await e.retry(1);
    ctx.chat.push({is_user:true,mes:'我去找林岚。'});
    await e.before([],8192,null,'normal');
    assert.match(prompt,/林岚·好感 45（信赖）.*默契护短/);
    e.stop();
});
