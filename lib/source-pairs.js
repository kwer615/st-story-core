// A common name and a common place may share only one sentence in the
// archive. Use the existing postings to test that conjunction before the
// floor shortlist is cut. No stored relationships, model calls or guesses.
const reach = 32;
const split = /[。！？!?；;\n\r]/u;
export const pair = (s, i) => s.charCodeAt(i - 1) * 65536 + s.charCodeAt(i);

function* tokens(text, postings, before, min = 1, player = false) {
    for (const word of text.matchAll(/[\p{L}]+/gu)) {
        for (let i = word.index; i + 1 < word.index + word[0].length; i++) {
            const key = player ? text.slice(i, i + 2) : pair(text, i + 1);
            const list = postings.get(key);
            if (!list) continue;
            const frequency = list.size - Number(!player && list.has(before));
            if (frequency >= min) yield { at: i, key, list, frequency, token: text.slice(i, i + 2) };
        }
    }
}

function* pairs(text, postings, before, min, seen = new Set()) {
    const previous = [];
    for (const right of tokens(text, postings, before, min)) {
        while (previous.length && right.at - previous[0].at > reach) previous.shift();
        for (const left of previous) {
            if (right.at - left.at < 2 || left.key === right.key) continue;
            const id = left.key < right.key ? left.token + right.token : right.token + left.token;
            if (seen.has(id)) continue;
            const anchor = text.slice(left.at, right.at + 2);
            if (split.test(anchor)) continue;
            seen.add(id);
            yield { left, right, anchor };
        }
        previous.push(right);
    }
}

// Each speaker must contribute new information. Never concatenate their
// words into a quote. Only the old sentence may establish the connection.
function* followups(focus, query, postings, before, player = false) {
    const unique = text => {
        const result = new Map();
        for (const t of tokens(text, postings, before, 1, player)) result.set(t.key, t);
        return result;
    };
    const recent = unique(focus);
    if (!recent.size) return;
    const current = unique(query);
    // Join on a real old source before comparing words. This also covers
    // the middle of long replies without multiplying the two texts.
    const related = new Map();
    for (const right of current.values()) {
        if (recent.has(right.key)) continue;
        for (const source of right.list.keys()) {
            if ((player ? source.page.reply : source) >= before) continue;
            if (!related.has(source)) related.set(source, []);
            related.get(source).push(right);
        }
    }
    if (!related.size) return;
    for (const left of recent.values()) {
        if (current.has(left.key)) continue;
        const seen = new Set();
        for (const source of left.list.keys()) {
            const candidates = related.get(source);
            if (!candidates) continue;
            for (const right of candidates) {
                if (seen.has(right.key)) continue;
                seen.add(right.key);
                yield { left, right, anchor: left.token };
            }
        }
    }
}

// Player citations are short and already have an inverted index. Verify
// the two words in that exact fragment, not in notes or inferred cues.
function quoteDistance(text, a, b) {
    let best = reach + 1;
    for (const sentence of text.toLowerCase().split(split)) {
        for (let i = sentence.indexOf(a); i >= 0; i = sentence.indexOf(a, i + 1)) {
            for (let j = sentence.indexOf(b, Math.max(0, i - reach)); j >= 0 && j <= i + reach; j = sentence.indexOf(b, j + 1)) {
                const gap = Math.abs(i - j);
                if (gap >= 2 && gap < best) best = gap;
                if (best === 2) return best;
            }
        }
    }
    return best <= reach ? best : 0;
}

export function playerPairs(focus, query, postings, before, count) {
    const checks = followups(focus, query.toLowerCase(), postings, before, true);
    return rankPairs(checks, count, (smaller, other, cap) => {
        const matches = [];
        for (const entry of smaller.list) {
            if (entry.page.reply >= before || !other.list.has(entry)) continue;
            const gap = quoteDistance(entry.f.quote, smaller.token, other.token);
            if (gap) matches.push({ source: entry, gap });
            if (matches.length > cap) break;
        }
        return matches;
    });
}

