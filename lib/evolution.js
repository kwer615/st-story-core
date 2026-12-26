import { locateStory, sceneOf, currentPlotLimit } from './timeline.js';
import { plotCalendar } from './plot-calendar.js';
import { sceneCast } from './plot-scene.js';
import { profileHints, mentionedPeople } from './focus.js';
import {
    personalEvents,
    tracks,
    closed,
    advance,
    witnesses,
    goalId,
    worldRecords,
    developmentsByThread,
} from './continuity.js';
import { participation } from './shared.js';
import { applyBranches, revisionFor } from './branch-reference.js';
import { arcContext, arcUpdate } from './arc.js';
import { calendarStamp, storyDays } from './story-days.js';
import { scheduleChange, storyOnPath } from './schedule.js';
import { journeyHints } from './journeys.js';

import { compile } from './mira.js';
import { accountText } from './memory-view.js';
import { developmentDetails } from './card-facets.js';
import { agreementSource } from './agreements.js';

export const evidenceGuide =
    '同一件事以本人收到的原话为准。update 说明旧消息已变，旧记录不能再当作行动依据。followup 只说明后续进展，不能据此认定事情办完。';
const clean = (s, n = 120) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const present = (state, name) => state.find((r) => r.type === '人物' && r.name === name && r.field === '在场')?.value;
const reference = (n, limit) => (n ? { id: n.code, when: n.where, text: clean(n.text, limit) } : null);
const currentFacts = (changes) =>
    changes
        .filter((d) => d.quote && ['状态', '目标', '位置', '在场', '阶段', '约定', '剧情编号'].includes(d.field))
        .slice(0, 14)
        .map((d, i) => ({
            id: 'F' + i,
            owner: d.name,
            field: d.field,
            text: clean(d.value, 600),
            quote: clean(d.quote, 80),
        }));

// Historical context is private to the planner. Only the actor's existing
// local evidence can support a new entry. A same-day parallel plot may be future.
function characterHistory(route, name, world = []) {
    if (!route.calendar || name.length < 2) return;
    const prior = route.nodes
        .filter((n) => n.distance > 0 && mentionedPeople(world, n.text, [name]).has(name))
        .sort((a, b) => a.distance - b.distance || b.node - a.node);
    const history = [];
    for (const node of prior) {
        const lines = node.text
            .split(/(?<=[。！？])/u)
            .filter((s) => mentionedPeople(world, s, [name]).has(name))
            .slice(-3);
        if (lines.length) history.push({ from: node.code, when: node.where, text: clean(lines.join(''), 240) });
        if (history.length === 2) break;
    }
    return history.length ? history.reverse() : undefined;
}

function recordedArc(node, history, end) {
    if (!node || end < 0) return;
    return arcContext(node.code, [reference(node, currentPlotLimit)], history.slice(0, end + 1));
}

// An unresolved tie between distant scenes is not a change of scene for
// their cast. Never promote a private continuation to the writer's location.
function offstageRoute(route, history, state = [], world = []) {
    if (!route?.dated || route.side || route.calendar || route.nearest?.length || route.finished?.size) return route;
    const end = history.findLastIndex((w) => w.anchor || w.waitingFor?.length || w.side);
    const last = history[end];
    const continuationNode = last?.anchor && route.parallel.find((n) => n.code === last.anchor && n.distance === 0);
    let node, continuation;
    if (continuationNode && calendarStamp(last.time)?.day === calendarStamp(continuationNode.where)?.day) {
        continuation = recordedArc(continuationNode, history, end);
        if (continuation?.last) node = continuationNode;
    }
    if (!node) {
        // The names of absent acquaintances may distinguish simultaneous
        // away scenes. Do not resolve competing leads by book order.
        const away = state.filter(
            (s) => s.type === '人物' && s.field === '在场' && s.value === '否' && s.name?.length >= 2
        );
        const awayNames = away.map((s) => s.name);
        const matches = route.parallel.filter((n) => {
            if (n.distance !== 0) return false;
            const hit = mentionedPeople(world, n.text, awayNames);
            return awayNames.some((name) => hit.has(name));
        });
        if (matches.length !== 1) return route;
        node = matches[0];
    }
    const i = route.nodes.indexOf(node);
    return {
        ...route,
        calendar: node,
        previous: route.nodes[i - 1] || null,
        next: route.nodes[i + 1] || null,
        continuation,
    };
}

