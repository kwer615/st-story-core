export const terms = (s) => [
    ...new Set(
        (s.toLowerCase().match(/[\p{L}\d]+/gu) || []).flatMap((w) =>
            Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2))
        )
    ),
];
// A short reference must occur in order in both texts. Ignore routine
// phrases by measuring how often both adjacent pairs occur in this archive.
export function distinctivePhrase(quote, context, size, frequency) {
    const limit = Math.max(1, Math.floor(Math.sqrt(size)));
    for (const [word] of quote.toLowerCase().matchAll(/[\p{L}\p{N}]{3,}/gu)) {
        for (let i = 0; i + 2 < word.length; i++) {
            const phrase = word.slice(i, i + 3);
            const left = phrase.slice(0, 2),
                right = phrase.slice(1);
            if (left === right || frequency(left) > limit || frequency(right) > limit) continue;
            if (context.includes(phrase)) return phrase;
        }
    }
    return false;
}
// Keep complete quantities beside the character pairs. A suffix of a larger
// number is not the same quantity, even when the surrounding nouns agree.
const quantities = (s) => {
    const out = new Set();
    for (const m of s.matchAll(/[零〇一二三四五六七八九十百千万亿两0-9]+/gu)) {
        const unit = s.slice(m.index + m[0].length).match(/^\p{Script=Han}{1,2}/u)?.[0];
        if (unit && m[0].length >= 2) out.add(m[0] + unit);
    }
    return out;
};
export function rank(rows, query, events = false) {
    const scan = rankScan(rows, query, events);
    for (let i = 0; i < rows.length; i++) scan.visit(rows[i], i);
    return scan.finish();
}

// Same score as synchronous recall. Yield between groups of events while
// a long reply is streaming so the host can paint and handle cancellation.
export async function rankInBackground(rows, query, valid) {
    const scan = rankScan(rows, query, true);
    let started = performance.now();
    for (let i = 0; i < rows.length; i++) {
        if (i % 64 === 0 && performance.now() - started >= 6) {
            await new Promise((done) => setTimeout(done, 0));
            if (!valid()) return [];
            started = performance.now();
        }
        scan.visit(rows[i], i);
    }
    return scan.finish();
}

function rankScan(rows, query, events) {
    // Index the complete query once. Scan each candidate once instead of
    // dropping the tail of a long turn or rescanning it for every search term.
    const words = terms(query);
    const pairs = words.length;
    if (events) words.push(...new Set(query.match(/\p{Script=Han}/gu) || []));
    const exact = words.length;
    if (events) words.push(...quantities(query));
    const ids = new Map(words.map((w, i) => [w, i]));
    const counts = new Uint32Array(words.length),
        seen = new Uint32Array(words.length);
    const ranked = [];
    function visit(row, index) {
        const text = row.label.toLowerCase(),
            hits = [];
        const add = (i) => {
            if (i === undefined || seen[i] === index + 1) return;
            seen[i] = index + 1;
            counts[i]++;
            hits.push(i);
        };
        for (let i = 0; i < text.length; i++) {
            if (i + 1 < text.length) add(ids.get(text.slice(i, i + 2)));
            if (events) add(ids.get(text[i]));
        }
        if (words.length > exact) for (const q of quantities(text)) add(ids.get(q));
        // Identical hits must accumulate in the same order so ties still use the floor.
        ranked.push({ row, hits: hits.sort((a, b) => a - b) });
    }
    function finish() {
        // Use global document counts even when processing the scan in slices.
        const weights = Array.from(counts, (count, i) => {
            if (!count) return 0;
            const idf = Math.log1p(rows.length / count);
            if (i >= exact) return 4 * idf;
            if (i >= pairs) return 0.36 * idf;
            return events ? idf * idf : idf;
        });
        for (const x of ranked) {
            x.score = x.hits.reduce((s, i) => s + weights[i], 0);
            x.pairs = x.hits.filter((i) => i < pairs).length;
        }
        return ranked.sort((a, b) => b.score - a.score || b.row.floor - a.row.floor);
    }
    return { visit, finish };
}
