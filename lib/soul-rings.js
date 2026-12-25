// Shared by the v3.1 ring renderer and the skill ledger.
export function parseRingYearsV3(yearsInput) {
    const s = String(yearsInput || '').trim();
    if (!s) return NaN;
    try {
        const storeFn = globalThis.DouluoStateStore?.parseRingYearsNumber;
        if (typeof storeFn === 'function') {
            const n = storeFn(s);
            if (Number.isFinite(n) && n > 0) return n;
        }
    } catch {}
    // 混合阿拉伯数字（含 "5万8000年" / "10万零500年" / "5.8万年" / "100000年"）
    const mixedWan = s.match(/(\d+(?:\.\d+)?)\s*万(?:零?\s*(\d{1,4}))?/);
    if (mixedWan) {
        const base = parseFloat(mixedWan[1]) * 10000;
        const rem = mixedWan[2] ? parseInt(mixedWan[2], 10) : 0;
        return base + rem;
    }
    const mixedQian = s.match(/(\d+(?:\.\d+)?)\s*千(?:零?\s*(\d{1,3}))?/);
    if (mixedQian) {
        return parseFloat(mixedQian[1]) * 1000 + (mixedQian[2] ? parseInt(mixedQian[2], 10) : 0);
    }
    const mixedBai = s.match(/(\d+(?:\.\d+)?)\s*百(?:零?\s*(\d{1,2}))?/);
    if (mixedBai) {
        return parseFloat(mixedBai[1]) * 100 + (mixedBai[2] ? parseInt(mixedBai[2], 10) : 0);
    }
    const plainNum = s.match(/\d+(?:\.\d+)?/);
    if (plainNum) {
        const v = parseFloat(plainNum[0]);
        if (Number.isFinite(v) && v > 0) return v;
    }
    // 纯中文数字年限解析（十年/百年/六百年/两千年/一万年/三万五千年/十万年/二十万年/百万年）
    if (/百万/.test(s)) return 1000000;
    const cnDigit = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const cnSmall = (str) => {
        if (!str) return 1;
        let total = 0;
        let cur = 0;
        for (const ch of str) {
            if (ch in cnDigit) { cur = cnDigit[ch]; }
            else if (ch === '十') { total += (cur || 1) * 10; cur = 0; }
            else if (ch === '百') { total += (cur || 1) * 100; cur = 0; }
            else if (ch === '千') { total += (cur || 1) * 1000; cur = 0; }
        }
        return total + cur;
    };
    const cnWan = s.match(/([一二两三四五六七八九十百]*)万([一二两三四五六七八九十百千零]*)/);
    if (cnWan) {
        const wPart = cnWan[1] ? cnSmall(cnWan[1]) : 1;
        const rPart = cnWan[2] ? cnSmall(cnWan[2].replace(/^零+/, '')) : 0;
        return wPart * 10000 + rPart;
    }
    if (/千/.test(s)) {
        const m = s.match(/([一二两三四五六七八九]*)千([一二两三四五六七八九十百零]*)/);
        return (m && m[1] ? cnSmall(m[1]) : 1) * 1000 + (m && m[2] ? cnSmall(m[2].replace(/^零+/, '')) : 0);
    }
    if (/百/.test(s)) {
        const m = s.match(/([一二两三四五六七八九]*)百([一二两三四五六七八九十零]*)/);
        return (m && m[1] ? cnSmall(m[1]) : 1) * 100 + (m && m[2] ? cnSmall(m[2].replace(/^零+/, '')) : 0);
    }
    if (/十/.test(s)) {
        const m = s.match(/([一二两三四五六七八九]*)十([一二两三四五六七八九]*)/);
        return (m && m[1] ? cnSmall(m[1]) : 1) * 10 + (m && m[2] ? cnSmall(m[2]) : 0);
    }
    return NaN;
}

const digits='〇一二三四五六七八九十';
export function ringLabel(index){
    const n=Number(index);
    const number=n<=10?digits[n]:n<100?(n<20?'':digits[Math.floor(n/10)])+'十'+(n%10?digits[n%10]:''):index;
    return '第'+number+'魂环';
}
export function ringSlots(r){
    const years=parseRingYearsV3(r.years||r.color);
    if(Number.isFinite(years))return years>=1000000?4:years>=100000?2:1;
    // A simulated or dyed ring does not establish the age of its owner.
    return 0;
}
export const ringKey=r=>JSON.stringify([r.name,r.spirit,r.ring]);

// A single description is stored for new skills. Keep the prose of old saves.
export function skillEffect(s){
    const parts=[...new Set([s?.activation,s?.effect||s?.desc,s?.limits]
        .filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim()))];
    return parts.reduce((a,b)=>a+(a&&!/[。！？…]$/u.test(a)?'。':'')+b,'');
}
