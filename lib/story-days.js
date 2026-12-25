import {parseChineseInteger} from './item-details.js';

// Normalize complete calendar dates only. Durations and the original prose stay intact.
// Allow horizontal spacing between every date component, never across a
// paragraph boundary. Otherwise "9年 3月14日" silently loses the year.
const writtenDate=/(?:([零〇一二两三四五六七八九十百千万\d]{1,12})[\p{Zs}\t]*年[\p{Zs}\t]*)?([零〇一二两三四五六七八九十\d]{1,3})[\p{Zs}\t]*月[\p{Zs}\t]*([零〇一二两三四五六七八九十\d]{1,3})[\p{Zs}\t]*[日号]/gu;
function numberPart(token){
    if(/^\d+$/.test(token))return token;
    if(/^[零〇一二三四五六七八九]+$/.test(token)){
        return token.replace(/./gu,ch=>String('〇一二三四五六七八九'.indexOf(ch==='零'?'〇':ch)));
    }
    return parseChineseInteger(token);
}
export function calendarText(value){
    return String(value??'').replace(/[０-９]/gu,d=>String.fromCharCode(d.charCodeAt(0)-0xfee0)).replace(writtenDate,(raw,y,m,d)=>{
        const year=y&&numberPart(y),month=numberPart(m),day=numberPart(d);
        if((y&&!year)||!month||!day)return raw;
        return (year?year+'年':'')+month+'月'+day+'日';
    });
}

const absolute=/(?:(\d{1,6})年)?(\d{1,2})月(\d{1,2})[日号]|(\d{1,6})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/u;
const duration=/^(?:转眼|又|已|过了|过去了|经过|时隔|转眼间)*\s*(\d+|[零〇一二两三四五六七八九十百千万]+|数|几|半)(个?月|周|星期|天|日|年)(后|之后|过去|[，,\s]|$)/u;
const tomorrow=/^(?:次日|翌日|翌晨|第二天|次晨|隔日|隔天)/u;
export function relativeDate(text){
    return tomorrow.test(text)||duration.test(text);
}

