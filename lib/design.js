import {moduleGuide} from './field-guide.js';
import {sheet,kinds,stages} from './modules.js';

export const designInstruction='本轮基本状态已经保存。只设计需要玩家持续管理、多个变量互相影响的长期体系。日常变化、人物、单项成果、个人制作或短暂合作交给已有记录。返回 {"modules":[]} 表示没有必要。'+
'从 parts 复制可证明实际启动管理的连续原句 quote。每项写 name、group、rule（持续管理什么）、cells。按玩法自行组织，组名可用 / 分层。每个字段写 id（英文字母开头的独立编号）、name、group、kind、value（字符串）。类型有'+kinds.join('、')+
'。进度填 max。列表、表格行数组、对象用 JSON 字符串。计算填 left、op、right，左右引用同模块数值字段编号，运算限 + - * /。未知数值不编造。'+moduleGuide+
'新体系不填 extend，编号由程序分配。扩展已有体系时 extend 填目录中已有的 id，只加新字段或变更 stage（'+stages.slice(0,5).join('、')+'），常规数值已更新。保留暂停及已结束项目。只有获准的样板才可参考。';

export function proposal(raw,book,parts){
    if(!Array.isArray(raw?.modules))throw Error('未收到模块清单');
    const body=parts.map(p=>p.text).join('');
    const out=[];
    for(const x of raw.modules.slice(0,6)){
        if(typeof x?.quote!=='string'||x.quote.trim().length<2||x.quote.length>120||!body.includes(x.quote.trim()))throw Error('模块缺少本轮依据');
        const cells=Array.isArray(x.cells)?x.cells:[];
        let item;
        if(x.extend){
            const prev=book.find(v=>v.id===x.extend);
            if(!prev||prev.simple||prev.stage!=='活跃'||out.some(m=>m.id===x.extend))continue;
            const stage=stages.slice(0,5).includes(x.stage)?x.stage:prev.stage;
            const added=cells.filter(c=>!prev.cells.some(f=>f.id===c?.id||f.name===c?.name||f.aliases.includes(c?.name)));
            if(!added.length&&stage===prev.stage)continue;
            item=sheet({...prev,stage,cells:[...prev.cells,...added]},prev);
        }else{
            if(cells.length<2||!x.rule?.trim())continue;
            item=sheet({name:x.name,group:x.group,cells,rule:x.rule});
            const norm=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase();
            if([...book,...out].some(m=>[m.name,...m.aliases].some(n=>norm(n)===norm(item.name))))continue;
        }
        out.push({...item,quote:x.quote});
    }
    return out;
}
export function template(m,withData=false){
    return {name:m.name,aliases:m.aliases,group:m.group,rule:m.rule,cells:m.cells.map(({value,...f})=>
        withData&&f.kind!=='计算'?{...f,value}:f)};
}
export function designInput(payload,book,templates=[]){
    const catalog=book.map(m=>m.simple||m.stage!=='活跃'?{id:m.id,name:m.name,stage:m.stage,simple:m.simple}:templateEntry(m));
    return {...payload,catalog,...(templates.length?{templates:templates.map(t=>template(t))}:{})};
}
function templateEntry(m){
    return {id:m.id,...template(m,true),stage:m.stage};
}

