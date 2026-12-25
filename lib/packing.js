import {stateBudget} from './field-guide.js';
const smallStatus=2400;
export const MAX_CHARS=5800;
const MAX_COUNT_CALLS=12;

// A larger window buys recent prose and searchable headings first. Only
// selected evidence is injected into the story, still subject to token counting.
export function contextPlan(size){
    const capacity=Number.isFinite(Number(size))&&Number(size)>0?Number(size):8192;
    const scale=Math.max(1,Math.min(4,capacity/32768));
    const evidence=Math.min(2,scale);
    // Leave short windows unchanged. At 64K and above allow a full cast snapshot.
    const status=Math.round(smallStatus+(stateBudget-smallStatus)*Math.min(1,Math.max(0,(capacity-8192)/57344)));
    const recall=Math.floor((MAX_CHARS-smallStatus)*evidence);
    return {
        // Only recent prose grows beyond 128K. The directory and selected
        // evidence have independent limits, so the story never receives a second full copy.
        recent:capacity>=131072?Math.min(16384,Math.floor(capacity/16)):
            Math.floor(980+(scale-1)*(8192-980)/3),
        directory:Math.max(4200,Math.min(21000,Math.floor(capacity/8))),
        status,recall,maxChars:status+recall,
        tokenBudget:Math.floor(capacity*.18),
    };
}

export function recentText(text,limit){
    if(text.length<=limit)return text;
    const start=Math.floor(limit/4);
    const end=text.length-(limit-start-1);
    const left=/[\uD800-\uDBFF]/u.test(text[start-1])?start-1:start;
    const right=/[\uDC00-\uDFFF]/u.test(text[end])?end+1:end;
    return text.slice(0,left)+'…'+text.slice(right);
}

export const injectionText=value=>String(value??'').split('\n').filter(Boolean).join('\n');

// Without a tokenizer, counting UTF-16 units deliberately errs high for
// ordinary Chinese and Latin prose, so the fallback stops before overflow.
export function estimateTokens(text){
    return String(text??'').length;
}

function prepare(entries){
    if(!Array.isArray(entries))return [];
    return entries.flatMap(entry=>{
        const raw=typeof entry==='string'?{text:entry}:entry;
        const text=injectionText(raw?.text);
        if(!text)return [];
        const heads=(Array.isArray(raw?.heads)?raw.heads:[]).flatMap(head=>{
            const rawHead=typeof head==='string'?{text:head}:head;
            const value=injectionText(rawHead?.text);
            if(!value)return [];
            return [{key:String(rawHead?.key??value),text:value}];
        });
        return [{text,heads}];
    });
}

function append(state,entry){
    let {text,length}=state;
    const heads=new Set(state.heads);
    for(const head of entry.heads){
        if(heads.has(head.key))continue;
        heads.add(head.key);
        length+=(text?1:0)+head.text.length;
        text=text?text+'\n'+head.text:head.text;
    }
    length+=(text?1:0)+entry.text.length;
    text=text?text+'\n'+entry.text:entry.text;
    return {text,length,heads};
}

function appendRange(state,entries,start,end,maxChars){
    let next=state;
    for(let i=start;i<end;i++){
        const candidate=append(next,entries[i]);
        if(candidate.length<=maxChars)next=candidate;
    }
    return next;
}

function byChars(entries,maxChars,accept=()=>true){
    let state={text:'',length:0,heads:new Set()};
    for(const entry of entries){
        const next=append(state,entry);
        if(next.length>maxChars||!accept(next.text))continue;
        state=next;
    }
    return state.text;
}

function memoize(fn){
    const cache=new Map();
    return text=>{
        if(!cache.has(text))cache.set(text,Promise.resolve().then(()=>fn(text)));
        return cache.get(text);
    };
}

async function readCount(counter,text){
    try{
        const value=await counter(text);
        return typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
    }catch{
        return null;
    }
}

async function byTokens(entries,maxChars,budget,counter,maxCalls){
    let state={text:'',length:0,heads:new Set()};
    let cursor=0;
    let calls=0;
    let knownOver=true;

    while(cursor<entries.length){
        const first=append(state,entries[cursor]);
        if(first.length>maxChars){
            cursor++;
            continue;
        }

        let whole=null;
        let wholeCount=null;
        if(!knownOver){
            if(calls>=maxCalls)return state.text;
            whole=appendRange(state,entries,cursor,entries.length,maxChars);
            wholeCount=await readCount(counter,whole.text);
            calls++;
            if(wholeCount===null)return null;
            if(wholeCount<=budget)return whole.text;
            knownOver=true;
        }

        if(calls>=maxCalls)return state.text;
        const firstCount=whole&&whole.text===first.text
            ?wholeCount
            :await readCount(counter,first.text);
        if(!whole||whole.text!==first.text)calls++;
        if(firstCount===null)return null;
        if(firstCount>budget){
            cursor++;
            knownOver=false;
            continue;
        }

        let lo=cursor+1;
        let hi=entries.length;
        let best=first;
        while(lo+1<hi&&calls<maxCalls){
            const mid=Math.floor((lo+hi)/2);
            const candidate=appendRange(state,entries,cursor,mid,maxChars);
            const candidateCount=await readCount(counter,candidate.text);
            calls++;
            if(candidateCount===null)return null;
            if(candidateCount<=budget){
                lo=mid;
                best=candidate;
            }else{
                hi=mid;
            }
        }
        state=best;
        if(calls>=maxCalls)return state.text;
        cursor=lo+1;
        knownOver=false;
    }
    return state.text;
}

export async function packInjection(entries,options={}){
    const prepared=prepare(entries);
    const rawMax=Number(options.maxChars??MAX_CHARS);
    if(!prepared.length||!Number.isFinite(rawMax)||rawMax<=0)return '';
    const maxChars=Math.floor(rawMax);
    const rawBudget=options.tokenBudget;
    const hasBudget=typeof rawBudget==='number'&&Number.isFinite(rawBudget);
    if(!hasBudget)return byChars(prepared,maxChars);

    const budget=Math.max(0,Math.floor(rawBudget));
    const counter=typeof options.countTokens==='function'?memoize(options.countTokens):null;
    if(!counter)return byChars(prepared,maxChars,text=>estimateTokens(text)<=budget);

    const characterFit=byChars(prepared,maxChars);
    if(!characterFit)return '';
    const fullCount=await readCount(counter,characterFit);
    if(fullCount===null)return byChars(prepared,maxChars,text=>estimateTokens(text)<=budget);
    if(fullCount<=budget)return characterFit;

    const exact=await byTokens(prepared,maxChars,budget,counter,MAX_COUNT_CALLS-1);
    return exact===null?byChars(prepared,maxChars,text=>estimateTokens(text)<=budget):exact;
}
