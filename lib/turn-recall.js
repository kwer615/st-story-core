import { candidates, eventIndex } from './recall.js';
import { followup, firstPicks } from './recall-picks.js';
import { associate, cues, remindersFor } from './association.js';
import { rank } from './memory-rank.js';
import { includePassage } from './passage-memory.js';
import { memoryNames } from './focus.js';
import { evidenceSearch } from './evidence-search.js';

// Direct player requests keep their slots. A background match is a question
// for the selector, not evidence that the previous scene is repeating.
function merge(passages, background) {
    const all = [...passages];
    for (const p of background) includePassage(all, p);
    return all;
}

function fallback(index, passages) {
    const direct = passages.filter((p) => !p.background && p.span >= 6);
    if (direct.length !== 1) return index.local;
    return [{ id: direct[0].id }, ...index.local];
}

export function relatedEvidence(terms,archive,data,chat){
    const related=[];
    for(const word of terms){
        for(const hit of archive.find(word,data,chat,1)){
            if(!hit.quote?.includes(word))continue;
            includePassage(related,{...hit,background:true,viaTemplate:true});
            if(related.length===4)return related;
        }
    }
    return related;
}
export async function readTurn({
    data,
    chat,
    query,
    world,
    visible,
    recent,
    last,
    budget,
    player,
    history,
    timeline,
    archive,
    find,
    task,
    check,
    makeStatus,
    currentEra,
    linkTerms=[],
    hiddenBefore = 0,
    searchQuotes = false,
    allowRaw,
}) {
    const names = memoryNames(
        world,
        visible,
        data.events.flatMap((e) => e.people || [])
    );
    const previousExchange = recent
        .slice(-2)
        .map(([, text]) => text.slice(-360))
        .join('\n');
    const source = eventIndex(data.events, query, { names, previousExchange });
    const permit = searchQuotes && allowRaw?.() ? allowRaw : null;
    const pending = archive.sync(data, chat, permit);
    const withEvidence = searchQuotes && (permit || data.active.some((r) => r.memory?.signals?.length));
    const readyForQuotes = withEvidence && (await pending);
    check();
    const search = evidenceSearch(find, readyForQuotes ? archive.evidence(data, chat, permit) : null, check);
    const [result, ready] = await Promise.all([search(source.text, source.ranked), pending]);
    check();
    const notes = [result.report].filter(Boolean);
    if (ready)
        source.passages = merge(archive.find(source.text, data, chat), [
            ...(archive.trigger?.(query, data, chat) ?? []),
            ...archive.prior(data, chat, cues, query),
            ...result.passages,
            ...relatedEvidence(linkTerms,archive,data,chat),
        ]);
    const association = associate(data.events, names, archive.reader(data, chat));
    const index = candidates(
        data.events,
        world,
        query,
        last,
        visible,
        budget,
        source,
        result.selected,
        player,
        history,
        timeline
    );
    const passages = source.passages.filter((p) => index.byId.has(p.id));
    const reminders = remindersFor(passages, recent);
    const previous = passages.filter((p) => p.background && !p.signal && !p.semantic && !p.viaTemplate);
    const related=passages.filter(p=>p.viaTemplate);
    if(related.length)notes.push('模板联想 '+related.length+' 段');
    const semantic = passages.filter((p) => p.semantic);
    if (semantic.length) notes.push('原句语义候选 ' + semantic.length + ' 段');
    const triggered = passages.filter((p) => p.signal);
    if (triggered.length) notes.push('动作联想 ' + triggered.length + ' 段');
    if (passages.length) notes.push('旧楼原话候选 ' + passages.length + ' 段');
    if (previous.length) notes.push('上轮联想 ' + previous.length + ' 段');
    if (source.matches.length) notes.push('称呼匹配 ' + source.matches.length + ' 项');
    const turn = { association, index, notes, error: '', selection: null };
    const empty = !index.directory.length;
    if (empty && (!ready || !query.trim() || !archive.canTrace?.(data, chat, hiddenBefore))) return turn;
    let answer;
    try {
        answer = await task('recall', {
            query,
            recent,
            status: makeStatus(index),
            ...(reminders.length ? { reminders } : {}),
            ...(currentEra ? { era: currentEra } : {}),
            ...(source.matches.length ? { aliases: source.matches } : {}),
            ...(empty ? { traceAvailable: true } : {}),
            directory: index.directory,
        });
        check();
        answer = { ...answer, picks: firstPicks(answer) };
    } catch (e) {
        if (e.name === 'AbortError') throw e;
        check();
        turn.error = '发送前召回 · ' + e.message;
        turn.selection = { picks: fallback(index, passages) };
        return turn;
    }
    // A failure looking up a missing detail must not discard the first answer.
    try {
        const focus = typeof answer.search === 'string' ? answer.search.trim().slice(0, 120) : '';
        const expanded = names.expand(focus).text;
        const more =
            focus && expanded !== source.text && result.searched
                ? await search(expanded, rank(source.rows, expanded, true))
                : null;
        check();
        if (more?.report) notes.push('追查 ' + more.report);
        const next = followup(answer, index, chat, query, source, more?.selected, (request) =>
            merge(
                archive.trace ? archive.trace(request, data, chat) : archive.find(request, data, chat),
                more?.passages ?? []
            )
        );
        if (next) {
            const extra = await task('recall', { query, recent, followup: next.request, directory: next.directory });
            answer = next.accept(extra);
            notes.push('二次核对 ' + next.directory.length + ' 条');
        }
    } catch (e) {
        if (e.name === 'AbortError') throw e;
        notes.push('二次核对失败，保留首次结果');
    }
    check();
    const selected = new Set(answer.picks.filter((p) => index.byId.has(p?.id)).map((p) => p.id));
    notes.push('召回模型选中 ' + selected.size + ' 项目录资料');
    turn.selection = answer;
    return turn;
}
