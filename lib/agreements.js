import { dayWords, relativeDate } from './story-days.js';
import { favorScore } from './favor.js';
import { terms } from './memory-rank.js';
import { compile } from './mira.js';
import { witnesses, settled, reportKind } from './memory-relations.js';

// A state field can only display one promise. Older promises live on their
// own source events. Never join the two by a generated title or by date alone.
function available(e) {
    return e.kind === '约定' && e.quote && e.id && !e.inactive && !e.manual && !e.revisions?.length;
}
function linkedSource(events, row, accepts) {
    if (!row?.quote) return;
    const matches = events.filter(
        (e) =>
            e.floor === row.floor &&
            accepts(e) &&
            e.people?.includes(row.name) &&
            (e.quote.includes(row.quote) || row.quote.includes(e.quote))
    );
    if (matches.length === 1) return matches[0];
    const exact = matches.filter((e) => e.quote === row.quote);
    if (exact.length === 1) return exact[0];
}

export function agreementSource(events, row) {
    return linkedSource(events, row, available);
}

// The selector can see all current commitments. Don't publish a private
// agreement to every scene just because both people happen to be on stage.
export function writerState(state, events, query, recalled = '') {
    const present = state
        .filter((r) => r.type === '人物' && r.field === '在场' && r.value === '是')
        .map((r) => r.name);
    // The same private remark may be the evidence for several fields.
    // Apply the same source check to both without changing the saved sheet.
    const relevance = new Map();
    const description = state.filter((row) => row.field === '约定' || row.field === '好感');
    for (const row of description) {
        if (!row.quote) continue;
        const source = linkedSource(events, row, (e) => e.quote && !e.inactive && !e.manual && !e.revisions?.length);
        const listeners = source && witnesses(source);
        if (!listeners?.length) continue;
        // Reports can be private even if everyone on the last sheet heard
        // them. New arrivals in the player's input won't be on that sheet.
        if (!reportKind(source.kind) && present.every((name) => listeners.includes(name))) continue;
        const strip = (s) =>
            [...present, ...listeners, ...(source.people || [])].reduce((t, n) => (n ? t.replaceAll(n, ' ') : t), s);
        const original = strip(source.quote),
            action = strip(query),
            note = strip(row.value);
        const hits = terms(original).filter((w) => action.includes(w));
        const topic = [original, note].join(' ');
        const relevant =
            recalled.includes(row.quote) ||
            hits.length >= 2 ||
            hits.some((w) => note.includes(w)) ||
            relativeDate(topic) ||
            dayWords(topic).size > 0 ||
            /\d+[年月日点时]|周[一二三四五六日天]/u.test(topic);
        relevance.set(row, { listeners, relevant });
    }
    return state.flatMap((row) => {
        const record = relevance.get(row);
        if (!record) return [row];
        if (record.relevant)
            return [{ ...row, value: row.value + '（当时知情：' + record.listeners.join('、') + '）' }];
        const score = row.field === '好感' ? favorScore(row.value) : undefined;
        return score === undefined ? [] : [{ ...row, value: String(score) }];
    });
}

