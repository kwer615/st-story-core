import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../server/store.mjs';
import {createEngine} from '../lib/engine.js';
import {stateResult,segments,sceneFields,mergeScene} from '../lib/ledger.js';
import {createProgressTracker,PROGRESS_TEXT} from '../lib/progress.js';
import {taskPage} from '../lib/sections.js';

const text='沈砚和橘子进门，橘子点了点头。下装贴合臀腿曲线，袜口勒出腿肉。';
const person={type:'人物',name:'橘子',field:'在场',value:'是',quote:'橘子进门'};
const memory={events:[{part:1,title:'进门',quote:'橘子进门',summary:'橘子进门'}]};
test('主角在场、重复键和同句多栏各自归位，只有拒收项计入过滤数',()=>{
    const cast=['主角','沈砚','橘子'].map(name=>({name,presence:'是',quote:'沈砚和橘子进门'}));
    const quote='下装贴合臀腿曲线，袜口勒出腿肉';
    const parse=raw=>stateResult(raw,segments(text),{},[],{playerName:'沈砚'});
    const result=parse({cast,changes:[person,person],appearance:[
        {name:'橘子',身材:'臀腿曲线',衣着:'下装贴合',袜履:'袜口勒出腿肉',quote}]});
    assert.equal(result.omitted,0);
    assert.deepEqual(result.changes.map(x=>x.field),['在场','身材','衣着','袜履']);
    assert.equal(result.changes.at(-1).quote,quote);
    assert.deepEqual(parse({cast:cast.slice(0,2),changes:[]}),{changes:[],omitted:0});
    assert.equal(parse({cast,changes:[person,{...person,value:'错'},{...person,quote:'别的原文'},{...person,field:'错'}]}).omitted,3);
});
test('格式差异保留真实连续引文，字词、语气、断词和跨段拼接不能混过校验',()=>{
    const parse=(quote,parts=segments(text))=>stateResult({changes:[{...person,quote}]},parts);
    assert.equal(parse('进门 , 橘子点了点头').changes[0].quote,'进门，橘子点了点头');
    assert.equal(parse('橘子,点头',segments('橘子，  点头')).changes[0].quote,'橘子，  点头');
    for(const bad of ['进门？橘子','进门，点了点头','进门，橘子摇头'])assert.throws(()=>parse(bad),/正文依据/);
    assert.throws(()=>parse('ab',segments('a b')),/正文依据/);
    assert.throws(()=>parse('橘子进门',[{id:1,text:'橘子'},{id:2,text:'进门'}]),/正文依据/);
});
async function run(t,reply,writeFailure=false){
    const db=openStore(':memory:');
    t.after(()=>db.close());
    const ctx={chatId:'notice',name2:'测试',extensionSettings:{},getRequestHeaders:()=>({}),
        chat:[{is_user:true,mes:'进门。'},{mes:text}],saveSettingsDebounced(){},setExtensionPrompt(){}};
    t.mock.method(globalThis,'fetch',async(url,options)=>{
        const data=JSON.parse(options.body);
        if(writeFailure&&data.delta)return new Response('',{status:409});
        return Response.json(url.endsWith('read')?db.read(data.scope):db.write(data));
    });
    const engine=createEngine(()=>ctx,()=>{},reply);
    for(const role of ['memory','delta'])engine.config.profiles[role]={url:'mock',model:'test'};
    engine.config.activeScope=engine.current();
    const progress=createProgressTracker();
    progress.sync({finished:0,action:'writing',tasks:[]});
    await engine.retry(1);
    const {message}=progress.sync({finished:engine.finished,error:engine.data.error,tasks:engine.tasks,action:engine.action});
    return {engine,message};
}
test('两路落盘后过滤数只记在自己的任务行，气泡报告成功',async t=>{
    const {engine,message}=await run(t,async role=>role==='memory'?{events:[...memory.events,{title:'虚构',quote:'虚构'}]}:
        {changes:[person,...Array(3).fill({...person,quote:'缺少依据'})]});
    assert.equal(engine.finished,1);
    assert.equal(engine.data.error,'');
    assert.equal(engine.data.active[0].delta.omitted,3);
    assert.equal(engine.data.active[0].memory.omitted,1);
    assert.equal(message.text,PROGRESS_TEXT.done);
    for(const [role,n] of [['delta',3],['memory',1]]){
        const row=engine.tasks.find(r=>r.role===role);
        assert.ok(row.detail.includes('已保存 · 过滤 '+n+' 项'));
        assert.ok(taskPage([row],{[role]:role},'全部').includes(row.detail));
    }
});
for(const failure of ['网络','解析','保存'])test(failure+'失败时保留错误，不能被另一路的过滤信息覆盖',async t=>{
    const {engine,message}=await run(t,async role=>{
        if(role==='memory')return {...memory,events:[...memory.events,{}]};
        if(failure==='网络')throw Error('连接失败');
        return failure==='解析'?{}:{changes:[person]};
    },failure==='保存');
    assert.equal(engine.finished,0);
    assert.match(engine.data.error,/状态/);
    assert.equal(message.kind,'error');
    assert.equal(engine.tasks.find(r=>r.role==='delta').status,'失败');
});

