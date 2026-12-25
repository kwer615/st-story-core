import test from 'node:test';
import assert from 'node:assert/strict';
import {arcContext,arcUpdate} from '../lib/arc.js';
import {acceptWorld} from '../lib/evolution.js';

const anchor='D2·150#1',canon=[{id:anchor,text:'先查水位。工人封闸。次日通航。'}];
const previous={anchor,time:'春季',developments:[{basis:anchor,progress:'工人核查水位'}]};
const input={anchor,canon,arc:arcContext(anchor,canon,[previous]),era:'D2',actors:[],facts:[{id:'F1',text:'集市开张'}],scene:{},proximity:'相关地点'};
const plot={basis:anchor,step:2,stage:'推进',subject:'水闸',progress:'已通知封闸',signal:'船只排队'};
test('an independent plot position survives local events and quiet rounds without a forced encounter',()=>{
    assert.equal(input.arc.previous.progress,'工人核查水位');
    const w=acceptWorld({people:[],plot,developments:[{basis:'F1',subject:'集市',progress:'陆续营业'}]},input,4);
    assert.deepEqual(w.developments.map(d=>d.subject),['水闸','集市']);
    const next=arcContext(anchor,canon,[previous,w,{anchor,developments:[w.developments[1]]}]);
    assert.equal(next.last.step,2);
    assert.equal(arcUpdate({...plot,step:1},{...input,arc:next}),undefined);
    assert.equal(arcUpdate({...plot,step:1,stage:'改道'},{...input,arc:next}).step,1);
    assert.equal(arcUpdate(plot,{...input,proximity:'无已知联系'}).signal,undefined);
});
test('rejects invented, cross-era and premature ending positions and resets references on source change',()=>{
    for(const change of [{basis:'D3·150#1'},{step:100},{stage:'结束'}])assert.equal(arcUpdate({...plot,...change},input),undefined);
    const w=acceptWorld({plot,people:[],developments:[]},input,2);
    assert.ok(!arcContext(anchor,[{id:anchor,text:'改稿。情况有变。'}],[w]).last);
    assert.ok(!arcContext(anchor,canon,[w,{anchor:'D3·150#1'}]).last);
});
