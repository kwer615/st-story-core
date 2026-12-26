import { playerIndex } from './player-memory.js';
import { distinctivePhrase } from './memory-rank.js';
import { sceneExcerpt } from './association.js';
import { addressPassage } from './source-address.js';
import { signalIndex } from './memory-signals.js';
import { sourceWindows } from './source-windows.js';
import { indexPositions, sourcePairs, pair } from './source-pairs.js';
import { excludedParts } from './memory-evidence.js';
import { segments, storyText } from './ledger.js';

// Only completed AI sources enter the embedding feed. Player quotes use their own local index.
const usable = (m) => !!m?.mes && typeof m.mes === 'string' && !m.is_user && !m.is_hidden && !m.is_system;
function terms(text) {
    const keys = new Set();
    for (const [word] of text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
        for (let i = 1; i < word.length; i++) keys.add(pair(word, i));
    }
    return keys;
}

// Score local spans independently. A fact can be missing even when the summary
// contains every search term (e.g. an object name without its inscription).
function windows(part, weights, query, known, whole, joint) {
    const source = part.text,
        lower = part.lower,
        hits = [];
    for (let i = 1; i < lower.length; i++) {
        const key = pair(lower, i);
        if (weights.has(key)) hits.push({ i, key });
    }
    const matches = [],
        counts = new Map();
    let left = 0,
        right = 0,
        score = 0,
        uncovered = 0;
    for (const { i } of hits) {
        const offset = Math.max(0, i - 60);
        while (right < hits.length && hits[right].i < offset + 185) {
            const k = hits[right++].key,
                n = counts.get(k) || 0;
            if (!n) {
                score += weights.get(k);
                if (!known?.has(k)) uncovered++;
            }
            counts.set(k, n + 1);
        }
        while (left < right && hits[left].i <= offset) {
            const k = hits[left++].key,
                n = counts.get(k) - 1;
            if (!n) {
                counts.delete(k);
                score -= weights.get(k);
                if (!known?.has(k)) uncovered--;
            } else counts.set(k, n);
        }
        if (counts.size >= 2 || (counts.size === 1 && whole?.has(hits[left].key)))
            matches.push({ offset, score, uncovered: uncovered > 0 });
    }
    if (joint?.id === part.id) {
        matches.push({
            offset: Math.max(0, joint.start - 60),
            score: joint.score + (weights.get(joint.a) || 0) + (weights.get(joint.b) || 0),
            uncovered: !known?.has(joint.a) || !known.has(joint.b),
            sceneAnchor: joint.sceneAnchor,
        });
    }
    const chosen = [];
    for (const hit of matches.sort(
        (a, b) => Number(b.uncovered) - Number(a.uncovered) || b.score - a.score || a.offset - b.offset
    )) {
        if (chosen.some((p) => Math.abs(p.offset - hit.offset) < 160)) continue;
        const quote = source.slice(hit.offset, hit.offset + 185);
        let span = 1;
        for (let i = 1; i < quote.length && span < 24; i++) {
            if (!weights.has(pair(lower, hit.offset + i))) continue;
            let k = span + 1;
            while (k <= 24 && i + 1 >= k && query.includes(lower.slice(hit.offset + i + 1 - k, hit.offset + i + 1)))
                span = k++;
        }
        chosen.push({ ...hit, quote, span });
    }
    return chosen;
}

function knownTerms(events) {
    const index = new Map();
    for (const e of events) {
        const id = e.floor + '-' + e.part;
        if (!index.has(id)) index.set(id, new Set());
        const found = index.get(id);
        for (const key of terms([e.title, e.summary, e.quote].join(' '))) found.add(key);
    }
    return index;
}

const order = (a, b) => b.score - a.score || b.floor - a.floor || a.part - b.part || a.offset - b.offset;

