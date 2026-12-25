import {taskDefinition} from './channel-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {playerSeed} from '../lib/player.js';
import {project,stateResult,storyText,sceneFields} from '../lib/ledger.js';
import {stateHtml} from '../lib/layout.js';
import {personSheet} from '../lib/person-dialog.js';
import {profileGroups,roster} from '../lib/people.js';
import {missingAppearance,appearanceGuide,cardAppearance,visualDescriptions} from '../lib/appearance.js';
import {worldRows,bookContext} from '../lib/recall.js';
import {createEngine} from '../lib/engine.js';
import {openStore} from '../server/store.mjs';
import {powerIndex} from '../lib/soul-skills.js';
import {channelFrame} from '../lib/kcat.js';

const intro=['【进入纪元 · 魂导历】','我叫林照（男，17），出身于南城。','外貌：黑发蓝眼，身材修长，穿灰外套、短靴和白袜。',
    '性格：随和。','过往经历：守过城门。','武魂配置：银丝尺（高级·器武魂；尺身可弯）；当前魂力等级：36级（先天 6 级魂力）。',
    '开局场景参考：学院。'].join('\n');
const seed=(data,mes=intro)=>playerSeed({chatMetadata:{variables:{douluo_state:data}},
    chat:[{mes:'开局'},{is_user:true,mes},{is_user:true,mes:intro}]});
const index=rows=>Object.fromEntries(rows.map(r=>[r.field,r.value]));
const replay=(initial,delta)=>project([{id:'a',floor:2,delta}],new Map([[2,'a']]),initial).state;
const quote='林照穿蓝衣，剩余五成魂力，林照月走入南城。';
const fact=(name,field,value)=>({type:'人物',name,field,value,quote});

