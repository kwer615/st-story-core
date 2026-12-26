import test from 'node:test';
import assert from 'node:assert/strict';
import {openNovels} from '../server/novels.mjs';
import {plotReadings} from '../lib/plot-context.js';
import {contextWindow} from '../lib/context-window.js';
import {sourceHtml} from '../lib/model-settings.js';

const scope='3'.repeat(64);
const action='绿藤控制练习。',later='精神力测试开始。';
const current={node:5,code:'D3·008#5',text:action},next={node:6,code:'D3·008#6',text:later};
const chapter={plot:'D3·008',title:'05 天霜孤影铸零班（上）',section:'D3',nodes:[current,next]};
const scene=(node,now)=>({chapter,node,current:now,confirmed:true,focus:node.text,role:now?'场景对应':'相邻剧情，尚未发生'});
async function run(t,lines,{skip=false,revise=false}={}){
    const sql=openNovels(':memory:');
    t.after(()=>sql.close());
    const text=['第68章 昨天','上一章的比赛。','第69章 测试',lines.join('\n***\n'),'第70章 周末','下一章的港口。'].join('\n');
    sql.run({action:'import',scope,era:'D3',text});
    const window=[scene(current,true),scene(next,false)];
    const refs={window,center:current,books:new Set(['D3']),affected:new Set(),excluded:new Set(),
        blocked:skip?new Map([['D3',[next]]]):new Map()};
    if(revise)refs.remainder={node:{chapter},omit:['老师临时宣布休课']};
    const calls=[];
    const output=await plotReadings(refs,{route:{},sources:[]},{scope,novelRadius:0,query:action,size:64,check(){},
        db:async(_,req)=>{calls.push(req);return sql.run(req);}});
    assert.equal(calls[0].requests.length,1);
    assert.equal(output.plots.length,1);
    assert.match(output.report,/当前整章 D3·008#5 第69章/);
    assert.doesNotMatch(output.plots[0].text,/上一章的比赛|下一章的港口|相邻剧情/);
    return output;
}
test('资料来源不再含本卡原著设置，保留原档阅读范围供脚本使用',()=>{
    assert.equal(contextWindow().novelRadius,0);
    for(const value of [0,1,4,8]){
        const html=sourceHtml({name2:'卡',getWorldInfoNames:()=>[]},{config:{novelRadius:value}});
        assert.equal(contextWindow({novelRadius:value}).novelRadius,value);
        assert.doesNotMatch(html,/原著展开范围|novelRadius|当前剧情所在章/);
    }
});
test('短命中取整章，下一场和当前场景同章只组装一次，重复原句仍保留',async t=>{
    const lines=['章首。',action+'\n继续。',later+'\n继续。','章末。'];
    const out=await run(t,lines);
    assert.equal(out.plots[0].body,lines.join('\n'));
    assert.equal(out.plots[0].text.split(later).length,2);
});
test('长章逐页读到两端，保持顺序，不受节选预算影响',async t=>{
    const lines=Array.from({length:167},(_,i)=>i===83?action:'第'+i+'条记录。'+'灯光打在空椅子上。'.repeat(8));
    const out=await run(t,lines);
    assert.equal(out.plots[0].body,lines.join('\n'));
});
test('同章取消剧情与本局改写内容不从其他段落带回',async t=>{
    const out=await run(t,['开始。',action,'老师临时宣布休课。',later,'回到座位。'],{skip:true,revise:true});
    assert.doesNotMatch(out.plots[0].body,/临时宣布|精神力测试/);
    assert.match(out.plots[0].body,/开始。[\s\S]*练习。[\s\S]*回到座位/);
    assert.match(out.report,/已排除本局改写部分/);
});
