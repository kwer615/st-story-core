import {taskDefinition} from './channel-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {stateResult,project,describeState,segments,memoryResult,sceneFields} from '../lib/ledger.js';
import {playerGuide,playerOpening,playerSeed} from '../lib/player.js';
import {appearanceGuide,visualFields,appearanceContext,normalizeProfiles,validVisual,losesVisualDetail} from '../lib/appearance.js';
import {inventoryGuide} from '../lib/inventory.js';
import {soulGuide} from '../lib/soul-skills.js';
import {fieldDescriptions} from '../lib/field-guide.js';
import {designInstruction} from '../lib/design.js';
import {contextPlan,packInjection} from '../lib/packing.js';
import {request} from '../lib/models.js';
import {stateHtml} from '../lib/layout.js';
import {personSheet} from '../lib/person-dialog.js';
import {roster} from '../lib/people.js';
import {inventoryHtml} from '../lib/bag.js';
import {channelFrame} from '../lib/kcat.js';

const long=(field,n=480)=>field+'·'+'逐项记录，保留间隔、标点和层次。'.repeat(60).slice(0,n-field.length-3)+'末尾';
const quote='林岚展示了铜尺的回响，介绍了随身的水壶与旧笔。';
const fact=(field,value,name='林岚',source=quote)=>({type:name==='主角'?'主角':'人物',name,field,value,quote:source});
const replay=(...deltas)=>project(deltas.map((delta,i)=>({id:String(i),floor:i+1,delta})),
    new Map(deltas.map((_,i)=>[i+1,String(i)]))).state;
const read=(state,key)=>state.find(r=>r.field===key)?.value;
const delta=raw=>stateResult({changes:[],...raw},segments(quote));

for(const name of ['林岚','主角']){
    test(name+' retains every full profile value through extraction, replay, injection and HTML',async()=>{
        const visuals=Object.fromEntries(Object.keys(visualFields).map(k=>[k,long(k)]));
        const fields=['武魂说明','性格','斗铠','状态','魂骨','装备','能力','领域','身份'];
        const changes=[fact('性别','女',name),fact('武魂','铜尺',name),...fields.map(k=>fact(k,long(k),name))];
        const skill={spirit:'铜尺',skill:'回响',effect:long('招式',800),quote};
        const raw={changes,appearance:[{name,...visuals,quote}],
            inventory:[{owner:name,add:[{name:'水壶',description:long('水壶',500)},{name:'旧笔'}],quote}],
            itemNotes:{1:long('旧笔',350)},...(name==='主角'?{playerSkills:[skill]}:{soulSkills:[{name,...skill}]})};
        const result=stateResult(raw,segments(quote),{},[{owner:name,name:'旧笔'}]);
        const state=replay(result);
        const context=describeState(state,quote);
        const html=(name==='主角'?stateHtml(state,'主角'):personSheet(roster(state)[0]))+inventoryHtml(state);
        for(const key of [...Object.keys(visuals),...fields]){
            assert.equal(read(result.changes,key),long(key),key);
            assert.equal(read(state,key),long(key),key);
            assert.ok(html.includes(long(key)),key);
        }
        for(const value of [...Object.values(visuals),...fields.map(k=>long(k)),skill.effect,long('水壶',500),long('旧笔',350)]){
            assert.ok(context.includes(value),value.slice(0,8));
            assert.ok(html.includes(value),value.slice(0,8));
        }
        const plan=contextPlan(131072);
        assert.ok(plan.status>=10000);
        assert.equal(await packInjection(context.split('\n'),plan),context);
        assert.ok(describeState(state,quote,99).length<=99);
        assert.equal(read(state,'物品'),'水壶、旧笔');
    });
}

test('Natural and legacy intimate fields stay intact and block verbatim cross-character cloning',()=>{
    const natural={胸乳:'圆润匀称的柔白轮廓，乳晕浅粉柔和，乳尖小巧挺立且带着温热弹性。',
        蜜穴:'肤色白皙细腻，绒毛稀疏柔软，花唇粉嫩紧贴，温润紧致而敏感。'};
    const legacy={胸乳:'胸部：甲，正在校对、乙；乳晕：'+long('段',660)+'；乳头：丙',
        蜜穴:'阴丘与毛发：甲；阴唇：乙，准备校对；阴蒂：丙；穴口与穴道：丁。'};
    for(const name of ['林岚','主角']){
        for(const sample of [natural,legacy]){
            const rows=Object.entries(sample).map(([field,value])=>fact(field,value,name));
            assert.deepEqual(normalizeProfiles(rows),rows);
            const first=delta({appearance:[{name,...sample,quote}]});
            assert.equal(first.omitted,0);
            assert.deepEqual(first.changes,rows);
            const state=replay(first);
            for(const field of Object.keys(sample)){
                assert.ok(validVisual(sample[field]));
                assert.equal(read(state,field),sample[field]);
            }
        }
        const replaced=delta({changes:Object.entries(legacy).map(([f,v])=>fact(f,v,name)),appearance:[{name,...natural,quote}]});
        for(const field of Object.keys(natural))assert.equal(read(replaced.changes,field),natural[field]);
    }
    const clone=delta({appearance:[{name:'林岚',...natural,quote},{name:'苏晴',...natural,quote}]});
    assert.equal(clone.changes.filter(r=>r.name==='林岚').length,2);
    assert.equal(clone.changes.filter(r=>r.name==='苏晴').length,0);
    assert.equal(clone.omittedReasons?.duplicateBody,2);
    const againstSaved=stateResult({changes:[fact('状态','站在桌边','苏晴')],appearance:[{name:'苏晴',...natural,quote}]},segments(quote),{},[],
        {state:[fact('胸乳',natural.胸乳,'林岚'),fact('蜜穴',natural.蜜穴,'林岚')]});
    assert.deepEqual(againstSaved.changes.map(r=>r.field),['状态']);
    assert.equal(againstSaved.omittedReasons?.duplicateBody,2);
    const ctxWithStyles=appearanceContext([fact('性别','女','苏晴')],new Map(),['苏晴'],[fact('胸乳',natural.胸乳,'林岚')]);
    assert.equal(ctxWithStyles.existingBodyStyles.林岚.胸乳,natural.胸乳);
    assert.throws(()=>delta({appearance:[{name:'林岚',...legacy,quote:'无此原句'}]}),/正文依据/);
});