test('Only the first user opening can fill gaps. Percent, level and innate power stay distinct',()=>{
    for(const snapshot of [undefined,'{',{uninitialized:true,player:{name:'待定'}}]){
        const p=index(seed(snapshot));
        assert.deepEqual([p.姓名,p.性别,p.年龄,p.出身,p.性格,p.经历],['林照','男','17岁','南城','随和','守过城门']);
        assert.deepEqual([p.等级,p.先天魂力,p.魂力,p.武魂],['36级','6级',undefined,'银丝尺']);
        assert.match(p.武魂说明,/器武魂.*尺身可弯/);
        assert.deepEqual([p.面容,p.身材,p.衣着,p.鞋子,p.袜履],['黑发蓝眼','身材修长','灰外套','短靴','白袜']);
    }
    assert.deepEqual(seed(null,'我叫冒名者'),[]);
    assert.deepEqual(seed(null,'引用\n'+intro),[]);
    assert.deepEqual(playerSeed({chat:[],name1:'上个聊天'}),[]);
    assert.equal(index(seed({player:{name:'别的角色'}})).外貌,undefined);
    const p=index(seed({player:{level:0,soulPowerPct:0,gender:'女',age:25,outfit:'白衣'}}));
    assert.deepEqual([p.姓名,p.等级,p.魂力,p.性别,p.年龄,p.衣着],['林照','0级','0%','女','25岁','白衣']);
});
test('Import keeps section headings distinct from field aliases and never seeds body content',()=>{
    const chest='胸部：甲；乳晕：乙；乳头：丙',privates='阴丘与毛发：甲；阴唇：乙；阴蒂：丙；穴口与穴道：丁';
    for(const appearance of [{chest,privates},'胸乳：'+chest+'；蜜穴：'+privates,chest+'；'+privates]){
        assert.deepEqual(cardAppearance({appearance}),{胸乳:chest,蜜穴:privates});
    }
    assert.deepEqual(cardAppearance({appearance:'胸部：旧记录；衣着：外套'}),{胸乳:'旧记录',衣着:'外套'});
    for(const gender of ['女','男']){
        const rows=seed({player:{name:'测试员',gender}},'');
        for(const field of ['胸乳','蜜穴']){
            assert.equal(index(rows)[field],undefined);
            assert.equal(missingAppearance(rows).主角.includes(field),gender==='女');
        }
    }
});
test('A combined card shoe and sock field cannot duplicate face or clothing in an empty column',t=>{
    const saved=globalThis.DouluoStateStore;
    t.after(()=>{globalThis.DouluoStateStore=saved;});
    globalThis.DouluoStateStore={getAppearanceDetails:person=>({legwear:person.appearance})};
    const rows=seed({player:{name:'林照',appearance:'黑发蓝眼，穿灰外套、短靴。'}},'非开局');
    const p=index(rows);
    assert.deepEqual([p.面容,p.衣着,p.鞋子,p.袜履],['黑发蓝眼','灰外套','短靴',undefined]);
    assert.ok(missingAppearance(rows).主角.includes('袜履'));
});
test('Card values import full equipment, detailed twin souls, multiple skills and independent clothing',()=>{
    const data={player:{name:'林照',innateSoulPower:8,level:45,soulPowerPct:62,appearance:'面容：绿眼；衣着：披风；鞋子：皮靴；袜履：长袜'},
        souls:[{name:'长剑',note:'剑刃薄',rings:[{index:1,years:400,color:'黄',source:'风兽',skill:'突刺',effect:'刺穿木盾'},
            {index:2,years:100000,color:'红',skills:[{name:'切风',effect:'斩断藤蔓'},{name:'寒星'}]}]},
            {name:'镜',rings:[{index:1,color:'紫',years:2100,skill:'反射'}]}],
        soulBones:[{name:'银骨',slot:'left_arm',skill:'破障'}],battleArmor:{tier:'一字',name:'雪',parts:[{name:'护腕',material:'银'}]},
        soulCores:[{name:'冰核',position:'丹田'}],soulSpirits:[{name:'幼鹿',ability:'寻路'}],customSkills:[{name:'步法',mastery:'熟练'}],domains:[{name:'寒域',effect:'减速'}]};
    const rows=seed(JSON.stringify(data)),p=index(rows);
    assert.deepEqual([p.等级,p.魂力,p.先天魂力,p.武魂],['45级','62%','8级','长剑、镜']);
    assert.deepEqual([p.面容,p.衣着,p.鞋子,p.袜履],['绿眼','披风','皮靴','长袜']);
    assert.match(p.魂环配比,/长剑.*黄.*红.*镜.*紫/);
    assert.equal(rows.find(r=>r.field==='魂环').rings.length,3);
    assert.equal(rows.find(r=>r.field==='魂技').skills.length,4);
    const html=stateHtml(rows,'主角');
    for(const term of ['spirit-list','400年','风兽','100000年','2100年','突刺','刺穿木盾','切风','寒星','反射','剑刃薄','银骨','破障','一字','护腕','冰核','幼鹿','步法','熟练','寒域','减速','长袜'])
        assert.ok(html.includes(term),term);
    assert.equal((html.match(/第一魂环/g)||[]).length,2);
    assert.doesNotMatch(html,/object Object|尺身可弯/);
    assert.doesNotMatch(stateHtml(seed(null),'主角'),/spirit-list/);
    const only=stateHtml(seed({player:{name:'林照',rings:'两黄一紫'},souls:[{name:'银丝尺'}]}),'主角');
    assert.match(only,/银丝尺.*两黄一紫/);
    assert.doesNotMatch(only,/spirit-list/);
});
test('Real player name is matched exactly at ingest and replay, no NPC skill ownership leak',()=>{
    const state=seed(null),raw={changes:[fact('林照','魂力','50%'),fact('林照月','位置','南城')],
        appearance:[{name:'林照',衣着:'蓝衣',quote}],cast:[{name:'林照',presence:'是',quote}]};
    const delta=stateResult(raw,[{text:quote}],{},[],{state});
    for(const d of [delta,{changes:[...raw.changes,fact('林照','服装','蓝衣')]}]){
        const rows=replay(state,d);
        assert.deepEqual(roster(rows).map(p=>p.name),['林照月']);
        assert.equal(index(rows).魂力,'50%');
        assert.equal(index(rows).衣着,'蓝衣');
    }
    const lean=stateResult({changes:[raw.changes[0]]},[{text:quote}],{},[],{state:[],user:intro});
    assert.equal(lean.changes[0].type,'主角');
    const later=stateResult({changes:[fact('林照','衣着','蓝衣')]},[{text:quote}],{},[],{state:[],seed:[],user:intro});
    assert.equal(later.changes[0].type,'人物');
    const line='林照的银丝尺第一魂环为黄色，魂技为缠绕。';
    const ring={name:'林照',spirit:'银丝尺',ring:1,color:'黄',quote:line};
    const result=stateResult({changes:[],soulRings:[ring],soulSkills:[{...ring,skill:'缠绕'}]},[{text:line}],{},[],{state});
    const rows=replay(state,result);
    assert.equal(roster(rows).length,0);
    assert.match(stateHtml(rows,'主角'),/第一魂环.*缠绕/);
    assert.deepEqual(missingAppearance([]).主角.slice(0,5),['面容','身材','衣着','鞋子','袜履']);
    assert.ok(!missingAppearance(seed({player:{name:'林照',gender:'男'}},'')).主角.includes('胸乳'));
});

