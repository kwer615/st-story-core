import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_CHARS,contextPlan,recentText,estimateTokens,packInjection} from '../lib/packing.js';
import {contextState,describeState,describeStateParts,lineage,project} from '../lib/ledger.js';
import {createEngine,labels} from '../lib/engine.js';

test('Long context keeps middle evidence but never inflates short or unknown windows',()=>{
    const prose='潮水。'.repeat(800)+'纸条交给了南岸的船工。'+'钟响。'.repeat(800);
    const small=contextPlan(8192);
    const long=contextPlan(1_000_000);
    assert.deepEqual(contextPlan(undefined),small);
    assert.equal(small.maxChars,MAX_CHARS);
    assert.equal(small.directory,4200);
    assert.ok(recentText(prose,small.recent).length<=small.recent);
    assert.equal(recentText(prose,long.recent),prose);
    assert.ok(long.directory>small.directory&&long.recall>small.recall);
    assert.equal(long.maxChars,long.status+long.recall);
    assert.equal(long.recent,contextPlan(2_000_000).recent);
    const extra='🌙'.repeat(11000);
    for(const n of [980,8192,8196,long.recent]){
        const trimmed=recentText(extra,n);
        assert.ok(trimmed.length<=n);
        assert.ok(trimmed.isWellFormed());
    }
});

test('Large recall windows preserve dialogue at the center of a long turn without enlarging the story injection',()=>{
    const plan=contextPlan(1_000_000);
    const standard=contextPlan(131072);
    assert.equal(contextPlan(32768).recent,980);
    assert.equal(standard.recent,8192);
    assert.equal(contextPlan(196608).recent,12288);
    assert.equal(contextPlan(262144).recent,16384);
    assert.equal(plan.recent,16384);
    assert.equal(plan.maxChars,standard.maxChars);
    const exact='甲'.repeat(8188)+'青石桥下等我。'+'乙'.repeat(8189);
    assert.equal(exact.length,16384);
    assert.equal(recentText(exact,plan.recent),exact);
    assert.doesNotMatch(recentText(exact,standard.recent),/青石桥下/);
    const over=recentText(exact+'终',plan.recent);
    assert.equal(over.length,plan.recent);
    assert.ok(over.startsWith('甲')&&over.endsWith('终'));
});

const stateHead={key:'state',text:'当前状态'};
const agreementHead={key:'agreements',text:'约定记录（按原楼时间理解，是否兑现看后续事实）'};
const recallHead={key:'recall',text:'相关记录'};
const traitsHead={key:'traits',text:'角色卡外貌参考（不表示在场，已有变化以本局为准）'};

test('Descriptions distinguish an absent person’s last location and outfit from enduring traits',()=>{
    const state=[['在场','否'],['位置','东门'],['状态','排队买票'],['衣着','灰外套'],['面容','银色眼睛']]
        .map(([field,value])=>({type:'人物',name:'小雨',field,value,floor:8}));
    const text=describeState(state);
    assert.match(text,/小雨·在场 否/);
    assert.match(text,/上次记录 · 小雨·位置 东门/);
    assert.match(text,/上次记录 · 小雨·衣着 灰外套/);
    assert.match(text,/上次记录 · 小雨·状态 排队买票/);
    assert.match(text,/小雨·面容 银色眼睛/);
    state[0].value='是';
    assert.match(describeState(state),/小雨·位置 东门/);
});
test('describeState keeps its text API and exposes selectable state parts',()=>{
    const state=[
        {type:'人物',name:'甲',field:'面容',value:'银发',floor:4},
        {type:'人物',name:'甲',field:'约定',value:'明早练剑',recordedAt:'X月1日',floor:3},
        {type:'场景',name:'场景',field:'地点',value:'东门',floor:2}
    ];
    const parts=describeStateParts(state,'甲');
    assert.equal(parts.text,describeState(state,'甲'));
    assert.equal(parts.text,[...parts.fields,parts.heading,...parts.agreements].filter(Boolean).join('\n'));
    assert.deepEqual(parts.fields,['场景·地点 东门','甲·面容 银发']);
    assert.equal(parts.heading,agreementHead.text);
    assert.deepEqual(parts.agreements,['甲（X月1日） 明早练剑']);

    const clipped=describeStateParts(state,'甲',20);
    assert.equal(clipped.heading,'');
    assert.equal(clipped.text,clipped.fields.join('\n'));
});

