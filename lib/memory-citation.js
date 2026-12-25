export const clip = (s, n = 100) =>
    typeof s === 'string'
        ? s
              .trim()
              .slice(0, n)
              .replace(/[\uD800-\uDBFF]$/u, '')
        : '';
export const items = (a, max = 10) => (Array.isArray(a) ? a.slice(0, max) : []);
// Compare typography only. Always store the exact original span, never a
// reconstructed quote. Keep word boundaries, punctuation meaning and part IDs.
const widths = { '，': ',', '：': ':', '！': '!', '？': '?', '；': ';', '（': '(', '）': ')', '．': '.', '。': '.' };
const citations = new WeakMap();
function citation(text) {
    let value = '';
    const offsets = [],
        ends = [];
    // Collapse equivalent ellipsis glyphs as one token. Never treat an ellipsis
    // as a wildcard, or discard a question mark or a word-internal space.
    for (const { 0: token, index } of text.matchAll(/\s+|…+|\.{3,}|．{3,}|./g)) {
        let normalized = widths[token] ?? token;
        if (/^\s/u.test(token)) {
            const adjacent = (text[index - 1] || '') + (text[index + token.length] || '');
            if (
                /[\r\n]/.test(token) ||
                /[,，:：;；!?！？。…“”「」『』"‘’]/.test(adjacent) ||
                value.endsWith('…') ||
                /^(?:\.{3}|．{3})/.test(text.slice(index + token.length, index + token.length + 3))
            )
                continue;
            normalized = ' ';
        } else if (/^[“”「」『』"]$/u.test(token)) normalized = '"';
        else if (/^[‘’]$/u.test(token)) normalized = "'";
        else if (token.startsWith('…') || token.length >= 3) normalized = '…';
        else if ((token === '.' || token === '．') && /\d/.test(text[index - 1]) && /\d/.test(text[index + 1]))
            normalized = '．';
        value += normalized;
        offsets.push(index);
        ends.push(index + token.length);
    }
    return { text, value, offsets, ends };
}
export function evidence(parts, quote) {
    if (quote.length < 2) return [];
    const hits = parts.filter((p) => p.text.includes(quote)).map((p) => ({ id: p.id, quote }));
    if (hits.length) return hits;
    const target = citation(quote.replace(/\\r\\n|\\n|\\r/g, '\n')).value;
    if (target.length < 2) return [];
    for (const p of parts) {
        if (citations.get(p)?.text !== p.text) citations.set(p, citation(p.text));
        const { value, offsets, ends } = citations.get(p);
        let start = value.indexOf(target),
            end = start + target.length;
        if (start < 0) {
            // Allow a copied line of dialogue to omit its quotation marks.
            // Match within one part and recover the original continuous span.
            const plain = target.replaceAll('"', '');
            if (plain.length < 2 || (!target.includes('"') && !value.includes('"'))) continue;
            const indices = [];
            for (let i = 0; i < value.length; i++) if (value[i] !== '"') indices.push(i);
            const pos = value.replaceAll('"', '').indexOf(plain);
            if (pos < 0) continue;
            start = indices[pos];
            end = indices[pos + plain.length - 1] + 1;
        }
        hits.push({ id: p.id, quote: p.text.slice(offsets[start], ends[end - 1]) });
    }
    return hits;
}
