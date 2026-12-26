import {splitList,consumeUnits,itemDetails} from './item-details.js';
import {itemGuide} from './field-guide.js';
import {supplyPolicy,admitItem} from './supplies.js';
export {splitList};

export const admissionGuide='只登记结尾明确携带且后续有用的装备、信物、材料和储备。衣物穿戴归外貌，钱币归资金。桌上餐具、当场分食的点心饮品、普通包装和随手道具不入包。物品若关系任务、承诺或制作，在简介说明用途。';
export const inventoryGuide=[
    '新增物品 description 与旧物品 itemNotes 分别填写，'+itemGuide,
    'inventory 对照 inventories 的持有人与编号。所有增减走 inventory，禁止在 changes 重写整包。'+admissionGuide,
    '每人一条。整件用尽、交出或归还用 remove；部分消耗用 consume，键是编号，值是本轮用掉的数字。交接双方分开处理。add 写物名、数字数量、用途或已知特征，消耗品只记剩余库存。短暂占用标临时；普通包装、文具及日常杂物需要跟踪时标杂物，长期不用就会移出随身栏。重要装备、任务工具标常备。容器保留“名称（内含物品、物品）”，内容变更时移除原编号再添新容器。',
    '普通食品标食物，耐放口粮标干粮，药物标药剂。程序按剧情日期自动结算，consume 只填明确用掉的数量。正文有服用周期或保质期时用 everyDays（每隔几天用一份）、expiresDays（几天后失效）。任务信物或明确永久保鲜物按常备留存。',
    '旧物有明确类别或周期时也可用 itemScope 按原编号标记，如 {"主角":{"2":"临时","5":"保留","7":{"kind":"药剂","everyDays":2}}}。拿不准就维持原样。'
].join('');
// Only positions from this request can refer to existing possessions.
export function inventoryOf(state,body){
    const lists=Object.create(null);
    for(const s of state){
        if(s.field!=='物品'||!(s.type==='主角'||body.includes(s.name)))continue;
        lists[s.name]=Object.fromEntries(splitList(s.value).map((v,i)=>[i+1,v]));
    }
    return lists;
}
// null means an empty operation. Undefined means a malformed or unsafe edit.
export function inventoryChange(edit,lists,lead,rules){
    if(!edit||typeof edit!=='object'||Array.isArray(edit))return;
    const {remove=[],add=[],consume={}}=edit;
    if(!Array.isArray(remove)||!Array.isArray(add)||!consume||typeof consume!=='object'||Array.isArray(consume))return;
    if(!remove.length&&!add.length&&!Object.keys(consume).length){
        if(Object.keys(edit).every(key=>['owner','remove','add','consume','quote'].includes(key)))return null;
        return;
    }
    const owner=typeof edit.owner==='string'?edit.owner.trim():'';
    if(!owner||owner.length>28)return;
    const name=owner===lead?'主角':owner, prior=Object.hasOwn(lists,name)?lists[name]:{};
    const removed=new Set(remove.map(String)),partial=new Map();
    if([...removed].some(n=>!Object.hasOwn(prior,n)))return;
    for(const [slot,count] of Object.entries(consume)){
        if(removed.has(slot)||!Object.hasOwn(prior,slot))return;
        const next=consumeUnits(prior[slot],count);
        if(next===undefined)return;
        if(next)partial.set(slot,next);
        else removed.add(slot);
    }
    const incoming=[],notes=[];
    const tracking=[];
    for(const raw of add){
        const item=typeof raw==='string'?{name:raw}:raw;
        if(!item||typeof item.name!=='string'||!item.name.trim())return;
        const label=item.name.trim();
        const count=Number(item.quantity??1);
        if(!Number.isSafeInteger(count)||count<1||splitList(label).length!==1)return;
        const entry=itemDetails(label);
        if(rules?.currency?.includes(entry.name)||!admitItem(item,entry,edit.quote))continue;
        const full=label+(count>1?'×'+count:'');
        // A newly acquired stack may have the same name and count as an older one.
        // Do not deduplicate independent lots with different dates.
        incoming.push(full);
        const policy=supplyPolicy(item,label,rules);
        if(policy)tracking.push({owner:name,label:full,...policy,added:true});
        if(typeof item.description==='string')notes.push({owner:name,label,note:item.description});
    }
    if(!incoming.length&&!removed.size&&!partial.size)return null;
    const kept=[];
    for(const n of Object.keys(prior)){
        if(!removed.has(n))kept.push(partial.get(n)??prior[n]);
        else if(incoming.length)kept.push(incoming.shift());
    }
    const value=[...kept,...incoming].join('、')||'无';
    if(value.length>2048)return;
    return {name,type:name==='主角'?'主角':'人物',field:'物品',value,quote:edit.quote,tracking,...(notes.length?{notes}:{})};
}
