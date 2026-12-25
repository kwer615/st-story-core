import { rankInBackground } from './memory-rank.js';
import { storyText } from './ledger.js';

// A long last turn may be trimmed to a head and tail in recent. Point
// the selector at the actual sentence that connects the two moments.
export function sceneExcerpt(text, row) {
    const lower = text.toLowerCase();
    let key = row.sceneAnchor?.toLowerCase();
    if (!key) {
        const source = row.quote.toLowerCase();
        const length = Math.max(3, row.span || 3);
        for (const [word] of source.matchAll(/[\p{L}\p{N}]+/gu)) {
            for (let start = 0; start + length <= word.length; start++) {
                const fragment = word.slice(start, start + length);
                if (lower.includes(fragment)) {
                    key = fragment;
                    break;
                }
            }
            if (key) break;
        }
    }
    if (!key) return '';
    const pos = lower.indexOf(key);
    if (pos < 0 || lower.lastIndexOf(key) !== pos) return '';
    const start = Math.max(0, pos - 50);
    const prefix = text.slice(start, pos);
    const at = prefix.search(/[^。？！!?\n]*$/u);
    const end = pos + key.length;
    const suffix = text.slice(end, end + 60);
    const stop = suffix.search(/[。？！!?\n]/u);
    return text.slice(start + at, end + (stop < 0 ? suffix.length : stop + 1)).trim();
}

export function remindersFor(passages, recent) {
    const last = recent.at(-1)?.[1] || '';
    const byQuote = new Map();
    for (const row of passages) {
        const quote = row.sceneQuote;
        if (!quote || last.includes(quote)) continue;
        if (!byQuote.has(quote)) byQuote.set(quote, []);
        byQuote.get(quote).push(row.id);
    }
    return Array.from(byQuote, ([quote, ids]) => ({ quote, ids }));
}

// Host deltas are cumulative. Prefetch locally in idle slices. Nothing from
// an unfinished draft is stored or sent to a model. The final paragraphs are
// authoritative and can invalidate any or all of the speculative work.
function paragraphs(text, final) {
    const parts = storyText(text).split(/\n+/u);
    if (!final) parts.pop();
    const blocks = [];
    let value = '';
    for (const part of parts) {
        value += part + '\n';
        if (value.length >= 550) {
            blocks.push(value);
            value = '';
        }
    }
    if (final && value.trim()) blocks.push(value);
    return blocks;
}

export function cues(text) {
    const blocks = paragraphs(text, true);
    if (blocks.length > 1) blocks.push(storyText(text));
    return [...new Set(blocks)];
}

export function associate(rows, names, read) {
    const records = rows
        .filter((e) => !e.inactive && e.quote)
        .map((e) => ({
            id: e.id,
            floor: e.floor,
            quote: e.quote,
            label: [e.title, e.summary, e.quote, ...(e.people || []).map(names.resolve)].join(' '),
        }));
    const ready = new Map();
    let timer,
        draft = '',
        last = 0,
        revision = 0,
        busy = false;
    async function lookup(block, current) {
        if (!ready.has(block)) {
            read?.(block);
            const hits = await rankInBackground(records, names.expand(block).text, current);
            if (!current()) return [];
            ready.set(
                block,
                hits
                    .filter((r) => r.pairs >= 2)
                    .slice(0, 16)
                    .map((r) => r.row)
            );
        }
        return ready.get(block);
    }
    function preview(text) {
        if ((!records.length && !read) || typeof text !== 'string') return;
        draft = text;
        if (busy || timer !== undefined || (text.length - last < 550 && text.length >= last)) return;
        const tag = revision;
        timer = setTimeout(async () => {
            timer = undefined;
            busy = true;
            try {
                while (tag === revision) {
                    last = draft.length;
                    const next = paragraphs(draft, false).find((block) => !ready.has(block));
                    if (!next) break;
                    await lookup(next, () => tag === revision);
                }
            } finally {
                busy = false;
            }
        }, 180);
    }
    function stop() {
        revision++;
        clearTimeout(timer);
        timer = undefined;
        draft = '';
    }
    async function finish(text, available, already, valid, live = () => true) {
        if (draft) stop();
        if (!records.length) return [];
        const current = new Map(available.map((e) => [e.id, e]));
        const picked = new Set(already.map((e) => e.id));
        const lanes = [];
        for (const block of paragraphs(text, true)) {
            if (!live()) return [];
            const ranked = await lookup(block, live);
            // Do not let the already supplied recent events occupy the only
            // three positions offered for supplementary sources.
            lanes.push(
                ranked.filter((match) => {
                    const e = current.get(match.id);
                    return e && !e.inactive && e.quote === match.quote && !picked.has(e.id) && valid(e);
                })
            );
        }
        const result = [];
        for (let i = 0; i < 3; i++)
            for (const lane of lanes) {
                const match = lane.find((entry) => !picked.has(entry.id));
                if (!match) continue;
                const e = current.get(match.id);
                picked.add(e.id);
                result.push(e);
                if (result.length >= 8) return result;
            }
        return result;
    }
    function seal(text) {
        stop();
        if (!read) return;
        const tag = revision;
        const blocks = cues(text);
        // A send never waits on this work. Missing blocks are recomputed on demand.
        function advance() {
            if (tag !== revision || !blocks.length) return;
            read(blocks.shift());
            if (blocks.length) timer = setTimeout(advance, 0);
        }
        timer = setTimeout(advance, 0);
    }
    return { preview, finish, stop, seal };
}
