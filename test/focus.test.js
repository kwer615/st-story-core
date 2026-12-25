import test from 'node:test';
import assert from 'node:assert/strict';
import {dialogueProfiles, focusState, profileHints} from '../lib/focus.js';
import {worldHints} from '../lib/evolution.js';

test('focusState keeps relevant rows in their original order without mutating state',()=>{
    const state = [
        {type:'人物',name:'小明',field:'衣着',value:'蓝衣',floor:1},
        {type:'人物',name:'小明',field:'在场',value:'是',floor:1},
        {type:'场景',name:'场景',field:'地点',value:'学院',floor:2},
        {type:'人物',name:'离场者',field:'物品',value:'旧剑',floor:3},
        {type:'人物',name:'离场者',field:'在场',value:'否',floor:3},
        {type:'主角',name:'主角',field:'状态',value:'疲惫',floor:4},
        {type:'规则',name:'规则',field:'限制',value:'不能飞行',floor:5}
    ];
    for (const row of state) Object.freeze(row);
    Object.freeze(state);
    const copy = structuredClone(state);

    const focused = focusState(state, '去看看离场者');
    assert.notStrictEqual(focused, state);
    assert.deepEqual(focused.map(row => row.type + ':' + row.name + ':' + row.field), [
        '人物:小明:衣着',
        '人物:小明:在场',
        '场景:场景:地点',
        '人物:离场者:物品',
        '人物:离场者:在场',
        '主角:主角:状态',
        '规则:规则:限制'
    ]);
    assert.equal(focused.find(row => row.name === '离场者' && row.field === '在场').value, '否');
    assert.deepEqual(state, copy);
});

test('focusState does not treat single-character names as ordinary word substrings',()=>{
    const state = [
        {type:'人物',name:'天',field:'在场',value:'否'},
        {type:'人物',name:'明',field:'在场',value:'否'},
        {type:'人物',name:'小明',field:'在场',value:'否'},
        {type:'人物',name:'小明明',field:'在场',value:'否'},
        {type:'人物',name:'甲',field:'在场',value:'否'}
    ];

    const first = focusState(state, '今天天气不错，小明和甲在吗');
    assert.deepEqual(first.map(row => row.name), ['小明', '甲']);

    const second = focusState(state, '“明”转过身，小明也看过去');
    assert.deepEqual(second.map(row => row.name), ['明', '小明']);

    const longer = focusState(state, '小明明走了过来');
    assert.deepEqual(longer.map(row => row.name), ['小明明']);

    assert.deepEqual(focusState(state, '甲乙'), []);
});

test('profileHints reads only the requested sections and prioritizes named people',()=>{
    const world = [
        {label:'D2|人物·在场甲 在场甲',body:'  日常与性格:\n    - 习惯早起\n'.
            concat('  声线与原声:\n    - 说话缓慢\n')},
        {label:'D2|人物·小明 小明',body:'  外貌:\n    - 银发\n'.
            concat('  日常与性格:\n    - 习惯清晨练剑\n    - 待人温和\n    - 待人冷淡（推定）\n    - 未来关系：以后会离开\n').
            concat('  声线与原声:\n    - 说话简明\n    - “我一定会回来”\n').
            concat('  其他:\n    - 无关内容\n')},
        {label:'D2|人物·小红 小红',body:'  日常与性格:\n    - 待人直率\n'.
            concat('  声线与原声:\n    - 说话利落\n')},
        {label:'D2|人物·在场乙 在场乙',body:'  日常与性格:\n    - 习惯独处\n'.
            concat('  声线与原声:\n    - 说话轻\n')},
        {label:'D2|人物·外国角色 外国角色',foreign:true,body:'  日常与性格:\n    - 不应出现\n'}
    ];
    const state = [
        {type:'人物',name:'小明',field:'在场',value:'否'},
        {type:'人物',name:'小红',field:'在场',value:'否'},
        {type:'人物',name:'在场甲',field:'在场',value:'是'},
        {type:'人物',name:'在场乙',field:'在场',value:'是'}
    ];

    const hints = profileHints(world, '小明问小红，场上还有谁？', state, '已有：说话简明');
    assert.equal(hints.length, 4);
    assert.match(hints[0], /^小明：/);
    assert.match(hints[0], /习惯清晨练剑；待人温和/);
    assert.doesNotMatch(hints[0], /说话简明|推定|未来关系|对白|我一定会回来|银发|无关内容/);
    assert.match(hints[1], /^小红：/);
    assert.match(hints[2], /^在场甲：/);
    assert.match(hints[3], /^在场乙：/);
    assert.ok(hints.every(hint => hint.length <= 140));
    assert.ok(hints.every(hint => !hint.includes('外国角色')));
});

test('profileHints enforces four people, length, duplicate suppression, and empty evidence',()=>{
    const long = '待'.repeat(200);
    const world = Array.from({length:6}, (_, i)=>({
        label:'D2|人物·角色' + i + ' 角色' + i,
        body:'  日常与性格:\n    - ' + (i === 0 ? long : '待人温和') + '\n' +
            '  声线与原声:\n    - 说话简明\n    - “示例台词”\n'
    }));
    const state = world.map((_, i)=>({type:'人物',name:'角色' + i,field:'在场',value:'是'}));

    const hints = profileHints(world, '角色4和角色5', state, '');
    assert.equal(hints.length, 4);
    assert.deepEqual(hints.slice(0, 2).map(hint => hint.split('：')[0]), ['角色4', '角色5']);
    assert.ok(hints.every(hint => hint.length <= 140));
    assert.ok(hints.every(hint => !hint.includes('示例台词')));

    const duplicateWorld = [{
        label:'D2|人物·重复 重复',
        body:'  日常与性格:\n    - 待人温和\n  声线与原声:\n    - 说话简明\n'
    }];
    assert.deepEqual(profileHints(
        duplicateWorld,
        '',
        [{type:'人物',name:'重复',field:'在场',value:'是'}],
        '待人温和；说话简明'
    ), []);
    assert.deepEqual(profileHints([
        {label:'D2|人物·无资料 无资料',body:'  声线与原声:\n    - “只有示例”\n'}
    ], '无资料', [], ''), []);
});

