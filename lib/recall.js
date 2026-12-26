import { plotEvents, entryInfo, sourceHints, sourceMarks } from './library.js';
import { nameMentioned, memoryNames } from './focus.js';
import { eventLinks, associatedEvents } from './memory-links.js';
import { storyOnPath } from './schedule.js';
import { reunions } from './shared.js';
import { witnesses } from './continuity.js';
import { bookPowers, powerIndex } from './soul-skills.js';
import { bookGender } from './appearance.js';
import { injectionText } from './packing.js';
import { directReferences, locateStory, sceneOf, sceneWindow } from './timeline.js';
import { sceneCast } from './plot-scene.js';

import { terms, rank } from './memory-rank.js';
import { playerLabel } from './player-memory.js';
import { recordTime, eventContext, directoryPreview } from './memory-evidence.js';
export { materialize } from './memory-render.js';
export { rank, rankInBackground } from './memory-rank.js';
export { eventCalendar } from './event-calendar.js';

// Keep only the parts of the player's subject that belong to this event.
// Separating the pairs also prevents invented matches across word boundaries.
export function plotCues(subject, text, corpus) {
    const label = text.toLowerCase();
    const words = terms(subject);
    const cues = words.filter((w) => label.includes(w));
    if (!corpus || !cues.length) return cues;
    // A longer turn has more chances to overlap the outline by accident.
    // A cue should identify a small subset of the volume, even on long turns.
    const limit = Math.max(1, corpus.length / (4 * words.length));
    return cues.filter((cue) => {
        let count = 0;
        for (const n of corpus) if (n.text.includes(cue) && ++count > limit) return false;
        return true;
    });
}

