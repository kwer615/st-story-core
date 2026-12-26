import { items, clip } from './memory-citation.js';
import { terms, distinctivePhrase } from './memory-rank.js';
import { sourceWindows } from './source-windows.js';
import { playerPairs } from './source-pairs.js';

// Store offsets in the immutable turn, not a second copy of the input.
export const playerKinds = ['说话', '行动', '心想', '假设', '计划', '更正', '场外'];
export function playerNotes(raw, text) {
    const accepted = [];
    if (typeof text !== 'string' || !text) return accepted;
    for (const row of items(raw, 24)) {
        const q = clip(row?.quote, 280);
        if (!playerKinds.includes(row?.kind) || q.length < 2 || q !== row.quote.trim()) continue;
        const start = text.indexOf(q),
            end = start + q.length;
        if (start < 0 || start !== text.lastIndexOf(q) || accepted.some((v) => v.start < end && v.end > start))
            continue;
        // A name inside the words being spoken may be the subject, not an addressee.
        const frame = q.replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"]*(?:"|$)/gu, '');
        const heardBy =
            row.kind === '说话'
                ? [
                      ...new Set(
                          items(row.heardBy, 12).filter(
                              (name) =>
                                  typeof name === 'string' && name.trim() && name.length <= 28 && frame.includes(name)
                          )
                      ),
                  ]
                : [];
        const cues = [
            ...new Set(
                items(row.cues, 6)
                    .map((p) => clip(p, 32))
                    .filter((p) => terms(p).length >= 2 || (/^\p{Script=Han}{2}$/u.test(p) && q.includes(p)))
            ),
        ].slice(0, 3);
        accepted.push({ start, end, kind: row.kind, heardBy, cues });
    }
    return accepted.sort((a, b) => a.start - b.start);
}
const boundaries =
    /<(?:ooc|system|script|style|think)\b[^>]*>[\s\S]*?(?:<\/(?:ooc|system|script|style|think)>|$)|\x60{3}[\s\S]*?(?:\x60{3}|$)|^[ \t]*(?:\/\w+|[\[【（(]?(?:ooc|场外|写作要求|系统指令)\s*[:：\]】）)])[^\n]*/gimu;
