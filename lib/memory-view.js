import { summaryLimit } from './field-guide.js';
import { witnesses } from './memory-relations.js';
import { compile } from './mira.js';
export { witnesses };

// Legacy notes and player edits are still available as notes, without
// manufacturing source links for them.
export function accountText(e) {
    return (e.manual || e.revisions?.length ? e.summary : e.quote) || e.summary || e.title || '';
}

export function opinions(event) {
    return (event.views || []).filter((v) => witnesses(event).includes(v.name));
}

export function personalEvents(events, name, times, floor, graph = compile(events)) {
    const { rows, changes, progress } = graph.perspective(name, floor);
    const latest = (fn) => rows.findLast(fn);
    const chosen = new Set(rows.filter((e) => e.floor === floor));
    for (const e of rows) if (e.kind === '约定' && !changes.has(e.id)) chosen.add(e);
    const commitment = latest((e) => ['计划', '离场安排'].includes(e.kind) && !changes.has(e.id));
    const limit = Math.max(8, chosen.size + 4);
    const changed = latest((e) => changes.has(e.id));
    for (const e of [
        commitment,
        changed,
        latest((e) => e.kind === '听闻'),
        latest((e) => opinions(e).some((v) => v.name === name)),
        ...rows.slice(-4).reverse(),
    ]) {
        if (e && chosen.size < limit) chosen.add(e);
    }
    return [...chosen]
        .sort((a, b) => a.floor - b.floor)
        .map((e) => {
            const view = opinions(e).find((v) => v.name === name);
            const update = changes.get(e.id),
                after = progress.get(e.id);
            const record = {
                id: e.id,
                floor: e.floor,
                outcomeFor: e.outcomeFor,
                time: e.recordedAt || times.get(e.floor)?.stamp || '',
                kind: e.kind,
                text: accountText(e).slice(0, summaryLimit),
                quote: e.quote,
                people: e.people,
                ...(e.floor === floor ? { current: true } : {}),
                ...(view ? { belief: view.belief, words: view.quote } : {}),
            };
            if (update) record.update = update.result ? update.result + ' · ' + update.quote : update.quote;
            if (after && !update && !chosen.has(after)) record.followup = after.quote;
            return record;
        });
}
