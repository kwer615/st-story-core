import test from 'node:test';
import assert from 'node:assert/strict';
import {stateResult,project,describeState} from '../lib/ledger.js';
import {profileGroups} from '../lib/people.js';
import {missingAppearance} from '../lib/appearance.js';

const fact=(field,value,quote=value)=>({type:'人物',name:'林夏',field,value,quote});
const at=(...turns)=>project(turns.map((changes,i)=>({floor:i,id:String(i),delta:{changes}})),
    new Map(turns.map((_,i)=>[i,String(i)]))).state;
const table=(state,card)=>Object.fromEntries(profileGroups(state,card).flatMap(([,entries])=>entries));

test('Independent appearance records share one verified statement and never replace the action',()=>{
    const text='季岚披好灰斗篷，穿着漆皮短靴走进教室。';
    const raw={changes:[{...fact('状态','走进教室',text),name:'季岚'}],appearance:[
        {name:'季岚',衣着:'灰斗篷',鞋子:'漆皮短靴',quote:text},
        {name:'季岚',face:'棕眼',quote:'查无此句'}
    ]};
    const sheet=table(at(stateResult(raw,[{text}]).changes));
    assert.equal(sheet.状态,'走进教室');
    assert.equal(sheet.衣着,'灰斗篷');
    assert.equal(sheet.鞋子,'漆皮短靴');
    assert.equal(sheet.面容,'未记录');
});
test('New updates, old branches, the popup and the model read the same appearance',()=>{
    const line='她套上灰外套，踩着布鞋，转身出门。';
    const old=[fact('衣着','套上灰外套，踩着布鞋，转身出门',line),fact('状态','转身出门',line)];
    const delta=stateResult({changes:old},[{text:line}]);
    assert.deepEqual(delta.changes.map(r=>[r.field,r.value]),[['衣着','灰外套'],['鞋子','布鞋'],['状态','转身出门']]);
    assert.ok(delta.changes.every(r=>r.quote===line));
    const rows=at(old);
    assert.deepEqual(rows,at(delta.changes));
    assert.equal(table(rows).鞋子,'布鞋');
    assert.match(describeState(rows),/林夏·衣着 灰外套/);
    assert.doesNotMatch(describeState(rows),/踩着|套上/);
    assert.equal(old[0].value,'套上灰外套，踩着布鞋，转身出门');
});

test('A removed layer is not current clothing and does not bring back the old card outfit',()=>{
    const prev=[fact('衣着','白衬衫，灰色马甲'),fact('鞋子','皮鞋')];
    const off=[fact('衣着','脱下灰马甲')];
    const current=at(prev,off);
    assert.equal(table(current).衣着,'白衬衫');
    assert.equal(table(current).鞋子,'皮鞋');
    const edited=stateResult({changes:[{...fact('衣着','白衬衫','脱下白衬衫'),remove:true}]},[{text:'她脱下白衬衫。'}]);
    const after=at(prev,off,edited.changes);
    assert.doesNotMatch(describeState(after),/马甲|白衬衫|衣着/);
    assert.equal(table(after,{outfit:'旧马甲'}).衣着,'未记录');
    assert.equal(table(at(prev)).衣着,'白衬衫，灰色马甲');
    assert.equal(table(at(prev,[fact('衣着','脱下灰马甲，换上蓝外套')])).衣着,'蓝外套');
});

test('A glance or a gesture cannot displace recorded features',()=>{
    const rows=at([fact('面容','灰色高马尾，绿眸'),fact('身材','肩背宽阔')],
        [fact('面容','抬起头，笑了笑'),fact('身材','伸手去拿书')]);
    assert.equal(table(rows).面容,'灰色高马尾，绿眸');
    assert.equal(table(rows).身材,'肩背宽阔');
    assert.doesNotMatch(describeState(rows),/伸手|抬起头|笑了/);
});

test('Known fields survive empty filler and the next state request identifies only real gaps',()=>{
    const state=at([fact('性别','男'),fact('衣着','亚麻外套'),fact('面容','短发')],
        [fact('面容','未记录'),fact('衣着','未知')]);
    assert.deepEqual(missingAppearance(state).林夏,['身材','鞋子','袜履']);
    assert.equal(table(state).衣着,'亚麻外套');
});
test('Original nested appearance data and explicit new footwear have per-field priority',()=>{
    const person={appearance:{face:'黑色短发',physique:'高挑',outfit:'灰外套',legwear:'白袜、旧鞋'}};
    const result=table(at([fact('面容','黑色长发'),fact('鞋子','蓝色短靴')]),person);
    assert.equal(result.面容,'黑色长发');
    assert.equal(result.身材,'高挑');
    assert.equal(result.衣着,'灰外套');
    assert.equal(result.鞋子,'蓝色短靴');
    assert.equal(result.袜履,'白袜');
});

test('Original card appearance parser is used for a text record and never changes the player record',()=>{
    const person={appearance:'面容：银发；衣着：棉质夹克'};
    globalThis.DouluoStateStore={getAppearanceDetails:p=>{
        assert.equal(p,person);
        return {face:'银发',outfit:'棉质夹克'};
    }};
    try{
        const sheet=table([],person);
        assert.equal(sheet.面容,'银发');
        assert.equal(sheet.衣着,'棉质夹克');
        assert.equal(person.appearance,'面容：银发；衣着：棉质夹克');
    }finally{delete globalThis.DouluoStateStore;}
});