export function outstanding(state, events, body) {
    const present = new Set(state.filter((x) => x.field === '在场' && x.value === '是').map((x) => x.name));
    const names = [...new Set(state.filter((x) => x.type === '人物').map((x) => x.name))]
        .filter(Boolean)
        .filter((n) => body.includes(n) || present.has(n))
        .sort((a, b) => Number(body.includes(b)) - Number(body.includes(a)));
    if (!names.length) return [];
    const pending = [];
    const pacts = events.filter(available);
    if (!pacts.length && !state.some((x) => x.field === '约定')) return [];
    const graph = pacts.length ? compile(events) : null;
    for (const name of names) {
        const slot = state.find((x) => x.type === '人物' && x.name === name && x.field === '约定');
        const linked = agreementSource(pacts, slot);
        const known = pacts.filter(
            (e) => e.people?.includes(name) && witnesses(e).includes(name) && !graph.change(e.id, name)
        );
        if (slot && !linked) pending.push({ name, floor: slot.floor, value: slot.value });
        for (const e of known) pending.push({ name, floor: e.floor, value: e.quote, eventId: e.id });
    }
    // The state channel can check twelve at once. Never let the first
    // twelve entries permanently crowd out the one the player named.
    let selected = pending;
    if (pending.length > 12) {
        const words = new Set(terms(body));
        const scores = pending.map((p) => ({ p, score: terms(p.value || '').filter((w) => words.has(w)).length }));
        scores.sort((a, b) => b.score - a.score || b.p.floor - a.p.floor);
        selected = scores.slice(0, 12).map((x) => x.p);
    }
    const later = events.filter(
        (e) => !e.inactive && !e.manual && !e.revisions?.length && !e.clarification && e.kind === '亲历' && e.quote
    );
    return selected.map((p) => {
        const proof = later.filter(
            (e) => e.floor > p.floor && e.people?.includes(p.name) && witnesses(e).includes(p.name)
        );
        const follow = p.eventId && proof.findLast((e) => e.follows === p.eventId && e.previousQuote === p.value);
        const picks = new Set(proof.slice(-5));
        if (follow) picks.add(follow);
        const ambiguous = pending.some((x) => x !== p && x.name === p.name && x.floor === p.floor);
        return {
            ...p,
            ...(ambiguous ? { needsId: true } : {}),
            later: [...picks].map((e) => ({ floor: e.floor, quote: e.quote })),
        };
    });
}
export function resolved(rows, pending = [], verified) {
    if (!Array.isArray(rows)) return [];
    const result = [];
    for (const { name, floor, eventId, value, later, needsId } of pending) {
        const unique = !needsId && pending.filter((p) => p.name === name && p.floor === floor).length === 1;
        const r = rows.find(
            (x) => x?.name === name && x.floor === floor && (x.eventId ? x.eventId === eventId : unique)
        );
        if (
            !r ||
            !['已履行', '取消'].includes(r.result) ||
            typeof r.quote !== 'string' ||
            r.quote.trim().length < 4 ||
            r.quote.length > 120
        )
            continue;
        const current = verified(r.quote);
        const prior = !current && later.find((e) => e.quote.includes(r.quote));
        if (current || prior)
            result.push({
                name,
                floor,
                result: r.result,
                quote: typeof current === 'string' ? current : r.quote,
                ...(eventId ? { eventId, eventQuote: value } : {}),
                ...(prior ? { evidenceFloor: prior.floor } : {}),
            });
    }
    return result;
}

// Remove a superseded state copy only when this actor got the revision.
// The person who missed the news keeps the original appointment.
export function retireChanged(state, events) {
    if (!events.some((e) => e.kind === '约定' && e.clarification)) return;
    let graph;
    for (const [key, row] of state) {
        if (row.type !== '人物' || row.field !== '约定') continue;
        const pact = agreementSource(events, row);
        if (!pact?.clarification) continue;
        graph ??= compile(events);
        if (graph.change(pact.id, row.name)) state.delete(key);
    }
}

// Rebuild closures on the active branch only. Stored events stay untouched.
// Old receipts were keyed by the state row. New receipts also bind the quote.
export function applyClosures(state, events, byId, receipts, floor) {
    const removed = new Map();
    for (const r of receipts) {
        if (!r || !r.name || r.floor >= floor || !['已履行', '取消'].includes(r.result) || !r.quote) continue;
        const key = JSON.stringify(['人物', r.name, '约定']);
        const slot = state.get(key);
        const same = slot?.floor === r.floor;
        const source = same && agreementSource(events, slot);
        const e = r.eventId ? byId.get(r.eventId) : source;
        if (
            r.eventId &&
            (!e ||
                !available(e) ||
                e.floor !== r.floor ||
                e.quote !== r.eventQuote ||
                !e.people?.includes(r.name) ||
                !witnesses(e).includes(r.name))
        )
            continue;
        if (same && (!r.eventId || source === e)) {
            state.delete(key);
            removed.set(key, slot);
        }
        if (e && witnesses(e).includes(r.name) && !settled(e, r.name)) {
            const closure = {
                name: r.name,
                floor,
                result: r.result,
                quote: r.quote,
                evidenceFloor: r.evidenceFloor ?? floor,
            };
            e.settlements = [...(e.settlements || []), closure];
        }
    }
    return removed;
}
