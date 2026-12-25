import test from 'node:test';
import assert from 'node:assert/strict';
import {personalEvents,tracks,advance} from '../lib/continuity.js';
import {evolutionInput,plannerRequest,acceptWorld,worldHints} from '../lib/evolution.js';
import {project,memoryResult,summarizeTurn} from '../lib/ledger.js';
import {candidates,materialize} from '../lib/recall.js';
import {worldPage} from '../lib/sections.js';
import {personSheet} from '../lib/person-dialog.js';

const present=(name,value='否',floor=2)=>({type:'人物',field:'在场',name,value,floor});
const when=value=>({type:'场景',field:'时间',value});
const goal={type:'人物',field:'目标',name:'岑雨',value:'修好旧琴',floor:2,quote:'岑雨接过旧琴。'};
const seen={id:'E2-0',floor:2,kind:'亲历',title:'远望',summary:'远处看见岑雨练琴',people:['我','岑雨'],knownBy:['我'],quote:'她还在弹琴。',part:1};
const report={id:'E4-0',floor:4,kind:'听闻',title:'收到消息',summary:'消息里附有私密的另一件事',people:['老吴'],knownBy:['岑雨'],quote:'信上说今晚不演了。',part:1};
const base={previous:[],state:[when('历1年3月2日'),present('岑雨'),goal],changes:[goal],world:[],era:'D2',active:[],events:[seen,report],body:'',floor:4};
const makePlan=()=>acceptWorld({people:[{name:'岑雨',activity:'挑选新的琴弦',basis:'E4-0',goal:'修好旧琴',opportunity:'柜台边有新琴弦'}],developments:[]},evolutionInput(base),4);