function characterEditions(book) {
    const entries = Object.entries(book?.entries || {});
    // Select one edition before building either the search index or appearance list.
    // Enabled entries win. When the whole book is dormant, use the base edition.
    const editions = new Map();
    for (const [idx, e] of entries) {
        if (!e?.content || e.constant || !/^D[1-4]\|人物·/.test(e.comment)) continue;
        const base = e.comment.replace(/[（(]女[）)]$/, '');
        const priority = (e.disable || e.enabled === false ? 0 : 2) + Number(e.comment === base);
        if (!editions.has(base) || priority > editions.get(base).priority) editions.set(base, { idx, priority });
    }
    return { entries, editions };
}
// The sheet uses the active cast. The searchable catalog spans the book.
export function bookContext(book, era, includeOff = false, embedded) {
    const source = book || embedded;
    const selection = characterEditions(source);
    const world = book ? worldRows(book, era, includeOff, selection) : [];
    const profiles = powerIndex(world);
    if (!book || !includeOff)
        for (const [label, { idx }] of selection.editions) {
            if (!label.startsWith(era + '|人物·')) continue;
            const name = label.match(/\|人物·([^\s（(]+)/u)?.[1];
            if (!name || profiles.has(name)) continue;
            const gender = bookGender(source.entries[idx].content);
            if (gender) profiles.set(name, { gender });
        }
    return { world, profiles };
}
export function worldRows(book, era, includeOff = false, { entries, editions } = characterEditions(book)) {
    const out = [];
    for (const [idx, e] of entries) {
        if (
            typeof e?.content !== 'string' ||
            !e.content.trim() ||
            (!includeOff && (e.disable || e.enabled === false))
        )
            continue;
        const info = entryInfo(e),
            title = info.name || info.title;
        const selected = editions.get(title.replace(/[（(]女[）)]$/, ''));
        if (selected && selected.idx !== idx) continue;
        const source = info.era;
        const control =
            /^(?:D[1-4](?:·神界)?|COMMON|00)\|(?:主线事件节点总表|核心机制|角色扮演指令|【机制】|蝴蝶效应·参与者介入规则)/u.test(
                title
            );
        const plot = title.match(/^(D[1-4](?:·神界)?)\|剧情\|(\d+)\|/);
        const foreign = !!source && source !== era;
        const keys = info.keys;
        const label = (
            title +
            ' ' +
            keys
                .filter((k) => !title.includes(k))
                .slice(0, 7)
                .join(' ')
        )
            .trim()
            .slice(0, 112);
        const nodes = plot ? plotEvents(e.content) : [];
        const matches = keys.filter((k) => typeof k === 'string' && k.length >= 2 && k.length <= 32);
        // Venue and faction profiles in the four-era book combine an introduction
        // with retrospective plot paragraphs. The timeline owns those events.
        const body = /^D[1-4](?:·神界)?\|(?:地点|组织)·/u.test(title)
            ? e.content.trim().split(/\r?\n\s*\r?\n/u, 1)[0]
            : e.content;
        const powers = bookPowers(e);
        out.push({
            id: 'W' + idx,
            label,
            foreign,
            matches,
            plot: plot ? plot[1] + '·' + plot[2] : '',
            nodes,
            body,
            ...(e.storyPersonal ? { personal: true } : {}),
            title: info.title,
            section: source,
            category: info.kind,
            control,
            fullText: e.content,
            ...(powers ? { powers } : {}),
        });
    }
    return out;
}
// Budget the selectable index before spending anything on previews. An event
// that misses direct admission must still be eligible for the archive.
// Match short titles independently from long narration. In long games the same
// few names and places occur in nearly every sentence and swamp old topics.
function personalHistory(rows, query, roster) {
    const named = new Set();
    const involved = (row) => [...row.people, ...witnesses(row)];
    for (const row of rows)
        for (const name of involved(row)) {
            if (name.length >= 2 && query.includes(name)) named.add(name);
        }
    const actors = named.size ? named : new Set(roster);
    if (!actors.size) return [];
    const titles = rows
        .filter((row) => involved(row).some((n) => actors.has(n)))
        .map((row) => ({ row, label: row.title, floor: row.floor }));
    const direct = rank(titles, query, true).filter((x) => x.score > 0);
    // Related headings can supply a missing synonym without adding those
    // headings to the main model's context. Interleave the two orderings.
    const cues = direct
        .filter((x) => x.pairs)
        .slice(0, 5)
        .map((x) => x.row.label);
    const related = cues.length ? rank(titles, query + ' ' + cues.join(' '), true) : [];
    const result = new Set();
    for (let i = 0; i < 24; i++) {
        for (const match of [direct[i], related[i]]) if (match?.pairs) result.add(match.row.row);
    }
    return result;
}

function directoryFor(selected, rankedEvents, clues, history, limit = 4200, asOf) {
    const byId = new Map(),
        slots = [];
    let free = limit;
    function admit(row, heading, preview = '', reserve = 0) {
        const line = row.id + ' ' + heading;
        if (line.length + 1 > free - reserve) return;
        slots.push({ line, preview });
        byId.set(row.id, row);
        free -= line.length + 1;
    }
    const reserve = Math.min(
        Math.floor(limit / 5),
        new Set(rankedEvents.map((x) => Math.floor(x.row.floor / 20))).size * 96
    );
    for (const r of selected) {
        if (r.passage) {
            admit(
                r,
                (r.semantic
                    ? '语义相似，核对是否相关 · '
                    : r.signal
                      ? '动作联想，核对是否相关 · '
                      : r.background
                        ? '上轮联想，核对是否相关 · '
                        : '') +
                    (r.playerSource ? playerLabel(r) : '旧楼原话 #' + r.floor) +
                    ' ' +
                    injectionText(r.quote).replace(/\s+/gu, ' '),
                '',
                reserve
            );
        } else if (r.id.startsWith('E')) {
            admit(
                r,
                eventContext(r, undefined, asOf),
                injectionText(directoryPreview(r)).replace(/\s+/gu, ' '),
                reserve
            );
        } else if (r.plot && !r.foreign) {
            const best = clues.filter((t) => t.chapter === r);
            const nodes = [...new Map([...best, ...r.nodes].map((t) => [t.node, t])).values()];
            const cue = (t) => t.node + '.' + t.where + ' ' + t.text.slice(0, 19);
            admit(
                r,
                [r.label.split(' ')[0], ...nodes.slice(0, 2).map(cue)].join(' '),
                nodes.slice(2).map(cue).join(' '),
                reserve
            );
        } else {
            const [title, ...keys] = r.label.split(' ');
            admit(r, (r.foreign ? '资料参考 ' : '') + title, [...keys, r.excerpt].filter(Boolean).join(' '), reserve);
        }
    }
    const groupSpace = reserve;
    const omitted = selected.length - byId.size;
    const short = (row) =>
        [row.kind, row.title, (row.people || []).join('、'), row.recordedAt && '记录于' + recordTime(row, asOf)]
            .filter(Boolean)
            .join(' ');
    const previewReserve = Math.floor(limit * 0.18);
    for (const row of history) {
        if (!byId.has(row.id)) admit(row, short(row), '', previewReserve + groupSpace);
    }
    for (const { row, score } of rankedEvents) {
        if (!score) break;
        if (!byId.has(row.id)) admit(row, short(row), '', previewReserve + groupSpace);
    }
    const groups = new Map();
    // Reuse the global intent ranking. Recent scene words used to displace
    // the requested event when each archive was ranked in isolation.
    for (const x of rankedEvents) {
        const e = x.row;
        if (byId.has(e.id)) continue;
        const k = Math.floor(e.floor / 20);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(x);
    }
    const archive = Array.from(groups, ([k, ranked]) => {
        const group = ranked.map((x) => x.row);
        return {
            id: 'C' + k,
            group,
            score: ranked[0].score,
            floor: k * 20,
            label: group
                .map((e) => e.title)
                .join('/')
                .slice(0, 84),
        };
    }).sort((a, b) => b.score - a.score || b.floor - a.floor);
    // Keep room for direct source excerpts even in a large archive.
    const room = Math.min(Math.max(0, free - previewReserve), groupSpace);
    const share = archive.length ? Math.floor(room / archive.length) : 0;
    for (const g of archive) {
        const length = share - g.id.length - 2;
        if (length > 0) admit(g, g.label.slice(0, length), '', previewReserve);
        else admit(g, g.label);
    }
    const directory = slots.map((s) => {
        if (!s.preview || free < 2) return s.line;
        const extra = s.preview.slice(0, Math.min(free - 1, 156 - s.line.length));
        if (!extra || s.line.length >= 156) return s.line;
        free -= extra.length + 1;
        return s.line + ' ' + extra;
    });
    return { byId, directory, omitted: omitted + archive.filter((g) => !byId.has(g.id)).length };
}
export function eventIndex(events, query, { names = memoryNames(), passages = [], previousExchange = '' } = {}) {
    const { text, matches } = names.expand(query);
    const rows = events
        .filter((e) => !e.inactive)
        .map((e) => {
            const people = (e.people || []).map(names.resolve);
            const alternate = people.filter((n) => !e.people.includes(n));
            return { ...e, label: [eventContext(e), e.summary, e.quote, ...alternate].join(' ') };
        });
    // Imported records can put places in the same list as actors. Retain
    // the expanded location for lookup, but keep it out of personal history.
    const places = new Set(rows.map((e) => e.place).filter(Boolean));
    const mentioned = names.mentioned(query);
    const leads = new Set([...mentioned].filter((n) => !places.has(n)));
    const locationAlias = matches.some(([, name]) => places.has(name));
    const intent = locationAlias ? [...leads, query].join(' ') : text;
    let background = '';
    if (!mentioned.size && previousExchange) {
        const topic = names.expand(previousExchange);
        for (const who of names.mentioned(previousExchange)) {
            if (places.has(who)) continue;
            leads.add(who);
            if (leads.size >= 4) break;
        }
        // Only the local selector uses the previous exchange to locate people.
        // Never rewrite the player's query, the live scene, or an external request.
        if (leads.size) {
            background = topic.text;
            for (const pair of topic.matches) if (leads.has(pair[1])) matches.push(pair);
        }
    }
    return {
        rows,
        ranked: rank(rows, intent, true),
        text,
        intent,
        matches,
        passages,
        links: eventLinks(events),
        names,
        leads,
        background,
    };
}
// Query the book independently of the live timeline. A reference can explain
// a different version of a person or an event without moving the scene.
function searchReferences(world, query, state) {
    const requested = sourceHints(query),
        groups = new Map(),
        chosen = [],
        excluded = new Set();
    for (const r of world) {
        if (r.category !== '人物') continue;
        const name = r.title.replace(/[（(]女[）)]$/u, '');
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(r);
    }
    const names = [...groups.keys()].filter((name) => query.includes(name));
    for (const [name, variants] of groups) {
        const mentioned = nameMentioned(query, name, names);
        if (!mentioned && query.includes(name)) {
            for (const r of variants) excluded.add(r);
            continue;
        }
        // A keyword can occur in only one edition (e.g. a later alias).
        // Keep other editions searchable by their text until a person is actually identified.
        const matching = variants
            .flatMap((r) => r.matches.filter((k) => query.includes(k)).map((key) => ({ r, key })))
            .sort((a, b) => b.key.length - a.key.length);
        const keyword = matching[0]?.key;
        if (!mentioned && !keyword) continue;
        const wanted = requested(mentioned ? name : keyword);
        const explicit = variants.filter((r) => wanted.includes(r.section));
        const keyed = matching.filter((m) => m.key === keyword).map((m) => m.r);
        const local = variants.filter((r) => !r.foreign);
        const spirit =
            mentioned && state.find((s) => s.type === '人物' && s.name === name && s.field === '武魂')?.value;
        const confirmed = spirit ? variants.filter((r) => r.powers?.spirit === spirit) : [];
        const preferred = explicit.length
            ? explicit
            : !mentioned
              ? keyed
              : local.length
                ? local
                : confirmed.length === 1
                  ? confirmed
                  : [];
        if (preferred.length) for (const r of variants) if (!preferred.includes(r)) excluded.add(r);
        if (mentioned) {
            const targets = explicit.length ? explicit : preferred.length ? preferred : variants;
            if (explicit.length || (targets.length === 1 && targets[0].foreign))
                for (const r of targets) chosen.push({ r, focus: name });
        }
    }
    const available = world.filter((r) => !excluded.has(r) && !r.control);
    const hits = [];
    if (query.trim()) {
        // Search text and keywords, even if the title does not contain the query.
        const docs = available
            .filter((r) => r.fullText && (!r.plot || r.foreign))
            .map((r) => ({
                row: r,
                label: [r.label, ...r.matches, r.fullText].join(' '),
            }));
        const words = terms(query);
        const topic = terms(names.reduce((text, name) => text.replaceAll(name, ' '), query));
        for (const { row: doc, score, hits: matches } of rank(docs, query)) {
            if (!score) break;
            const r = doc.row;
            const exact = r.title.length > 1 && query.includes(r.title);
            const keyword = r.matches.find((k) => query.includes(k));
            const requestedSource = requested(exact ? r.title : keyword).includes(r.section);
            if (!exact && !keyword && matches.length < 2 && words.length > 1) continue;
            // A cast member's name alone is not a request for every chapter that mentions them.
            if (
                r.foreign &&
                r.plot &&
                !exact &&
                !requestedSource &&
                names.length &&
                !topic.some((w) => r.fullText.includes(w))
            )
                continue;
            const pos = r.fullText.toLowerCase().indexOf(words[matches[0]]);
            const excerpt = pos < 0 ? '' : r.fullText.slice(Math.max(0, pos - 24), pos + 60);
            hits.push({
                row: { ...r, excerpt },
                weight: score + (exact ? 20 : keyword ? 6 : 0) + (requestedSource ? 10 : r.foreign ? 0 : 4),
            });
        }
        hits.sort((a, b) => b.weight - a.weight);
    }
    return { available, chosen, hits: hits.slice(0, 10).map((x) => x.row), requested };
}
export function turnTimeline(world, history, events, player, facts, query, last, resolveScene) {
    const original = world;
    world = storyOnPath(world, history, events, player);
    const { preview, transition } = sceneWindow(facts, query, world);
    const route = locateStory(world, preview, preview === facts ? last : '', history, query, resolveScene);
    if (transition) route.transition = transition;
    // Actor and venue names identify the cast and location, not the
    // action. Keep them for ordinary memory/lore, apart from the plot cue.
    const names = world
        .filter((r) => r.category === '人物')
        .map((r) => r.title.replace(/[（(]女[）)]$/u, ''))
        .filter((name) => name && (query.includes(name) || preview.阶段?.includes(name)));
    const places = [facts.地点, preview.地点].flatMap((s) => s?.split('·') || []).filter(Boolean);
    const strip = (text, words) =>
        words.sort((a, b) => b.length - a.length).reduce((s, w) => s.replaceAll(w, ' '), text);
    const topic = strip(query, names);
    const calendarStage = strip(preview.阶段 || '', names);
    const subject = strip(topic, places);
    // A narrated arrival with a participant is itself an action. The
    // destination must end the turn; an errand there has its own subject.
    const destination = route.transition?.site?.split('·').at(-1);
    const arriving =
        destination && query.replace(/[。！.\s]+$/u, '').endsWith(destination)
            ? names.filter((name) => name.length >= 2 && query.includes(name))
            : [];
    // An in-progress scene survives a short reply. Do not carry the
    // previous turn's evidence across a move, a time skip or a side trip.
    const prior = preview === facts ? history.at(-1) : null;
    const ongoing =
        prior &&
        !prior.side &&
        prior.anchor === route.current?.code &&
        prior.developments?.some(
            (d) =>
                d.basis === prior.anchor &&
                d.stage !== '结束' &&
                d.stage !== '改道' &&
                (!d.step || route.progress?.last.step === d.step)
        );
    const recent = preview === facts ? last.slice(-420) : '';
    return { world, original, preview, route, subject, topic, query, arriving, ongoing, recent, calendarStage };
}
export function candidates(
    events,
    world,
    query,
    last,
    state,
    directoryLimit,
    source = eventIndex(events, query),
    extra = [],
    player,
    history = [],
    timeline
) {
    const prepared = timeline || turnTimeline(world, history, events, player, sceneOf(state), query, last);
    const { preview, route, covered } = prepared;
    const reference =
        /查阅|查找|(?:^|[，。！？\s])查|讲述|讲讲|说说原著|原著(?:里|中|的|剧情)|回顾|复述|介绍一下/u.test(query);
    const scripted = !!prepared.scripted && !reference;
    world = prepared.world;
    const { rows, ranked } = source;
    const intent = source.intent || source.text || query;
    const links = source.links || eventLinks(events);
    const seen = new Map();
    // The timeline owns its nearby entries. A duplicate W pick should
    // never crowd out an older memory or a distant reference.
    const add = (r) => {
        if (covered?.has(r.id)) return;
        if (r.plot && (prepared.cardOwned || prepared.reading || (scripted && !prepared.pastReferences?.has(r.id)))) return;
        seen.set(r.id, r);
    };
    const anchor = state.find((s) => s.field === '剧情编号')?.value?.split('#')[0];
    const plots = world.filter((r) => r.plot && !r.foreign && !covered?.has(r.id));
    const scene = state
        .filter((s) => s.type === '场景' && ['时间', '地点', '阶段'].includes(s.field))
        .map((s) => s.value)
        .join(' ');
    // Rank nodes using their full contents locally. The model only needs headings, time and place.
    const nearby = scene + ' ' + last.slice(0, 110) + ' ' + last.slice(-210);
    const best = (list, q, n) =>
        rank(list, q)
            .filter((x) => x.score > 0)
            .slice(0, n)
            .map((x) => x.row);
    const nodes = covered?.size ? route.nodes.filter((n) => !covered.has(n.chapter.id)) : route.nodes;
    const current = route.current || route.background;
    world = sceneCast(world, route.current, state);
    const { available, chosen, hits, requested } = searchReferences(world, query, state);
    const catalog = available.filter((r) => !r.plot);
    const setting = catalog.filter((r) => !r.foreign);
    const direct = [...chosen, ...directReferences(catalog, query, preview.地点 || '', requested)];
    if (current) add(current.chapter);
    for (const candidate of route.nearest || []) add(candidate.chapter);
    for (const hit of direct) add(hit.r);
    // Explicitly mentioned sites get a directory slot before ambient scene
    // matches. This affects discoverability only, never the current timeline.
    const mentioned = nodes.filter((t) =>
        t.where
            .split('·')
            .slice(1)
            .some((site) => site.length >= 3 && query.includes(site))
    );
    const clues = [
        ...best(mentioned, query, 3),
        ...best(nodes, query, 3),
        ...(route.nearest || []),
        ...best(nodes, nearby, 5),
    ];
    const chapters = [...new Set(clues.map((t) => t.chapter))];
    for (const r of rows.slice(-3)) add(r);
    // Build a separate route for a named person's last commitments. The user
    // need not remember the object or the exact wording of the promise.
    const shared = reunions(events, world, intent, state, player);
    const commitments = new Map();
    for (const e of rows) {
        if (!['约定', '计划', '离场安排'].includes(e.kind)) continue;
        for (const name of e.people) {
            if (name.length >= 2 && intent.includes(name)) commitments.set(name + '|' + e.kind, e);
        }
    }
    const personal = [...new Set(commitments.values())].sort((a, b) => b.floor - a.floor).slice(0, 6);
    const relevant = new Set(personal);
    // Local commitments and direct matches survive even if a semantic service is noisy.
    const byEvent = new Map(rows.map((e) => [e.id, e]));
    for (const { row, score } of ranked.slice(0, 4)) if (score) relevant.add(row);
    for (const id of extra.slice(0, 8)) if (byEvent.has(id)) relevant.add(byEvent.get(id));
    for (const { row: e, score } of ranked) {
        if (!score) break;
        if (relevant.size >= 12) break;
        relevant.add(e);
    }
    const passages = source.passages || [];
    for (const passage of passages.slice(0, 2)) add(passage);
    const primary = [...relevant];
    const leads = source.leads || new Set();
    const actorRank = source.background ? rank(rows, intent + ' ' + source.background, true) : ranked;
    // A local match from a short title helps when the full event contains a
    // crowded cast. Keep this separate from the full-text and vector rankings.
    const headings = leads.size ? personalHistory(rows, source.background || intent, []) : new Set();
    const alternatives = associatedEvents(rows, actorRank, extra, links, leads, source.names?.resolve);
    for (const e of primary.slice(0, 4)) add(e);
    if (source.background) for (const hit of actorRank.slice(0, 3)) if (hit.pairs) add(hit.row);
    for (const e of [...headings].slice(0, 3)) add(e);
    if (leads.size) for (const e of alternatives.slice(0, source.background ? 12 : 6)) add(e);
    for (const e of primary) add(e);
    for (const passage of passages.slice(2)) add(passage);
    for (const r of hits) if (!seen.has(r.id)) add(r);
    for (const r of best(setting, query, 10)) add(r);
    if (anchor) plots.filter((r) => r.plot === anchor).forEach(add);
    for (const r of chapters.slice(0, 5)) add(r);
    for (const r of best(setting, nearby, 9)) add(r);
    for (const r of best(rows, nearby, 5)) add(r);
    for (const e of alternatives) add(e);
    // Preserve a route to material with no literal keyword match.
    if (setting.length <= 12) setting.forEach(add);
    if (plots.length <= 3) plots.forEach(add);
    const roster = state
        .filter((s) => s.type === '人物' && s.field === '在场' && s.value === '是')
        .map((s) => s.name);
    // Nearby passages have their own writer slot. A W pick must not
    // reintroduce a synopsis alongside the corresponding original.
    const catalogRows = [...seen.values()];
    const historyRows = headings.size ? headings : personalHistory(rows, intent, roster);
    const menu = directoryFor(
        catalogRows,
        ranked,
        current ? [current, ...clues] : clues,
        historyRows,
        directoryLimit,
        preview.时间
    );
    const pin = current && !prepared.cardOwned && !scripted && !prepared.reading ? { id: current.chapter.id, node: current.node } : null;
    const people = setting
        .filter((r) => !r.foreign && r.label.includes('|人物·'))
        .flatMap((r) => {
            const name = r.label.match(/\|人物·([^\s（]+)/)?.[1];
            if (!name || name.length < 2) return [];
            const weight = query.includes(name)
                ? 4
                : last.includes(name)
                  ? 3
                  : roster.includes(name)
                    ? 2
                    : current?.text.includes(name)
                      ? 1
                      : 0;
            if (!weight) return [];
            const appearance = r.body.match(/^\s*外貌[：:]\s*(.+)$/m)?.[1]?.slice(0, 600);
            if (!appearance || state.some((s) => s.name === name && s.field === '面容')) return [];
            return [{ name, weight, appearance }];
        })
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 6);
    const [first, second] = ranked;
    const local =
        first?.pairs >= 3 && first.score > (second?.score || 0) * 1.5 && menu.byId.has(first.row.id)
            ? [{ id: first.row.id, original: true }]
            : [];
    const sources = [];
    if (prepared.reading) {
        const editions = new Set(sourceMarks(query).map((m) => m.code));
        // Talking about today's events is ordinary recall. Search across
        // chapters only for a book request or an actual event keyword.
        const research = reference && (editions.size > 0 || /原著|原文|小说|剧情|查阅/u.test(query));
        const include = (r) => (editions.size ? editions.has(r.section) : !r.foreign || research);
        const topic = (reference ? prepared.topic : prepared.subject) ?? query;
        const searchable = (reference ? world.filter((r) => r.plot) : plots).filter(include);
        // Prefer an event's full name over a shorter key for its venue.
        const keys = searchable.flatMap((chapter) =>
            chapter.matches.filter((k) => k.length >= 3 && topic.includes(k)).map((word) => ({ chapter, word }))
        );
        const keyed = [
            ...new Set(
                keys
                    .filter(
                        (k) => !keys.some((other) => other.word.length > k.word.length && other.word.includes(k.word))
                    )
                    .map((k) => k.chapter)
            ),
        ];
        // The chapter heading often names one scene out of a dozen. It
        // can locate the chapter but cannot make every member a match.
        const options = (research && !keyed.length ? searchable : keyed).flatMap((chapter) =>
            chapter.nodes.map((node) => ({ chapter, node, label: node.label }))
        );
        const coveredTerms = new Set(),
            used = new Set();
        for (const { row, score } of rank(options, query)) {
            if (!score || sources.length === (reference ? 4 : 1)) break;
            if (used.has(row.chapter.id)) continue;
            const cues = plotCues(topic, row.label);
            if (cues.filter((w) => !coveredTerms.has(w)).length < 2) continue;
            for (const w of cues) coveredTerms.add(w);
            used.add(row.chapter.id);
            sources.push({ chapter: row.chapter, node: row.node, role: '另处资料', lookup: reference, cues });
        }
    }
    return {
        ...menu,
        pin,
        people,
        local,
        events,
        links,
        intent,
        roster,
        route,
        covered,
        scene: preview,
        shared,
        player,
        reference,
        scripted,
        profiles: setting,
        reading: prepared.reading,
        sources,
        asOf: preview.时间,
        direct: direct.map(({ r, focus }) => ({ id: r.id, focus })),
    };
}
export { followup } from './recall-picks.js';
