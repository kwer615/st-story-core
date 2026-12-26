import {calendarStamp,calendarText} from './story-days.js';

// A year, a month and a date have different precision. A partial clock
// constrains the story, but never sets a day or starts an appointment.
const yearHeading=/^(?:([\p{Script=Han}]{0,10}历)[\s:·-]*)?第?\s*([零〇一二两三四五六七八九十百千万\d]{1,12})\s*年(?!级|前|后|之[前后]|以来|过去|龄|代|间)/u;
const monthHeading=/^[\s·,，/.\-]*([零〇一二两三四五六七八九十\d]{1,3})\s*月(?!份?后)/u;
const dayHeading=/^[\s·,，/.\-]*([零〇一二两三四五六七八九十\d]{1,3})(?:\s*[日号]|(?=$|[·,，\s]))/u;
export function plotClock(value){
    const text=String(value??'').normalize('NFKC').trim()
        .replace(/^#\d+\s+/u,'')
        .replace(/^[【[(\s]+/u,'')
        .replace(/^(?:(?:当前|现在|场景)?(?:时间|日期|纪年))[:\s]*/u,'')
        .replace(/^[^\n。!?，,()【】]{1,16}?[·|:]\s*(?=[\p{Script=Han}]{0,10}历)/u,'');
    if(!text)return null;
    return yearHeading.test(text)?clockPrefix(text)?.point??null:calendarStamp(text);
}
// Explicit year headings and dates inside a turn share the same grammar.
// Keep the consumed length in the original string, even for Chinese numerals.
export function clockPrefix(text){
    const y=yearHeading.exec(text);
    if(!y)return null;
    const name=y[1]||'';
    let tail=text.slice(y[0].length).replace(/^[\s·,，-]*(?:初|仲|暮|盛|深|晚)?[春夏秋冬]季?(?=[\s·,，-]*[零〇一二两三四五六七八九十\d]+月)/u,'');
    const m=monthHeading.exec(tail);
    if(m)tail=tail.slice(m[0].length);
    const d=m&&dayHeading.exec(tail);
    if(d){
        const point=calendarStamp(name+y[2]+'年'+m[1]+'月'+d[1]+'日');
        if(!point?.explicit)return null;
        tail=tail.slice(d[0].length);
        return {point:{...point,after:tail.trim()},length:text.length-tail.length};
    }
    // Reuse the same number grammar as the daily clock, without storing a
    // guessed January, first day, or date mentioned in a parenthetical note.
    const label=calendarText(y[2]+'年'+(m?m[1]:'1')+'月1日').match(/^(\d{1,6})年(\d{1,2})月1日$/u);
    if(!label)return null;
    const year=Number(label[1]),month=m?Number(label[2]):null;
    if(month!==null&&(month<1||month>12))return null;
    const point={year,month,date:null,day:null,explicit:true,before:name,after:tail.trim(),partial:true};
    return {point,length:text.length-tail.length};
}

const calendar=point=>point?.before?.match(/[\p{Script=Han}]{1,10}历$/u)?.[0]||'';
function agrees(a,b){
    if(!a||!b)return false;
    const left=calendar(a),right=calendar(b);
    return (!left||!right||left===right)&&['year','month','date'].every(k=>a[k]==null||b[k]==null||a[k]===b[k]);
}

// Rank sources by their authority on this branch first, never by how many
// date components they happen to contain. Only an omitted year may be
// inherited. A card fallback from another year cannot supply the stage or ID.
export function sceneFromSources(rows){
    const clocks=rows.map(row=>plotClock(row.时间));
    const resolved=clocks.map((point,i)=>{
        if(!point||point.explicit)return point;
        const name=calendar(point);
        const base=clocks.find(c=>c?.explicit&&(!name||!calendar(c)||calendar(c)===name));
        if(!base)return point;
        const full=calendarStamp(rows[i].时间,base);
        if(!full)return point;
        const text=(name||calendar(base))+full.year+'年'+full.month+'月'+full.date+'日'+full.after;
        return {...full,before:name||calendar(base),text};
    });
    const at=resolved.findIndex(Boolean);
    const result={};
    if(at>=0)result.时间=resolved[at].text||rows[at].时间;
    for(const key of ['时间','地点','阶段','剧情编号']){
        if(key==='时间'&&at>=0)continue;
        for(let i=0;i<rows.length;i++){
            if(i!==0&&at>=0&&!agrees(resolved[at],resolved[i]))continue;
            const value=rows[i][key];
            if(typeof value==='string'&&value.trim()){result[key]=value;break;}
        }
    }
    return result;
}

export function inPlotPeriod(clock,stamp){
    if(!clock?.partial)return true;
    return !!stamp?.explicit&&stamp.year===clock.year&&(clock.month===null||stamp.month===clock.month);
}

// A narrated cut can supply missing precision. It must not silently go
// backwards, roll an approximate year by a guessed duration, or mix calendars.
export function advancesClock(now,next,includeToday=false){
    const a=calendar(now),b=calendar(next);
    // The tokenizer of a player's line returns the whole lead-in as
    // "before", e.g. 时间跳到联邦历. The actual verb is checked by storyPreview.
    if(a&&b&&!b.endsWith(a))return false;
    if(!now.partial)return next.day>now.day||includeToday&&next.day===now.day;
    return next.year>now.year||next.year===now.year&&next.month>=(now.month??1);
}
