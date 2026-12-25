import { sceneFields } from './ledger.js';
import { calendarStamp, dateGap, datedRecord, dayWords } from './story-days.js';
import { terms, rank } from './memory-rank.js';
import { verifiedEvent } from './memory-evidence.js';

// A date describes an event, not everything on that day. With selected
// evidence only date those records. Keep a fallback for an empty selection.
export function eventCalendar(data, chat, asOf, focus, refs) {
    const now = calendarStamp(asOf);
    if (!now?.explicit) return [];
    const days = new Map(),
        parts = new Map(),
        headers = new Map(),
        stamps = new Map();
    function header(floor) {
        if (!headers.has(floor)) {
            const body = chat[floor]?.mes || '';
            const fields = /<douluo_scene\b/i.test(body) ? sceneFields(body) : [];
            headers.set(floor, Object.fromEntries(fields.map((x) => [x.field, x.value])));
        }
        return headers.get(floor);
    }
    function add(stamp, place, title, e) {
        if (!stamps.has(stamp)) stamps.set(stamp, calendarStamp(stamp));
        const past = stamps.get(stamp),
            gap = dateGap(past, now);
        if (!gap || !title || dayWords(title).size) return;
        const label = [place && !title.includes(place) ? place : '', title].filter(Boolean).join(' · ');
        if (!label || /[<>{}\r\n]/u.test(label)) return;
        if (!days.has(gap)) days.set(gap, { past, rows: [] });
        days.get(gap).rows.push({ label, title, place, e, floor: e?.floor ?? 0 });
    }
    const hidden = new Set((data.archived || []).map((e) => e.floor));
    const selected = refs?.length ? new Map(refs.map((r) => [r.id, r.quote])) : null;
    const hasEvent = new Set();
    for (const e of data.events) {
        hasEvent.add(e.floor);
        if (selected && selected.get(e.id) !== e.quote) continue;
        if (e.inactive || e.kind !== '亲历' || e.clarification || !e.quote || !e.title) continue;
        if ([...dayWords(e.quote).keys()].some((n) => n !== 0)) continue;
        const msg = chat[e.floor];
        if (!msg?.mes || msg.is_user || msg.is_hidden || msg.is_system) continue;
        const stamp = e.recordedAt || header(e.floor).时间;
        add(stamp, e.place, e.title, e);
    }
    // Old turns can carry a verified scene header even without a summary.
    // Do not reintroduce manually removed events via the old header.
    for (const { floor } of selected ? [] : (data.turns || []).slice(-24)) {
        if (hasEvent.has(floor) || hidden.has(floor)) continue;
        const h = header(floor);
        add(h.时间, h.地点, h.阶段);
    }
    // Keep repeated performances of the same action distinguishable even
    // when one title is abbreviated. A shared venue alone is not sufficient.
    const offsets = dayWords(focus),
        hits = new Set(),
        repeat = new Set();
    const fingerprint = (row) => row.e && row.place && JSON.stringify([row.place, row.e.people, row.e.quote]);
    if (!selected) {
        const all = [...days.values()].flatMap((d) => d.rows);
        const words = terms(focus || '');
        for (const row of all) {
            const venue = row.place && focus?.includes(row.place);
            const subject = words.some(
                (w) => row.title.toLowerCase().includes(w) && !row.place?.toLowerCase().includes(w)
            );
            if (!venue && !subject && all.length > 1) continue;
            hits.add(row);
            const key = fingerprint(row);
            if (key) repeat.add(key);
        }
    }
    const lines = [];
    for (const gap of [...days.keys()].sort((a, b) => a - b)) {
        if (lines.length === 8) break;
        const { past, rows } = days.get(gap);
        const places = new Set(),
            chosen = new Set(),
            extra = [];
        // One representative event per venue before adding more details.
        for (const { row } of rank(rows, focus || '')) {
            if (!selected && !hits.has(row) && !repeat.has(fingerprint(row)) && !offsets.has(-gap)) continue;
            if (chosen.size === 3) break;
            if (chosen.has(row.label) || (places.has(row.place) && extra.length >= 3)) continue;
            if (row.e) {
                const h = header(row.e.floor);
                const start = calendarStamp(h.时间);
                if (start?.explicit && dateGap(start, now) !== gap) continue;
                if (!verifiedEvent(row.e, chat, parts)) continue;
            }
            if (places.has(row.place)) {
                extra.push(row.label);
                continue;
            }
            places.add(row.place);
            chosen.add(row.label);
        }
        for (const label of extra) if (chosen.size < 3) chosen.add(label);
        if (chosen.size) {
            const date = past.before + past.year + '年' + past.month + '月' + past.date + '日';
            lines.push(datedRecord(date, asOf) + '　' + [...chosen].join(' / '));
        }
    }
    return lines;
}