// A calendar match alone cannot start a distant journey while its opening
// participants are still in the player's scene. The active state is the
// authority; do not infer departures from plans, or from missing mentions.
function distantCast(route, state, world, scene, history) {
    const waitingFor = [],
        scheduled = new Set();
    const node = route?.calendar;
    if (!node || route.current || route.background || !scene.地点) return { waitingFor, scheduled };
    const people = state.filter((r) => r.type === '人物' && r.field === '在场');
    const names = people.map((r) => r.name);
    const opening = mentionedPeople(world, node.text.split(/[。！？]/u, 1)[0], names);
    // The dated story owns the away cast's activity that day. Their ongoing
    // personal goals survive, but do not run a second, incompatible scene.
    const latest = history.findLast(
        (w) => w.anchor === node.code && w.developments?.some((d) => d.step && d.basis === node.code)
    );
    const accepted = latest?.developments.find((d) => d.step && d.basis === node.code);
    const cast =
        node.distance === 0
            ? mentionedPeople(world, node.text + '\n' + (accepted?.progress || ''), names)
            : new Set();
    for (const { name, value } of people) {
        if (value === '是' && opening.has(name)) waitingFor.push(name);
        if (value === '否' && cast.has(name)) scheduled.add(name);
    }
    return { waitingFor, scheduled };
}

