export function splitList(text){
    if(!text||text==='无')return [];
    const slots=[];
    let start=0,depth=0;
    for(let i=0;i<text.length;i++){
        const c=text[i];
        if('（(《【['.includes(c))depth++;
        else if('）)》】]'.includes(c))depth=Math.max(0,depth-1);
        else if(!depth&&'、，,；;'.includes(c)){
            slots.push(text.slice(start,i).trim());
            start=i+1;
        }
    }
    slots.push(text.slice(start).trim());
    return slots.filter(Boolean);
}

const COUNT_UNITS = new Set('个张枚块本件把支根条颗粒瓶袋包盒贴剂罐卷册份套副双对组片柄杆只匹束串页滴杯碗桶箱筐封'.split(''));
const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN_NUMERALS = new Set([...Object.keys(CN_DIGITS), '十', '百', '千', '万']);
const APPROXIMATE_SUFFIX = /^(?:半|多|来|余|左右|上下|出头|开外|以上|以下|以内|以外)/u;

function normalizeDigits(digits) {
    return digits.replace(/^0+(?=\d)/, '');
}

export function parseChineseInteger(token) {
    if (
        !token
        || /^[零〇]|[零〇]$/.test(token)
        || /[零〇]{2}/.test(token)
        || /[一二两三四五六七八九][一二两三四五六七八九零〇]/.test(token)
        || /[百千万][一二两三四五六七八九]$/.test(token)
    ) return null;

    let total = 0;
    let section = 0;
    let number = 0;
    let lastUnit = 10000;
    let hasTenThousand = false;

    for (let i = 0; i < token.length; i++) {
        const ch = token[i];
        if (Object.hasOwn(CN_DIGITS, ch)) {
            number = CN_DIGITS[ch];
            continue;
        }
        if (ch === '万') {
            if (hasTenThousand || section + number === 0) return null;
            total += (section + number) * 10000;
            section = 0;
            number = 0;
            lastUnit = 10000;
            hasTenThousand = true;
            continue;
        }
        const unit = ch === '千' ? 1000 : ch === '百' ? 100 : 10;
        if (unit >= lastUnit || (number === 0 && !(i === 0 && unit === 10))) return null;
        section += (number || 1) * unit;
        number = 0;
        lastUnit = unit;
    }
    return total + section + number;
}

function prefixQuantity(text) {
    let value;
    let unit;
    let rest;
    const arabic = text.match(/^(\d+)\s*(.)([\s\S]*)$/u);
    if (arabic && COUNT_UNITS.has(arabic[2])) {
        value = normalizeDigits(arabic[1]);
        unit = arabic[2];
        rest = arabic[3];
    } else {
        let end = 0;
        while (end < text.length && CN_NUMERALS.has(text[end])) end++;
        if (!end || !COUNT_UNITS.has(text[end])) return null;
        const parsed = parseChineseInteger(text.slice(0, end));
        if (!parsed || parsed < 1) return null;
        value = String(parsed);
        unit = text[end];
        rest = text.slice(end + 1);
    }

    const name = rest.trim();
    if (!name || APPROXIMATE_SUFFIX.test(name)) return null;
    return { name, quantity: `${value} ${unit}` };
}

export function suffixQuantity(text) {
    const match = text.match(/\s*×\s*(\d+)\s*(.)?\s*$/u);
    if (!match) return null;
    const unit = match[2] || '';
    const base = text.slice(0, match.index).trimEnd();
    if (!base || base.endsWith('×') || (unit && !COUNT_UNITS.has(unit))) return null;
    const value = normalizeDigits(match[1]);
    return {
        base,
        raw: text.slice(match.index),
        quantity: unit ? `${value} ${unit}` : value,
    };
}

export function tailParenthetical(text) {
    const last = text.at(-1);
    if (last !== '）' && last !== ')') return null;

    let depth = 0;
    for (let i = text.length - 1; i >= 0; i--) {
        const ch = text[i];
        if (ch === '）' || ch === ')') depth++;
        else if (ch === '（' || ch === '(') {
            depth--;
            if (depth === 0) {
                const base = text.slice(0, i).trimEnd();
                const inner = text.slice(i + 1, -1).trim();
                return base && inner ? { base, inner } : null;
            }
        }
    }
    return null;
}

function noteDetails(inner) {
    if (inner.startsWith('内含')) {
        let nested = inner.slice(2).trimStart();
        if (nested.startsWith('：') || nested.startsWith(':')) nested = nested.slice(1).trimStart();
        nested = nested.trim();
        if (nested) return { description: '', contents: splitList(nested).map(itemDetails) };
    }
    return { description: inner, contents: [] };
}

// Preserve the label, inline description and nested contents when decreasing a stack.
export function consumeUnits(label,amount) {
    if(!Number.isSafeInteger(amount)||amount<1)return;
    const {name,quantity}=itemDetails(label);
    const count=quantity?Number(quantity.split(' ')[0]):1;
    if(!Number.isSafeInteger(count)||count<amount)return;
    if(count===amount)return '';
    const suffix=suffixQuantity(label);
    const note=tailParenthetical(label);
    const base=suffix?.base??(name+(note?label.slice(note.base.length):''));
    return base+(count-amount===1?'':'×'+(count-amount));
}

export function itemDetails(raw) {
    const source = typeof raw === 'string' ? raw.trim() : raw == null ? '' : String(raw).trim();
    if (!source) return { name: '', quantity: '', description: '', contents: [] };

    let text = source;
    let suffix = suffixQuantity(text);
    if (suffix) text = suffix.base;

    let description = '';
    let contents = [];
    const note = tailParenthetical(text);
    if (note) {
        text = note.base;
        ({ description, contents } = noteDetails(note.inner));
    }

    if (!suffix) {
        suffix = suffixQuantity(text);
        if (suffix) text = suffix.base;
    }

    const extraSuffix = suffix ? suffixQuantity(text) : null;
    const prefix = prefixQuantity(text);
    if (extraSuffix || (suffix && prefix)) {
        return {
            name: `${text}${suffix ? suffix.raw : ''}`,
            quantity: '',
            description,
            contents,
        };
    }
    if (suffix) return { name: text, quantity: suffix.quantity, description, contents };
    if (prefix) return { name: prefix.name, quantity: prefix.quantity, description, contents };
    return { name: text, quantity: '', description, contents };
}
