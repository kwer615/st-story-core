import assert from 'node:assert/strict';
import test from 'node:test';
import {passageMemory} from '../lib/passage-memory.js';
import {cues,remindersFor} from '../lib/association.js';
import {readTurn} from '../lib/turn-recall.js';
import {materialize} from '../lib/recall.js';

// No event, summary, model cue or embedding contains these answers.
async function book(first,others,tip='窗外静悄悄的。',n=96) {
    const chat=[{mes:'序章。'}];
    function add(mes){chat.push({is_user:true,mes:'继续。'},{mes});}
    add(first);
    for(let i=0;i<n;i++)add(others[i%others.length]+' 第'+(i+1)+'天。');
    add(tip);
    const turns=chat.flatMap((m,i)=>m.is_user?[]:[{floor:i,id:'r'+i,parent:'r'+(i-2),version:1,memory:{events:[]}}]);
    const data={scope:'book',events:[],state:[],turns,active:turns.slice(1),path:new Map(turns.map(r=>[r.floor,r.id]))};
    const archive=passageMemory();
    const sync=()=>archive.sync(data,chat);
    await sync();
    const find=q=>archive.find(q,data,chat);
    const prior=()=>archive.prior(data,chat,cues);
    const trace=q=>archive.trace(q,data,chat);
    return {chat,data,archive,sync,prior,find,trace};
}
const incident='程音到西埠找我时，赔了十二枚旧币。';
const ordinary=['程音匆匆赶去学校。','来往西埠的客轮加了一班。'];
const now='我望见西埠的船上站着程音。';
const receipt='信筒由程音保管，里面塞着两张黄纸。';
const again='程音在我对面坐下。';
const ask='我问她信筒里有什么？';
const separate=['程音看了看脚边的猫。','信筒空着。'];
test('高频人名不抵消只在一楼出现过的两字物名，单说人名依然不捞全档',async()=>{
    const {find}=await book(receipt,[separate[0]],again);
    assert.deepEqual(find('程音的信筒呢？').map(r=>r.floor),[2]);
    assert.deepEqual(find('程音呢？'),[]);
});
test('上轮说人，本轮问物，只有旧楼原句出现在候选中，是否交给正文仍由召回模型选',async()=>{
    for (const fillers of [separate,[separate[0]],[separate[1]]]) {
        const {archive,chat,data}=await book(receipt,fillers,again);
        for (const accept of [true,false]) {
            let calls=0;
            const turn=await readTurn({
                archive,chat,data,query:ask,recent:[['正文',again]],last:again,
                visible:[],world:[],player:'我',budget:4900,hiddenBefore:chat.length-10,
                check(){},makeStatus:()=>'',find:async()=>({}),
                task:async(role,input)=>{
                    calls++;
                    const matches=input.directory.filter(s=>s.includes('黄纸'));
                    assert.equal(matches.length,1);
                    assert.ok(!input.reminders);
                    return {picks:accept?[{id:matches[0].split(' ')[0]}]:[]};
                }
            });
            assert.equal(turn.error,'');
            assert.equal(calls,1);
            const sent=materialize(turn.selection,turn.index,chat,ask).join('\n');
            assert.equal(sent.includes(receipt),accept);
            assert.ok(!sent.includes(again));
        }
    }
});
test('接话的关键物品在玩家长输入中段时也能关联，不截去后面的实际问题',async()=>{
    const {data,chat,archive}=await book(receipt,separate,again);
    const query='我把袖口上沾到的灰尘拂开。'.repeat(21)+ask+'等她想起来。'.repeat(36);
    assert.deepEqual(archive.prior(data,chat,cues,query).map(r=>r.floor),[2]);
});
test('接话的人名在上轮长正文中间，给召回模型的是那句真原文，不能借用被撤下的中间段',async()=>{
    const tip='河水拍岸。'.repeat(364)+again+'晚霞很红。'.repeat(495);
    const {data,chat,archive,sync}=await book(receipt,separate,tip);
    const linked=()=>archive.prior(data,chat,cues,ask);
    assert.deepEqual(linked().map(r=>[r.floor,r.sceneQuote]),[[2,again]]);
    data.archived=[{floor:chat.length-1,part:3}];
    await sync();
    assert.deepEqual(linked(),[]);
});
test('跨轮联想只用当前分支可见的定稿，不能从已撤回的段落和草稿推断',async()=>{
    const {data,chat,archive,sync}=await book(receipt,separate,again);
    const linked=()=>archive.prior(data,chat,cues,ask).map(r=>r.floor);
    assert.deepEqual(linked(),[2]);
    for (const floor of [2,chat.length-1]) {
        data.archived=[{floor,part:1}];
        await sync();
        assert.deepEqual(linked(),[]);
        data.archived=[];
        chat[floor].is_hidden=true;
        await sync();
        assert.deepEqual(linked(),[]);
        chat[floor].is_hidden=false;
        await sync();
        assert.deepEqual(linked(),[2]);
    }
    archive.reader(data,chat)(again+'\n');
    chat.at(-1).mes='船头停着一只鸟。';
    await sync();
    assert.deepEqual(linked(),[]);
});
test('两轮独立的高频词只有在旧楼确有同句关系时才联想，常见搭配不刷屏',async()=>{
    for (const [first,others] of [['程音在外等候。桌上放着信筒。',separate],[receipt,[...separate,receipt]]]) {
        const {data,chat,archive}=await book(first,others,again);
        assert.deepEqual(archive.prior(data,chat,cues,ask),[]);
    }
});
test('单独高频但成对少见的人和地点可以在不同语序下找回，普通提及不混进来',async()=>{
    const {find,trace}=await book(incident,ordinary);
    for(const q of ['程音后来在西埠给了我什么？','西埠 程音']){
        for(const hits of [find(q),trace(q)])assert.deepEqual(hits.map(r=>r.floor),[2]);
    }
    assert.deepEqual(find('去西埠。'),[]);
    assert.deepEqual(find('我去看程音。'),[]);
});
test('同场组合可由定稿中部触发，供模型选取，拒选不注入',async()=>{
    const latest='窗外的雨声大了。'.repeat(140)+now+'她伸手推开窗。'.repeat(170);
    const {archive,chat,data}=await book(incident,ordinary,latest);
    for(const pick of [true,false]){
        let calls=0;
        const turn=await readTurn({
            archive,chat,data,query:'好。',recent:[['正文',latest.slice(-40)]],last:latest,
            visible:[],world:[],player:'我',budget:4900,hiddenBefore:chat.length-10,
            check(){},makeStatus:()=>'',find:async()=>({}),
            task:async(role,input)=>{
                calls++;
                const found=input.directory.find(r=>r.includes('十二枚旧币'));
                assert.ok(found,'missing original in the selector directory');
                const id=found.split(' ')[0];
                assert.deepEqual(input.reminders,[{quote:now,ids:[id]}]);
                return {picks:pick?[{id}]:[]};
            }
        });
        assert.equal(turn.error,'');
        assert.equal(calls,1);
        const text=materialize(turn.selection,turn.index,chat,'好。').join('\n');
        assert.equal(text.includes('十二枚旧币'),pick);
        assert.ok(!text.includes(now));
    }
});
test('先比原文位置，不让几十楼里相隔数百字的词挤掉真正同场的原句',async()=>{
    const apart='乔白上了火车。'+'窗帘挡了一半的光。'.repeat(52)+'邮差送来信筒。';
    const first='信筒留给乔白，上面刻了五月初三。';
    const {find,prior}=await book(first,[apart,...Array(4).fill('人们沿路散去。')],'乔白随身带着一个信筒。',180);
    assert.equal(find('乔白的信筒上刻着什么？')[0]?.floor,2);
    assert.ok(prior().some(r=>r.floor===2));
});
test('旧事里的整件物品只出现过一次，常见的局部称呼不能抹掉它',async()=>{
    const {prior,find}=await book('青铜发簪弯了，尾端是一只鸟。',['桥边有青铜发饰。','铜发簪是她的。'],'她拿起青铜发簪。');
    assert.ok(find('青铜发簪').some(r=>r.floor===2));
    assert.ok(prior().some(r=>r.floor===2));
});
test('一大段正文里另有许多零散的字面匹配，不能把唯一的组合挤出首轮候选',async()=>{
    const quiet=Array.from({length:36},(_,i)=>'船'+String.fromCharCode(0x6800+i)+'号');
    const mentions=quiet.map((name,i)=>(i%2?'程音冲我挥手。':'船只停在西埠。')+
        [name,quiet[(i+1)%36],quiet[(i+2)%36]].join('。')+'。');
    const {prior,find}=await book(incident,mentions,now+quiet.join('，')+'。',108);
    assert.ok(find('西埠的程音呢？'+quiet.join('，')).some(r=>r.floor===2));
    assert.ok(prior().some(r=>r.floor===2));
});
test('分段和删除按原文坐标检查，不能把分段两边的相邻字算成一对',async()=>{
    const skipped='甲'.repeat(648)+'程音西埠。';
    const {prior}=await book(skipped,ordinary,now);
    assert.deepEqual(prior(),[]);
    const late=await book('甲'.repeat(675)+incident,ordinary,now);
    const hit=late.prior()[0];
    assert.equal(hit?.part,2);
    assert.ok(hit.quote.includes('十二枚旧币'));
    late.data.archived=[{floor:2,part:2}];
    await late.sync();
    assert.deepEqual(late.prior(),[]);
});
test('常见搭配、分属两句话的东西或相隔很远的线索不触发主动联想',async()=>{
    for(const [original,tip] of [[incident,'去一趟西埠。程音过两天再来。'],['昨晚程音去了旅馆。西埠的车已经走了。',now],
        ['程音走到城外，'+'一阵风吹过。'.repeat(40)+'下周才到西埠。',now]]){
        const {prior}=await book(original,ordinary,tip);
        assert.deepEqual(prior(),[]);
    }
    const many=await book(incident,[incident,'旧货铺正在清仓。'],now);
    assert.deepEqual(many.prior(),[]);
});
test('撤回、隐藏、换分支后，组合索引和流式预读都不能复活失效的原文',async()=>{
    const {archive,chat,data,prior,sync}=await book(incident,ordinary,now);
    assert.ok(prior().some(r=>r.floor===2));
    const tip=data.turns.pop();
    const read=archive.reader(data,chat);
    read(now+'\n');
    data.turns.push(tip);
    data.archived=[{floor:2,part:1}];
    await sync();
    assert.deepEqual(prior(),[]);
    data.archived=[];
    chat[2].is_hidden=true;
    await sync();
    assert.deepEqual(prior(),[]);
    chat[2]={mes:'天气不错。'};
    data.active[0]={...data.active[0],id:'other'};
    data.path.set(2,'other');
    await sync();
    assert.deepEqual(prior(),[]);
    assert.deepEqual(remindersFor(prior(),[]),[]);
});
