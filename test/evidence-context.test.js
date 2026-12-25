import test from 'node:test';
import assert from 'node:assert/strict';
import {materialize,eventCalendar} from '../lib/recall.js';
import {describeStateParts} from '../lib/ledger.js';

const date=n=>'2042年4月'+n+'日';
function event(floor,s,extra={}){
    return {floor,id:'E'+floor+'-0',recordedAt:date(floor),title:s,summary:s,quote:s,part:1,
        people:['林岚','徐舟'],knownBy:['林岚','徐舟'],kind:'亲历',place:'剧场',...extra};
}
function run(events,choice,query,edit=()=>{},limit=5000){
    const chat=[],refs=[];
    for(const e of events){
        const m=chat[e.floor]??={mes:''};
        m.mes+=e.quote+'\n';
    }
    edit(chat);
    const index={byId:new Map(events.map(e=>[e.id,e])),events,player:'林岚',asOf:date(28)};
    const result=materialize({picks:[{id:choice.id,original:true}]},index,chat,query,limit,refs);
    return {text:result.join('\n'),refs,chat};
}
const alias=event(1,'徐舟抬起头说：“码头上的人都叫我雁尾。”',{summary:'徐舟说自己的外号是“雁尾”。'});
const deal=event(2,'徐舟托林岚把石榴木印章送到巡展大厅。',{kind:'约定'});
const errand=event(14,'林岚告诉徐舟，石榴木印章已送往巡展大厅。',{follows:deal.id,previousQuote:deal.quote});
const end=event(14,'徐舟和林岚在巡展大厅签收了石榴木印章。',{id:'E14-1',place:'展馆'});
test('只点到约定时，可从另一楼找回玩家使用的称呼及原先的当事人',()=>{
    const x=run([alias,deal],deal,'雁尾交代了什么？');
    assert.match(x.text,/都叫我雁尾/);
    assert.equal(x.refs.filter(r=>r.id===alias.id).length,1);
    assert.doesNotMatch(run([alias,deal],deal,'东西送到了吗？').text,/雁尾/);
});
test('有歧义、撤回、原文变动及转述不能作为外号证明',()=>{
    const twin=event(8,'黎和说：“我外号也叫雁尾。”',{summary:'黎和的外号是雁尾。',people:['林岚','黎和'],knownBy:['林岚','黎和']});
    for(const extra of [[alias,twin],[{...alias,inactive:true}],[{...alias,kind:'听闻'}],[{...alias,manual:true}],[{...alias,quote:'徐舟进来了。'}]])
        assert.doesNotMatch(run([...extra,deal],deal,'雁尾委托了什么？').text,/雁尾/);
    assert.doesNotMatch(run([alias,deal],deal,'雁尾托我做什么？',c=>c[1].is_hidden=true).text,/雁尾/);
});
test('一轮有多段行动，选到结果可反查通知及原约定，无须在存档里硬改关系',()=>{
    const other=event(14,'徐舟修好了幕布边的电机。',{id:'E14-2'});
    const all=[deal,errand,end,other],snap=structuredClone(all);
    const x=run(all,end,'这桩委托最后怎么样了？');
    assert.match(x.text,/托林岚.*印章[\s\S]*已送往[\s\S]*签收/);
    assert.doesNotMatch(x.text,/电机/);
    assert.equal(new Set(x.refs.map(r=>r.id)).size,3);
    assert.deepEqual(all,snap);
    assert.doesNotMatch(run(all,other,'这桩委托最后怎么样了？').text,/印章/);
});
test('同一人物的两件相似委托不自动指定其一，撤回与断开的关联不得绕行',()=>{
    const other={...deal,id:'E1-0',floor:1,quote:'徐舟也要林岚往巡展大厅运另一枚石榴木印章。'};
    assert.doesNotMatch(run([other,deal,end],end,'事情办好了？').text,/托林岚|另一枚/);
    for(const patch of [{inactive:true},{previousQuote:'另一次交谈'},{kind:'听闻'}]){
        assert.doesNotMatch(run([deal,{...errand,...patch},end],end,'事情办好了？').text,/托林岚/);
    }
    assert.doesNotMatch(run([deal,errand,end],end,'事情办好了？',c=>c[2].is_hidden=true).text,/托林岚/);
});
test('资料片段被截在半句时，取同段的上下文，不能越过段落边界或无视字数',()=>{
    const p=event(6,'在最右边的柜子里。',{id:'P6-1',passage:true});
    const edit=c=>c[6].mes='站长给他指了地下室的存放处。\n那台唱机'+p.quote+'柜门很沉。';
    assert.match(run([p],p,'在哪儿？',edit).text,/地下室[\s\S]*那台唱机在最右边/);
    const short=run([p],p,'在哪儿？',edit,32).text;
    assert.ok(short.includes(p.quote)&&short.length<=32);
});
test('日历跟随真正采用的证据，同日的别件事和最近其他人的事不会夹进来',()=>{
    const other=event(14,'南区码头的机工签收了水泵。',{id:'E14-2'}),more=event(19,'其他人在酒店办签证。');
    const events=[end,other,more];
    const {refs,chat}=run(events,end,'东西送到哪儿了？');
    const text=eventCalendar({events},chat,date(28),'东西送到哪儿了？',refs).join('\n');
    assert.match(text,/14天前.*印章/);
    assert.doesNotMatch(text,/水泵|办签证/);
});
test('旧事不靠账册补背景，当前持有物照常显示，只展开相关的物品来历',()=>{
    const notes=[{name:'提货单',note:'与旧客有关'},{name:'草图',note:'石窟的平面图'}];
    const state=[{type:'主角',field:'物品',value:'提货单、草图',name:'林岚',itemNotes:notes}];
    const text=describeStateParts(state,'草图画好了吗？',2000,undefined,'我拿出草图').text;
    assert.match(text,/提货单、草图/);
    assert.match(text,/石窟/);
    assert.doesNotMatch(text,/旧客/);
    assert.match(describeStateParts(state).text,/旧客/);
});
test('未选中事件时，行程中的城市名不等于主题；直接问日期仍可查找当天',()=>{
    const a=event(24,'参加开放日。',{place:'山城影剧院'});
    const b=event(27,'帮忙搬奖杯。',{place:'山城少年宫'});
    const events=[a,b],{chat}=run(events,a,'');
    const show=q=>eventCalendar({events},chat,date(28),q,[]).join('\n');
    assert.equal(show('山城，早饭后。我的床单送去洗了吗？'),'');
    assert.match(show('昨天有什么事？'),/奖杯/);
    assert.match(show('上回去山城影剧院那天呢？'),/开放日/);
    assert.doesNotMatch(show('上回去山城影剧院那天呢？'),/奖杯/);
});
test('同一称呼有两个不同来源，即使字面上只选了一个人，也不替玩家认人',()=>{
    const second=event(4,'黎和说自己的代号是雁尾。',{people:['林岚','黎和'],knownBy:['林岚','黎和']});
    assert.doesNotMatch(run([alias,second,deal],deal,'雁尾要我干什么？').text,/都叫我雁尾/);
});
test('单个地点或公共物品不能成为串接同一人的两件事的依据',()=>{
    const first=event(3,'林岚问徐舟借来一套木版工具。',{kind:'约定'});
    const note=event(11,'林岚去找徐舟借那套木版工具。',{follows:first.id,previousQuote:first.quote});
    const latter=event(11,'林岚帮徐舟清扫木版教室。',{id:'E11-1'});
    assert.doesNotMatch(run([first,note,latter],latter,'那天帮他干什么了？').text,/借来/);
});
test('有明确的同一件物品和当事人时，旧存档没存接续关系也可以核对交托原话',()=>{
    const first=event(2,'林岚，你替我保管一下七号青铜星盘。',{kind:'约定'});
    const later=event(12,'林岚从箱子里取出七号青铜星盘，还给徐舟。');
    const x=run([first,later],later,'之前他托我的事办完了吗？');
    assert.match(x.text,/保管一下七号青铜星盘/);
    const wrong={...later,people:['林岚','齐海'],knownBy:['林岚','齐海']};
    assert.doesNotMatch(run([first,wrong],wrong,'他托我的事呢？').text,/保管一下/);
    const mixed={...later,quote:'林岚取出九号青铜星盘递给徐舟。'};
    assert.doesNotMatch(run([first,mixed],mixed,'他托我的事呢？').text,/保管一下/);
});
test('改期了的约定不能靠物品相同单独回流',()=>{
    const first=event(2,'徐舟托我周四送走银丝珐琅耳坠。',{kind:'约定'});
    const change=event(3,'已经取消，不用再去。',{kind:'计划',follows:first.id,previousQuote:first.quote});
    const later=event(15,'林岚拿起银丝珐琅耳坠仔细端详。');
    assert.doesNotMatch(run([first,change,later],later,'还要再去吗？').text,/周四/);
});
test('先给选中的事件留足位置，再加入称呼背景',()=>{
    const other=event(8,'支出十元船费。'),events=[alias,deal,other];
    const {chat}=run(events,deal,'');
    const selected={picks:[{id:deal.id},{id:other.id}]};
    const index={events,byId:new Map(events.map(e=>[e.id,e])),player:'林岚'};
    const base=materialize(selected,index,chat,'谁来取？').join('\n');
    const text=materialize(selected,index,chat,'雁尾来取吗？',base.length+16).join('\n');
    assert.match(text,/木印章/);
    assert.match(text,/十元船费/);
    assert.ok(text.length<=base.length+16);
});
test('不把同一地名和不同编号的单据当成同一件事',()=>{
    const first=event(2,'林岚替徐舟收好了321号车的年度通行凭证。',{kind:'约定'});
    const second=event(3,'林岚把322号车的年度通行凭证拿给徐舟。');
    assert.doesNotMatch(run([first,second],second,'这是他的那张吗？').text,/321/);
});