function* fragments(text, stored) {
    const notes = playerNotes(
        items(stored, 24).map((n) => ({ ...n, quote: text.slice(n?.start, n?.end) })),
        text
    );
    const remove = [...text.matchAll(boundaries)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        kind: '场外',
    }));
    let at = 0;
    for (const n of [...notes, ...remove, { start: text.length, end: text.length, kind: '场外' }].sort(
        (x, y) => x.start - y.start
    )) {
        if (n.start > at) {
            const remainder = text.slice(at, n.start);
            for (const m of remainder.matchAll(/[^\n]+/gu)) {
                const line = m[0].trim();
                if (line.length < 2) continue;
                const kind = /^(?:我)?(?:心想|心里想|暗想|默念|在心里)/u.test(line)
                    ? '心想'
                    : /^(?:如果|假如|假设|要是)/u.test(line)
                      ? '假设'
                      : '原话';
                const start = at + m.index + m[0].indexOf(line);
                for (const w of sourceWindows(null, [{ id: 1, text: line }]))
                    yield { start: start + w.offset, quote: w.quote, kind };
            }
        }
        if (n.kind !== '场外' && n.start >= at && !remove.some((x) => x.start < n.end && n.start < x.end))
            yield { ...n, quote: text.slice(n.start, n.end) };
        at = Math.max(at, n.end);
    }
}
const visible = (m) => !!m?.mes && typeof m.mes === 'string' && !m.is_hidden && !m.is_system;
export function validPlayer(row, chat) {
    const msg = chat?.[row.floor],
        reply = chat?.[row.reply];
    return !!(
        row.playerSource &&
        visible(msg) &&
        msg.is_user &&
        visible(reply) &&
        !reply.is_user &&
        row.floor < row.reply &&
        msg.mes === row.sourceText &&
        reply.mes === row.replyText &&
        row.sourceBody.slice(row.offset, row.offset + row.quote.length) === row.quote
    );
}
export function playerLabel(row) {
    const scope =
        row.kind === '说话'
            ? row.heardBy?.length
                ? '听者 ' + row.heardBy.join('、')
                : '听者未确认'
            : row.kind === '心想'
              ? '仅玩家知晓'
              : row.kind === '计划' || row.kind === '假设'
                ? '未确认发生，旁人不知'
                : row.kind === '更正'
                  ? '按修正理解，不推定他人知情'
                  : '未确认结果和知情人';
    return '玩家' + row.kind + ' #' + row.floor + ' · ' + scope;
}
// Player messages use a local index separate from the AI embedding feed.
// A saved, visible answer on this branch owns the preceding input group.
export function playerIndex(clean) {
    const pages = new Map(),
        postings = new Map();
    function drop(page) {
        for (const fragment of page.fragments)
            for (const word of fragment.terms) {
                const set = postings.get(word);
                set.delete(fragment);
                if (!set.size) postings.delete(word);
            }
        pages.delete(page.floor);
    }
    function sync(data, chat, blocked) {
        const seen = new Set(),
            withdrawn = new Set([...blocked].map((k) => Number(k.split('-')[0])));
        for (const r of data.active) {
            const reply = chat[r.floor];
            if (
                !visible(reply) ||
                reply.is_user ||
                !(r.memory || r.delta) ||
                data.path.get(r.floor) !== r.id ||
                withdrawn.has(r.floor)
            )
                continue;
            let last = true;
            for (let floor = r.floor - 1; floor >= 0; floor--) {
                const m = chat[floor];
                if (!visible(m)) continue;
                if (!m.is_user) break;
                seen.add(floor);
                const prev = pages.get(floor);
                const notes = last ? r.memory?.playerNotes : null;
                last = false;
                const key = notes?.length ? JSON.stringify(notes) : '';
                if (
                    prev &&
                    prev.owner === r.id &&
                    prev.sourceText === m.mes &&
                    prev.replyText === reply.mes &&
                    prev.key === key
                )
                    continue;
                if (prev) drop(prev);
                const sourceBody = clean(m.mes);
                const page = {
                    floor,
                    owner: r.id,
                    key,
                    sourceText: m.mes,
                    replyText: reply.mes,
                    reply: r.floor,
                    sourceBody,
                    fragments: [],
                };
                pages.set(floor, page);
                for (const f of fragments(sourceBody, notes)) {
                    const cues = (f.cues || []).map(terms);
                    const quoteKeys = terms(f.quote);
                    const entry = { page, f, cues, quoteKeys, terms: new Set([...quoteKeys, ...cues.flat()]) };
                    page.fragments.push(entry);
                    for (const word of entry.terms) {
                        if (!postings.has(word)) postings.set(word, new Set());
                        postings.get(word).add(entry);
                    }
                }
            }
        }
        for (const page of pages.values()) if (!seen.has(page.floor)) drop(page);
    }
    function literalHits(words, before) {
        const hits = new Map();
        for (const k of words) {
            const set = postings.get(k);
            if (!set) continue;
            const weight = Math.log1p(pages.size / set.size);
            for (const entry of set) {
                if (entry.page.reply >= before) continue;
                if (!hits.has(entry)) hits.set(entry, { score: 0 });
                hits.get(entry).score += weight;
            }
        }
        return hits;
    }
    function find(text, data, chat, { before = Infinity, background = false, trace = false, focus } = {}) {
        if (!text || !postings.size) return [];
        const words = new Set(terms(text));
        const hits = focus ? playerPairs(focus, text, postings, before, pages.size) : literalHits(words, before);
        const context = background ? text.toLowerCase() : '';
        const frequency = (key) => postings.get(key)?.size ?? 0;
        const selected = [];
        for (const [entry, { score, sceneAnchor: linked }] of hits) {
            const { f, page, cues } = entry;
            if (data.path.get(page.reply) !== page.owner) continue;
            const signal = cues.some((a) =>
                a.length === 1
                    ? words.has(a[0]) && postings.get(a[0])?.size <= Math.max(2, pages.size * 0.05)
                    : a.filter((w) => words.has(w)).length >= Math.ceil(a.length * 0.6)
            );
            const overlap = entry.quoteKeys.filter((w) => words.has(w));
            const sceneAnchor = linked || (background && (
                (signal && f.cues?.find((cue) => context.includes(cue.toLowerCase()))) ||
                (overlap.length >= 2 && distinctivePhrase(f.quote, context, pages.size, frequency))
            ));
            if (
                !signal &&
                overlap.length < (background ? 4 : 2) &&
                !sceneAnchor &&
                !(trace && overlap.some((t) => text.split(/\s+/).includes(t)))
            )
                continue;
            const { floor, sourceBody, sourceText, reply, replyText } = page;
            const row = {
                id: 'U' + floor + '-' + f.start,
                playerSource: true,
                passage: true,
                floor,
                part: f.start + 1,
                offset: f.start,
                kind: f.kind,
                heardBy: f.heardBy,
                quote: f.quote,
                signal,
                ...(sceneAnchor ? { sceneAnchor } : {}),
                background: background || signal,
                score: score * (signal ? 2 : 1),
                span: 0,
                sourceBody,
                sourceText,
                reply,
                replyText,
            };
            if (validPlayer(row, chat)) selected.push(row);
        }
        return selected.sort((a, b) => b.score - a.score || b.floor - a.floor).slice(0, 4);
    }
    return {
        find,
        sync,
        clear() {
            pages.clear();
            postings.clear();
        },
        hasBefore: (n) => [...pages.values()].some((p) => p.floor < n && p.fragments.length),
    };
}
