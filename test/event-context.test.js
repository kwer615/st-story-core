import test from 'node:test';
import assert from 'node:assert/strict';
import {candidates,materialize} from '../lib/recall.js';
test('Directory and injection preserve participants and separate knowledge',()=>{
 const event={id:'E2-0',floor:2,part:1,kind:'约定',title:'归还借书',place:'北楼',people:['甲','乙'],knownBy:['丙'],summary:'两人约好还书',quote:'下周还书'};
 for(const knownBy of [['丙'],[]]){
    const idx=candidates([{...event,knownBy}],[],'还书','',[]);
    const selected=materialize({picks:[{id:event.id}]},idx,[{},{},{mes:event.quote}],'还书');
    for(const s of [idx.directory.join(' '),selected.join(' ')]){
       assert.ok(s.includes('当事人 甲、乙 知情人 '+(knownBy[0]||'未确认')));
       assert.ok(!s.includes('知情人 甲'));
    }
 }
});