export function evolutionInput({
    previous,
    state,
    events,
    active,
    changes,
    world,
    era,
    body,
    floor,
    player,
    template,
    trackScene = false,
    resolveScene,
}) {
    const prior = worldRecords(active, era),
        latest = prior.at(-1),
        scene = sceneOf(state),
        old = sceneOf(previous);
    const times = new Map(),
        days = storyDays();
    let stamp = '',
        before = 0;
    for (const row of active) {
        const time = row.delta?.changes?.find((d) => d.type === '场景' && d.field === '时间')?.value;
        if (time) {
            stamp = time;
            before = days(time);
        }
        times.set(row.floor, { stamp, day: before });
    }
    if (!stamp) before = days(old.时间);
    const now = scene.时间 === old.时间 ? before : days(scene.时间);
    const elapsed = now - before;
    const hasStory = world.some((row) => row.plot);
    if (hasStory) world = storyOnPath(world, prior, events, player);
    const route = hasStory
        ? offstageRoute(locateStory(world, scene, body, prior, '', resolveScene), prior, state, world)
        : { nodes: [], nearest: [] };
    const { waitingFor, scheduled } = distantCast(route, state, world, scene, prior);
    // A meeting can itself prevent an away episode. Allow review of
    // that conflict, without scheduling a second scene for someone here.
    const conflict =
        waitingFor.length &&
        participation(route.calendar, events, world, player, floor, floor - 1).some((e) =>
            e.actors.some((name) => waitingFor.includes(name))
        );
    const remoteStale =
        route.calendar &&
        !route.current &&
        !route.background &&
        route.calendar.distance > 0 &&
        !route.continuation &&
        latest?.anchor !== route.calendar.code;
    const eligible = remoteStale || (waitingFor.length && !conflict && !scheduled.size) ? null : route.calendar;
    const anchor = eligible?.code || '';
    const left = [],
        returned = [];
    for (const change of changes) {
        if (change.type !== '人物' || change.field !== '在场') continue;
        const was = present(previous, change.name);
        if (change.value === '否' && was !== '否') left.push(change.name);
        if (change.value === '是' && was === '否') returned.push(change.name);
    }
    const graph = compile(events);
    const history = tracks(prior, events, state, graph);
    const review = new Set();
    for (const e of events)
        if (
            floor !== undefined &&
            e.floor === floor &&
            e.kind === '亲历' &&
            e.quote &&
            !e.inactive &&
            !e.clarification
        )
            for (const name of witnesses(e)) {
                const track = history.get(name);
                if (!track?.plan.origin || closed(track.plan) || !e.people?.includes(name)) continue;
                if (!track.reviewed || returned.includes(name) || e.outcomeFor?.includes(goalId(track.plan)))
                    review.add(name);
            }
    const reasons = [];
    const since =
        prior.findLast((w) => (w.anchor && w.anchor !== anchor) || w.waitingFor?.length || w.side)?.floor ?? -1;
    const shared = participation(eligible, events, world, player, floor, since);
    const branch = hasStory ? applyBranches(route, prior, events, world, player) : null;
    if (branch && !branch.checked) reasons.push('核对改道');
    const involved = shared.some((x) => x.current);
    if (involved) {
        const earlier = new Set(shared.filter((x) => !x.current).flatMap((x) => x.actors));
        const joined = shared.some((x) => x.current && (x.kind === '约定' || x.actors.some((n) => !earlier.has(n))));
        reasons.push(joined ? '玩家参与' : '核对玩家行动');
    }
    if (review.size) reasons.push('核对个人计划');
    if (!latest) reasons.push('梳理近况');
    else if (!latest.through) reasons.push('核对离场时间');
    if (elapsed) reasons.push('日期推进');
    if (left.length) reasons.push('人物离场');
    if (anchor && anchor !== latest?.anchor) reasons.push('原著节点变化');
    if (
        changes.some(
            (d) =>
                d.field === '目标' &&
                d.value !== previous.find((p) => p.name === d.name && p.field === d.field)?.value
        )
    )
        reasons.push('目标变化');
    const facts = currentFacts(changes);
    const customWorld = template?.fields?.some((f) => f.target === 'world');
    const changedScene = customWorld && facts.some((f) => f.field === '阶段' && f.text !== old.阶段);
    if (changedScene) reasons.push('场景阶段变化');
    if (trackScene && anchor && !reasons.length && facts.length) reasons.push('本场进展');
    if (!reasons.length) return null;
    const localWorld = !!(customWorld && facts.length && (changedScene || elapsed || !latest || left.length));

    const actors = [];
    const castProfiles = sceneCast(world, eligible, state);
    const mentioned = mentionedPeople(
        world,
        body,
        state.filter((r) => r.type === '人物').map((r) => r.name)
    );
    const sceneWide = !latest || !latest.through || elapsed || anchor !== latest.anchor;
    const offered = new Map();
    for (const w of prior) for (const name of w.through || []) offered.set(name, times.get(w.floor)?.day);
    for (const name of new Set(state.filter((r) => r.type === '人物').map((r) => r.name))) {
        const onstage = present(state, name) !== '否';
        if (!review.has(name) && (onstage || (scheduled.has(name) && !left.includes(name)))) continue;
        if (
            !review.has(name) &&
            !sceneWide &&
            !left.includes(name) &&
            !changes.some((d) => d.name === name && d.field === '目标')
        )
            continue;
        const person = state.filter((s) => s.type === '人物' && s.name === name);
        const lastSeen =
            person.find((p) => p.field === '在场')?.floor || Math.max(...person.map((p) => p.floor || 0));
        const away = times.get(lastSeen);
        const evidence = personalEvents(events, name, times, floor, graph);
        for (const r of person.filter(
            (r) =>
                ['状态', '目标', '身份', '性格', '位置', '约定'].includes(r.field) &&
                !(r.field === '约定' && agreementSource(events, r))
        ))
            evidence.push({
                id: 'S' + r.floor + '-' + r.field,
                text: (r.lastKnown ? '上次' : '') + r.field + ' ' + clean(r.value),
                time: r.recordedAt || times.get(r.floor)?.stamp || '',
            });
        if (!evidence.length) continue;
        const priorPlan = history.get(name);
        const previousWorld =
            priorPlan?.plan.origin || (!left.includes(name) && priorPlan?.floor >= lastSeen) ? priorPlan : undefined;
        const plan = previousWorld?.plan;
        const priorDay = times.get(previousWorld?.floor)?.day;
        const sincePlan = priorDay === undefined ? undefined : Math.max(0, now - priorDay);
        const profile = profileHints(castProfiles, name, []).find((t) => t.startsWith(name + '：'));
        const gap = Math.max(0, now - (offered.get(name) ?? away?.day ?? now));
        const weight =
            (review.has(name) ? 30 : 0) +
            (left.includes(name) ? 20 : 0) +
            (mentioned.has(name) ? 8 : 0) +
            (profile ? 5 : 0) +
            (plan && !closed(plan) ? 3 : 0) +
            Math.min(16, Math.sqrt(gap) * 2);
        actors.push({
            name,
            profile: clean(profile, 340),
            evidence,
            plan,
            reviewed: previousWorld?.reviewed,
            sincePlan,
            weight,
            onstage,
            trail: previousWorld?.trail,
            lastSeen: away?.stamp || scene.时间,
            awayDays: away ? Math.max(0, now - away.day) : 0,
            seenFloor: lastSeen,
        });
    }
    actors.sort(
        (a, b) =>
            b.weight - a.weight ||
            (b.sincePlan ?? b.awayDays) - (a.sincePlan ?? a.awayDays) ||
            b.seenFloor - a.seenFloor
    );
    const canon = [
        reference(route.localPast || route.previous, route.localPast ? 220 : 120),
        reference(eligible, currentPlotLimit),
    ].filter(Boolean);
    // A departure can clear a remote storyline even without an individual plan.
    if (!actors.length && !eligible && !waitingFor.length && !branch && !left.length && !localWorld) return null;
    const recent = events
        .slice(-4)
        .map((e) => ({ kind: e.kind, knownBy: witnesses(e), text: clean(accountText(e), 100) }));
    const schedule = plotCalendar(route, scene);
    const proximity = route.current ? '同一地点' : route.background ? '相关地点' : '无已知联系';
    const arc = (anchor && route.continuation) || arcContext(anchor, canon, prior);
    if (arc && branch) arc.branch = branch;
    if (arc && eligible.cause) arc.cause = eligible.cause;
    const pos = route.nodes.indexOf(eligible);
    const window =
        involved && pos >= 0
            ? route.nodes.slice(pos, pos + 5).map((n) => ({ id: n.code, where: n.where, text: n.text }))
            : null;
    return {
        era,
        scene,
        anchor,
        ...(route.side ? { side: true } : {}),
        ...(window ? { window } : {}),
        ...(waitingFor.length ? { waitingFor, remoteActors: [...scheduled] } : {}),
        ...(arc ? { arc } : {}),
        ...(shared.length ? { shared } : {}),
        proximity,
        recent,
        reasons,
        elapsed,
        returned,
        justLeft: left,
        actors: actors.slice(0, 5).map(({ weight, seenFloor, ...actor }) => ({
            ...actor,
            background: actor.profile ? characterHistory(route, actor.name, world) : undefined,
        })),
        upcoming: waitingFor.length ? null : reference(route.next, 190),
        facts,
        ...(localWorld ? { localWorld: true } : {}),
        canon,
        ...(schedule.length ? { schedule } : {}),
        ongoing: developmentsByThread(prior.filter((w) => w.anchor === anchor))
            .slice(-4)
            .map((x) => x.entry)
            .map(({ subject, progress, condition, basis, signal, details }) => ({
                ...(details?.length && customWorld ? { details: developmentDetails({ details }, template) } : {}),
                subject,
                progress,
                condition,
                basis,
                signal,
            })),
    };
}