test('空操作、照抄姓名和同义栏位不误报，未知字段、冒名与错误编号仍被拒收',()=>{
    const quote='沈砚和橘子都穿着灰外套，沈砚脱下旧皮鞋，橘子穿布鞋。';
    const lead={type:'主角',name:'主角',quote};
    const parse=raw=>stateResult(raw,segments(quote),{主角:{1:'旧皮鞋',2:'铜尺'}},[],{playerName:'沈砚'});
    const changes=[{...lead,field:'姓名',value:'沈砚'},{...lead,type:'人物',name:'橘子',field:'姓名',value:'橘子'},
        {...lead,type:'人物',name:'沈砚',field:'服饰',value:'灰外套'},
        {...lead,type:'人物',name:'橘子',field:'outfit',value:'灰外套'}];
    const appearance=[{name:'橘子',鞋履:'布鞋',quote},{name:'沈砚',服装:'灰外套',quote}];
    const inventory=[{}, {owner:'主角',add:[],remove:[],consume:{},quote:''},{owner:'沈砚',remove:[1],quote}];
    const first=parse({changes,appearance,inventory});
    assert.equal(first.omitted,0);
    assert.deepEqual(first.changes.map(x=>[x.name,x.field,x.value]),[
        ['主角','衣着','灰外套'],['橘子','衣着','灰外套'],['橘子','鞋子','布鞋'],['主角','物品','铜尺']]);
    const empty=parse({changes:changes.slice(0,2),inventory:inventory.slice(0,2)});
    assert.equal(empty.omitted,0);
    assert.deepEqual(empty.changes,[]);
    assert.deepEqual(empty.itemMentions,[['主角','旧皮鞋']]);
    const rejected=parse({changes:[...changes,{...lead,field:'姓名',value:'别人'},{...lead,field:'未知字段',value:'灰外套'}],
        inventory:[...inventory,{owner:'主角',remove:[99],quote}]});
    assert.equal(rejected.omitted,3);
    assert.deepEqual(rejected.omittedReasons,{field:2,inventory:1});
});
test('引号、排版空格和省略号只按等价字形匹配，存回连续原文',()=>{
    const text='橘子说：「先等…… 再走。」';
    const parse=quote=>stateResult({changes:[{...person,quote}]},segments(text)).changes[0].quote;
    assert.equal(parse('橘子说: “先等...再走。”'),text);
    assert.equal(parse('「先等…再走。」'),'「先等…… 再走。」');
    assert.equal(parse('橘子说: “先等 ... 再走.”'),text);
    assert.equal(parse('橘子说：先等……再走。'),'橘子说：「先等…… 再走。');
    for(const quote of ['橘子说：先等再走。','先等……不走。','先等……再走？','先等，再走。'])
        assert.throws(()=>parse(quote),/正文依据/);
});

test('逐字照抄场景标签不多算过滤，也不能用来证明抵达或覆盖结尾',()=>{
    const raw='<douluo_scene location="码头" time="上午" weather="晴" stage="取票"/>两人走到了船舱。';
    const header=sceneFields(raw),parts=segments(raw);
    const parse=changes=>stateResult({changes,sceneChanged:true},parts,{},[],{header});
    const echo=parse(header);
    assert.equal(echo.omitted,0);
    assert.equal(echo.sceneChanged,undefined);
    assert.deepEqual(mergeScene(echo,header).changes,header);
    const location={type:'场景',field:'地点',value:'船舱',quote:'两人走到了船舱'};
    const end=mergeScene(parse([location,...header]),header);
    assert.equal(end.changes.find(c=>c.field==='地点').value,'船舱');
    assert.equal(end.sceneChanged,true);
    assert.throws(()=>parse([{...location,quote:'码头'}]),/正文依据/);
});