const dayMs=86400000;
function dayOf(year,month,day){
    const d=new Date(0);
    d.setUTCFullYear(year,month-1,day);
    return d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day?d.getTime()/dayMs:null;
}
// The send preview, calendar positions and elapsed time must agree on
// validity, including omitted years and a December-to-January rollover.
export function calendarStamp(value,previous){
    const text=calendarText(value||'');
    const hit=text.match(absolute);
    if(!hit)return null;
    const month=Number(hit[2]||hit[5]),date=Number(hit[3]||hit[6]);
    const explicit=hit[1]||hit[4];
    let year=explicit?Number(explicit):previous?.year??null;
    if(!explicit&&year!==null&&previous?.month===12&&month===1)year++;
    const day=dayOf(year??2000,month,date);
    if(day===null)return null;
    const before=text.slice(0,hit.index).trim().replace(/^#\d+\s+(?=[\p{Script=Han}]{1,10}历$)/u,'');
    return {day,year,month,date,explicit:!!explicit,before,
        after:text.slice(hit.index+hit[0].length).trim()};
}
// Relative words belong to the speaker's day, not the day of retrieval.
// Only a fixed calendar day has an offset. "那天" and "几天前" stay vague.
export function dayWords(value){
    const words=new Map();
    for(const [word] of String(value??'').matchAll(/大?[前后]天|[昨今明](?:天|日|儿(?:个)?|早|晚|晨|夜)/gu)){
        const offset=({'大前天':-3,'前天':-2,'后天':2,'大后天':3})[word]??({昨:-1,今:0,明:1})[word[0]];
        if(!words.has(offset))words.set(offset,word);
    }
    return words;
}
function dayLabel(days){
    return days===0?'今天':days===1?'昨天':days===2?'前天':days>0?days+'天前':days===-1?'明天':-days+'天后';
}
// Count story calendar boundaries, independent of play time and chat floors.
// The stamp dates the original record; reported events may be older.
export function dateGap(past,now){
    if(!past?.explicit||!now?.explicit||past.before!==now.before||
        !/^(?:[\p{Script=Han}]{1,10}历)?$/u.test(past.before)||past.day>now.day)return;
    return now.day-past.day;
}
export function datedRecord(recordedAt,asOf,words=''){
    if(!recordedAt||!asOf)return recordedAt;
    const past=calendarStamp(recordedAt),now=calendarStamp(asOf);
    const days=dateGap(past,now);
    if(days===undefined)return recordedAt;
    const years=now.year-past.year;
    const year=years===1?'（去年）':years===2?'（前年）':'';
    let label=recordedAt+year+'（'+dayLabel(days)+'）';
    if(!days||!words)return label;
    for(const [delta,word] of dayWords(words)){
        const t=new Date((past.day+delta)*dayMs);
        label+='，当时说的“'+word+'”指'+(t.getUTCMonth()+1)+'月'+t.getUTCDate()+'日（'+dayLabel(days-delta)+'）';
    }
    return label;
}
function advance(base,amount,unit){
    if(unit==='天'||unit==='日')return base+amount;
    if(unit==='周'||unit==='星期')return base+amount*7;
    const t=new Date(base*dayMs),start=t.getUTCDate();
    t.setUTCDate(1);
    t.setUTCMonth(t.getUTCMonth()+amount*(unit==='年'?12:1));
    const next=new Date(t);
    next.setUTCMonth(next.getUTCMonth()+1,0);
    t.setUTCDate(Math.min(start,next.getUTCDate()));
    return t.getTime()/dayMs;
}
// Project an exact scene clock without changing the quoted update. A vague
// duration may age supplies but cannot assign a date to a plot scene.
export function sceneTime(value,previous,opening){
    const base=calendarStamp(opening)||calendarStamp(previous);
    if(!base?.explicit||!value)return value;
    const text=calendarText(value).trim();
    const label=base.before.match(/^[\p{Script=Han}]{1,10}历$/u)?.[0]||'';
    if(absolute.test(text)){
        const point=calendarStamp(text,base);
        if(!point||point.before&&(point.explicit||point.before!==label)||point.explicit&&!label)return value;
        return label+point.year+'年'+point.month+'月'+point.date+'日'+(point.after?' '+point.after:'');
    }
    const next=text.match(tomorrow),span=text.match(duration);
    let target=base.day,rest=text;
    if(next){
        target++;
        rest=text.slice(next[0].length)||(/晨/u.test(next[0])?'清晨':'');
    }else if(span){
        const [,token,unit,suffix]=span;
        if(!suffix&&!/过了|时隔|经过/u.test(text))return value;
        const amount=Number(token)||parseChineseInteger(token);
        if(!Number.isSafeInteger(amount)||amount<=0||/[数几半]/u.test(token))return value;
        target=advance(target,amount,unit);
        rest=text.slice(span[0].length);
    }else if(!/^(?:凌晨|清晨|早晨|早上|上午|中午|下午|傍晚|晚上|夜晚|夜里|深夜|黄昏|正午|\d{1,2}[:：]\d{2})/u.test(text))return value;
    const t=new Date(target*dayMs);
    if(!Number.isFinite(t.getTime()))return value;
    rest=rest.replace(/^[，,\s]+/u,'');
    return label+t.getUTCFullYear()+'年'+(t.getUTCMonth()+1)+'月'+t.getUTCDate()+'日'+(rest?' '+rest:'');
}

// Only the final scene's calendar advances supplies. A replay gets a fresh cursor.
export function storyDays(){
    let cursor=null,elapsed=0;
    return value=>{
        const text=calendarText(value).trim();
        if(absolute.test(text)){
            const last=cursor===null?null:new Date(cursor*dayMs);
            const point=calendarStamp(text,{year:last?.getUTCFullYear()??2000,month:last&&last.getUTCMonth()+1});
            if(point&&(cursor===null||point.day>=cursor)){
                if(cursor!==null)elapsed+=point.day-cursor;
                cursor=point.day;
            }
            return elapsed;
        }
        const span=text.match(duration);
        let days=tomorrow.test(text)?1:0;
        if(span){
            const [,token,unit,suffix]=span;
            if(!suffix&&!/过了|时隔|经过/.test(text))return elapsed;
            const qty=Number(token)||parseChineseInteger(token)||(/数|几/.test(token)?2:0);
            const base=cursor??0;
            days=token==='半'?(unit==='年'?182:unit.endsWith('月')?15:0):advance(base,qty,unit)-base;
        }
        if(Number.isSafeInteger(days)&&days>0){
            elapsed+=days;
            if(cursor!==null)cursor+=days;
        }
        return elapsed;
    };
}

