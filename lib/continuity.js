import { compile } from './mira.js';
import { witnesses } from './memory-view.js';
export { witnesses, opinions, personalEvents } from './memory-view.js';

export const closed = (p) => ['已落实', '已中止'].includes(p?.stage);
const excerpt = (s) =>
    String(s || '')
        .replace(/\s+/g, ' ')
        .trim();
function pairs(text) {
    const words = excerpt(text).match(/[\p{L}\d]+/gu) || [];
    return new Set(words.flatMap((w) => Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2))));
}
function similar(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    const x = pairs(a),
        y = pairs(b);
    if (Math.min(x.size, y.size) < 6) return false;
    let common = 0;
    for (const s of x) if (y.has(s)) common++;
    return (2 * common) / (x.size + y.size) >= 0.76;
}

export const goalId = (plan) => 'G' + plan.origin + '·' + plan.name;
// World events are stored on immutable floors but followed by subject, not by timestamp.
export function worldThread(w, entry) {
    const id = entry.step ? entry.basis || w.anchor : w.anchor && entry.basis === w.anchor ? w.anchor : '';
    return JSON.stringify([
        w.era || '',
        id ? 'plot' : 'local',
        id ||
            String(entry.subject || '')
                .trim()
                .replace(/\s+/gu, ' '),
    ]);
}
export function developmentsByThread(records) {
    const latest = new Map();
    for (const w of records)
        for (const d of w.developments || []) {
            if (!d.subject?.trim() || !d.progress?.trim()) continue;
            const key = worldThread(w, d);
            latest.delete(key);
            latest.set(key, { key, entry: d, floor: w.floor, time: w.time });
        }
    return [...latest.values()];
}
export function worldRecords(active, era) {
    const removedFloors = new Set(),
        removedPeople = new Map(),
        removedThreads = new Map();
    const until = (map, key, floor) => map.set(key, Math.max(map.get(key) ?? -1, floor));
    for (const t of active || []) {
        for (const edit of t?.memory?.stateEdits || []) {
            if (edit?.kind === 'removeWorld' && Number.isInteger(edit.floor)) {
                if (edit.person) until(removedPeople, edit.person, edit.floor);
                else if (edit.thread) until(removedThreads, edit.thread, edit.floor);
                else removedFloors.add(edit.floor);
            }
            if (edit?.kind === 'removePerson' && edit.name)
                removedPeople.set(edit.name, Math.max(removedPeople.get(edit.name) ?? -1, t.floor ?? 0));
        }
    }
    return (active || [])
        .map((t) => t.delta?.world)
        .filter((w) => w && !removedFloors.has(w.floor) && (!era || !w.era || w.era === era))
        .map((w) => {
            if (!removedPeople.size && !removedThreads.size) return w;
            const visible = (map, key) => (w.floor ?? 0) > (map.get(key) ?? -1);
            const people = (w.people || []).filter((p) => visible(removedPeople, p.name));
            const developments = (w.developments || []).filter((d) => visible(removedThreads, worldThread(w, d)));
            if (people.length === w.people?.length && developments.length === w.developments?.length) return w;
            const lostPlot = w.developments?.some((d) => d.step && !developments.includes(d));
            return { ...w, people, developments, ...(lostPlot ? { revision: undefined } : {}) };
        });
}
export function goalChecks(active, era, events, state, body) {
    const history = worldRecords(active, era);
    const candidates = [];
    for (const { plan } of tracks(history, events, state).values()) {
        if (!plan.origin || closed(plan) || !plan.goal) continue;
        if (
            !body.includes(plan.name) &&
            !state.some((r) => r.type === '人物' && r.name === plan.name && r.field === '在场' && r.value === '是')
        )
            continue;
        candidates.push({ id: goalId(plan), goal: plan.goal });
    }
    return candidates;
}
// A past encounter is not in itself proof of a goal. Legacy saves lack
// goal IDs: require corroboration in the actual account, never the forecast.
function supports(plan, event) {
    if (
        !event ||
        event.kind !== '亲历' ||
        event.inactive ||
        event.clarification ||
        !event.people?.includes(plan.name)
    )
        return false;
    if (event.outcomeFor?.length) return event.outcomeFor.includes(goalId(plan));
    const aim = excerpt(plan.goal).replaceAll(plan.name, ' ').trim();
    const account = (event.quote ? [event.quote] : [event.text, event.summary, event.title])
        .filter(Boolean)
        .join(' ')
        .replaceAll(plan.name, ' ');
    if (aim.length < 2) return false;
    if (account.includes(aim)) return true;
    const words = pairs(aim);
    let common = 0;
    for (const word of words) if (account.includes(word)) common++;
    return common >= 2;
}