// Store positions once when a final floor enters the archive. Each number
// points to the preceding occurrence in that floor; 0 is never a token end.
export function indexPositions(postings, floor, parts) {
    const length = parts.reduce((n, part) => n + part.text.length, 0);
    const links = length > 65535 ? new Uint32Array(length) : new Uint16Array(length);
    const range = new Uint8Array(length);
    const offsets = [], keys = [];
    let base = 0;
    for (const part of parts) {
        offsets.push(base);
        const lower = part.text.toLowerCase();
        let start = 0;
        for (let i = 0; i < part.text.length; i++) {
            if (split.test(part.text[i])) start = i + 1;
            else range[base + i] = Math.min(reach + 1, i - start);
        }
        // A case mapping may expand a character. Do not use the expanded
        // offsets to cite a passage; the existing literal reader can find it.
        const aligned = lower.length === part.text.length;
        for (const m of lower.matchAll(/[\p{L}\p{N}]+/gu)) {
            for (let i = m.index + 1; i < m.index + m[0].length; i++) {
                const key = pair(lower, i);
                let floors = postings.get(key);
                if (!floors) postings.set(key, (floors = new Map()));
                const prev = floors.get(floor);
                if (prev === undefined) keys.push(key);
                if (aligned) {
                    links[base + i] = prev ?? 0;
                    floors.set(floor, base + i);
                } else if (prev === undefined) floors.set(floor, 0);
            }
        }
        base += part.text.length;
    }
    return { links, range, offsets, keys: Uint32Array.from(keys) };
}

function closest(page, i, j, blocked) {
    let start = -1, shortest = reach + 1;
    const { links, range, offsets } = page;
    while (i && j) {
        const gap = Math.abs(j - i), end = Math.max(i, j);
        if (gap >= 2 && gap < shortest && range[end] > gap) {
            const at = Math.min(i, j) - 1;
            if (!blocked.size || !blocked.has(page.floor + '-' + (offsets.findLastIndex(x => x <= at) + 1))) {
                start = at;
                shortest = gap;
                if (gap === 2) break;
            }
        }
        if (i > j) i = links[i];
        else j = links[j];
    }
    if (start < 0) return;
    const part = offsets.findLastIndex(x => x <= start);
    return { source: page.floor, gap: shortest, id: part + 1, start: start - offsets[part] };
}

export function sourcePairs(query, postings, before, count, pages, blocked, { tested, focus, direct } = {}) {
    const min = Math.max(3, Math.ceil(Math.sqrt(count)));
    const checks = focus
        ? followups(focus, query, postings, before)
        : pairs(query, postings, before, direct ? 1 : min, tested);
    return rankPairs(checks, count, (smaller, other, cap) => {
        // Ordinary literal matching already handles two uncommon terms in
        // one request. Keep rare + common pairs that its frequency cut lost.
        if (!focus && smaller.frequency < min && other.frequency <= Math.max(3, count * 0.25)) return [];
        const matches = [];
        for (const [floor, i] of smaller.list) {
            if (floor >= before) continue;
            const j = other.list.get(floor);
            if (!j) continue;
            const hit = closest(pages.get(floor), i, j, blocked);
            if (hit) matches.push(hit);
            if (matches.length > cap) break;
        }
        return matches;
    });
}

function rankPairs(checks, count, locate) {
    const out = new Map();
    for (const { left, right, anchor } of checks) {
        const [smaller, other] = left.frequency <= right.frequency ? [left, right] : [right, left];
        const cap = Math.min(Math.floor(Math.sqrt(count)), Math.max(1, Math.floor(smaller.frequency / 3)));
        const matches = locate(smaller, other, cap);
        if (!matches.length || matches.length > cap) continue;
        const weight = Math.log1p(count / matches.length) ** 2 +
            Math.log1p(smaller.frequency / matches.length) ** 2;
        for (const { source, id, start, gap } of matches) {
            const score = weight * (1 + 1 / (6 * gap));
            if (out.get(source)?.score >= score) continue;
            out.set(source, { id, start, score, sceneAnchor: anchor, a: left.key, b: right.key });
        }
    }
    return out;
}