test('No knowledge from being observed, no entire secret via hearsay, and no empty witness fallback',()=>{
    const {evidence}=evolutionInput(base).actors[0];
    assert.deepEqual(evidence.map(e=>e.id),['E4-0','S2-目标']);
    assert.equal(evidence[0].text,report.quote);
    assert.equal(personalEvents([{...seen,knownBy:[]}],'岑雨',new Map(),2).length,0);
    const sheet=personSheet({name:'岑雨',items:[]},null,null,base.events);
    assert.ok(sheet.includes(report.quote));
    assert.ok(!sheet.includes(seen.summary)&&!sheet.includes(report.summary));
});
test('A change of branch or a corrected witness list invalidates derived activity and the reunion hint',()=>{
    const first=makePlan();
    assert.equal(tracks([first],base.events).size,1);
    assert.equal(tracks([first],[seen]).size,0);
    const active=[{floor:4,delta:{world:first}}];
    assert.equal(worldHints(active,'D2',base.state,'去看岑雨',null,[],[seen]).length,0);
    assert.match(worldHints(active,'D2',base.state,'去看岑雨',null,[],base.events)[0],/新琴弦/);
    assert.match(worldPage(active,'D2',base.events),/人物目标/);
});
test('A goal persists across return. Only current, personally witnessed evidence can close it',()=>{
    const first=makePlan(),active=[{floor:4,delta:{world:first,changes:[when('历1年3月2日')]}}];
    const result={...seen,id:'E6-0',floor:6,title:'试音',summary:'岑雨修好了旧琴',quote:'岑雨弹响修好的旧琴。',knownBy:['岑雨','我']};
    const state=[when('历1年3月5日'),present('岑雨','是',6),goal],events=[...base.events,result];
    const input=evolutionInput({...base,active,events,state,previous:base.state,changes:[state[1]],floor:6});
    const actor=input.actors[0];
    assert.equal(actor.plan.origin,4);
    assert.equal(actor.sincePlan,3);
    const decision=resultId=>acceptWorld({people:[{name:'岑雨',basis:'E6-0',resultId,stage:'已落实',goal:'另开琴行',activity:'琴已修好'}],developments:[]},input,6);
    for(const id of ['E4-0','E2-0','E9-0'])assert.equal(decision(id).people.length,0);
    const done=decision('E6-0');
    assert.equal(done.people[0].goal,'修好旧琴');
    assert.equal(done.people[0].resultQuote,result.quote);
    assert.equal(tracks([first,done],base.events).get('岑雨').plan.stage,'推进中');
    assert.equal(tracks([first,done],events).get('岑雨').plan.stage,'已落实');
    assert.equal(advance(actor,actor.evidence[0],{activity:actor.plan.activity},6),undefined);
});
test('Actor-specific interpretations require the speaker, original words and a matching listener',()=>{
    const text='【岑雨】{我以为今晚不演了。}';
    const views=['岑雨','阿锦','小王'].map(name=>({name,belief:'以为演出已取消',quote:text}));
    const e=memoryResult({events:[{...report,quote:text,knownBy:['岑雨','阿锦'],views}]},[{id:1,text}]).events[0];
    assert.deepEqual(e.views.map(v=>v.name),['岑雨']);
    const data=project([{floor:4,id:'id',memory:{events:[e]}}],new Map([[4,'id']]));
    const index=candidates(data.events,[],'岑雨','',[]);
    const res=materialize({picks:[{id:'E4-0'}]},index,[{},{},{},{},{mes:text}],'岑雨');
    assert.match(res.join(''),/岑雨当时的理解/);
});
test('A direct source recalls the linked later transmission to the current listener only',()=>{
    const events=[seen,{...report,priorId:seen.id,priorQuote:seen.quote}];
    const chat=[{},{},{mes:seen.quote},{},{mes:report.quote}];
    const ask=name=>materialize({picks:[{id:seen.id}]},candidates(events,[],name,'',[]),chat,name).join('\n');
    assert.ok(ask('岑雨').includes(report.quote));
    assert.ok(!ask('老吴').includes(report.quote));
});
test('A doubly escaped line break is accepted only against an actual verbatim break',()=>{
    const raw={events:[{title:'通知',quote:'老师敲了敲桌子。\\n\\n【老师】{开始。}',part:1}]};
    const text='老师敲了敲桌子。\n\n【老师】{开始。}';
    assert.equal(memoryResult(raw,[{id:1,text}]).events[0].quote,text);
    assert.throws(()=>memoryResult(raw,[{id:1,text:text.replace('\n\n','然后')}]));
});
test('Earlier reports bring the newest matching account from the same informed speaker only',()=>{
    const rows=['南岸渡船还在维修','南岸渡船延至五月','南岸渡船下周复航','南岸渡船不能复航','南岸渡船另一种说法'].map((title,i)=>({
        ...report,id:'E'+i+'-0',floor:i,title,quote:title+'。',people:[i===3?'老宋':'老吴'],
        knownBy:i===4?['小张']:['我',i===3?'老宋':'老吴']
    }));
    const chat=rows.map(e=>({mes:e.quote}));
    const ask=query=>{
        const refs=[];
        materialize({picks:[{id:'E0-0'}]},candidates(rows,[],query,'',[]),chat,query,3600,refs);
        return refs.map(r=>r.id);
    };
    assert.deepEqual(ask('去问老吴南岸渡船的情况'),['E0-0','E2-0']);
    assert.deepEqual(ask('去找老吴商量修房子'),['E0-0']);
    assert.deepEqual(ask('南岸渡船的情况'),['E0-0']);
    chat[2].mes='已经改写';
    assert.deepEqual(ask('去问老吴南岸渡船的情况'),['E0-0']);
});
test('World results are keyed by a personal evidence reference, never a guess from ambiguous text',()=>{
    const actors=['甲','乙'].map(name=>({name,evidence:[{id:'E4-0',text:'共同经历'}]}));
    const input={...evolutionInput(base),actors},payload=plannerRequest(input);
    const one=payload.actors[0].evidence[0].id,two=payload.actors[1].evidence[0].id;
    assert.notEqual(one,two);
    const select=(basis,name)=>acceptWorld({people:[{name,basis,activity:'离开'}],developments:[]},input,6);
    assert.equal(select(two).people[0].name,'乙');
    assert.equal(select(two).people[0].basis,'E4-0');
    assert.equal(select('E4-0').unmatched,1);
    assert.equal(select(two,'甲').people.length,0);
    assert.equal(select('E4-0','甲').people.length,1);
    assert.equal(select('A3:E4-0').people.length,0);
});
test('A group exit can recover a copy error only from a confirmed departure in the same passage',async()=>{
    const quote='青石带着小陶和小杨穿过长街，沿着城外的大路逐渐远去。';
    const copy=quote.replace('逐渐','逐步');
    const cast=['青石','小陶','小杨','老李'].map(name=>({name,presence:'否',quote:copy}));
    const changes=[{type:'人物',name:'青石',field:'位置',value:'城外',quote:copy.slice(-15)},
        {type:'场景',name:'场景',field:'地点',value:'街口',quote:'穿过长街'}];
    const run=(kind='离场安排',original=quote,who=cast,people=cast.map(p=>p.name))=>summarizeTurn([{id:1,text:original}],{
        memory:async()=>({events:[{kind,title:'离城',people,quote:original,part:1}]}),
        delta:async()=>({cast:who,changes})
    });
    const {out,errors}=await run();
    assert.deepEqual(errors,[]);
    const left=x=>x.delta.changes.filter(r=>r.field==='在场').map(r=>r.name);
    assert.deepEqual(left(out),['青石','小陶','小杨']);
    assert.ok(out.delta.changes.some(x=>x.field==='位置'));
    assert.ok(out.delta.changes.every(x=>quote.includes(x.quote)));
    assert.deepEqual(left((await run('计划')).out),[]);
    assert.deepEqual(left((await run('离场安排',copy.replace('逐步','未步'))).out),[]);
    assert.deepEqual(left((await run('离场安排',quote,cast,[])).out),[]);
    assert.deepEqual(left((await run('离场安排',quote,cast.map(x=>({...x,presence:'是'})))).out),[]);
});
test('Parallel extraction joins the current summary for the planner without blocking the summary write',async()=>{
    const order=[];
    let release;
    const waiting=new Promise(r=>release=r);
    const pending=summarizeTurn([],{memory:async()=>{await waiting;return {events:[]}},delta:async()=>({changes:[]})},{},
        async(lane,value,current)=>{
            order.push(lane);
            if(lane==='delta'){release();assert.deepEqual((await current()).events,[]);order.push('planner');}
        });
    const {errors}=await pending;
    assert.deepEqual(errors,[]);
    assert.deepEqual(order,['delta','memory','planner']);
});

