import {splitList,consumeUnits,itemDetails} from './item-details.js';
import {itemGuide} from './field-guide.js';
import {supplyPolicy,admitItem} from './supplies.js';
import {clip,evidence} from './memory-citation.js';
export {splitList};

export const admissionGuide='只登记结尾明确携带且后续有用的装备、信物、材料和储备。衣物穿戴归外貌，钱币归资金。桌上餐具、当场分食的点心饮品、普通包装和随手道具不入包。物品若关系任务、承诺或制作，在简介说明用途。';
export const removalGuide='逐件判断到正文结尾持有关系是否还成立。已失去、已交出、已用尽或原先误记的整件物品填 remove 的原编号。正文能说明原有物品没跟过来时，quote 可引用交代这个变化的原句，不要求它列出每一件物品。单纯换场或本轮没提及，不能据此删除。';
export const correctionGuide='inventoryBasis 是旧楼的核对材料。若确认某件从未属于这段经历，或当时就已不在身边而漏删，单列一条 inventory，只填 owner、remove、basisFloor 和 quote。basisFloor 照抄依据的 floor，quote 摘该条原话，remove 只能选对应 slots 中的编号。拿不准就保留。当前楼发生的变动引 parts 原话，不填 basisFloor。';
export const inventoryGuide=[
    '新增物品 description 与旧物品 itemNotes 分别填写，'+itemGuide,
    'inventory 对照 inventories 的持有人与编号。所有增减走 inventory，禁止在 changes 重写整包。'+admissionGuide,
    removalGuide,
    '按持有人和依据分条。部分消耗用 consume，键是编号，值是本轮用掉的数字。交接双方分开处理。add 写物名、数字数量、用途或已知特征，消耗品只记剩余库存。短暂占用标临时；普通包装、文具及日常杂物需要跟踪时标杂物，长期不用就会移出随身栏。重要装备、任务工具标常备。容器保留“名称（内含物品、物品）”，内容变更时移除原编号再添新容器。',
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
// Walk back along a slot's actual predecessors. A replacement may have
// exactly the same label as the thing given away. Zero starts a new lot.
function previousBag(items, bag) {
    const held = splitList(bag.value);
    const slots = [];
    for (const [slot, item] of items) {
        let at = item.position - 1;
        if (held[at] !== item.label) {
            // Older saves and automatic consumption may have shifted slots.
            at = held.indexOf(item.label);
            if (at < 0 || held.lastIndexOf(item.label) !== at) {
                items.delete(slot);
                continue;
            }
        }
        held[at] = null;
        slots.push(slot);
        const previous = bag.fromSlots?.[at];
        if (previous === 0) items.delete(slot);
        else item.position = previous ?? at + 1;
    }
    return slots;
}

// Retain both the beginning and the latest changes even on long branches.
function remember(list, row) {
    list.push(row);
    if (list.length > 6) list.splice(3, 1);
}

// A change in custody may be recorded only in the holder's state while
// the inventory update itself was missed. Supply the quote, never a verdict.
const holdingFields = new Set(['物品', '状态', '近身状态', '体魄', '身份', '经历']);

// Only cite the current branch and uninterrupted holdings. The model, not
// a list of settings, worlds or objects, decides which slots still belong.
export function inventoryBasis({ active = [] }, lists) {
    const open = new Map(), history = [];
    for (const [owner, slots] of Object.entries(lists)) {
        const items = new Map(Object.entries(slots).map(([n, label]) => [Number(n), { position: Number(n), label }]));
        if (!items.size) continue;
        const receipts = [];
        open.set(owner, { items, pending: [], receipts });
        history.push(receipts);
    }
    for (let i = active.length - 1; i >= 0 && open.size; i--) {
        const { floor, delta, memory } = active[i];
        for (const edit of memory?.stateEdits || []) {
            if (edit.kind === 'removePerson') open.delete(edit.name);
            if (edit.kind === 'removeItem') open.delete(edit.owner);
        }
        if (!delta?.changes?.length) continue;
        const scene = [], owners = new Map();
        for (const row of delta.changes) {
            if (row.type === '场景' && ['地点', '阶段'].includes(row.field)) scene.push(row);
            if (!open.has(row.name) || !holdingFields.has(row.field)) continue;
            if (!owners.has(row.name)) owners.set(row.name, []);
            owners.get(row.name).push(row);
        }
        const relevant = delta.sceneChanged && scene.length ? open.keys() : owners.keys();
        for (const owner of relevant) {
            const { items, pending, receipts } = open.get(owner);
            const rows = owners.get(owner) || [];
            const bag = rows.find(row => row.field === '物品');
            // A correction cites a past floor. The original quote will be
            // visited at its true position, never re-dated to this floor.
            const quotes = new Set([...rows, ...scene].filter(r => r.basisFloor == null).map(r => clip(r.quote, 110)));
            for (const quote of quotes) if (quote.length >= 2) remember(pending, { floor, quote });
            if (!bag) continue;
            const slots = previousBag(items, bag);
            if (slots.length) for (const cue of pending) remember(receipts, { owner, slots, ...cue });
            pending.length = 0;
            if (!items.size) open.delete(owner);
        }
    }
    return history.flat();
}

// Validate each cited operation on the unchanged request numbering first.
function operation(edit,lists,lead,rules,parts,basis){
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
    const historical=edit.basisFloor!=null;
    if(historical&&(!removed.size||add.length||Object.keys(consume).length||!Number.isSafeInteger(edit.basisFloor)))return;
    const sources=historical?basis.filter(r=>r.owner===name&&r.floor===edit.basisFloor&&
        [...removed].every(n=>r.slots.includes(Number(n)))).map(r=>({text:r.quote})):parts;
    const quote=evidence(sources,clip(edit.quote,110))[0]?.quote;
    if(!quote)return;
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
    return {name,prior,removed,partial,incoming,tracking,notes,quote,basisFloor:edit.basisFloor};
}

export function inventoryChanges(edits,lists,lead,rules,parts,basis=[]){
    const groups=new Map(),results=[];
    for(const edit of edits){
        const op=operation(edit,lists,lead,rules,parts,basis);
        if(op===null)continue;
        if(!op){results.push(undefined);continue;}
        const group=groups.get(op.name);
        if(!group){groups.set(op.name,op);continue;}
        if([...op.partial.keys()].some(k=>group.removed.has(k)||group.partial.has(k))||
            [...op.removed].some(k=>group.partial.has(k))){results.push(undefined);continue;}
        for(const n of op.removed)group.removed.add(n);
        for(const [n,value] of op.partial)group.partial.set(n,value);
        group.incoming.push(...op.incoming);
        group.tracking.push(...op.tracking);
        group.notes.push(...op.notes);
        if(op.incoming.length || (group.basisFloor != null && op.basisFloor == null)){
            group.quote=op.quote;
            group.basisFloor=op.basisFloor;
        }
    }
    for(const {name,prior,removed,partial,incoming,tracking,notes,quote,basisFloor} of groups.values()){
        const kept=[],fromSlots=[];
        for(const n of Object.keys(prior)){
            if(!removed.has(n)){
                kept.push(partial.get(n)??prior[n]);
                fromSlots.push(Number(n));
            }else if(incoming.length){
                kept.push(incoming.shift());
                fromSlots.push(0);
            }
        }
        for(const item of incoming)fromSlots.push(0);
        const value=[...kept,...incoming].join('、')||'无';
        results.push(value.length>2048?undefined:{name,type:name==='主角'?'主角':'人物',field:'物品',value,quote,tracking,notes,fromSlots,basisFloor});
    }
    return results;
}
