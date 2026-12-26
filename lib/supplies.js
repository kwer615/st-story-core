import {itemDetails,splitList,consumeUnits,suffixQuantity,tailParenthetical} from './item-details.js';
import {storyDays} from './story-days.js';

const positive=n=>Number.isSafeInteger(n)&&n>0?n:undefined;

const idleDays=7;
const meal=kind=>kind==='食物'||kind==='干粮';
export const timedKinds=new Set(['食物','干粮','药剂','杂物']);

// The same classification drives intake, old snapshots and nested items.
const important=/任务|信物|遗物|纪念|定制|魂导|贵重|储物|传家|证物|凭证|线索|永久保鲜|委托|约定|承诺|制作材料/u;
const disposable=/(?:纸盒|纸袋|塑料袋|包装[盒袋纸]|食品袋|空瓶|餐盘|托盘|纸杯|杯子|茶杯|瓷杯|饭碗|空碗|筷子|汤勺|餐巾纸|提篮|篮子|食篮|果篮|(?:面包|糕点|饼干|点心|食物|零食)[盒袋篮])$/u;
function fromName(name){
    if(important.test(name))return;
    if(/(?:干粮|口粮|肉干|鱼干|果干|压缩饼干|罐头|粮饼)$/u.test(name))return '干粮';
    if(/(?:药剂|药水|药膏|药丸|药片|丹药)$/u.test(name))return '药剂';
    if(/(?:食物|食品|鲜食|熟食|饭菜|盒饭|米饭|炒饭|便当|早餐|午餐|晚餐|夜宵|面包|馒头|包子|烧饼|肉饼|糕点|点心|甜品|蛋糕|饼干|三明治|饭团|烤鱼|烤肉|烤鸡|鸡腿|鲜肉|牛奶|牛乳|羊奶|豆浆|果汁|奶茶|茶水|饮料|饮品|热茶|清水|矿泉水|水果|苹果|梨子|香蕉|橘子|草莓|零食|糖果|糖葫芦|糖糕|奶糖|茶点|面条|肉汤|热汤|粥)$/u.test(name)||/^(茶|水|糖|酒)$/u.test(name))return '食物';
    if(disposable.test(name)||/(?:饭盒|餐盒|盒子|毛巾|手帕|脸盆|草稿纸|直尺|圆规|铅笔|橡皮擦|临时票|排队号牌)$/u.test(name)||/^(杯|碗|帕)$/u.test(name))return '杂物';
}
export function admitItem(item,entry,quote=''){
    const {name,contents}=entry;
    const purpose=[name,entry.description,item.description].join(' ');
    if(important.test(purpose))return true;
    if(/^(?:金魂币|银魂币|铜魂币|金币|银币|铜币|现金|零钱|钱币|联邦币|魂币|资金)$/u.test(name))return false;
    const carried=/收进|收好|打包|装入|带走|带在身上|备用|备换|换洗|留作|留给|留着|存放|储备|备粮|备着|剩余|随身携带/u.test(purpose+' '+quote);
    if(!carried&&/(?:校服|制服|衬衫|外套|上衣|长裤|短裤|长裙|短裙|连衣裙|皮鞋|布鞋|靴子|短靴|长靴|长袜|短袜|丝袜|袜子)$/u.test(name))return false;
    if(contents.length)return !disposable.test(name)||carried||contents.some(x=>!['杂物','食物'].includes(fromName(x.name)));
    const kind=fromName(name);
    if(!carried&&(kind==='食物'||item.kind==='食物')){
        if(/吃完|喝完|分食|分给|递给|送给|当场|吃掉|喝掉|用完|吃光|喝光/u.test(purpose+' '+quote))return false;
        if(Number(item.quantity??1)===1&&!entry.quantity&&!item.everyDays&&!item.expiresDays)return false;
    }
    if(!carried&&disposable.test(name)&&item.kind!=='临时')return false;
    if(!carried&&/摆设|场景道具|随手取用|用完即弃|一次性|已归还|已交出|已用尽/u.test(item.description||''))return false;
    return true;
}
export function supplyPolicy(item,label,rules){
    const entry=itemDetails(label),guess=fromName(entry.name);
    const keep=rules?.keep?.some(s=>entry.name.includes(s))||important.test([entry.name,entry.description,item?.description].join(' '));
    const limit=rules?.temporaryDays??idleDays;
    if(keep||item?.kind==='常备'&&!['食物','干粮','药剂'].includes(guess)&&!disposable.test(entry.name))return {kind:'常备'};
    if(item?.kind==='临时')return {kind:'临时',expiresDays:limit};
    const kind=timedKinds.has(item?.kind)?item.kind:guess;
    if(!kind||entry.contents.length&&kind!=='杂物')return;
    if(kind==='杂物')return {kind,expiresDays:limit};
    const everyDays=positive(item?.everyDays);
    const expiresDays=positive(item?.expiresDays)??(kind==='食物'?(rules?.foodDays??3):undefined);
    return {kind,...(expiresDays?{expiresDays}:{}),...(everyDays?{everyDays}:{})};
}