// Keep durable event identifiers in SQLite. On the wire a reference belongs
// to exactly one actor even when several actors witnessed the same event.
export function plannerRequest(input) {
    return {
        ...input,
        actors: input.actors.map((actor, i) => {
            const { plan, reviewed, ...rest } = actor;
            const { goal, activity, stage, condition, opportunity } = plan || {};
            const key = reviewed && !actor.onstage ? 'previousPlan' : 'plan';
            return {
                ...rest,
                [key]: plan ? { goal, activity, stage, condition, opportunity } : undefined,
                evidence: actor.evidence.map(({ floor, outcomeFor, quote, ...e }) => ({
                    ...e,
                    ...(quote && quote !== e.text ? { quote } : {}),
                    id: 'A' + (i + 1) + ':' + e.id,
                })),
            };
        }),
    };
}
function resolveActor(actors, row) {
    const name = clean(row?.name, 28);
    const owners = [];
    for (const [i, actor] of actors.entries()) {
        if (name && actor.name !== name) continue;
        const prefix = 'A' + (i + 1) + ':';
        const match = (key) => actor.evidence.find((e) => e.id === key || prefix + e.id === key);
        const basis = match(row?.basis);
        if (basis) owners.push({ actor, basis, resultId: match(row.resultId)?.id });
    }
    if (owners.length === 1) return owners[0];
}
// When one member of a party is still here, allow only the others' own
// actions against this exact step. Never close or skip the disputed step.
function independentAction(plot, input) {
    if (
        plot?.stage !== '推进' ||
        !Array.isArray(plot.actors) ||
        !plot.actors.length ||
        plot.step !== (input.arc?.last?.step ?? 1) ||
        typeof plot.progress !== 'string'
    )
        return false;
    const source = input.arc?.steps[plot.step - 1]?.text;
    if (!source) return false;
    const cast = [...input.waitingFor, ...(input.remoteActors || [])];
    const original = mentionedPeople([], source, cast);
    const active = mentionedPeople([], plot.progress.slice(0, 140), cast);
    return (
        !input.waitingFor.some((n) => active.has(n)) &&
        plot.actors.every((n) => input.remoteActors?.includes(n) && original.has(n) && active.has(n)) &&
        [...active].every((n) => plot.actors.includes(n))
    );
}
export function acceptWorld(raw, input, floor) {
    if (!Array.isArray(raw?.people) || !Array.isArray(raw?.developments)) throw Error('缺少人物或世界动态清单');
    const seen = new Set(),
        people = [],
        developments = [];
    const blocked = input.waitingFor?.length;
    const supportsChange =
        raw.plot?.stage === '改道' &&
        input.shared?.some(
            (e) => e.current && e.id === raw.plot.changedBy && e.actors.some((n) => input.waitingFor?.includes(n))
        );
    const plot =
        !blocked || supportsChange || independentAction(raw.plot, input) ? arcUpdate(raw.plot, input) : undefined;
    // A pronoun in the book may only be resolved in the accepted progress.
    // A confirmed outcome or an actual departure still belongs to the actor.
    const engaged =
        plot && input.proximity === '无已知联系'
            ? mentionedPeople(
                  [],
                  plot.progress,
                  input.actors.map((a) => a.name)
              )
            : new Set();
    let unmatched = 0;
    for (const row of raw.people) {
        const owner = resolveActor(input.actors, row);
        if (!owner) {
            unmatched++;
            continue;
        }
        if (seen.has(owner.actor.name)) continue;
        const { actor, basis, resultId } = owner,
            name = actor.name;
        const update = advance(actor, basis, { ...row, resultId }, floor);
        if (!update || (actor.onstage && !closed(update))) continue;
        if (engaged.has(name) && !closed(update) && !input.justLeft?.includes(name)) continue;
        people.push(update);
        seen.add(name);
        if (people.length === 4) break;
    }
    if (plot) {
        const details = developmentDetails(raw.plot, input.template);
        if (details.length) plot.details = details;
        developments.push(plot);
        seen.add(plot.subject);
    }
    for (const row of raw.developments) {
        if ((blocked || plot || raw.plot) && row?.basis === input.anchor) continue;
        const subject = clean(row?.subject, 36),
            progress = clean(row?.progress);
        const basis = [...input.facts, ...input.canon].find((e) => e.id === row?.basis);
        if (
            !basis ||
            !progress ||
            !subject ||
            seen.has(subject) ||
            (basis.id !== input.anchor && !input.facts.includes(basis))
        )
            continue;
        if (
            input.ongoing?.some(
                (d) =>
                    d.subject === subject &&
                    d.progress === progress &&
                    (d.condition || '') === clean(row.condition, 100)
            )
        )
            continue;
        const signal =
            basis.id === input.anchor && ['相关地点', '同一地点'].includes(input.proximity) ? clean(row.signal) : '';
        const details = developmentDetails(row, input.template);
        developments.push({
            ...(details.length ? { details } : {}),
            subject,
            progress,
            condition: clean(row.condition, 100),
            ...(signal ? { signal } : {}),
            basis: basis.id,
            source: clean(basis.text),
        });
        seen.add(subject);
        if (developments.length === 3) break;
    }
    const revision = revisionFor(input, plot, raw.plot, floor);
    const schedule = scheduleChange(input, plot, revision, raw.plot, floor);
    if (schedule) revision.schedule = schedule;
    return {
        floor,
        ...(input.side ? { side: true } : {}),
        ...(revision || plot?.stage === '改道' ? { revision: revision ?? null } : {}),
        ...(unmatched ? { unmatched } : {}),
        era: input.era,
        through: input.actors.map((a) => a.name),
        anchor: input.anchor,
        ...(input.waitingFor ? { waitingFor: input.waitingFor } : {}),
        time: input.scene.时间 || '',
        reasons: input.reasons,
        people,
        developments,
    };
}