const entry=(name,content)=>({comment:'D2|人物·'+name,content});
const book=powerIndex(worldRows({entries:[entry('珂珂','<珂珂>\n 身份: 女，学员。'),entry('轩梓文','性别：男性'),
    entry('霍雨浩','身份：男，人类'),{...entry('霍雨浩（女）','身份：女，学员'),disable:true},entry('天梦','身份: 雄性，魂兽'),
    entry('冰帝','身份：雌性，魂兽'),entry('未知者','身份：女王的护卫，男爵的学生。')]},'D2'));
test('World profile gender is scoped to the selected edition, saved gender wins in both popup and gaps',()=>{
    const rows=['珂珂','轩梓文','霍雨浩','天梦','冰帝'].map(n=>fact(n,'在场','是'));
    const missing=missingAppearance(rows,book);
    for(const person of roster(rows)){
        const female=['珂珂','冰帝'].includes(person.name);
        const profile=book.get(person.name);
        const html=personSheet(person,{},profile);
        assert.equal(profile?.gender,female?'女':'男');
        for(const field of ['胸乳','蜜穴']){
            assert.equal(html.includes(field),female);
            assert.equal(missing[person.name].includes(field),female);
        }
    }
    assert.ok(!book.get('未知者')?.gender);
    const override=[fact('珂珂','性别','男')];
    assert.doesNotMatch(JSON.stringify(profileGroups(override,{},book.get('珂珂'))),/胸乳|蜜穴/);
    assert.ok(!missingAppearance(override,book).珂珂.includes('蜜穴'));
});
test('Placeholders never suppress a gap or overwrite detail, brief observations still invite refinement',()=>{
    const before=[fact('珂珂','性别','女'),fact('珂珂','面容','黑色长发')];
    for(const value of ['正常','未知','未记录','未露','未见','未显露','被遮住','被衣物遮住','普通','一般','暂无','隐约可见']){
        const delta=stateResult({changes:[fact('珂珂','面容',value)],appearance:[{name:'珂珂',胸乳:value,蜜穴:value,quote}]},[{text:quote}]);
        assert.equal(delta.changes.length,0,value);
        assert.equal(index(replay(before,delta)).面容,'黑色长发');
        assert.ok(missingAppearance([...before,fact('珂珂','蜜穴',value)]).珂珂.includes('蜜穴'));
    }
    assert.ok(missingAppearance([...before,fact('珂珂','胸乳','饱满')]).珂珂.includes('胸乳'));
    const detailed=fact('珂珂','胸乳','记录甲');
    const thin=fact('珂珂','胸乳','饱满');
    assert.equal(index(replay([detailed],{changes:[thin]})).胸乳,'记录甲');
    assert.equal(index(stateResult({changes:[detailed,thin]},[{text:quote}]).changes).胸乳,'记录甲');
    const fields=taskDefinition(channelFrame('delta','required','',{})).properties;
    assert.match(fields.changes.items.properties.field.description,/主角.*魂力.*武魂/);
    const props=fields.appearance.items.properties;
    for(const field of ['胸乳','蜜穴'])assert.equal(props[field].description,visualDescriptions[field]);
    assert.match(props.胸乳.description,/自然连贯.*胸型尺寸.*乳晕乳头.*严禁拆成.*鲜明个人差异.*严禁与其他女性雷同.*男性留空/);
    assert.match(props.蜜穴.description,/自然连贯.*毛发形态.*色泽轮廓.*紧致温润.*严禁拆成.*鲜明个人差异.*严禁与其他女性雷同.*男性留空/);
    assert.doesNotMatch(props.胸乳.description,/必须按固定格式/);
    assert.doesNotMatch(props.蜜穴.description,/必须按固定格式/);
    assert.match(props.quote.description,/本轮出场或描写原句/);
    assert.doesNotMatch(props.quote.description,/未写到的栏目不填/);
    assert.match(appearanceGuide,/不编造/);
});
test('First turn through engine, library, model context, in-memory database and reopened sheet',async t=>{
    const data={entries:[{...entry('珂珂','身份: 女，学员。\n武魂：隐藏武魂。'),disable:true},
        {...entry('轩梓文','性别: 男'),disable:true},{...entry('珂珂','性别: 男'),comment:'D3|人物·珂珂'}]};
    const {world,profiles}=bookContext(data,'D2');
    assert.deepEqual(world.map(r=>[r.id,r.foreign]),[['W2',true]]);
    assert.deepEqual(profiles.get('珂珂'),{gender:'女'});
    const text='珂珂和轩梓文到场。林照披上蓝外套，银丝尺第一魂环为黄色，魂技为缠绕。';
    const chat=[{mes:'初始'},{is_user:true,mes:intro.replace(/外貌：.*\n/,'')},{mes:'<!---->'+text}];
    const ctx={chatId:'fixture',chat,name2:'测试卡',extensionSettings:{st_story_core:{disabledBooks:false}},getRequestHeaders:()=>({}),setExtensionPrompt(){},loadWorldInfo:async()=>data};
    const db=openStore(':memory:'),fetch=globalThis.fetch;
    t.after(()=>{globalThis.fetch=fetch;db.close();});
    globalThis.fetch=async(url,opts)=>{
        const request=JSON.parse(opts.body);
        if(url.endsWith('/library'))return Response.json({items:[],rev:0});
        return Response.json(url.endsWith('/read')?db.read(request.scope):db.write(request));
    };
    let payload;
    const engine=createEngine(()=>ctx,()=>{},async(role,cfg,key,params)=>{
        if(role==='memory')return {events:[]};
        assert.equal(role,'delta');
        payload=params;
        const base={spirit:'银丝尺',ring:1,quote:text};
        return {changes:[],appearance:[{name:'林照',衣着:'蓝外套',quote:text}],
            cast:[{name:'珂珂',presence:'是',quote:text}],playerRings:[{...base,color:'黄'}],playerSkills:[{...base,skill:'缠绕'}]};
    });
    for(const role of ['memory','delta'])engine.config.profiles[role]={model:'fixture',url:'mock'};
    Object.assign(engine.config,{book:'测试世界书',activeScope:engine.current()});
    ctx.chatMetadata={variables:{douluo_era:'D2'}};
    await engine.retry(2);
    assert.ok(payload,engine.data.error);
    assert.equal(payload.playerName,'林照');
    assert.deepEqual({...payload.profileGenders},{主角:'男',珂珂:'女',轩梓文:'男'});
    assert.ok(payload.missingAppearance.珂珂.includes('胸乳'));
    assert.ok(!payload.missingAppearance.轩梓文.includes('胸乳'));
    assert.ok(payload.missingAppearance.主角.includes('衣着'));
    assert.deepEqual(payload.skillReferences,['珂珂　武魂 隐藏武魂']);
    assert.equal(data.entries[0].disable,true);
    assert.doesNotMatch(JSON.stringify(payload),/<!---->/);
    await engine.refresh();
    await engine.loadPowers();
    const person=roster(engine.data.state)[0];
    assert.equal(person?.name,'珂珂',engine.data.error);
    assert.match(personSheet(person,{},engine.data.powers.get(person.name)),/胸乳.*蜜穴/s);
    assert.match(stateHtml(engine.data.state,'主角'),/第一魂环.*缠绕.*蓝外套/s);
    ctx.chatMetadata.variables.douluo_era='D3';
    await engine.loadPowers();
    assert.equal(engine.data.powers.get('珂珂').gender,'男');
    engine.config.book='';
    await engine.loadPowers();
    assert.equal(engine.data.powers,undefined);
    Object.assign(ctx,{characterId:0,characters:[{avatar:'fixture.png',data:{character_book:data}}]});
    ctx.chatMetadata.variables.douluo_era='D2';
    await engine.loadPowers();
    assert.equal(engine.data.powers.get('珂珂').gender,'女');
    assert.equal(engine.data.powers.get('珂珂').spirit,'隐藏武魂');
    assert.equal(bookContext(null,'D2',true,data).world.length,0);
});
test('No marker reaches the ledger or its scene lookup',()=>{
    for(const marker of ['<!--</Thought>-->','<!-- </thinking> -->','<!--</think_nya>-->','&lt;!----&gt;','&lt;!--&lt;/think&gt;--&gt;','-->','--&gt;']){
        const body='<Thought>检查</Thought>'+marker+'<style>p{color:red}</style><douluo_scene location="河边"/>风起了。';
        assert.equal(storyText(body),'风起了。');
        assert.equal(sceneFields(body)[0].value,'河边');
        if(marker.includes('!'))for(let i=1;i<=marker.length;i++)assert.equal(storyText('甲'+marker.slice(0,i)),'甲');
    }
    assert.equal(storyText('<think>检查<!--</think>-->甲'),'甲');
    assert.equal(storyText('甲<!--校记-->乙'),'甲<!--校记-->乙');
});
