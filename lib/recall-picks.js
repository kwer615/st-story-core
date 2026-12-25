import { rank } from './memory-rank.js';
import { playerLabel, validPlayer } from './player-memory.js';
import { verifiedEvent, eventContext } from './memory-evidence.js';
import { addressPassage } from './source-address.js';
import { injectionText } from './packing.js';

// Apply each response's allowance once. Combining two accepted answers
// cannot make the second answer disappear at the rendering boundary.
const primary = 12,
    additional = 8;
export function firstPicks(answer) {
    if (!Array.isArray(answer?.picks)) throw Error('召回格式错误');
    return answer.picks.slice(0, primary);
}
export function combinedPicks(answer) {
    if (!Array.isArray(answer?.picks)) throw Error('召回格式错误');
    return answer.picks.slice(0, primary + additional);
}
export function followup(answer, index, chat, query, source, extra = [], passages = () => []) {
    if (!Array.isArray(answer?.picks)) return;
    const focus = typeof answer.search === 'string' ? answer.search.trim().slice(0, 120) : '';
    const groups = firstPicks(answer).filter((p) => index.byId.get(p?.id)?.group);
    if (!focus && !groups.length) return;
    const requested =
        focus ||
        groups
            .map((g) => String(g.focus || ''))
            .join(' ')
            .trim()
            .slice(0, 120) ||
        query;
    const request = source.names?.expand(requested).text || requested;
    const choices = new Map();
    const add = (e) => {
        if (
            !e ||
            choices.size >= primary + additional ||
            choices.has(e.id) ||
            !(e.playerSource ? validPlayer(e, chat) : verifiedEvent(e, chat))
        )
            return;
        choices.set(e.id, e);
    };
    const byId = new Map(source.rows.map((e) => [e.id, e]));
    for (const p of answer.picks.slice(0, 6)) if (index.byId.has(p?.id)) add(byId.get(p.id));
    for (const p of passages(request)) add(addressPassage(p, (id) => choices.get(id) ?? index.byId.get(id)));
    for (const id of extra.slice(0, 6)) add(byId.get(id));
    for (const g of groups.slice(0, 3))
        for (const { row } of rank(index.byId.get(g.id).group, request, true).slice(0, 5)) add(row);
    if (focus)
        for (const { row, score } of rank(source.rows, request, true)) {
            if (!score || choices.size >= 16) break;
            add(row);
        }
    if (!choices.size) return;
    const directory = [...choices.values()].map(
        (e) =>
            e.id +
            ' ' +
            (e.playerSource
                ? playerLabel(e)
                : e.passage
                  ? '旧楼原话 #' + e.floor
                  : eventContext(e, index.roster, index.asOf)) +
            ' 原文 ' +
            injectionText(e.quote)
    );
    return {
        directory,
        request,
        accept(next) {
            if (!Array.isArray(next?.picks)) return answer;
            // Follow-up is scoped to the missing detail. Omitting a different
            // topic here is not a retraction of the first selection.
            const selected = new Map();
            for (const p of firstPicks(answer)) {
                const row = index.byId.get(p?.id);
                if (!row || row.group || selected.has(row.id)) continue;
                if (row.id.startsWith('E') && !verifiedEvent(row, chat)) continue;
                selected.set(row.id, p);
            }
            for (const p of next.picks.slice(0, additional)) {
                const row = choices.get(p?.id);
                if (!row) continue;
                const first = selected.get(p.id);
                if (first) {
                    const merged = { ...first };
                    if (p.original) merged.original = true;
                    if (row.passage && p.focus && p.focus !== first.focus)
                        merged.focus = [first.focus, p.focus].filter(Boolean).join(' ');
                    selected.set(p.id, merged);
                    continue;
                }
                index.byId.set(p.id, row);
                selected.set(p.id, p);
            }
            return { picks: [...selected.values()] };
        },
    };
}
