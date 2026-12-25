import { clip, items } from './memory-citation.js';
import { addressPassage } from './source-address.js';

// A cue describes a possible future situation. Its only output is a pointer
// back to a unique literal span, never a new event or character belief.
export function groundedSignals(raw, parts) {
    const records = new Map();
    for (const entry of items(raw, 12)) {
        const part = parts.find((p) => p.id === entry?.part);
        const quote = clip(entry?.quote, 110);
        if (
            !part ||
            quote.length < 4 ||
            !part.text.includes(quote) ||
            part.text.indexOf(quote) !== part.text.lastIndexOf(quote)
        )
            continue;
        const key = part.id + ' ' + quote;
        const record = records.get(key) ?? { part: part.id, quote, cues: [] };
        for (const phrase of items(entry.cues, 8)) {
            if (record.cues.length === 3) break;
            if (typeof phrase !== 'string' || phrase.length > 32) continue;
            const cue = phrase.trim();
            if ((cue.match(/[\p{L}\p{N}]/gu) || []).length < 3 || record.cues.includes(cue)) continue;
            record.cues.push(cue);
        }
        if (record.cues.length) records.set(key, record);
        if (records.size === 4) break;
    }
    return [...records.values()];
}

function* regions(query) {
    for (const [sentence] of query.matchAll(/[^。！？!?\n；;]+/gu))
        for (let i = 0; i < sentence.length; i += 32) yield sentence.slice(i, i + 64);
}

// Index phrases under the same character pairs used for literal search.
// Validate at both write and load time: imported data can have stale pointers.
export function signalIndex(terms) {
    const postings = new Map();
    const anchors = new Set();
    function drop(page) {
        for (const anchor of page.anchors || []) anchors.delete(anchor);
        for (const binding of page.signals || []) {
            for (const key of binding.keys) {
                const rows = postings.get(key);
                rows.delete(binding);
                if (!rows.size) postings.delete(key);
            }
        }
    }
    function index(page, raw, parts) {
        drop(page);
        page.signals = [];
        page.anchors = [];
        if (!raw?.length) return;
        for (const record of groundedSignals(raw, parts)) {
            const { part, quote } = record;
            const offset = parts.find((p) => p.id === part).text.indexOf(quote);
            const anchor = { page, part, quote, offset, terms: [quote, ...record.cues].join(' ').toLowerCase() };
            page.anchors.push(anchor);
            anchors.add(anchor);
            for (const cue of record.cues) {
                const keys = terms(cue);
                if (keys.size < 2) continue;
                const binding = { page, part, quote, offset, keys };
                page.signals.push(binding);
                for (const key of keys) {
                    if (!postings.has(key)) postings.set(key, new Set());
                    postings.get(key).add(binding);
                }
            }
        }
    }
    function search(query, allowed, captureScene = false) {
        if (!postings.size || !query) return [];
        const best = new Map();
        for (const region of regions(query)) {
            const counts = new Map();
            for (const k of terms(region)) {
                for (const b of postings.get(k) || []) counts.set(b, (counts.get(b) || 0) + 1);
            }
            for (const [b, count] of counts) {
                const coverage = count / b.keys.size;
                if (count < 2 || coverage < 0.6 || !allowed(b.page, b.part)) continue;
                const { floor } = b.page;
                const id = 'P' + floor + '-' + b.part;
                const score = coverage * Math.log1p(count);
                const coordinate = id + '-' + b.offset + '-' + b.quote.length;
                if ((best.get(coordinate)?.score ?? 0) >= score) continue;
                best.set(coordinate, {
                    id,
                    passage: true,
                    background: true,
                    signal: true,
                    floor,
                    part: b.part,
                    quote: b.quote,
                    offset: b.offset,
                    ...(captureScene ? { sceneAnchor: region } : {}),
                    span: 0,
                    score,
                });
            }
        }
        const hits = [];
        for (const row of [...best.values()].sort((a, b) => b.score - a.score || b.floor - a.floor).slice(0, 3)) {
            hits.push(addressPassage(row, (id) => hits.find((p) => p.id === id)));
        }
        return hits;
    }
    // Only a model-requested search widens the evidence from phrases to
    // characters. A Han character counts once per distinct alternative.
    // Exact words outrank partial matches. These are candidates, never facts.
    function trace(words, allowed) {
        if (!words.size) return [];
        const units = new Map();
        for (const word of words) {
            for (const ch of new Set(word.match(/\p{Script=Han}/gu))) units.set(ch, (units.get(ch) ?? 0) + 1);
        }
        const hits = [];
        for (const a of anchors) {
            let exact = 0,
                support = 0;
            for (const word of words) if (a.terms.includes(word)) exact++;
            for (const [ch, count] of units) if (a.terms.includes(ch)) support += count;
            if ((!exact && support < 2) || !allowed(a.page, a.part)) continue;
            const { floor } = a.page;
            hits.push({
                id: 'P' + floor + '-' + a.part + '-' + a.offset,
                passage: true,
                background: true,
                signal: true,
                floor,
                part: a.part,
                quote: a.quote,
                offset: a.offset,
                span: 0,
                score: exact + support / (support + Math.sqrt(a.terms.length)),
            });
        }
        return hits.sort((a, b) => b.score - a.score || b.floor - a.floor).slice(0, 4);
    }
    return {
        index,
        drop,
        search,
        trace,
        clear() {
            postings.clear();
            anchors.clear();
        },
    };
}
