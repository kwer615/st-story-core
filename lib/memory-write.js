import { playerNotes } from './player-memory.js';
import { groundedSignals } from './memory-signals.js';
import { sourceMenu } from './memory-relations.js';
import { summaryLimit } from './field-guide.js';
import { dayWords } from './story-days.js';
import { clip, items, evidence } from './memory-citation.js';

const names = (a) => [
    ...new Set(
        items(a, 16)
            .map((x) => clip(x, 28))
            .filter(Boolean)
    ),
];

// A retrieval suggestion is not a fact. Retain only bounded questions
// grounded in the finalized reply. The search phrase stays local.
function questions(raw, parts) {
    const seen = new Set();
    const accepted = [];
    for (const q of items(raw, 12)) {
        const search = clip(q?.search, 60);
        const quote = clip(q?.quote, 110);
        const part = parts.find((p) => p.id === q?.part);
        if (!part || quote.length < 4 || !part.text.includes(quote) || search.length < 2 || seen.has(search))
            continue;
        accepted.push({ part: part.id, quote, search });
        seen.add(search);
        if (accepted.length === 4) break;
    }
    return accepted;
}

// Keep model summaries subordinate to the verbatim source. A multi-day
// account cannot safely be aligned by replacing individual time words.
export function groundedEvent(e) {
    if (!e.quote || e.manual) return e;
    const source = dayWords(e.quote);
    const unsupported = (value) => {
        const refs = dayWords(value);
        if (refs.size !== 1 || source.size > 1) return false;
        const [offset] = refs.keys();
        return source.size === 1 ? !source.has(offset) : offset < 0 && ['亲历', '回忆', '听闻'].includes(e.kind);
    };
    const title = unsupported(e.title) ? clip(e.quote, 45) : e.title;
    const summary = unsupported(e.summary) ? e.quote : e.summary;
    return title === e.title && summary === e.summary ? e : { ...e, title, summary };
}
// A repair is a reversible, literal substitution on a verified snapshot.
// Never accept a replacement summary, a new quote or a changed event identity.
export function correctEvent(event, change) {
    if (!event || event.manual || !change || event.quote !== change.quote || event.summary !== change.before) return;
    const { wrong, right } = change;
    if (![wrong, right].every((x) => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 32))
        return;
    if (
        event.quote.includes(wrong) ||
        !event.quote.includes(right) ||
        event.summary.split(wrong).length !== 2 ||
        event.summary.includes(right) ||
        wrong.includes(right) ||
        right.includes(wrong)
    )
        return;
    const updated = { summary: event.summary.replace(wrong, () => right) };
    if (event.place === wrong) updated.place = right;
    for (const key of ['people', 'knownBy'])
        if (event[key]?.includes(wrong))
            updated[key] = [...new Set(event[key].map((name) => (name === wrong ? right : name)))];
    if (event.title?.includes(wrong)) updated.title = event.title.replace(wrong, () => right);
    return updated;
}
export function memoryResult(raw, parts, earlier = [], connections = [], user = '') {
    if (!Array.isArray(raw?.events)) throw Error('缺少事件清单');
    const { bind, checks } = sourceMenu(earlier, connections);
    const events = [];
    for (const e of items(raw.events, 64)) {
        const quote = clip(e?.quote, 110);
        const title = clip(e?.title, 45);
        const hits = evidence(parts, quote);
        const part = hits.find((p) => p.id === Number(e?.part)) || (hits.length === 1 ? hits[0] : null);
        if (!part || !title) continue;
        const kind = ['亲历', '计划', '听闻', '回忆', '约定', '离场安排'].includes(e.kind) ? e.kind : '未确认';
        const relation = bind(e, kind, part.quote);
        const knownBy = names(e.knownBy),
            people = names(e.people),
            views = [];
        const outcomeFor =
            kind === '亲历'
                ? items(e.outcomeFor, 16).filter((id) => {
                      if (typeof id !== 'string' || !/^G\d+·/.test(id)) return false;
                      const name = id.slice(id.indexOf('·') + 1);
                      return people.includes(name) && knownBy.includes(name);
                  })
                : [];
        for (const view of items(e.views, 8)) {
            const name = clip(view?.name, 28),
                belief = clip(view?.belief, 96);
            if (!belief || !knownBy.includes(name) || views.some((v) => v.name === name)) continue;
            const witness = evidence(parts, clip(view?.quote, 110)).find((p) => p.id === part.id);
            if (!witness || !witness.quote.includes(name)) continue;
            views.push({ name, belief, quote: witness.quote });
        }
        // Bind the original occurrence once. A repeated excerpt is still
        // usable verbatim, but cannot safely expand to a specific context.
        const source = parts.find((p) => p.id === part.id).text;
        const start = source.indexOf(part.quote);
        const offset = start === source.lastIndexOf(part.quote) ? start : null;
        events.push(
            groundedEvent({
                offset,
                title,
                summary: clip(e.summary, summaryLimit),
                people,
                knownBy,
                ...(outcomeFor.length ? { outcomeFor } : {}),
                ...(views.length ? { views } : {}),
                place: clip(e.place, 48),
                kind,
                ...relation,
                part: part.id,
                quote: part.quote,
            })
        );
    }
    if (raw.events.length && !events.length) throw Error('事件没有可核对的原文，保留旧记录');
    const corrections = [];
    for (const c of items(raw.corrections, 6)) {
        const source = checks.get(c?.id);
        if (!source?.summary || !source.quote || corrections.some((x) => x.id === source.id)) continue;
        const change = { id: source.id, quote: c.quote, before: source.summary, wrong: c.wrong, right: c.right };
        if (correctEvent(source, change)) corrections.push(change);
    }
    const lookback = questions(raw.lookback, parts);
    const signals = groundedSignals(raw.signals, parts);
    const notes = playerNotes(raw.playerNotes, user);
    return {
        events,
        ...(lookback.length ? { lookback } : {}),
        ...(signals.length ? { signals } : {}),
        ...(notes.length ? { playerNotes: notes } : {}),
        omitted: raw.events.length - events.length,
        ...(corrections.length ? { corrections } : {}),
    };
}
