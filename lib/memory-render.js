import { volumeName, sourceHints } from './library.js';
import { compile } from './mira.js';
import { quoteStart } from './source-address.js';
import { combinedPicks } from './recall-picks.js';
import { playerLabel, validPlayer } from './player-memory.js';
import { endpoints, evidenceContext } from './memory-links.js';
import { coveredContacts, playerIdentity, participants } from './shared.js';
import { witnesses, opinions } from './continuity.js';
import { segments, storyText } from './ledger.js';
import { injectionText } from './packing.js';
import { localPrelude, plotText } from './timeline.js';
import { terms, rank } from './memory-rank.js';
import {
    verifiedEvent,
    recordTime,
    eventContext,
    passageContext,
    excludedParts,
    passageOrigin,
    knowledge,
    correctionText,
    pairPicks,
    annotation,
} from './memory-evidence.js';

// A promise may outlive the circumstances in which it was made. Retrieve
// subsequent evidence without inferring completion from similarity alone.
function laterEvidence(source, events, query, player) {
    if (source.inactive || source.clarification) return [];
    // A selected two-person promise already identifies the partner. The player
    // may have used a title or pronoun, and the original log may call them 你.
    const me = playerIdentity(player);
    const partner = source.people.length === 2 && participants(source, me)[0];
    const names = partner ? [partner] : source.people.filter((n) => n.length >= 2 && query.includes(n));
    if (!names.length) return [];
    const topic = (e) =>
        e.people.reduce(
            (t, name) => (name.length >= 2 ? t.replaceAll(name, ' ') : t),
            [e.title, e.summary, e.quote].join(' ')
        );
    const related = events
        .filter((e) => {
            if (e.floor <= source.floor || e.inactive || e.clarification || !['亲历', '回忆'].includes(e.kind))
                return false;
            if (!names.every((name) => e.people.includes(name))) return false;
            if (!partner) return true;
            if (e.kind === '亲历') return participants(e, me).includes(partner);
            return e.people.some(me) && witnesses(e).some(me);
        })
        .map((e) => ({ ...e, label: topic(e) }));
    const ranked = rank(related, topic(source)).filter((x) => x.pairs >= 2);
    const recollection = ranked.find((x) => x.row.kind === '回忆')?.row;
    // An event after the recollection cannot be the event it describes.
    const linked =
        recollection?.priorQuote &&
        related.find(
            (e) =>
                e.kind === '亲历' &&
                e.floor < recollection.floor &&
                e.id === recollection.priorId &&
                e.quote === recollection.priorQuote
        );
    const firsthand =
        linked ||
        ranked.find((x) => x.row.kind === '亲历' && (!recollection || x.row.floor <= recollection.floor))?.row;
    return [firsthand, recollection].filter(Boolean);
}
// When only the subject was named, both reports must identify the same
// source in their titles, and the later quotation must confirm the topic.
function latestReport(source, events, query, player) {
    if (source.kind !== '听闻' || source.clarification) return;
    const me = playerIdentity(player);
    const known = (source.people || []).filter((n) => n.length >= 2 && !me(n) && witnesses(source).includes(n));
    const named = known.filter((n) => query.includes(n));
    const implied = !named.length;
    const speakers = implied ? known.filter((n) => source.title.includes(n)) : named;
    if (!speakers.length || (implied && (speakers.length !== 1 || !witnesses(source).some(me)))) return;
    const text = known.reduce((s, n) => s.replaceAll(n, ' '), source.title + ' ' + (source.summary || ''));
    const topics = new Set();
    for (const word of text.match(/[\p{L}\d]{4,}/gu) || []) {
        for (let i = 0; i <= word.length - 4; i++) {
            const part = word.slice(i, i + 4);
            if (query.includes(part) && !source.place?.includes(part)) topics.add(part);
        }
    }
    if (!topics.size) return;
    return events.findLast((e) => {
        if (e.floor <= source.floor || e.kind !== '听闻' || e.inactive || e.clarification) return false;
        if (!speakers.every((n) => e.people.includes(n) && witnesses(e).includes(n))) return false;
        if (implied && (!witnesses(e).some(me) || !e.title.includes(speakers[0]))) return false;
        for (const topic of topics) {
            if (e.quote?.includes(topic) || (!implied && e.title.includes(topic))) return true;
        }
        return false;
    });
}
// The request, attempt and outcome of a witnessed action can occupy
// separate entries. Follow only a contiguous scene with the same witnesses,
// and only when the selected topic also occurs in its later evidence.
function episodeTail(source, events, focus) {
    if (source.kind !== '亲历' || source.inactive || source.clarification || !source.recordedAt || !source.place)
        return [];
    const people = source.people?.filter((name) => witnesses(source).includes(name)) || [];
    if (people.length < 2) return [];
    const topic = (text) => people.reduce((s, name) => s.replaceAll(name, ' '), text);
    const needle = topic([source.title, source.summary, focus].join(' '));
    const start = events.findIndex((e) => e.id === source.id);
    if (start < 0) return [];
    const next = [];
    for (let i = start + 1; i < events.length; i++) {
        const e = events[i];
        if (e.recordedAt !== source.recordedAt || e.place !== source.place) break;
        if (e.kind !== '亲历' || e.inactive || e.clarification || !e.quote) continue;
        if (!people.every((n) => e.people?.includes(n) && witnesses(e).includes(n))) break;
        next.push({ e, label: topic([e.title, e.summary, e.quote].join(' ')) });
    }
    const matches = rank(next, needle)
        .filter((t) => t.pairs >= 2)
        .slice(0, 2)
        .map((t) => t.row);
    if (!matches.length) return [];
    // An intervening action often uses the terms of the preparation
    // rather than those of the initial request or the final verdict.
    const first = Math.min(...matches.map((row) => next.indexOf(row)));
    const bridge = rank(
        next.slice(first + 1).filter((row) => !matches.includes(row)),
        next[first].label
    ).find((t) => t.pairs >= 4);
    if (bridge) matches.push(bridge.row);
    return matches.map((row) => row.e);
}
function relatedEvidence(source, index, query, focus) {
    const events = index.events || [];
    const after = source.kind === '约定' ? laterEvidence(source, events, query, index.player) : [];
    const report = events.findLast(
        (e) =>
            e.kind === '听闻' &&
            e.floor > source.floor &&
            e.priorId === source.id &&
            e.priorQuote === source.quote &&
            witnesses(e).some(
                (n) => !witnesses(source).includes(n) && (query.includes(n) || index.roster?.includes(n))
            )
    );
    return [
        report,
        latestReport(source, events, query, index.player),
        ...after,
        ...episodeTail(source, events, focus),
    ].filter(Boolean);
}
function originText(row, roster, asOf) {
    const time = recordTime(row, asOf) || '未记录';
    const place = row.place || '未注明';
    const people = (row.people || []).join('、') || '未注明';
    return (
        '[#' +
        row.floor +
        ' 初始来源 ' +
        row.kind +
        ' 原时间 ' +
        time +
        ' 地点 ' +
        place +
        ' 人物 ' +
        people +
        ' ' +
        knowledge(row, roster) +
        '] ' +
        row.title +
        (row.quote.includes(row.summary) && !row.manual
            ? '：' + row.quote
            : '\n' + annotation(row) + '原文 ' + row.quote)
    );
}
// Never cross a neighbouring event's quotation when restoring the
// surrounding prose. For edited segments keep only the verified citation.
function excerptFor(row, part, nearby, blocked) {
    if (blocked.has(row.floor + '-' + row.part)) return row.quote;
    const pos = quoteStart(row, part);
    if (pos < 0 || (row.offset == null && pos !== part.lastIndexOf(row.quote))) return row.quote;
    const end = pos + row.quote.length;
    let left = Math.max(0, pos - 160),
        right = Math.min(part.length, end + 130);
    if (row.withinLine) {
        left = Math.max(left, part.lastIndexOf('\n', pos - 1) + 1);
        const newline = part.indexOf('\n', end);
        if (newline >= 0) right = Math.min(right, newline);
    }
    for (const other of nearby || []) {
        if (!other.quote || other.id === row.id || other.part !== row.part) continue;
        const at = part.indexOf(other.quote);
        if (at < 0) continue;
        if (at + other.quote.length <= pos) left = Math.max(left, at + other.quote.length);
        if (at >= end) right = Math.min(right, at);
    }
    if (left > 0 && !/[。？！\n]/u.test(part[left - 1])) {
        const boundary = part.slice(left, pos).search(/[。！？\n]/u);
        if (boundary >= 0) left += boundary + 1;
    }
    const tail = part.slice(end, right),
        cut = Math.max(...['。', '！', '？', '\n'].map((c) => tail.lastIndexOf(c)));
    if (cut >= 0) right = end + cut + 1;
    return part.slice(left, right).trim();
}
export function materialize(answer, index, chat, query, limit = 3400, refs = null) {
    const accepted = combinedPicks(answer);
    // Optional refs receives {id,quote,text} only for event lines that survive the limit.
    const rows = [],
        tracked = Array.isArray(refs) ? refs : null,
        used = new Set(),
        links = new Map();
    const events = new Map((index.events || []).filter((e) => !e.inactive).map((e) => [e.id, e]));
    const verified = new Map();
    const chains = (index.links?.scope ? index.links : compile(index.events || [])).scope((e) =>
        verifiedEvent(e, chat, verified)
    );
    const blocked = excludedParts(index);
    const evidence = evidenceContext(events, index.player, query, (e) => verifiedEvent(e, chat, verified), blocked);
    const views = (e) =>
        opinions(e)
            .filter((v) => query.includes(v.name) || index.roster?.includes(v.name))
            .map((v) => '\n' + v.name + '当时的理解（个人看法） ' + v.belief)
            .join('');
    const alsoLinked = (e) => {
        const later = events.get(e.clarification?.id);
        return (
            later?.follows === e.id &&
            later.previousQuote === e.quote &&
            later.floor > e.floor &&
            !!verifiedEvent(later, chat, verified)
        );
    };
    const clarification = (e) => {
        const c = e.clarification;
        const text =
            c && !alsoLinked(e) ? '\n' + correctionText(c, events, (e) => verifiedEvent(e, chat, verified)) : '';
        return text + settlements(e);
    };
    const settlements = (e) => {
        let text = '';
        for (const r of e.settlements || []) {
            const floor = r.evidenceFloor;
            const message = chat[floor];
            if (!message?.mes || message.is_user || message.is_hidden || message.is_system) continue;
            const parts = verified.get(floor) ?? segments(message.mes);
            verified.set(floor, parts);
            if (!parts.some((p) => !blocked.has(floor + '-' + p.id) && p.text.includes(r.quote))) continue;
            text += '\n约定进展 [#' + floor + ' ' + r.name + ' · ' + r.result + '] ' + r.quote;
        }
        return text;
    };
    const local =
        index.scripted || index.reading || index.covered?.has(index.route?.localPast?.chapter.id)
            ? ''
            : localPrelude(index.route);
    if (local) rows.push({ text: local });
    let plotted = false;
    const versions = new Set(),
        requested = sourceHints(query);
    const picks = [...(index.pin ? [index.pin] : []), ...(index.direct || []), ...accepted];
    const { excerpts, folded, passages } = pairPicks(
        picks,
        index,
        events,
        (e) => verifiedEvent(e, chat, verified),
        blocked,
        query
    );
    for (const p of picks) {
        if (folded.has(p?.id)) continue;
        let r = passages.get(p?.id) || index.byId.get(p?.id);
        if (!r || index.covered?.has(r.id)) continue;
        if (r.group) {
            const focus = String(p.focus || '')
                .trim()
                .slice(0, 60);
            const exact = focus && r.group.filter((e) => focus.includes(e.title));
            const best =
                exact?.length === 1 ? { row: exact[0], score: 1 } : rank(r.group, query + ' ' + focus, true)[0];
            if (!best?.score) continue;
            r = best.row;
        }
        if (used.has(r.id)) continue;
        if (r.category === '人物') {
            const name = r.title.replace(/[（(]女[）)]$/u, '');
            if (versions.has(name) && !requested(name).includes(r.section)) continue;
            versions.add(name);
        }
        let text = '',
            passage,
            compact;
        if (r.playerSource) {
            if (!validPlayer(r, chat)) continue;
            text = '[' + playerLabel(r) + ' · 历史引文] ' + JSON.stringify(r.quote);
        } else if (r.passage || r.id.startsWith('E')) {
            const hit = verifiedEvent(r, chat, verified);
            if (!hit || (r.passage && blocked.has(r.floor + '-' + r.part))) continue;
            const excerpt =
                excerpts.get(r.id) ||
                (p.original ? excerptFor(r, hit.part, evidence.floor(r.floor), blocked) : r.quote);
            if (r.passage)
                passage = passageContext(r, excerpt, evidence.floor(r.floor) || [], {
                    events,
                    verify: (e) => !!verifiedEvent(e, chat, verified),
                    chains,
                    settlements,
                    context: (e) => eventContext(e, index.roster, index.asOf),
                });
            if (passage) {
                ({ text, compact } = passage);
            } else {
                const label = '[#' + r.floor + ' ' + eventContext(r, index.roster, index.asOf) + '] ';
                const suffix = views(r) + clarification(r);
                text =
                    label +
                    (r.manual || !excerpts.has(r.id) ? annotation(r, excerpt) : '') +
                    '原文 ' +
                    excerpt +
                    suffix;
                if (excerpt !== r.quote && !r.manual) compact = label + '原文 ' + r.quote + suffix;
            }
        } else if (
            r.foreign ||
            (r.plot && (index.covered?.size || (index.reference && !index.route?.side && p !== index.pin)))
        ) {
            // Same-edition picks are ordinary recall, even during play. Only
            // a different edition requires a source or reference request.
            if (r.foreign && r.plot && !index.reference && !requested(r.title).includes(r.section)) continue;
            const focus = query + ' ' + String(p.focus || '').slice(0, 60);
            const pieces = r.nodes?.length
                ? r.nodes
                : segments(storyText(r.fullText || r.body)).map((x) => ({ label: x.text }));
            const hit = pieces.find((t) => t.node && t.node === Number(p.node)) || rank(pieces, focus)[0]?.row;
            if (!hit) continue;
            text = '[资料参考 · ' + volumeName(r.section) + ' · ' + r.title + '，非当前场景] ' + hit.label;
        } else if (r.plot) {
            if (plotted) continue;
            text = plotText(index.route, r, p.node);
            if (!text) continue;
            plotted = true;
        } else {
            const chunks = segments(storyText(r.body)).map((x) => ({ label: x.text }));
            text =
                '[设定 ' +
                r.label.split(' ')[0] +
                '] ' +
                (rank(chunks, query + ' ' + String(p.focus || '').slice(0, 60))[0]?.row.label || '');
        }
        used.add(r.id);
        rows.push({ text, event: r.id.startsWith('E') || r.passage ? r : null, compact });
        const origins = passage?.origins || chains.sources(r);
        for (const source of origins) {
            if (used.has(source.id)) continue;
            used.add(source.id);
            rows.push({ text: originText(source, index.roster, index.asOf) + clarification(source), event: source });
        }
        if (r.id.startsWith('E')) for (const e of relatedEvidence(r, index, query, p.focus)) links.set(e.id, e);
    }
    for (const e of [...links.values()].sort((a, b) => a.floor - b.floor)) {
        if (used.has(e.id) || !verifiedEvent(e, chat)) continue;
        const type =
            e.kind === '听闻'
                ? '后来听到的转述（知情仅限转述内容）'
                : e.kind === '回忆'
                  ? '后续相关记录（转述，原约定以当时原话为准）'
                  : '后续相关记录';
        rows.push({
            text:
                '[#' +
                e.floor +
                ' ' +
                type +
                ' ' +
                eventContext(e, index.roster, index.asOf) +
                '] ' +
                annotation(e) +
                '原文 ' +
                e.quote +
                clarification(e),
            event: e,
        });
    }
    // Fill a missing shared history after the selector's own evidence. This
    // is deliberately separate from semantic rank and never displaces a pick.
    if (answer.picks.length && rows.some((r) => r.event)) {
        const covered = coveredContacts(rows, index.player);
        let remaining = 2;
        for (const [name, history] of index.shared || []) {
            if (!remaining) break;
            if (covered.has(name) || history[0].floor >= chat.length - 6) continue;
            for (const e of history) {
                if (!remaining || used.has(e.id) || !verifiedEvent(e, chat)) continue;
                used.add(e.id);
                const text =
                    '[#' +
                    e.floor +
                    ' 与' +
                    name +
                    '的共同经历 · ' +
                    e.kind +
                    ' ' +
                    (recordTime(e, index.asOf) || '原楼日期不详') +
                    '] ' +
                    annotation(e) +
                    '原文 ' +
                    e.quote +
                    clarification(e);
                rows.push({ text, event: e });
                remaining--;
            }
        }
    }
    const packs = [],
        included = new Set();
    for (const item of rows) {
        const head = item.event;
        if (head && included.has(head.id)) continue;
        let text = injectionText(item.text);
        if (!text) continue;
        const bundle = head ? [head] : [];
        if (head && !head.passage) {
            // Pack the latest verified change with its source. A shorter context
            // must not turn a superseded agreement into a current instruction.
            const related = chains.related(head.id);
            const previous = endpoints(related).filter(
                (e) => !included.has(e.id) && (head.clarification?.id !== e.id || alsoLinked(head))
            );
            const ordered = [{ floor: head.floor, text }];
            let length = text.length;
            for (const e of previous) {
                const detail = injectionText(
                    '[#' +
                        e.floor +
                        ' ' +
                        eventContext(e, index.roster, index.asOf) +
                        '] 原文 ' +
                        e.quote +
                        views(e) +
                        clarification(e)
                );
                if (length + detail.length + 2 > limit) {
                    if (e === previous[0] && e.floor > head.floor) {
                        ordered.length = 0;
                        break;
                    }
                    continue;
                }
                length += detail.length + 1;
                ordered.push({ floor: e.floor, text: detail });
                bundle.push(e);
            }
            text = ordered
                .sort((a, b) => a.floor - b.floor)
                .map((x) => x.text)
                .join('\n');
        }
        if (text.length + 1 > limit && item.compact) text = injectionText(item.compact);
        if (!text || text.length + 1 > limit) continue;
        packs.push({ text, head, bundle });
        for (const e of bundle) included.add(e.id);
        limit -= text.length + 1;
    }
    // Optional supporting history spends only the space left after all
    // direct picks. Keep source and supporting records together in packing.
    for (const pack of packs) {
        if (!pack.head || pack.head.passage) continue;
        const support = new Map();
        for (const { e, excerpt } of evidence.identity(pack.head)) support.set(e, excerpt);
        for (const e of evidence.origin(pack.head) || []) support.set(e, e.quote);
        const extra = [...support.keys()].filter((e) => !included.has(e.id)).sort((a, b) => a.floor - b.floor);
        if (!extra.length) continue;
        const lines = extra.map((e) =>
            injectionText(
                '[#' +
                    e.floor +
                    ' ' +
                    eventContext(e, index.roster, index.asOf) +
                    '] ' +
                    annotation(e) +
                    '原文 ' +
                    support.get(e)
            )
        );
        const prefix = lines.join('\n') + '\n';
        if (prefix.length > limit) continue;
        limit -= prefix.length;
        pack.text = prefix + pack.text;
        pack.bundle.push(...extra);
        for (const e of extra) included.add(e.id);
    }
    for (const pack of packs) {
        for (const row of pack.bundle) {
            const source = passageOrigin(row, chat, verified, blocked);
            if (!source || packs.some((p) => p.text.includes(source.quote))) continue;
            const line = injectionText('[#' + source.floor + ' 转述所引的旧原文 · 知情未明] ' + source.quote);
            if (!line || line.length + 1 > limit) continue;
            pack.text = line + '\n' + pack.text;
            limit -= line.length + 1;
        }
    }
    // Only the remaining space can be used for a missing intermediate
    // step. Keep the citation and its audience attached to that step.
    const selected = packs.flatMap((p) => p.bundle).filter((e) => !e.passage);
    for (const { mid, end } of evidence.supporting(selected)) {
        if (included.has(mid.id) || packs.some((p) => p.text.includes(mid.quote))) continue;
        const line = injectionText(
            '[#' +
                mid.floor +
                ' ' +
                eventContext(mid, index.roster, index.asOf) +
                '] ' +
                annotation(mid) +
                '原文 ' +
                mid.quote
        );
        if (!line || line.length + 1 > limit) continue;
        const at = packs.findIndex((p) => p.bundle.includes(end));
        packs.splice(at, 0, { text: line, head: mid, bundle: [mid] });
        included.add(mid.id);
        limit -= line.length + 1;
    }
    if (index.roster?.length && packs.length) {
        const byBundle = new Map(packs.map((p) => [p.bundle, p]));
        for (const { bundle, text } of chains.boundaries(byBundle.keys(), index.roster, chat.length - 1)) {
            if (text.length + 1 > limit) continue;
            byBundle.get(bundle).text += '\n' + text;
            limit -= text.length + 1;
        }
    }
    if (tracked)
        for (const { bundle, text } of packs)
            for (const e of bundle)
                tracked.push({
                    id: e.id,
                    quote: e.quote,
                    text,
                    ...(e.passage ? { passage: true, floor: e.floor, part: e.part } : {}),
                });
    return packs.map((p) => p.text);
}