test('packInjection preserves the untruncated output and counts the final text once',async()=>{
    const entries=[
        {text:'提醒'},
        {text:'甲·位置 东门',heads:[stateHead]},
        {text:'甲（楼层 2） 明早见',heads:[stateHead,agreementHead]},
        {text:'[#1 约定] 今晚碰面\n原文 今晚见面',heads:[recallHead]},
        {text:'乙：蓝发',heads:[traitsHead]}
    ];
    const expected=[
        '提醒',
        '当前状态',
        '甲·位置 东门',
        agreementHead.text,
        '甲（楼层 2） 明早见',
        '相关记录',
        '[#1 约定] 今晚碰面',
        '原文 今晚见面',
        traitsHead.text,
        '乙：蓝发'
    ].join('\n');
    const calls=[];
    const output=await packInjection(entries,{
        maxChars:MAX_CHARS,
        tokenBudget:10000,
        countTokens:text=>{
            calls.push(text);
            return text.length;
        }
    });
    assert.equal(output,expected);
    assert.deepEqual(calls,[expected]);
});

test('packInjection drops a whole multiline evidence block instead of an orphan line or heading',async()=>{
    const prefix='提醒\n当前状态\n甲·位置 东门';
    const partial=prefix+'\n相关记录\n摘要行';
    const entries=[
        {text:'提醒'},
        {text:'甲·位置 东门',heads:[stateHead]},
        {text:'摘要行\n原文 不能拆开的证据',heads:[recallHead]},
        {text:'尾部'}
    ];
    const output=await packInjection(entries,{maxChars:partial.length,tokenBudget:Infinity});
    assert.equal(output,prefix+'\n尾部');
    assert.doesNotMatch(output,/相关记录|摘要行|原文/);
});

test('state fields remain independently selectable and agreement headings only travel with agreements',async()=>{
    const bigField='甲·目标 '+'长'.repeat(80);
    const smallField='乙·在场 是';
    let output=await packInjection([
        {text:bigField,heads:[stateHead]},
        {text:smallField,heads:[stateHead]}
    ],{maxChars:15,tokenBudget:Infinity});
    assert.equal(output,'当前状态\n'+smallField);

    const longAgreement='甲（楼层 2） '+'长'.repeat(100);
    const shortAgreement='乙（楼层 1） 明日练剑';
    const limit=('当前状态\n'+agreementHead.text+'\n'+shortAgreement).length;
    output=await packInjection([
        {text:longAgreement,heads:[stateHead,agreementHead]},
        {text:shortAgreement,heads:[stateHead,agreementHead]}
    ],{maxChars:limit,tokenBudget:Infinity});
    assert.equal(output,'当前状态\n'+agreementHead.text+'\n'+shortAgreement);
    assert.equal(output.split(agreementHead.text).length-1,1);

    output=await packInjection([
        {text:longAgreement,heads:[stateHead,agreementHead]}
    ],{maxChars:30,tokenBudget:Infinity});
    assert.equal(output,'');
});

test('packInjection enforces the 5800 character ceiling without splitting any block',async()=>{
    const bodies=Array.from({length:40},(_,i)=>'['+i+'] '+'证'.repeat(180));
    const entries=bodies.map(text=>({text,heads:[recallHead]}));
    const output=await packInjection(entries,{tokenBudget:Infinity});
    assert.ok(output.length<=MAX_CHARS);
    assert.ok(output.includes(recallHead.text));
    bodies.forEach((body,i)=>{
        const marker='['+i+']';
        if(output.includes(marker))assert.ok(output.includes(body));
    });
});