// IDs are request-local. Different questions can locate distinct paragraphs
// in the same segment, even when each is that question's highest hit.
export function includePassage(list, p) {
    // Two short quotes in adjacent sentences can describe unrelated details.
    // A hit is redundant only if the same source interval is already present.
    if (
        list.some(
            (q) =>
                q.floor === p.floor &&
                q.part === p.part &&
                q.offset <= p.offset &&
                q.quote.startsWith(p.quote, p.offset - q.offset)
        )
    )
        return;
    list.push(addressPassage(p, (id) => list.find((q) => q.id === id)));
}

export function passageMemory(isPending = () => false) {
    let scope = '',
        generation = 0,
        prepared;
    const summaries = new WeakMap();
    const signals = signalIndex(terms);
    const players = playerIndex(storyText);
    let excluded = new Set();
    const pages = new Map(),
        postings = new Map();
    function clear() {
        scope = '';
        generation++;
        prepared = undefined;
        excluded.clear();
        signals.clear();
        players.clear();
        pages.clear();
        postings.clear();
    }
    function drop(page) {
        if (!page) return;
        for (const k of page.keys) {
            const set = postings.get(k);
            set.delete(page.floor);
            if (!set.size) postings.delete(k);
        }
        signals.drop(page);
        pages.delete(page.floor);
        prepared = undefined;
    }
    function add(row, m) {
        const old = pages.get(row.floor);
        const raw = Array.isArray(row.memory?.signals) ? row.memory.signals.slice(0, 12) : null;
        const signalKey = raw?.length ? JSON.stringify(raw) : '';
        if (old?.id === row.id && old.text === m.mes && old.version === row.version) {
            if (old.signalKey !== signalKey) {
                signals.index(old, raw, raw?.length ? segments(m.mes) : []);
                old.signalKey = signalKey;
            }
            return;
        }
        drop(old);
        const parts = segments(m.mes);
        const page = {
            signalKey,
            floor: row.floor,
            id: row.id,
            version: row.version,
            text: m.mes,
            ...indexPositions(postings, row.floor, parts),
        };
        pages.set(row.floor, page);
        if (signalKey) signals.index(page, raw, parts);
        if (prepared && row.floor <= prepared.through) prepared = undefined;
    }
    async function sync(data, chat, allowRaw) {
        if (scope !== data.scope) {
            clear();
            scope = data.scope;
        }
        const token = ++generation;
        excluded = excludedParts(data);
        players.sync(data, chat, excluded);
        const visible = new Map();
        for (const r of data.active)
            if (r.floor > 0 && (r.memory || r.delta) && usable(chat[r.floor])) visible.set(r.floor, r);
        // A normal host completion remains usable while either writer is down.
        // Interrupted output has no completion ticket.
        for (const [floor, id] of data.path)
            if (floor > 0 && !visible.has(floor) && usable(chat[floor]) && isPending(id))
                visible.set(floor, { floor, id });
        for (const page of pages.values()) if (visible.get(page.floor)?.id !== page.id) drop(page);
        let t = performance.now();
        for (const [floor, r] of visible) {
            if (performance.now() - t > 8) {
                await new Promise((resolve) => setTimeout(resolve, 0));
                if (token !== generation) return false;
                t = performance.now();
            }
            if (!usable(chat[floor])) continue;
            add(r, chat[floor]);
            const page = pages.get(floor);
            // A pending completion can be read locally, but is not ready for
            // remote indexing. Reuse the windows only on the same immutable page.
            if (allowRaw && (r.memory || r.delta)) page.raw ??= sourceWindows(page, segments(page.text));
            else page.raw = undefined;
        }
        return token === generation;
    }
    function valid(page, data, chat) {
        const m = chat[page.floor];
        return data.scope === scope && usable(m) && m.mes === page.text && data.path.get(page.floor) === page.id;
    }
    function scan(text, data, chat, limit, options = {}) {
        if (!text || !pages.size || data.scope !== scope) return [];
        const { before = Infinity, whole, focus } = options;
        const weights = new Map(),
            scores = new Map(),
            query = text.toLowerCase();
        const count = pages.size - Number(pages.has(before));
        const common = Math.max(3, count * 0.25);
        // The follow-up lane requires evidence from both turns. Direct
        // matches have their own slots and must not win these slots too.
        for (const k of focus ? [] : terms(text)) {
            const set = postings.get(k);
            if (!set) continue;
            const n = set.size - Number(set.has(before));
            if (!n || n > common) continue;
            const w = Math.log1p(count / n) ** 2;
            weights.set(k, w);
            for (const floor of set.keys()) if (floor < before) scores.set(floor, (scores.get(floor) || 0) + w);
        }
        const blocked = excludedParts(data),
            result = [];
        const joint = sourcePairs(query, postings, before, count, pages, blocked, options);
        if (weights.size < 2 && !whole?.size && !joint.size) return [];
        if (!summaries.has(data)) summaries.set(data, knownTerms(data.events));
        const known = summaries.get(data);
        const best = new Set([...scores].sort((a, b) => b[1] - a[1] || b[0] - a[0]).slice(0, 24).map(x => x[0]));
        // A single rare conjunction can be buried by a long paragraph
        // containing many isolated literal hits. Keep both routes open.
        const local = [...joint].sort((a, b) => b[1].score - a[1].score || b[0] - a[0]);
        for (const [floor] of local.slice(0, limit)) best.add(floor);
        for (const floor of best) {
            const page = pages.get(floor);
            if (!valid(page, data, chat)) continue;
            for (const part of segments(page.text)) {
                const key = floor + '-' + part.id;
                if (blocked.has(key)) continue;
                part.lower = part.text.toLowerCase();
                for (const [i, match] of windows(part, weights, query, known.get(key), whole, joint.get(floor)).entries()) {
                    result.push({
                        id: 'P' + key + (i ? '-' + match.offset : ''),
                        passage: true,
                        floor,
                        part: part.id,
                        ...match,
                    });
                }
            }
        }
        result.sort(order);
        // One representative per segment for the discovery lane. Union with
        // the strongest literal hits so that existing summaries can never
        // veto a direct match. A second span can still enter independently.
        const unseen = new Map();
        for (const hit of result) {
            const key = hit.floor + '-' + hit.part;
            if (hit.uncovered && !unseen.has(key)) unseen.set(key, hit);
        }
        const selected = new Set(result.slice(0, Math.min(2, limit)));
        const close = result.find((hit) => hit.sceneAnchor);
        if (close && selected.size < limit) selected.add(close);
        for (const hit of unseen.values()) {
            if (selected.size >= limit) break;
            selected.add(hit);
        }
        for (const hit of result) {
            if (selected.size >= limit) break;
            selected.add(hit);
        }
        return [...selected].sort(order).slice(0, limit);
    }
    function find(text, data, chat, limit = 7) {
        if (data.scope !== scope || limit <= 0) return [];
        const reply = replyHits(text, data, chat, limit);
        return reply.concat(players.find(text, data, chat).slice(0, limit));
    }
    function replyHits(text, data, chat, limit) {
        if (!text || limit <= 0) return [];
        const full = scan(text, data, chat, limit, { direct: true });
        const questions = text
            .split(/[?？;；]+/u)
            .map((x) => x.trim())
            .filter((s) => s.length >= 3);
        if (questions.length < 2) return full;
        const result = [];
        for (const clause of new Set(questions.slice(0, limit))) {
            const [hit] = scan(clause, data, chat, 1, { direct: true });
            if (hit) includePassage(result, hit);
        }
        for (const hit of full) includePassage(result, hit);
        return result.slice(0, limit);
    }
    // Speculation is read-only. Cache results by exact paragraph and by the
    // branch tip that preceded the draft. Only the final prose may use them.
    function reader(data, chat) {
        const through = data.turns.at(-1)?.floor || 0;
        const draft = { scope: data.scope, through, parent: data.path.get(through), hits: new Map() };
        prepared = draft;
        return (block) => {
            if (prepared !== draft || draft.hits.has(block)) return;
            draft.hits.set(block, scan(block, data, chat, 6));
        };
    }
    function prior(data, chat, blocks, query = '') {
        const tip = data.turns.at(-1),
            page = pages.get(tip?.floor);
        if (!page || page.id !== tip.id || !valid(page, data, chat)) return [];
        const blocked = excludedParts(data);
        const reuse = prepared?.scope === scope && prepared.parent === tip.parent;
        const hints = data.active.find((row) => row.id === tip.id)?.memory?.lookback;
        const prompts = [];
        if (Array.isArray(hints) && hints.length) {
            const parts = segments(page.text);
            for (const h of hints.slice(0, 4)) {
                if (typeof h?.search !== 'string' || typeof h.quote !== 'string' || h.quote.length < 4) continue;
                if (
                    blocked.has(tip.floor + '-' + h.part) ||
                    !parts.find((p) => p.id === h.part)?.text.includes(h.quote)
                )
                    continue;
                for (const lane of sourceSearch(h.search.slice(0, 60), data, chat, tip.floor)) {
                    prompts.push(lane.map((r) => ({ ...r, sceneAnchor: h.quote })));
                }
            }
        }
        // A withdrawn paragraph cannot serve as a trigger either. Split
        // remaining parts so no new phrase is invented across the gap.
        const visibleParts = [...blocked].some((key) => key.startsWith(tip.floor + '-'))
            ? segments(page.text)
                  .filter((part) => !blocked.has(tip.floor + '-' + part.id))
                  .map((p) => p.text)
            : [storyText(page.text)];
        const frequency = (key) => {
            const floors = postings.get(pair(key, 1));
            return floors ? floors.size - Number(floors.has(tip.floor)) : 0;
        };
        const tested = new Set();
        const local = visibleParts.flatMap((text) =>
            blocks(text).map((block) => {
                const hits = (reuse && prepared.hits.get(block)) || scan(block, data, chat, 6, { before: tip.floor, tested });
                const context = block.toLowerCase();
                return hits.flatMap((row) => {
                    if (row.span >= 5 || row.sceneAnchor) return [row];
                    const sceneAnchor =
                        row.span >= 3 && distinctivePhrase(row.quote, context, pages.size - 1, frequency);
                    return sceneAnchor ? [{ ...row, sceneAnchor }] : [];
                });
            })
        );
        const allowed = (source, part) =>
            source.floor < tip.floor && valid(source, data, chat) && !blocked.has(source.floor + '-' + part);
        const focus = visibleParts.join('\n').trim().toLowerCase();
        const lanes = [];
        if (focus && query) {
            const options = { before: tip.floor, focus, background: true };
            lanes.push(scan(query, data, chat, 2, options), players.find(query, data, chat, options).slice(0, 2));
        }
        lanes.push(...prompts, ...local);
        for (const text of visibleParts) {
            lanes.push(signals.search(text, allowed, true));
            lanes.push(players.find(text, data, chat, { before: tip.floor, background: true }));
        }
        // Rotate among questions and paragraphs. Retain distinct quotas for
        // the two speakers, so a long answer cannot evict the player's words.
        const result = [];
        let ai = 0,
            user = 0;
        for (let rank = 0; rank < 4; rank++)
            for (const lane of lanes) {
                const r = lane[rank];
                if (!r) continue;
                if (r.playerSource) {
                    if (user >= 4) continue;
                } else {
                    const source = pages.get(r.floor);
                    if (ai >= 4 || !source || !allowed(source, r.part)) continue;
                }
                const length = result.length;
                includePassage(result, { ...r, background: true });
                if (result.length > length) {
                    if (r.playerSource) user++;
                    else ai++;
                }
            }
        for (const row of result) {
            const quotes = visibleParts.map((text) => sceneExcerpt(text, row)).filter(Boolean);
            if (quotes.length === 1) row.sceneQuote = quotes[0];
            delete row.sceneAnchor;
        }
        return result;
    }
    function trigger(text, data, chat) {
        const blocked = excludedParts(data);
        return signals.search(text, (page, part) => valid(page, data, chat) && !blocked.has(page.floor + '-' + part));
    }
    // Both explicit follow-up and a grounded lookback can find a literal
    // quote even if there is no E record. Only the explicit request can use
    // partial character overlap. A lookback may never cite its own turn.
    function sourceSearch(text, data, chat, before = Infinity) {
        if (data.scope !== scope || !text) return [];
        const words = new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []);
        const whole = new Set([...words].filter((w) => w.length === 2).map((w) => pair(w, 1)));
        const blocked = excludedParts(data);
        const allowed = (page, part) =>
            page.floor < before && valid(page, data, chat) && !blocked.has(page.floor + '-' + part);
        const explicit = before === Infinity;
        const matches = scan(text, data, chat, 7, { before, whole, direct: explicit });
        const anchors = signals.search(text, allowed);
        if (explicit) anchors.push(...signals.trace(words, allowed));
        const player = players.find(text, data, chat, { before, trace: true });
        return [matches, anchors, player];
    }
    function trace(text, data, chat) {
        const matches = [];
        for (const lane of sourceSearch(text, data, chat)) for (const row of lane) includePassage(matches, row);
        return matches;
    }
    function canTrace(data, chat, hiddenBefore) {
        if (!hiddenBefore) return false;
        if (data.scope === scope && players.hasBefore(hiddenBefore)) return true;
        const blocked = excludedParts(data);
        for (const page of pages.values()) {
            if (page.floor >= hiddenBefore || !page.keys.length || !valid(page, data, chat)) continue;
            if (!blocked.size || segments(page.text).some((p) => !blocked.has(page.floor + '-' + p.id))) return true;
        }
        return false;
    }
    // The same source coordinate can have both a short anchor and a
    // surrounding passage. Never concatenate, paraphrase or invent an id.
    function evidence(data, chat, allowRaw) {
        const refs = new Map(),
            blocked = excludedParts(data),
            raw = allowRaw?.();
        for (const page of pages.values()) {
            if (!valid(page, data, chat)) continue;
            const anchors = page.anchors ?? [];
            for (const anchor of raw && page.raw ? anchors.concat(page.raw) : anchors) {
                const { part, offset, quote } = anchor;
                if (blocked.has(page.floor + '-' + part)) continue;
                const id = 'P' + page.floor + '-' + part + '-' + offset;
                if ((refs.get(id)?.quote.length ?? 0) < quote.length) refs.set(id, anchor);
            }
        }
        const rows = Array.from(refs, ([id, a]) => ({ id, floor: a.page.floor, label: a.quote }));
        function available(id, exclusions, permit) {
            const ref = refs.get(id);
            if (!ref) return false;
            const { page, part } = ref;
            const key = page.floor + '-' + part;
            return (
                pages.get(page.floor) === page &&
                (page.anchors?.includes(ref) || (permit && page.raw?.includes(ref))) &&
                valid(page, data, chat) &&
                !excluded.has(key) &&
                !exclusions.has(key)
            );
        }
        function liveBatch(batch) {
            const exclusions = excludedParts(data),
                permit = allowRaw?.();
            return batch.filter((d) => available(d.id, exclusions, permit) && d.text === refs.get(d.id).quote);
        }
        function liveRanked(ranked) {
            const exclusions = excludedParts(data),
                permit = allowRaw?.();
            return ranked.filter(
                ({ row }) => available(row.id, exclusions, permit) && row.label === refs.get(row.id).quote
            );
        }
        function resolve(ids) {
            const current = excludedParts(data),
                permit = allowRaw?.();
            const matches = [];
            for (const id of new Set(ids)) {
                if (!available(id, current, permit)) continue;
                const { page, part, offset, quote } = refs.get(id);
                const floor = page.floor;
                includePassage(matches, {
                    id,
                    passage: true,
                    background: true,
                    semantic: true,
                    floor,
                    part,
                    offset,
                    quote,
                    span: 0,
                });
                if (matches.length === 4) break;
            }
            return matches;
        }
        return { scope: data.scope, rows, resolve, liveBatch, liveRanked };
    }
    return { sync, find, reader, prior, trigger, trace, canTrace, evidence, clear };
}