export function currentBranch(route, active, era, events, world, player) {
    const history = worldRecords(active, era);
    // Only retire a passage on the active path. Use the same source and step
    // validation as the planner before applying any branch-specific edits.
    const completed = route.nodes.filter((n) => route.finished?.has(n.code));
    route.finished = new Set();
    for (const node of new Set([route.calendar, route.previous, route.localPast, ...completed])) {
        if (!node) continue;
        const end = history.findLastIndex((w) => w.anchor === node.code);
        const arc = recordedArc(node, history, end);
        if (arc?.last?.stage === '结束' && arc.last.step === arc.steps.length) route.finished.add(node.code);
    }
    return applyBranches(route, history, events, world, player);
}

// Offstage work is a possibility until encountered. It never grants knowledge,
// asserts presence, or changes the saved inventory or the chronology of the novel.
export function worldHints(active, era, state, query, route, world = [], events) {
    const story = worldRecords(active, era),
        history = tracks(story, events, state),
        seen = new Set(),
        hints = [];
    // A visit often takes two turns: name the person, then arrive at the
    // destination. Only follow an unfinished intention with a shared phrase.
    const intent = (
        events ? events.filter((e) => e.floor === active.at(-1)?.floor) : active.at(-1)?.memory?.events || []
    )
        .filter((e) => ['计划', '约定', '离场安排'].includes(e.kind))
        .map(accountText)
        .filter((text) =>
            (text.match(/[\p{L}\d]{4,}/gu) || []).some((word) => {
                for (let i = 0; i + 4 <= word.length; i++) if (query.includes(word.slice(i, i + 4))) return true;
                return false;
            })
        )
        .join(' ');
    const names = state.filter((r) => r.type === '人物').map((r) => r.name);
    for (const w of story) for (const p of w.people) names.push(p.name);
    const mentioned = mentionedPeople(world, query, names);
    const intended = intent ? mentionedPeople(world, intent, names) : new Set();
    const parallel = offstageRoute(route, story, state, world);
    const { scheduled } = distantCast(parallel, state, world, sceneOf(state), story);
    const visit = journeyHints(
        story,
        parallel,
        state,
        events,
        world,
        new Set([...mentioned, ...intended]),
        scheduled
    );
    hints.push(...visit.hints);
    for (const name of visit.routed) seen.add(name);
    for (const w of story.slice().reverse()) {
        for (const p of w.people) {
            if (scheduled.has(p.name) || seen.has(p.name) || history.get(p.name)?.plan !== p || closed(p)) continue;
            seen.add(p.name);
            if (!mentioned.has(p.name) && !intended.has(p.name) && present(state, p.name) !== '是') continue;
            const newer = state.some(
                (r) =>
                    r.type === '人物' &&
                    r.name === p.name &&
                    r.floor > w.floor &&
                    ['目标', '状态', '在场'].includes(r.field)
            );
            if (!newer) {
                const hint =
                    p.origin && p.opportunity
                        ? '可能看到 ' + p.opportunity
                        : p.activity + (p.opportunity ? '；可能的线索 ' + p.opportunity : '');
                if (p.stage !== '待印证' || p.opportunity) hints.push(p.name + ' · ' + hint);
            }
        }
        if (w === story.at(-1) && w.anchor === (route?.calendar?.code || '')) {
            for (const d of w.developments) {
                if (w.anchor && d.basis === w.anchor) {
                    // Local cues belong to the next generation. Later turns use
                    // observed events, while the planner retains the ongoing arc.
                    if (
                        (route?.background || route?.current) &&
                        d.signal &&
                        w.floor === active.at(-1)?.delta?.world?.floor
                    )
                        hints.unshift('当地可察觉的线索 · ' + d.signal);
                    continue;
                }
                const subjectPeople = mentionedPeople(world, d.subject, names);
                const related = state.some(
                    (r) =>
                        r.type === '人物' &&
                        r.name?.length > 1 &&
                        subjectPeople.has(r.name) &&
                        (mentioned.has(r.name) || (r.field === '在场' && r.value === '是'))
                );
                if (!related && !query.includes(d.subject) && !sceneOf(state).地点?.includes(d.subject)) continue;
                hints.push(d.subject + ' · ' + d.progress + (d.condition ? '（条件 ' + d.condition + '）' : ''));
            }
        }
    }
    return hints.slice(0, 3);
}
