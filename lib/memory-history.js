import { rank } from './memory-rank.js';
import { associate } from './association.js';
import { excludedParts, verifiedEvent } from './memory-evidence.js';
import { storyText } from './ledger.js';

// The source whitelist and the model menu must be the same set, even at the budget boundary.
export function eventHistory(events, floor, { query = '', body = '', preview, refs = [], chat } = {}) {
    const available = [],
        budget = 800;
    for (const [order, e] of (Array.isArray(events) ? events : []).entries()) {
        if (!e || e.inactive || !Number.isInteger(e.floor) || e.floor >= floor) continue;
        const { id, kind, title, place, people } = e;
        available.push({ event: e, order, row: { id, kind, title, place, people: people.slice(0, 4), summary: '' } });
    }
    const selected = new Map(),
        verified = new Map();
    const take = (item) => {
        if (!item || selected.has(item.row.id) || selected.size >= 6) return;
        // Without chat the caller is only inspecting the summary table. In a
        // real request an unverifiable title must not occupy a source slot.
        if (chat && !verifiedEvent(item.event, chat, verified)) return;
        const next = [...selected.values(), item].sort((a, b) => a.order - b.order).map((x) => x.row);
        if (JSON.stringify(next).length > budget) return;
        selected.set(item.row.id, item);
    };
    // Reserve two newest facts before older recall matches can consume the six slots.
    for (const item of available.slice(-2)) take(item);
    const byId = new Map(available.map((x) => [x.row.id, x])),
        priority = [];
    if (typeof preview === 'string') {
        for (const ref of Array.isArray(refs) ? refs : []) {
            if (typeof ref?.id !== 'string' || typeof ref.quote !== 'string' || typeof ref.text !== 'string')
                continue;
            const item = byId.get(ref.id);
            if (!item || item.event.quote !== ref.quote || !preview.includes(ref.text)) continue;
            priority.push(item);
        }
    } else {
        const text = [query, storyText(body)].filter(Boolean).join(' ');
        if (text) {
            const rows = available
                .filter((x) => x.event.kind === '亲历')
                .map((x) => ({
                    ...x.event,
                    label: [
                        x.event.kind,
                        x.event.place,
                        x.event.title,
                        (x.event.people || []).join('、'),
                        x.event.summary,
                        x.event.quote,
                    ].join(' '),
                }));
            for (const { row, pairs, score } of rank(rows, text, true)) {
                const item = byId.get(row.id);
                if (item && pairs >= 2 && score > 0) priority.push(item);
            }
        }
    }
    for (const item of priority) take(item);
    for (let i = available.length - 1; i >= 0; i--) take(available[i]);
    const picked = [...selected.values()].sort((a, b) => a.order - b.order);
    // Admit source identities and complete locations first, then share room
    // between summaries. Account for escaped characters and surrogate pairs.
    const earlier = picked.map((x) => x.row);
    let room = budget - JSON.stringify(earlier).length;
    for (const [i, item] of picked.entries()) {
        let allowance = Math.floor(room / (picked.length - i));
        const { recordedAt } = item.event;
        if (recordedAt) {
            const cost = JSON.stringify({ recordedAt }).length - 1;
            if (cost < allowance) {
                item.row.recordedAt = recordedAt;
                room -= cost;
                allowance -= cost;
            }
        }
        const summary = Array.from(item.event.summary || '');
        let size = Math.min(allowance, 48, summary.length);
        while (size > 0) {
            const text = size < summary.length ? summary.slice(0, size - 1).join('') + '…' : summary.join('');
            const cost = JSON.stringify(text).length - 2;
            if (cost <= allowance) {
                item.row.summary = text;
                room -= cost;
                break;
            }
            size--;
        }
    }
    return { prior: picked.map((x) => x.event), earlier };
}

// Only passages actually packed for this turn may be reused as origins.
// A raw passage can identify a forgotten detail, never its audience.
export function passageSources(data, floor, { refs = [], preview = '', chat = [] } = {}) {
    if (typeof preview !== 'string' || !Array.isArray(refs) || !refs.some((r) => r?.passage)) return [];
    const blocked = excludedParts(data);
    const active = new Map(data.active.map((r) => [r.floor, r.id]));
    const seen = new Map(),
        cache = new Map();
    for (const p of refs) {
        if (
            !p?.passage ||
            !Number.isInteger(p.floor) ||
            !Number.isInteger(p.part) ||
            p.floor <= 0 ||
            p.floor >= floor ||
            !active.has(p.floor) ||
            active.get(p.floor) !== data.path.get(p.floor) ||
            blocked.has(p.floor + '-' + p.part) ||
            typeof p.text !== 'string' ||
            typeof p.quote !== 'string' ||
            !p.text.includes(p.quote) ||
            !preview.includes(p.text) ||
            !verifiedEvent(p, chat, cache)
        )
            continue;
        const { id, floor: origin, part, quote } = p;
        const address = 'P' + origin + '-' + part;
        if (
            typeof id === 'string' &&
            (id === address || (id.startsWith(address + '-') && /^\d+$/.test(id.slice(address.length + 1))))
        ) {
            seen.set(id, { id, floor: origin, part, passage: true, quote });
        }
    }
    return [...seen.values()];
}

// Prepared for the memory lane only. The same arrays are passed to the
// parser after the asynchronous ranking has finished, in live use and replay.
export function writerHistory(data, floor, options) {
    const { chat, body, association, names, live } = options;
    const history = eventHistory(data.events, floor, { ...options, chat: chat ?? [] });
    const checked = history.prior;
    const connections = passageSources(data, floor, options);
    const describe = ({ id, summary, quote, knownBy }) => ({ id, summary, quote, knownBy });
    const past = data.events.filter((e) => e.floor < floor && !e.inactive);
    const extend =
        past.length > checked.length
            ? async () => {
                  const matches = association || associate(past, names());
                  const cache = new Map();
                  const extra = await matches.finish(
                      body,
                      past,
                      checked,
                      (e) => !!verifiedEvent(e, chat, cache),
                      live
                  );
                  connections.push(...extra);
              }
            : null;
    function snapshot() {
        const evidence = connections.map(({ id, kind, title, people, knownBy, quote, recordedAt, passage }) =>
            passage ? { id, quote } : { id, kind, title, people, knownBy, quote, recordedAt }
        );
        return {
            earlier: history.earlier,
            checks: checked.map(describe),
            ...(evidence.length ? { connections: evidence } : {}),
        };
    }
    return { checked, connections, extend, snapshot };
}
