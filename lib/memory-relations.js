import { clip } from './memory-citation.js';

// Explicitly empty means unknown. Older firsthand records had participants
// but no witness list. They retain their original fallback.
export function witnesses(event) {
    if (Array.isArray(event.knownBy)) return event.knownBy;
    return event.kind === '亲历' ? event.people || [] : [];
}
export function settled(event, name, at = Infinity) {
    return event.settlements?.find((r) => r.name === name && r.floor <= at);
}

// A link is an address bound to an earlier verbatim source. The model may
// choose an offered address, but never supplies or replaces the old record.
const actions = new Set(['亲历', '约定', '计划', '离场安排']);
const amendable = new Set(['听闻', '未确认', '约定', '计划', '离场安排']);
export const reportKind = (kind) => kind === '听闻' || kind === '回忆';

export const relationTypes = [
    { op: 'report', field: 'priorId', evidence: 'priorQuote', accepts: (kind) => reportKind(kind) },
    {
        op: 'continue',
        field: 'follows',
        evidence: 'previousQuote',
        accepts: (kind, source) => actions.has(kind) && actions.has(source),
    },
    {
        op: 'revise',
        field: 'refutes',
        evidence: 'refutedQuote',
        accepts: (kind, source) => actions.has(kind) && amendable.has(source),
    },
];
function available(e) {
    return typeof e?.id === 'string' && !!e.id && !e.inactive && typeof e.quote === 'string' && e.quote.length >= 2;
}

export function sourceMenu(earlier, connections) {
    const checks = new Map(),
        sources = new Map();
    for (const e of Array.isArray(earlier) ? earlier : []) {
        if (!available(e)) continue;
        checks.set(e.id, e);
        sources.set(e.id, e);
    }
    for (const e of Array.isArray(connections) ? connections : []) {
        if (available(e) && !sources.has(e.id)) sources.set(e.id, e);
    }
    function bind(raw, kind, quote) {
        const links = {};
        for (const { field, evidence, accepts } of relationTypes) {
            const source = sources.get(raw[field]);
            if (!source || !accepts(kind, source.kind)) continue;
            // A passage number belongs to one menu, never to an event. Save
            // only a continuous cited span. A passage cannot cancel a promise.
            if (source.passage) {
                const excerpt = clip(raw.priorQuote, 110);
                if (field === 'priorId' && excerpt.length >= 4 && source.quote.includes(excerpt)) {
                    links.priorPassage = { floor: source.floor, part: source.part, quote: excerpt };
                }
                continue;
            }
            if (field !== 'priorId' && quote === source.quote) continue;
            links[field] = source.id;
            links[evidence] = source.quote;
        }
        return links;
    }
    return { bind, checks };
}

// Projection is rebuilt for the selected branch. It must not mutate saved
// receipts or silently attach a reference after re-summarizing a floor.
export function projectRelations(current) {
    const active = new Map(current.map((e) => [e.id, e]));
    for (const e of current) {
        for (const { field, evidence } of relationTypes) {
            if (!e[field] && !e[evidence]) continue;
            const source = active.get(e[field]);
            if (!available(source) || source.floor >= e.floor || source.quote !== e[evidence]) {
                delete e[field];
                delete e[evidence];
                continue;
            }
            if (field === 'refutes')
                source.clarification = { id: e.id, floor: e.floor, part: e.part, quote: e.quote };
        }
    }
}