test('Brief repeats cannot overwrite detail within a turn or during replay, real changes and removals survive',()=>{
    for(const [key,short] of Object.entries({面容:'深蓝短发',身材:'高挑',衣着:'灰外套',鞋子:'短靴',袜履:'黑袜',胸乳:'饱满',蜜穴:'正常',状态:'正常',性格:'随和',武魂说明:'可测震',斗铠:'一字'})){
        const first=fact(key,long(key));
        assert.equal(read(delta({changes:[first,fact(key,short)]}).changes,key),long(key));
        assert.equal(read(replay({changes:[first]},{changes:[fact(key,short)]}),key),long(key));
    }
    const start={changes:[fact('衣着',long('灰外套')),fact('状态',long('状态')),fact('鞋子',long('鞋子'))]};
    const source='林岚换上蓝裙，脱下短靴，随后昏迷。';
    const change=stateResult({changes:[fact('衣着','蓝裙','林岚',source),fact('状态','昏迷','林岚',source)]},segments(source));
    assert.equal(read(replay(start,change),'衣着'),'蓝裙');
    assert.equal(read(replay(start,change),'状态'),'昏迷');
    const off={changes:[{...fact('衣着','灰外套'),remove:true}]};
    assert.ok(!read(replay(start,off),'衣着').includes('灰外套'));
    const ctx=appearanceContext([fact('面容','深蓝短发'),fact('鞋子','短靴')]);
    assert.ok(ctx.refineAppearance.林岚.includes('鞋子')&&ctx.refineAppearance.林岚.includes('面容'));
});

test('Opening keeps nested notes and multiple souls when the saved card only has grade/category',()=>{
    const note=long('尺身（背面、内面）',500)+'\n第二行、回声';
    const mes=['【进入纪元】','我叫林岚（女）','武魂配置：铜尺（高级·器武魂；'+note+'）、银笔（器武魂；笔锋细软）；当前魂力等级：31级。','开局场景参考：营地。'].join('\n');
    const parsed=playerOpening(mes);
    assert.deepEqual(parsed.souls.map(s=>s.name),['铜尺','银笔']);
    assert.ok(parsed.souls[0].note.includes(note));
    const seed=playerSeed({chat:[{is_user:true,mes}],chatMetadata:{variables:{douluo_state:{player:{name:'林岚'},souls:[{name:'铜尺',category:'器武魂',grade:'高级'},{name:'银笔'}]}}}});
    assert.ok(read(seed,'武魂说明').includes(note));
    assert.match(read(seed,'武魂说明'),/笔锋细软/);
});

test('Boundaries stay finite, short evidence remains mandatory and a scene attribute can carry full detail',()=>{
    assert.equal(read(delta({changes:[fact('状态',long('状态',650))]}).changes,'状态').length,600);
    assert.equal(read(delta({changes:[fact('物品','壶'.repeat(2200))]}).changes,'物品').length,2048);
    assert.equal(memoryResult({events:[{title:'笔',summary:long('事件'),quote}]},segments(quote)).events[0].summary.length,320);
    assert.throws(()=>delta({changes:[fact('面容',long('无效'),'林岚','无此原句')]}));
    assert.equal(sceneFields('<douluo_scene stage="'+long('阶段')+'"/>')[0].value,long('阶段'));
    const spirit='铜'.repeat(80);
    for(const owner of ['playerSkills','soulSkills']){
        const result=delta({[owner]:[{...(owner==='soulSkills'?{name:'林岚'}:{}),spirit,skill:'回响',effect:long('回响',900),quote}]});
        assert.equal(result[owner][0].effect.length,800);
        assert.equal(result[owner][0].spirit,spirit);
    }
});