// Each container and its contents age separately. Retire the wrapping, never discard its contents with it.
function tree(value,visit,path=''){
    const occurrences=new Map();
    const original=splitList(value);
    const entries=original.map(label=>{
        const {name,quantity,contents}=itemDetails(label);
        const index=occurrences.get(name)||0;
        occurrences.set(name,index+1);
        const key=path+JSON.stringify([name,index]);
        const render=visit(key,label,positive(Number(quantity.split(' ')[0]))||1,name);
        if(!contents.length)return render;
        const suffix=suffixQuantity(label);
        const {base,inner}=tailParenthetical(suffix?.base??label);
        const raw=inner.replace(/^内含\s*[：:]?\s*/u,'');
        const children=tree(raw,visit,key);
        return ()=>{
            const left=children();
            if(!render())return left;
            if(left===raw)return label;
            return base+(left?'（内含'+left+'）':'')+(suffix?.raw||'');
        };
    });
    return ()=>{
        const result=entries.map(render=>render());
        return result.every((label,i)=>label===original[i])?value:result.filter(Boolean).join('、');
    };
}

// A holder has one shared food allowance per story day. Use the earliest spoiling stack first.
// Medicines only tick if the story supplied an interval or an expiry.
function settle(lots,previousDay,day,credit){
    let meals=Math.max(0,day-previousDay-credit);
    const byExpiry=(a,b)=>a.expires-b.expires||a.start-b.start;
    for(const lot of [...lots.values()].sort(byExpiry)){
        const {policy,start,expires,used}=lot;
        const from=Math.max(previousDay,start);
        const days=Math.max(0,Math.min(day,expires)-from);
        if(policy.everyDays){
            const periods=at=>Math.floor((at-start)/policy.everyDays);
            const due=periods(from+days)-periods(from);
            lot.left-=Math.max(0,due-used);
        }else if(meal(policy.kind)){
            const count=Math.min(lot.left,days,meals);
            meals-=count;
            lot.left-=count;
        }
        lot.left=day>=expires?0:Math.max(0,lot.left);
    }
}

// This is a projection of immutable turn records, not a second inventory on disk.
export function supplyClock(){
    const days=storyDays(),bags=new Map();
    let lastDay=0,turn=0;
    return (state,delta)=>{
        const changed=[];
        if(!delta)return changed;
        turn++;
        if(delta.openingDate)days(delta.openingDate);
        const day=days(delta.changes.find(r=>r.type==='场景'&&r.field==='时间')?.value);
        const updated=new Set();
        const edits=new Map();
        for(const row of delta.changes){
            if(row.field==='物品')updated.add(JSON.stringify([row.type,row.type==='主角'?'主角':row.name,'物品']));
        }
        const keys=new Set(updated);
        for(const [key,stored] of bags){
            const current=state.get(key);
            if(!current){bags.delete(key);continue;}
            if(current.value!==stored.value)updated.add(key);
            if(day!==lastDay||updated.has(key)||turn>=stored.due||stored.due<Infinity&&
                delta.changes.some(r=>r.name===current.name&&r.quote))keys.add(key);
        }
        for(const edit of delta.itemLife||[]){
            const key=JSON.stringify([edit.owner==='主角'?'主角':'人物',edit.owner,'物品']);
            if(!edits.has(key))edits.set(key,new Map());
            edits.get(key).set(edit.label,edit);
            keys.add(key);
        }
        const mentions=new Map();
        for(const [owner,name] of delta.itemMentions||[]){
            if(!mentions.has(owner))mentions.set(owner,new Set());
            mentions.get(owner).add(name);
            keys.add(JSON.stringify([owner==='主角'?'主角':'人物',owner,'物品']));
        }
        for(const key of keys){
            const bag=state.get(key);
            if(!bag)continue;
            const prior=bags.get(key),lots=new Map();
            const raw=updated.has(key)?bag.value:prior?.raw??bag.value;
            let credit=0,due=Infinity;
            const render=tree(raw,(id,label,count,name)=>{
                const edit=edits.get(key)?.get(label);
                const old=edit?.added?null:prior?.lots.get(id);
                let policy=old?.policy;
                if(timedKinds.has(edit?.kind)||edit?.kind==='常备')policy=edit;
                else if(edit?.kind==='临时'&&!['常备','干粮','药剂'].includes(policy?.kind))
                    policy={kind:'临时',expiresDays:positive(edit.expiresDays)??idleDays};
                policy??=supplyPolicy(edit,label);
                if(!policy)return ()=>label;
                const temporary=policy.kind==='临时'||policy.kind==='杂物';
                const loose=policy.kind==='食物'&&!policy.everyDays&&count===1;
                const inUse=(temporary||loose)&&(edit?.seen||mentions.get(bag.name)?.has(name)||
                    delta.changes.some(r=>r.name===bag.name&&r.field!=='物品'&&r.quote?.includes(name)));
                const start=old&&!(temporary&&inUse)&&!(policy.everyDays&&!old.policy.everyDays)?old.start:day;
                const lastUse=!old||inUse||old.policy.kind!==policy.kind?turn:old.lastUse;
                const idle=policy.kind==='临时'?3:temporary||loose?6:Infinity;
                const used=old?Math.max(0,old.left-count):0;
                if(meal(policy.kind))credit+=used;
                // Pre-upgrade saves can repeat a full, stale bag across many unrelated turns.
                const left=old&&count===old.input?old.left:count;
                const expired=turn>=lastUse+idle;
                if(left&&!expired)due=Math.min(due,lastUse+idle);
                const lot={policy,start,lastUse,input:count,left:expired?0:left,used,expires:start+(policy.expiresDays??Infinity)};
                lots.set(id,lot);
                return ()=>lot.left===count?label:consumeUnits(label,count-lot.left);
            });
            settle(lots,lastDay,day,credit);
            const value=render()||'无';
            if(lots.size)bags.set(key,{lots,raw,due,value});
            else bags.delete(key);
            if(value===bag.value)continue;
            const next={...bag,value};
            state.set(key,next);
            changed.push(next);
        }
        lastDay=day;
        return changed;
    };
}