// A goal can outlive a single absence. The last scene and the evidence that
// started it remain distinct. Do not promote a forecast to a witnessed result.
export function tracks(records, events, state, graph = events && compile(events)) {
    const byId = events && new Map(events.map((e) => [e.id, e]));
    const map = new Map();
    for (const w of records)
        for (const p of w.people || []) {
            const prior = map.get(p.name);
            if (
                !closed(p) &&
                [p.basis, p.rootBasis].some((id) => {
                    if (!id) return false;
                    if (/^S\d+-约定$/.test(id) && state)
                        return !state.some(
                            (r) =>
                                r.type === '人物' &&
                                r.name === p.name &&
                                r.field === '约定' &&
                                id === 'S' + r.floor + '-约定'
                        );
                    return graph?.change(id, p.name);
                })
            ) {
                if (prior && prior.plan.origin === p.origin) map.delete(p.name);
                continue;
            }
            const valid = (id, quote) => {
                if (!byId || !/^E\d+-\d+$/.test(id)) return true;
                const event = byId.get(id);
                return event && (!quote || event.quote === quote) && witnesses(event).includes(p.name);
            };
            if (
                !valid(p.basis, p.basisQuote) ||
                !valid(p.rootBasis, p.rootQuote) ||
                !valid(p.resultId, p.resultQuote)
            )
                continue;
            if (byId && closed(p) && p.resultId && !supports(p, byId.get(p.resultId))) continue;
            const previous = prior && p.origin && prior.plan.origin === p.origin ? prior.trail : [];
            const trail = [...previous, { floor: w.floor, time: w.time, stage: p.stage, activity: p.activity }].slice(
                -3
            );
            map.set(p.name, { floor: w.floor, time: w.time, plan: p, trail });
        }
    // Derive reviews from witnessed encounters the planner actually received.
    // This also works on old saves and disappears when the branch is rewound.
    if (byId) {
        const offered = new Map(records.map((w) => [w.floor, w.through]));
        for (const e of events) {
            if (e.inactive || e.clarification || e.kind !== '亲历' || !e.quote) continue;
            const sent = offered.get(e.floor);
            if (!sent?.length) continue;
            for (const name of e.people || []) {
                const row = map.get(name);
                if (!row?.plan.origin || closed(row.plan) || e.floor <= row.floor || row.reviewed) continue;
                if (sent.includes(name) && witnesses(e).includes(name)) row.reviewed = e.floor;
            }
        }
    }
    return map;
}
export function advance(actor, basis, row, floor) {
    if (basis.update) return;
    const prior = actor.plan?.origin && !closed(actor.plan) ? actor.plan : null;
    const goal = excerpt(row.goal).slice(0, 100) || prior?.goal || '';
    // A new commitment after meeting again can supersede an earlier aim
    // without proving that aim succeeded or failed.
    const fresh =
        prior &&
        actor.reviewed &&
        !actor.onstage &&
        !closed(row) &&
        goal &&
        !similar(goal, prior.goal) &&
        basis.quote &&
        basis.people?.includes(actor.name) &&
        ['亲历', '约定', '离场安排', '计划'].includes(basis.kind) &&
        basis.floor >= actor.reviewed;
    const old = fresh ? null : prior;
    const activity = excerpt(row.activity).slice(0, 160);
    const opportunity = excerpt(row.opportunity).slice(0, 120),
        condition = excerpt(row.condition).slice(0, 100);
    if (!activity) return;
    const proof =
        old &&
        actor.evidence.find(
            (e) => e.id === row.resultId && e.current && e.kind === '亲历' && e.quote && !e.update && supports(old, e)
        );
    let stage = ['推进中', '等待', '待印证'].includes(row.stage) ? row.stage : '推进中';
    if (closed(row)) stage = proof ? row.stage : '待印证';
    if (closed(actor.plan) && actor.plan.goal === goal && !basis.current) return;
    if (
        old &&
        !closed({ stage }) &&
        similar(activity, old.activity) &&
        (!old.stage || stage === old.stage) &&
        (!condition || similar(condition, old.condition))
    )
        return;
    const origin = goal ? old?.origin || floor : undefined;
    const rootBasis = old?.rootBasis || basis.id,
        rootQuote = old?.rootQuote || basis.quote;
    return {
        name: actor.name,
        origin,
        stage,
        goal: old?.goal || goal,
        activity,
        opportunity,
        condition,
        basis: basis.id,
        source: basis.text,
        basisQuote: basis.quote,
        rootBasis,
        rootQuote,
        ...(proof && closed({ stage }) ? { resultId: proof.id, resultQuote: proof.quote } : {}),
    };
}
