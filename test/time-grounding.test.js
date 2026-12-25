import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryResult,project,describeState} from '../lib/ledger.js';
import {candidates,materialize} from '../lib/recall.js';
import {datedRecord} from '../lib/story-days.js';
import {storyPreview} from '../lib/timeline.js';
import {eventHistory} from '../lib/engine.js';

const day=n=>'联邦历9年3月'+n+'日 19:00';
const quote='我和叶青在北门比了一场，最后她的木剑脱了手。';
const battle={title:'昨天北门比试',kind:'亲历',people:['叶青'],knownBy:['叶青'],place:'北门',
    part:1,summary:'昨天在北门和叶青比剑。',quote};
const clock=(floor,d,e)=>({floor,id:String(floor),memory:{events:e?[e]:[]},
    delta:{changes:[{type:'场景',name:'场景',field:'时间',value:day(d)}]}});
test('留在人物状态和约定里的相对日期按写入当天换算，不能拿本轮日期替代',()=>{
    const first=clock(0,16);
    first.delta.changes.push({type:'人物',name:'叶青',field:'状态',value:'昨天比剑伤了手腕。',quote:'昨天比剑伤了手腕。'},
        {type:'人物',name:'叶青',field:'约定',value:'明天借一柄剑。',quote:'明天借一柄剑。'});
    const later=clock(2,19);
    const {state}=project([first,later],new Map([[0,'0'],[2,'2']]));
    const prompt=describeState(state,'叶青');
    assert.match(prompt,/“昨天”指3月15日（4天前）/);
    assert.match(prompt,/“明天”指3月17日（前天）/);
    assert.equal(state.find(r=>r.field==='状态').value,'昨天比剑伤了手腕。');
});
test('旧记忆与新增事件都拒收凭空编的昨天，按本轮日历计算，日期不随楼数变化',()=>{
    const fresh=memoryResult({events:[battle]},[{id:1,text:quote}]).events[0];
    assert.doesNotMatch(fresh.title+fresh.summary,/昨天/);
    const rows=[clock(0,15,battle),clock(2,19)];
    const m=project(rows,new Map([[0,'0'],[2,'2']]));
    for(const [query,gap] of [['北门比试',4],['三天后，我再次来到北门。',7],['我说：“三天后，北门见。”',4]]){
        const idx=candidates(m.events,[],query,'',m.state);
        for(const original of [true,false]){
            const result=materialize({picks:[{id:'E0-0',original}]},idx,[{mes:quote}],query);
            for(const s of [idx.directory.join(' '),result.join(' ')]){
                assert.ok(s.includes(day(15)+'（'+gap+'天前）'),s);
                assert.doesNotMatch(s,/昨天/);
            }
        }
    }
    assert.ok(battle.summary.includes('昨天'));
    assert.equal(eventHistory(m.events,3).earlier[0].recordedAt,day(15));
});
test('转述时间、亲历时间和现在分开，旧引文逐字保留',()=>{
    const report={...battle,title:'回忆北门比试',kind:'回忆',quote:'昨天我在北门和叶青比剑。',priorId:'E0-0',priorQuote:quote};
    const m=project([clock(0,15,battle),clock(2,16,report),clock(4,19)],new Map([[0,'0'],[2,'2'],[4,'4']]));
    const idx=candidates(m.events,[],'回忆北门比试','',m.state);
    const result=materialize({picks:[{id:'E2-0'}]},idx,[{mes:quote},{},{mes:report.quote}],'北门比试').join('\n');
    assert.ok(result.includes(day(16)+'（3天前）'));
    assert.match(result,/“昨天”指3月15日（4天前）/);
    assert.ok(result.includes(day(15)+'（4天前）'));
    assert.ok(result.includes(report.quote));
});
test('日历差按自然日，支持跨午夜、闰日、跨年和带楼号的时间，不把不确定日期硬算成昨天',()=>{
    for(const [before,now,label] of [
        [day(18),day(18),'今天'],[day(18),'#16 联邦历 9年 3月19日 00:01','昨天'],
        ['联邦历8年2月28日','联邦历8年3月1日','前天'],['联邦历8年12月30日','联邦历9年1月3日','4天前'],
        ['联邦历九年三月十五日',day(19),'4天前']]){
        assert.ok(datedRecord(before,now).includes('（'+label+'）'));
    }
    for(const now of [day(1),'别历9年3月16日','3月16日','联邦历9年2月30日','几天后',undefined])
        assert.equal(datedRecord(day(15),now),day(15));
    const scene={时间:day(19)};
    for(const q of ['三天后再来。','我们约好三天后见面。','如果三天后，他还没有回来。','三天后？','几天后，我到门口。'])
        assert.equal(storyPreview(scene,q,[]),scene,q);
    assert.equal(storyPreview(scene,'三天后清晨，我到了。',[]).时间,'联邦历9年3月22日 清晨');
});
test('Conflicting relative dates fall back to original words for new and old events',()=>{
 const e={title:'交还钥匙',quote:'昨儿下午我把钥匙还了。',summary:'前天下午交还钥匙。',part:1,people:['小林'],knownBy:[]};
 const parts=[{id:1,text:e.quote}];
 assert.equal(memoryResult({events:[e]},parts).events[0].summary,e.quote);
 for(const summary of ['昨天下午交还钥匙。','前天借到，昨天还了。']){
    assert.equal(memoryResult({events:[{...e,summary}]},parts).events[0].summary,summary);
 }
 const row={id:'old',floor:2,memory:{events:[e]},delta:{changes:[{type:'场景',field:'时间',value:'五月十日'}]}};
 const {events}=project([row],new Map([[2,'old']]));
 const idx=candidates(events,[],'钥匙','',[]);
 const text=materialize({picks:[{id:events[0].id}]},idx,[{},{},{mes:e.quote}],'钥匙').join('');
 for(const s of [idx.directory.join(' '),text]){
    assert.ok(s.includes('五月十日')&&s.includes('昨儿')&&!s.includes('前天'));
 }
 assert.ok(e.summary.startsWith('前天'));
});