test('Both actual delta request channels, custom fields and structured tool definitions spell out the detail contract',async t=>{
    const rules=[/发质.*刘海.*眉眼鼻唇/,/肩颈.*锁骨.*腰臀/,/领口.*袖口.*下摆.*剪裁.*刺绣/,/鞋头.*鞋口.*鞋跟.*磨损/,/袜长.*透肤.*袜口.*腿环/,/自然连贯.*乳晕乳头.*严禁拆成.*严禁与其他女性雷同/,/自然连贯.*毛发形态.*严禁拆成.*严禁与其他女性雷同/];
    const soul=/形制.*纹理.*光效.*品级.*实战.*代价/;
    const effect=/招式形态.*作用.*范围.*目标.*环境.*消耗.*局限/;
    for(const rule of rules)assert.match(appearanceGuide,rule);
    for(const guide of [playerGuide,soulGuide]){assert.match(guide,soul);assert.match(guide,effect);}
    assert.match(inventoryGuide,/来历.*材质.*功用.*磨损.*份量/);
    assert.match(designInstruction,/进度.*变化.*条件/);
    const frames=[];
    t.mock.method(globalThis,'fetch',async(_,opts)=>{
        const frame=JSON.parse(opts.body);
        frames.push(frame);
        const message=frame.tools?{tool_calls:[{function:{name:'kmiao_reply',arguments:'{"game_content":{"changes":[]}}'}}]}:{content:'{"changes":[]}'};
        return Response.json({choices:[{message}]});
    });
    for(const toolMode of ['required','json'])await request('delta',{url:'https://fixture.invalid/',model:'fixture',toolMode},'',{glossary:['壶']},new AbortController().signal);
    for(const frame of frames){
        const text=frame.messages.map(m=>m.content).join('');
        for(const rule of [...rules,soul,effect])assert.match(text,rule);
        assert.match(text,/同一句.*共用原句.*下装贴合臀腿曲线.*袜口勒出腿肉.*身材.*衣着.*袜履/);
        assert.match(text,/首次建档.*空.*人设.*年龄.*体型.*自然连贯.*严禁多位女性写得雷同.*展露、触碰或状态变化/);
        assert.match(text,/quote.*本轮出场或描写原句/);
        assert.doesNotMatch(text,/同时填衣着和胸乳|领口露出浅沟|未提及或男性留空/);
        assert.match(text,/cast 单独核对.*排除主角及其真名.*changes 不再重复/);
        assert.match(text,/"playerRings":\[\],"playerSkills":\[\]/);
        assert.match(text,/报招.*效果/);
        assert.doesNotMatch(text,/只记具名 NPC 的武魂魂技|原句必须含招名/);
        for(const desc of Object.values(fieldDescriptions))assert.ok(text.includes(desc));
        assert.doesNotMatch(text,/一句简介|一句简洁/);
    }
    const fields=taskDefinition(frames[0]).properties;
    for(const d of Object.values(fieldDescriptions))assert.ok(fields.changes.items.properties.value.description.includes(d));
    Object.keys(visualFields).forEach((k,i)=>assert.match(fields.appearance.items.properties[k].description,rules[i]));
    for(const k of ['playerSkills','soulSkills'])assert.match(fields[k].items.properties.effect.description,effect);
    assert.match(fields.playerSkills.items.properties.quote.description,/招名.*效果/);
    assert.match(fields.playerSkills.items.properties.skill.description,/纯招名/);
    for(const prop of [fields.inventory.items.properties.add.items.properties.description,fields.itemNotes])assert.match(prop.description,/来历.*材质.*功用.*磨损/);
    const modules=taskDefinition(channelFrame('modules','required','',{})).properties.modules.items.properties;
    for(const f of [modules.cells.items.properties.value,fields.extras.items.properties.value])assert.match(f.description,/进度.*变化.*条件/);
});

test('Card soul descriptions stay below the correct heading without splitting on punctuation or inventing extra rings',()=>{
    const note=long('铜尺（内面、外面）',500)+'\n'+long('辅助用途',360);
    const ratio=long('第一魂环',485);
    const items=[fact('魂环配比',ratio),{...fact('魂技','回响'),skills:[{spirit:'铜尺',skill:'回响',ring:1,effect:'震动'}]}];
    const html=personSheet(roster(items)[0],{soul:'铜尺（'+note+'）、银笔（银丝笔锋）'});
    assert.ok(html.includes(note));
    assert.ok(html.includes(ratio));
    assert.equal((html.match(/<h4>/g)||[]).length,2);
    assert.match(html,/<h4>铜尺<\/h4>[\s\S]*回响[\s\S]*<h4>银笔<\/h4>/);
    assert.ok(!html.includes('第二魂环'));
});

function requireDescriptions(props,path=''){
    for(const [key,spec] of Object.entries(props)){
        const item=spec.items||spec;
        if(item.properties)requireDescriptions(item.properties,path+key+'.');
        else assert.ok(spec.description||item.description,path+key);
    }
}
test('No undocumented delta or module tool fields',()=>{
    for(const role of ['delta','modules']){
        requireDescriptions(taskDefinition(channelFrame(role,'required','',{})).properties);
    }
});