test('provided token counts use the actual final text and are not repeated',async()=>{
    const actualCalls=[];
    const actualOutput=await packInjection(['alpha','beta'],{
        maxChars:100,
        tokenBudget:2,
        countTokens:text=>{
            actualCalls.push(text);
            return (text.match(/[A-Za-z]+/g)||[]).length;
        }
    });
    assert.equal(actualOutput,'alpha\nbeta');
    assert.deepEqual(actualCalls,['alpha\nbeta']);

    const calls=[];
    const entries=['甲'.repeat(4),'乙'.repeat(10),'丙'];
    const output=await packInjection(entries,{
        maxChars:100,
        tokenBudget:6,
        countTokens:text=>{
            calls.push(text);
            return text.length;
        }
    });
    const expected='甲'.repeat(4)+'\n丙';
    assert.equal(output,expected);
    assert.ok(calls.includes(expected));
    assert.equal(calls.filter(text=>text===expected).length,1);
    assert.equal(new Set(calls).size,calls.length);
});

test('without a token counter the packer uses a conservative estimate',async()=>{
    const first='甲'.repeat(30);
    const output=await packInjection([first,'乙'.repeat(30)],{
        maxChars:5800,
        tokenBudget:50
    });
    assert.equal(output,first);
    assert.ok(estimateTokens(output)<=50);
});

test('packInjection batches over-budget refinement within twelve counts and keeps earlier blocks',async()=>{
    const entries=Array.from({length:100},(_,i)=>`条目${String(i).padStart(2,'0')} ${'字'.repeat(8)}`);
    const budget=450;
    const calls=[];
    const output=await packInjection(entries,{
        maxChars:10000,
        tokenBudget:budget,
        countTokens:text=>{
            calls.push(text);
            return text.length;
        }
    });
    const expected=[];
    let length=0;
    for(const entry of entries){
        const next=length?length+1+entry.length:entry.length;
        if(next>budget)break;
        expected.push(entry);
        length=next;
    }
    assert.equal(calls[0],entries.join('\n'));
    assert.ok(calls.length<=12);
    assert.equal(output,expected.join('\n'));
    assert.ok(output.length<=budget);
});

test('packInjection skips an overlong first block and keeps later short blocks with bound headings',async()=>{
    const multiline='短一\n第二行';
    const entries=[
        {text:'超'.repeat(200),heads:[recallHead]},
        {text:multiline,heads:[agreementHead]},
        {text:'短二',heads:[agreementHead]}
    ];
    const expected=[agreementHead.text,multiline,'短二'].join('\n');
    const calls=[];
    const output=await packInjection(entries,{
        maxChars:1000,
        tokenBudget:expected.length,
        countTokens:text=>{
            calls.push(text);
            return text.length;
        }
    });
    assert.equal(output,expected);
    assert.ok(calls.length<=12);
    assert.doesNotMatch(output,/超|相关记录/);
    assert.equal(output.split(agreementHead.text).length-1,1);
});

test('packInjection falls back to estimates when token counting fails or returns invalid values',async()=>{
    const entries=['甲'.repeat(4),'乙'.repeat(10),'丙'];
    const expected='甲'.repeat(4)+'\n丙';
    const counters=[
        ()=>{throw new Error('sync failure');},
        async()=>{throw new Error('async failure');},
        ()=>Number.NaN,
        async()=>-1,
        (()=>{
            let calls=0;
            return text=>{
                if(calls++===0)return text.length;
                throw new Error('refinement failure');
            };
        })()
    ];
    for(const countTokens of counters){
        const output=await packInjection(entries,{maxChars:100,tokenBudget:6,countTokens});
        assert.equal(output,expected);
        assert.ok(estimateTokens(output)<=6);
    }
});

