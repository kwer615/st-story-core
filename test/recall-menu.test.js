import test from 'node:test';
import assert from 'node:assert/strict';
import {candidates,materialize,worldRows} from '../lib/recall.js';

test('Dormant alternate editions do not leak into the active profile',()=>{
 const alt={comment:'D2|人物·林夏（女）',content:'外貌：长发',disable:true};
 const main={comment:'D2|人物·林夏',content:'外貌：短发',disable:true};
 const book={entries:[alt,main]};
 const lookup=()=>candidates([],worldRows(book,'D2',true),'林夏','',[]).people.map(p=>p.appearance);
 assert.deepEqual(lookup(),['短发']);
 assert.equal(worldRows(book,'D2').length,0);
 alt.disable=false;
 assert.deepEqual(lookup(),['长发']);
 assert.equal(worldRows({entries:[alt]},'D2').length,1);
});

test('A distant named location is selectable without moving the present scene',()=>{
 const nodes=['教室','实验室','寝室','北川峡谷'].map((site,i)=>({node:i+1,where:'第十天·'+site,label:site+' 设备检查',text:'设备检查'}));
 const index=candidates([], [{id:'W1',label:'D2|剧情|001',plot:'D2·001',nodes}], '北川峡谷那次呢','教室实验室寝室设备检查',[]);
 assert.match(index.directory[0],/4\.第十天·北川峡谷/);
 assert.equal(index.pin,null);
});

test('A selected joint promise follows the two people through aliases and refuses unrelated or invalidated records',()=>{
 const chat=[];
 const event=(floor,kind,quote,people,knownBy=people)=>{
    chat[floor]={mes:quote};
    return {id:'E'+floor,kind,people,knownBy,floor,quote,part:1,title:quote,summary:quote};
 };
 const a=event(2,'约定','约好周末练双人配合',['阿泉','周芸']);
 const b=event(4,'亲历','周末练双人配合，完成两轮',['你','周芸','裁判']);
 const recap=event(6,'回忆','我跟队友聊到与周芸练双人配合的经历',['阿泉','周芸'],['阿泉','队友']);
 const other=event(8,'亲历','约好周末练双人配合',['别人','周芸']);
 const run=(...events)=>{
    const q='学姐上次答应带我练习。';
    const index=candidates([a,...events],[],q,'',[],4000,undefined,[],'阿泉');
    return materialize({picks:[{id:a.id}]},index,chat,q).map(x=>x.split(' ')[0]);
 };
 assert.deepEqual(run(b,recap,other),['[#2','[#4','[#6']);
 assert.deepEqual(run(other),['[#2']);
 assert.deepEqual(run({...b,knownBy:['你']}),['[#2']);
 assert.deepEqual(run({...b,inactive:true}),['[#2']);
 chat[4].mes='此楼已换分支';assert.deepEqual(run(b),['[#2']);
});
test('Promises bring back verified subsequent evidence without substituting later repeats',()=>{
 const chat=[],query='小夏上次说的借书呢？';
 const events=['约定','亲历','亲历','回忆','亲历'].map((kind,i)=>{
   const floor=2*i+2,quote='星图借阅记录第'+floor+'页';
   chat[floor]={mes:quote};
   return {id:'E'+floor,kind,people:[i===1?'小陈':'小夏'],floor,quote,part:1,title:'星图借阅',summary:quote};
 });
 const index=candidates(events,[],query,'',[]);
 const run=()=>materialize({picks:[{id:'E2'}]},index,chat,query).map(x=>x.split(' ')[0]);
 assert.deepEqual(run(),['[#2','[#6','[#8']);
 chat[6].mes='原文已经改过';
 assert.deepEqual(run(),['[#2','[#8']);
 assert.deepEqual(materialize({picks:[]},index,chat,query),[]);
});

test('Older material stays selectable across paraphrases without a matching adjacent pair',()=>{
 const old={id:'E2',floor:2,title:'修补纸伞',summary:'更换油纸和伞柄',quote:'柄断了',people:['李师傅'],part:1};
 const others=Array.from({length:80},(_,i)=>({...old,id:'E'+(i+3),floor:i+3,title:'整理账本',summary:'门店清点货物',quote:'今日盘货'}));
 const index=candidates([old,...others],[],'老李给伞换了啥','门店清点货物',[]);
 assert.ok(index.byId.has(old.id));
 assert.ok(index.omitted>=0);
 assert.deepEqual(index.local,[]);
});

test('Unavailable selector uses only a clear winner with verifiable text, never overrides an empty selection',()=>{
 const old={id:'E2',floor:2,title:'图书馆退还星图',summary:'蓝色封皮',people:[],part:1,quote:'还给值班员'};
 const query='退还星图那次的封皮';
 const index=candidates([old],[],query,'',[]);
 const chat=[{},{},{mes:old.quote}];
 assert.deepEqual(materialize({picks:[]},index,chat,query),[]);
 assert.match(materialize({picks:index.local},index,chat,query)[0],/还给值班员/);
 assert.deepEqual(materialize({picks:index.local},index,[],query),[]);
 assert.deepEqual(candidates([old,{...old,id:'E4',floor:4}],[],query,'',[]).local,[]);
});

test('A named person can retrieve a promise without naming the promised object',()=>{
 const prior={id:'E2-0',floor:2,kind:'约定',title:'送修',people:['林夏'],knownBy:[],summary:'下周拿走相机',quote:'再来拿'};
 const noise=Array.from({length:40},(_,i)=>({...prior,id:'E'+(4+i),floor:4+i,people:['甲'],kind:'亲历',title:'明天在教室碰面'}));
 const idx=candidates([prior,...noise],[],'明天在教室碰面，林夏说要来一趟','',[]);
 assert.ok(idx.byId.has(prior.id));
 assert.equal(materialize({picks:[]},idx,[],'').length,0);
});

test('A busy directory keeps events reachable and resolves archive selections by requested detail',()=>{
 const chat=[],events=[];
 for(let n=1;n<=136;n++){
    const title=n===2?'潮汐表归还日期':'归还旧图册'+n;
    const quote=title+'，借书登记完毕。';
    chat[n]={mes:quote};
    events.push({id:'E'+n,floor:n,part:1,title,kind:'亲历',people:['甲','乙'],knownBy:['丙'],quote,
      place:'图书馆',summary:'书架图册搬运登记'.repeat(20)});
 }
 const books=Array.from({length:20},(_,i)=>({id:'W'+i,label:'图书馆资料'+i+' '+('书架图册 '.repeat(15))}));
 const query='图书馆书架图册搬运登记';
 const idx=candidates(events,books,query,query,[]);
 assert.ok(idx.directory.join('\n').length<=4200);
 const reachable=new Set([...idx.byId.values()].flatMap(r=>r.group||[r]).map(x=>x.id));
 assert.ok(events.every(e=>reachable.has(e.id)));
 const group=[...idx.byId.values()].find(r=>r.group?.some(e=>e.id==='E2'));
 assert.ok(group);
 assert.match(materialize({picks:[{id:group.id,focus:'潮汐表归还日期'}]},idx,chat,query)[0],/潮汐表归还日期/);
});
