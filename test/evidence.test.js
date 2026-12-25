import test from 'node:test';
import assert from 'node:assert/strict';
import {project,memoryResult,stateResult} from '../lib/ledger.js';
const loc=(quote,value='院外')=>({type:'主角',name:'主角',field:'位置',value,quote});
test('Both lanes recover paragraph breaks without accepting changed or skipped words',()=>{
 const parts=[{id:1,text:'\n\n他拿起工具。\r\n  走出门。\n\n院子里有风。'}];
 const quote='走出门。院子里有风';
 const events=[{part:1,title:'出门',quote}];
 const e=memoryResult({events},parts).events[0];
 assert.equal(e.quote,'走出门。\n\n院子里有风');
 const d=stateResult({changes:[loc(quote)]},parts);
 assert.equal(d.changes[0].quote,e.quote);
 for(const bad of ['走出门。院子里下雨','他拿起工具。院子里有风','走出 门。院子里有风']){
    assert.throws(()=>stateResult({changes:[loc(bad)]},parts));
    assert.throws(()=>memoryResult({events:[{...events[0],quote:bad}]},parts));
 }
});
test('Detailing a venue keeps nearby contacts without carrying them into a new scene',()=>{
 const location=value=>({type:'场景',name:'场景',field:'地点',value});
 const known={type:'人物',name:'小雨',field:'在场',value:'附近'};
 const path=new Map([[2,'a'],[4,'b'],[6,'c']]);
 const a={floor:2,id:'a',delta:{changes:[location('西城·钟楼工坊门口'),known]}};
 const b={floor:4,id:'b',delta:{changes:[location('西城·钟楼工坊')]}};
 const c={floor:6,id:'c',delta:{changes:[location('西城·钟楼工坊外间')]}};
 const status=()=>project([a,b,c],path).state.find(x=>x.name===known.name)?.value;
 assert.equal(status(),'附近');
 c.delta.sceneChanged=true;
 assert.equal(status(),undefined);
 c.delta.sceneChanged=false;
 c.delta.changes=[location('西城·客栈')];
 assert.equal(status(),undefined);
 c.delta.changes=[location('西城·钟楼工坊外间'),{...known,value:'否'}];
 assert.equal(status(),'否');
});
test('A location from the previous scene cannot survive a move when the player location is missing',()=>{
 const path=new Map([[2,'a'],[4,'b']]);
 const rows=[{floor:2,id:'a',delta:{changes:[loc('走到食堂','食堂')]}},{floor:4,id:'b',delta:{sceneChanged:true,changes:[{type:'场景',name:'场景',field:'地点',value:'院外'}]}}];
 assert.deepEqual(project(rows,path).state.map(r=>r.value),['院外']);
 rows[1].delta.changes.push(loc('走出门','门口'));
 assert.deepEqual(project(rows,path).state.map(r=>r.value),['院外','门口']);
});