test('engine refreshes a waiting state after recall and injects evidence as one block',async()=>{
    const chat=[
        {is_user:true,mes:'开始',swipe_id:0},
        {is_user:false,mes:'前楼提到今晚见面。',swipe_id:0},
        {is_user:true,mes:'继续',swipe_id:0},
        {is_user:false,mes:'潮水。'.repeat(2500)+'纸条交给了南岸的船工。'+'钟响。'.repeat(2500),swipe_id:0},
        {is_user:true,mes:'甲，我们去哪里？',swipe_id:0}
    ];
    const chatId='pack-review92';
    const name2='测试';
    const scope=JSON.stringify([name2,chatId]);
    const prompts=[];
    const counts=[];
    const config={
        profiles:{recall:{url:'mock://recall',model:'mock'}},
        era:'D2',book:'',activeScope:scope,size:90
    };
    const ctx={
        chat,chatId,name2,
        extensionSettings:{st_story_core:config},
        getCurrentChatId:()=>chatId,
        getRequestHeaders:()=>({}),
        saveSettingsDebounced:()=>{},
        loadWorldInfo:async()=>({entries:{}}),
        setExtensionPrompt:(slot,text)=>prompts.push({slot,text}),
        getTokenCountAsync:async text=>{
            counts.push(text);
            return text.length;
        }
    };
    const line=await lineage(ctx);
    const baseRow={
        floor:1,id:line.path.get(1),
        memory:{events:[{
            title:'约定',summary:'今晚碰面',people:['甲'],knownBy:['乙'],
            place:'东门',kind:'约定',part:1,quote:'今晚见面'
        }]},
        delta:{changes:[
            {type:'人物',name:'甲',field:'面容',value:'旧面容'},
            {type:'场景',name:'场景',field:'地点',value:'旧地点'},
            {type:'人物',name:'甲',field:'约定',value:'旧约定'}
        ]}
    };
    const initialRows=[baseRow];
    const updatedRows=[baseRow,{
        floor:3,id:line.path.get(3),
        delta:{changes:[
            {type:'人物',name:'甲',field:'面容',value:'新面容'},
            {type:'场景',name:'场景',field:'地点',value:'新地点'},
            {type:'人物',name:'甲',field:'约定',value:'明日练剑'}
        ]}
    }];
    const originalFetch=globalThis.fetch;
    let reads=0;
    globalThis.fetch=async()=>({ok:true,json:async()=>reads++?updatedRows:initialRows});
    const payloads=[];
    try{
        const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,payload)=>{
            payloads.push({role,payload});
            return {picks:[{id:'E1-0'}]};
        });
        await engine.before('normal',1_000_000,undefined,'normal');

        const initialProject=project(initialRows,line.path);
        const initialStatus=describeState(contextState(initialProject.state,true),'我们去哪里？');
        assert.equal(payloads[0].role,'recall');
        assert.equal(payloads[0].payload.status,initialStatus);
        const last=payloads[0].payload.recent.at(-1)[1];
        assert.equal(last.length,chat[3].mes.length);
        assert.equal(last,chat[3].mes);
        assert.doesNotMatch(engine.data.preview,/南岸的船工/);
        assert.equal(initialStatus,'甲·面容 旧面容');

        const preview=engine.data.preview;
        assert.equal(preview,prompts.at(-1).text);
        assert.doesNotMatch(preview,/上楼状态尚未补齐/);
        assert.doesNotMatch(preview,/旧面容|旧地点|旧约定/);
        assert.match(preview,/新地点/);
        assert.match(preview,/新面容/);
        assert.match(preview,/明日练剑/);
        assert.match(preview,/今晚碰面\n原文 今晚见面/);
        assert.ok(preview.indexOf('当前状态')<preview.indexOf('相关记录'));
        assert.deepEqual(counts,[preview]);
        assert.equal(typeof labels.recall,'string');
    }finally{
        globalThis.fetch=originalFetch;
    }
});
