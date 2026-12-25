import { rankInBackground } from './memory-rank.js';

// Send one ranked list, never the underlying anchors or the hypothetical
// phrases. Event ranking and the separate local evidence search are unchanged.
function interleave(events, quotes) {
    if (!quotes.length) return events;
    const limit = Math.max(0, 50000 - events.length);
    const mixed = [];
    for (let i = 0; i < events.length || i < Math.min(limit, quotes.length); i++) {
        if (i < events.length) mixed.push(events[i]);
        if (i < limit && i < quotes.length) mixed.push(quotes[i]);
    }
    return mixed;
}

export function evidenceSearch(find, evidence, check) {
    return async (query, events) => {
        let quotes = [];
        if (evidence?.rows.length) {
            const ranked = await rankInBackground(evidence.rows, query, () => {
                check();
                return true;
            });
            check();
            quotes = evidence.liveRanked(ranked);
        }
        const result = await find(query, interleave(events, quotes));
        check();
        const ids = Array.isArray(result.selected) ? result.selected : [];
        return {
            report: result.report,
            selected: ids.filter((id) => typeof id === 'string' && id.startsWith('E')),
            passages: evidence?.resolve(ids) ?? [],
            // An empty but valid result is different from a disabled or failed service.
            searched: Array.isArray(result.selected),
        };
    };
}