test('Only unambiguous personal forms of address bring back profiles, state and offstage plans',()=>{
    const book=[
        {label:'D2|人物·蓝晴川',matches:['晴川','护盾','蓝盾阵法'],body:'日常与性格:\n - 守时。'},
        {label:'D2|人物·江南禾',matches:['江老师','实验室'],body:'日常与性格:\n - 喜静。'},
        {label:'D3|人物·赵晴川',matches:['晴川'],foreign:true}
    ];
    const state=['蓝晴川','江南禾'].map(name=>({name,type:'人物',field:'在场',value:'否',floor:6}));
    const active=[{delta:{world:{floor:8,era:'D2',people:state.map(p=>({name:p.name,activity:'在准备。'})),developments:[]}}}];
    const q='我找江老师和晴川。';
    assert.deepEqual(focusState(state,q,book),state);
    assert.deepEqual(profileHints(book,q,state),['蓝晴川：守时。','江南禾：喜静。']);
    assert.deepEqual(worldHints(active,'D2',state,q,null,book),['蓝晴川 · 在准备。','江南禾 · 在准备。']);
    for(const text of ['给实验室的护盾补能。','研究蓝盾阵法。','返回。']){
        assert.deepEqual(focusState(state,text,book),[]);
        assert.deepEqual(worldHints(active,'D2',state,text,null,book),[]);
    }
    const crowded=[...book,{label:'D2|人物·江晴川',matches:['晴川','江老师']}];
    assert.deepEqual(focusState(state,q,crowded),[]);
    assert.deepEqual(focusState(state,'找江晴川。',crowded),[]);
    assert.deepEqual(focusState(state,'找蓝晴川。',crowded),[state[0]]);
    assert.deepEqual(worldHints(active,'D2',state.map(r=>({...r,floor:10})),q,null,book),[]);
});

test('Long routines never clip a character trait or displace the actual voice',()=>{
    const body = '日常与性格:\n - ' + '上课。'.repeat(44) + '\n - 遇到分歧会先听完。\n声线与原声:\n - 讲话有礼貌。';
    assert.deepEqual(profileHints([{label:'D2|人物·小乔',body}], '小乔', []),
        ['小乔：讲话有礼貌。遇到分歧会先听完。']);
});

test('人物档案的不同性格标题和日常习惯都能取到，台词和关系段不混进来',()=>{
    for(const title of ['行事与性格','性格与处事','性格与日常','性格与配合','性格与关系','处境与性格',
        '两种状态与性格','习性与性格','日常与习惯','日常与行事','日常与习性']){
        const body = ['  '+title+'：','    - 对初见的人很客气。','  关系:','    - 师父已经离开。',
            '  声线与原声:','    - 说话轻。','    - “我一直在等。”'].join('\n');
        assert.deepEqual(profileHints([{label:'D3|人物·小溪',body}],'小溪',[]),
            ['小溪：说话轻。对初见的人很客气。'],title);
    }
});

test('背景给对白单独参考，离场推演不接收身份段的剧情，整份档案已经注入时不重复',()=>{
    const body = ['身份: 女，人类，海边长大的船匠。后来成了岛主。','**师承：**跟外祖父学造船。',
        '家庭背景: 推测家中富裕。','性格与处事：不轻易许诺。','声线与原声: 对长辈先问好。'].join('\n');
    const world = [{label:'D1|人物·小舟',body},{label:'D2|人物·小舟',foreign:true,body:'身份: 另一时代的同名者。'}];
    const state = [{type:'人物',name:'小舟',field:'在场',value:'是'}];
    const voices = ['小舟：对长辈先问好。不轻易许诺。'];
    const backgrounds = ['小舟：跟外祖父学造船。海边长大的船匠。'];
    assert.deepEqual(dialogueProfiles(world,'',state),{voices,backgrounds});
    assert.deepEqual(profileHints(world,'小舟',[]),voices);
    assert.deepEqual(dialogueProfiles(world,'小舟',[],body),{voices:[],backgrounds:[]});
    assert.deepEqual(dialogueProfiles(world,'小舟',[],voices[0]),{voices:[],backgrounds});
    assert.deepEqual(dialogueProfiles(world,'造船',[]),{voices:[],backgrounds:[]});
});

test('长日程和身份资料不挤占讲话习惯，性格优先于重复的日常事项',()=>{
    const body = ['身份: '+'守船。'.repeat(60),'日常与性格:', '  - '+'出海。'.repeat(40),
        '  - 待人周到，起争执也会先听完对方的话。','声线与原声: 说话温和。'].join('\n');
    const book = Array.from({length:6},(_,i)=>({comment:'D1|人物·阿'+i,content:body}));
    const {voices,backgrounds} = dialogueProfiles(book,'阿0、阿1、阿2、阿3、阿4、阿5',[]);
    assert.equal(voices.length,4);
    assert.equal(backgrounds.length,4);
    assert.ok(voices.every(t=>t.includes('说话温和。待人周到')&&!t.includes('出海')));
    assert.ok(backgrounds.every(t=>t.endsWith('：守船。')));
});
