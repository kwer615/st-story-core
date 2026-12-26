import {backupClient} from './backup-client.js';
import {modelList} from './model-connection.js';
import {createStorage} from './storage.js';
import { createRunLog } from './run-log.js';
import { diagnostic } from './channel-issues.js';
import {authorInput,draftFrom} from './template-author.js';
import { resolveCardBook,cardKey } from './card-sync.js';
import { cardRuntime } from './card-runtime.js';
import { endpointUrl, migrateLegacyProfiles, resolveRoleConfig, resolveRetrievalConfig } from './schemes.js';
import { normalizeTheme } from './theme.js';
import { libraryService } from './library.js';
import { createReplay, combineState, stateKeys } from './rebuild.js';
import { designInput, proposal } from './design.js';
import { directory, highlights } from './modules.js';
import { workshop, shelf } from './workshop.js';
import { goalChecks } from './continuity.js';
import { outstanding, writerState } from './agreements.js';
import { focusState, dialogueProfiles, mentionedPeople, memoryNames } from './focus.js';
import { passageMemory } from './passage-memory.js';
import {
    digest,
    lineage,
    project,
    liveScope,
    scopeName,
    segments,
    mergeScene,
    contextState,
    storyText,
    describeState,
    describeStateParts,
    summarizeTurn,
} from './ledger.js';
import { writeReceipt } from './receipt.js';
import { manualEdit, fingerprint, stateManualEdit } from './revisions.js';
import { searchClient } from './retrieval.js';
import { materialize, eventCalendar } from './recall.js';
import { request, minimumPG, supportsPG } from './models.js';
import { evolutionInput, acceptWorld, plannerRequest, worldHints } from './evolution.js';
import { inventoryOf, inventoryBasis } from './inventory.js';
import { appearanceContext } from './appearance.js';
import { profileReview, currentRoles } from './people.js';
import { playerName } from './player.js';
import { missingNotes } from './item-notes.js';
import { contextPlan, packInjection, recentText } from './packing.js';
import { contextWindow, limitHistory } from './context-window.js';
import { readTurn } from './turn-recall.js';
import { verifiedInChat } from './memory-evidence.js';
import { writerHistory } from './memory-history.js';
import { linkedSearch,linkTerms } from './template-definition.js';
import { sourceContext } from './card-template.js';
import { itemContext } from './card-facets.js';

function recallPayload(spec,payload,ctx,world,query,last) {
    const text=query+'\n'+last.slice(-520);
    const hints=linkedSearch(spec,text);
    return {...payload, ...(spec.base==='generic'&&!spec.status?sourceContext(ctx,world,text):{}),
        ...(hints.length?{associations:hints}:{})};
}
export const labels = {
    author: '模板草稿',
    novels: '原著检索',
    recall: '发送前召回',
    memory: '本轮总结',
    delta: '状态更新',
    world: '世界演化',
};
const empty = () => ({
    modules: [],
    state: [],
    events: [],
    active: [],
    rows: [],
    preview: '',
    capture: '',
    cardReference: null,
    catalog: '',
    error: '',
    connected: false,
});
const slot = 'st_story_core_31';
export { eventHistory } from './memory-history.js';
export function createEngine(context, notify, model = request, resolveModule) {
    const settings = context().extensionSettings;
    const initialize = !settings.st_story_core || context().getRequestHeaders || scopeName(context());
    const config = (settings.st_story_core ??= { profiles: {}, book: '', activeScope: '', size: 90, theme: 'auto' });
    config.theme = normalizeTheme(config.theme);
    const log = createRunLog();
    const keys = {},
        jobs = new Map(),
        tasks = [];
    let view = empty(),
        epoch = 0,
        active = null,
        tail = Promise.resolve(),
        finished = 0,
        endTimer;
    // The hash includes the chat, parent branch, swipe and reply. SQLite remains
    // authoritative for which lanes actually committed. No text or key is persisted here.
    const ticket = (id) => 'st-story-core:pending:' + id;
    const running = new Set();
    const archive = passageMemory((id) => running.has(id) || !!pending(id));
    function pending(id, value) {
        try {
            const storage = globalThis.localStorage;
            if (value === undefined) return storage?.getItem(ticket(id));
            if (value === null) storage?.removeItem(ticket(id));
            else storage?.setItem(ticket(id), value);
        } catch {
            /* A browser with storage disabled can still save to SQLite. */
        }
    }
    const saved = () => context().saveSettingsDebounced();
    const update = (data) => {
        Object.assign(view, data);
        notify();
    };
    const current = () => scopeName(context());
    const { template, use } = cardRuntime(context, current, config, resolveModule);
    const storage = createStorage(context, config);
    const backups = backupClient({
        config, storage, save: saved,
        busy: () => !!(active || jobs.size || running.size || replay.status.running),
        onRestore: () => {
            stop();
            update({connected:false, error:'存档已恢复，请刷新酒馆后继续使用'});
        },
        record: (kind,reason) => log.add('backup',kind,reason ? {issue:'backup'} : {}),
    });
    const {db} = backups;
    const library = libraryService(context, config, db, () => {
        view.powerKey = '';
        view.powers = undefined;
    },()=>editionAware());
    const syncEra = (value) => use().syncEra(value);
    const editionAware=()=>!!use().provider?.editionLabels||template().base!=='generic';
    const scene = () => use().scene(view.state);
    const era = (rows) => use().era(rows ?? view.state, rows ? undefined : scene());
    const book = () => resolveCardBook(context(), config);
    const bookKey = (targetEra = era(), spec = template()) =>
        JSON.stringify([library.key() || current(), targetEra, spec.base, use(spec).provider?.id || '']);
    async function loadBook(targetEra = era(), spec = template()) {
        const key = bookKey(targetEra, spec);
        const source = book() ? await library.load() : null;
        if (key !== bookKey(targetEra, spec)) throw Error('当前资料或场景已变化');
        return { ...use(spec).readBook(source, targetEra), key };
    }
    async function authorTemplate(layout,signal){
        const ctx=context(),id=cardKey(ctx),source=book();
        const check=()=>{
            signal?.throwIfAborted();
            if(!id||id!==cardKey(context())||source!==book())throw Error('角色卡或资料已切换');
        };
        const data=source?(await library.read()).book:null;
        check();
        const payload=authorInput(ctx,data,layout);
        const result=await task('author',payload,null,signal,null);
        check();
        return draftFrom(result,layout);
    }
    async function loadPowers() {
        const key = bookKey(),
            target = view;
        if (view.powerKey === key) return;
        if (view.powers) update({ powerKey: '', powers: undefined });
        if (!book()) return;
        try {
            const { profiles } = await loadBook();
            if (target === view && key === bookKey()) update({ powerKey: key, powers: profiles });
        } catch (e) {
            fail(e);
        }
    }
    const enabled = () => {
        const name = liveScope(context());
        return !backups.locked && config.masterEnabled !== false && !!name && config.activeScope === name;
    };
    // A disconnected preference reader need not initialize chat or network state.
    if (initialize) {
        if (config.masterEnabled === false) config.activeScope = '';
        config.pausedScopes ??= [];
        config.profiles ??= {};
        let migrated = migrateLegacyProfiles(config, keys);
        for (const key of ['autoEnable', 'disabledBooks', 'mainRetries', 'mainEffort', 'pacingAtEnd']) {
            if (!Object.hasOwn(config, key)) continue;
            delete config[key];
            migrated = true;
        }
        if (migrated) context().saveSettingsDebounced?.();
    }
    const roleConfig = (role) => resolveRoleConfig(config, keys, role);
    const secretsReady = !config.schemes?.length
        ? Promise.resolve()
        : db('secrets', { action: 'list' })
              .then(({ secrets }) => {
                  for (const [id, value] of Object.entries(secrets || {})) keys['scheme:' + id] = value;
              })
              .catch(() => {}); // Old server versions can still run legacy profiles.
    async function setSecret(id, value) {
        await secretsReady;
        await db('secrets', { action: value ? 'set' : 'delete', id, value });
        if (value) keys['scheme:' + id] = value;
        else delete keys['scheme:' + id];
    }
    function configured() {
        try {
            return ['recall', 'memory', 'delta'].every((role) => {
                const profile = roleConfig(role);
                return !!profile.model?.trim() && !!endpointUrl(profile.url, 'chat');
            });
        } catch {
            return false;
        }
    }
    function activateScope(on) {
        const scope = current();
        if (!scope) return false;
        if (on && (config.masterEnabled === false || !view.connected || !configured())) return false;
        config.pausedScopes = (config.pausedScopes || []).filter((s) => s !== scope);
        if (!on) config.pausedScopes.push(scope);
        config.activeScope = on ? liveScope(context()) : '';
        saved();
        globalThis.dispatchEvent?.(new CustomEvent('st-story-core:scope-changed'));
        notify();
        return true;
    }
    function ensureAutoEnable() {
        return config.masterEnabled !== false && !enabled() && !config.pausedScopes?.includes(current()) && activateScope(true);
    }
    function setMaster(on) {
        if (on === (config.masterEnabled !== false)) return;
        config.masterEnabled = on;
        config.activeScope = '';
        stop();
        replay.reset();
        if (!on) update({ preview: '', capture: '', cardReference: null, catalog: '', held: '' });
        if (on && ensureAutoEnable()) void recover().catch(fail);
        else {
            saved();
            globalThis.dispatchEvent?.(new CustomEvent('st-story-core:scope-changed'));
            notify();
        }
    }
    function modelsChanged() {
        cancel();
        if (config.activeScope && !configured()) {
            config.activeScope = '';
            globalThis.dispatchEvent?.(new CustomEvent('st-story-core:scope-changed'));
            notify();
        }
        if (!ensureAutoEnable()) saved();
        if (enabled()) void recover().catch(fail);
    }
    const combine = (memory, plots) => [memory, ...plots.map((s) => s.text)].filter(Boolean).join('\n\n');
    let detach;
    function clear() {
        detach?.();
        detach = undefined;
        context().setExtensionPrompt(slot, '', 1, 1, false, 0);
    }
    function publish(turn, memory, plots) {
        const api = context(),
            bus = api.eventSource,
            event = api.eventTypes?.WORLDINFO_ENTRIES_LOADED;
        const preview = combine(memory, plots);
        turn.plots = plots;
        turn.preview = memory;
        api.setExtensionPrompt(slot, preview, 1, 1, false, 0);
        // A bound book can deliver the exact same passages through native
        // activation. Transfer only those rows out of the extension slot.
        const listen = bus?.makeLast || bus?.on;
        const remove = bus?.removeListener || bus?.off;
        if ((turn.managed || turn.reading || plots.length) && event && listen && remove) {
            const source = book();
            const onLoad = (payload) => {
                if (active !== turn || current() !== turn.name || source !== book()) return;
                const sent = turn.runtime.projectPlot(payload, source, plots);
                const rest = combine(
                    memory,
                    plots.filter((s) => !sent.has(s))
                );
                api.setExtensionPrompt(slot, rest, 1, 1, false, 0);
            };
            listen.call(bus, event, onLoad);
            detach = () => remove.call(bus, event, onLoad);
        }
        return preview;
    }
    const cancel = () => {
        replay.stop();
        epoch++;
        search.cancel();
        view.indexing = '';
        active?.association?.stop();
        archive.clear();
        clearTimeout(endTimer);
        for (const c of jobs.values()) c.abort();
        jobs.clear();
        active = null;
        clear();
        notify();
    };
    const reset = () => {
        cancel();
        replay.reset();
        tasks.length = 0;
        log.open();
        view = empty();
        tail = Promise.resolve();
        notify();
    };
    function stop() {
        for (const id of running) pending(id, null);
        running.clear();
        cancel();
    }
    function guard(n, name) {
        if (epoch !== n || name !== current()) throw new DOMException('旧任务已停止', 'AbortError');
    }
    const search = searchClient(
        (data, signal) => db('retrieve', data, signal),
        (indexing) => update({ indexing })
    );
    async function read(through = Infinity, spec = template()) {
        const n = epoch,
            name = current();
        const line = await lineage(context(), through);
        guard(n, name);
        log.open(line.scope);
        const rows = await db('read', { scope: line.scope });
        guard(n, name);
        const seed = use(spec).seed(through);
        const data = project(rows, line.path, seed);
        Object.assign(data, shelf(rows, data.active, line.scope));
        if (through === Infinity) update({ archived: [], ...data, rows, connected: true, error: '' });
        return { ...data, ...line, rows, seed };
    }
    // Raw prose can reach an external search provider. Scope each grant to
    // one chat and invalidate in-flight snapshots even after a quick off/on.
    let sourceRevision = 0;
    const rawEnabled = () => !!current() && config.rawScopes?.includes(current()) === true;
    function rawPermit(name) {
        if (!rawEnabled()) return null;
        const revision = sourceRevision;
        return () => revision === sourceRevision && name === current() && enabled() && rawEnabled();
    }
    function setRaw(scope, on) {
        if (!scope || scope !== current() || typeof on !== 'boolean') return false;
        if (rawEnabled() === on) return true;
        const scopes = new Set(config.rawScopes ?? []);
        if (on) scopes.add(scope);
        else scopes.delete(scope);
        config.rawScopes = [...scopes];
        sourceRevision++;
        search.cancel();
        if (!on) archive.clear();
        saved();
        if (on && enabled() && !active) void refresh();
        return true;
    }
    async function prepareArchive(data) {
        if (!enabled() || active) return;
        const n = epoch,
            name = current(),
            chat = context().chat;
        await secretsReady;
        if (n !== epoch || name !== current() || active || !enabled()) return;
        const retrieval = resolveRetrievalConfig(config, keys);
        const permit = retrieval.vector === true ? rawPermit(name) : null;
        const ready = await archive.sync(data, chat, permit);
        if (!ready || n !== epoch || name !== current() || active || !enabled()) return;
        return search.prepare(
            retrieval,
            data.scope,
            retrieval.vector === true ? archive.evidence(data, chat, permit) : null
        );
    }
    async function editEvent(event, action, values) {
        const n = epoch,
            name = current(),
            head = view.active.at(-1);
        if (!head?.memory || !head.delta) throw Error('请等这一轮保存完毕');
        const data = await read();
        guard(n, name);
        const key = data.turns.at(-1),
            latest = data.active.at(-1);
        const original = [...data.events, ...(data.archived || [])].find((e) => e.id === event.id);
        if (
            !original ||
            !verifiedInChat(original, context().chat) ||
            fingerprint(original) !== fingerprint(event) ||
            head.id !== key?.id ||
            latest?.id !== head.id ||
            head.version !== latest.version
        )
            throw Error('记录已变化，请刷新后核对');
        const change = manualEdit(original, action, values);
        const memory = { ...latest.memory, edits: [...(latest.memory.edits || []), change] };
        await db('write', { ...key, memory, version: latest.version, correct: true });
        guard(n, name);
        const updated = await read();
        void prepareArchive(updated).catch(fail);
    }
    async function editState(action, target) {
        const n = epoch,
            name = current(),
            head = view.active.at(-1);
        if (!head?.memory || !head.delta) throw Error('请等这一轮保存完毕后再删除');
        const edit = stateManualEdit(action, target);
        const data = await read();
        guard(n, name);
        const key = data.turns.at(-1),
            latest = data.active.at(-1);
        if (!key || !latest || head.id !== key.id || latest.id !== head.id || head.version !== latest.version)
            throw Error('记录已变化，请刷新后再试');
        const memory = { ...latest.memory, stateEdits: [...(latest.memory.stateEdits || []), edit] };
        await db('write', { ...key, memory, version: latest.version, correct: true });
        guard(n, name);
        await read();
    }
    function fail(e) {
        if (e.name !== 'AbortError') update({ error: e.message });
    }
    async function task(role, payload, rows, parentSignal, spec = template()) {
        await secretsReady;
        parentSignal?.throwIfAborted();
        if (config.masterEnabled === false) throw new DOMException('书页之间已关闭', 'AbortError');
        const { key, ...cfg } = roleConfig(['modules','author'].includes(role) ? 'delta' : role);
        if (!cfg?.url || !cfg.model) throw Error(labels[role] + '未配置');
        const info = role === 'recall' ? {
            followup: !!payload.followup,
            items: payload.directory?.length,
        } : {};
        return runJob(role, (signal, row, report) => {
            if (rows) rows[role] = row;
            return model(
                role,
                {
                    ...cfg,
                    template: spec,
                    stream: cfg.stream ?? context().chatCompletionSettings?.stream_openai === true,
                },
                key,
                payload,
                signal,
                report,
                context
            );
        }, parentSignal, info);
    }
    async function runJob(role, work, parentSignal, info = {}) {
        const ctl = new AbortController(), now = performance.now();
        const signal = parentSignal ? AbortSignal.any([ctl.signal, parentSignal]) : ctl.signal;
        signal.throwIfAborted();
        const record = log.begin(info.followup ? 'followup' : role, info);
        const row = { role, status: '运行中', time: '', ...info };
        // The recorder owns its original chat even if cancellation races a switch.
        Object.defineProperty(row, 'record', { value: record });
        tasks.unshift(row);
        tasks.splice(32);
        jobs.set(row, ctl);
        notify();
        const report = stats => {
            if (signal.aborted) return;
            if (stats.retries) {
                row.retries = stats.retries;
                row.limit = stats.limit;
                row.retryCause = stats;
                record('retry',stats);
                notify();
            } else Object.assign(row,stats);
        };
        try {
            const data = await work(signal, row, report);
            signal.throwIfAborted();
            row.status = '已返回';
            const searchStats = ['retrieval','novels'].includes(role) ? data?.stats : null;
            const partial = searchStats && ((searchStats.vectorMs!=null && searchStats.indexed==null) ||
                (searchStats.rerankMs!=null && searchStats.reranked==null));
            record(partial ? 'partial' : 'returned', {
                ...searchStats, channel:row.channel, http:row.http,
                count: role === 'recall' && Array.isArray(data?.picks) ? data.picks.length : undefined,
            });
            return data;
        } catch (e) {
            const stopped = signal.aborted || e.name === 'AbortError';
            row.status = stopped ? '已停止' : '失败';
            if (!stopped) row.failure = diagnostic(e);
            record(stopped ? 'stopped' : 'failed', row.failure);
            throw e;
        } finally {
            jobs.delete(row);
            row.time = ((performance.now() - now) / 1000).toFixed(1) + ' 秒';
            notify();
        }
    }
    const stopDesign = () => {
        for (const [t, c] of jobs) if (t.role === 'modules') c.abort();
    };
    const workshopApi = workshop({
        view: () => view,
        config,
        saved,
        notify,
        db,
        read,
        load: () => lineage(context()),
        run: runJob,
        abort: stopDesign,
        context,
        current,
        model,
        keys,
        enabled,
    });
    const replay = createReplay({
        context,
        current,
        enabled,
        notify,
        enqueue(work) {
            const stamp = epoch;
            tail = tail.then(work).finally(async () => {
                if (epoch === stamp) await read().catch(fail);
            });
            return tail;
        },
        async prepare(chosen, signal, scope, path) {
            await secretsReady;
            signal.throwIfAborted();
            for (const role of ['memory', 'delta', 'world']) {
                const needed =
                    role === 'delta' ? [...stateKeys, 'modules'].some((k) => chosen.has(k)) : chosen.has(role);
                if (needed && (!roleConfig(role).url || !roleConfig(role).model))
                    throw Error(labels[role] + '未配置');
            }
            const rows = await db('read', { scope }, signal);
            const byId = new Map(rows.filter((r) => path.get(r.floor) === r.id).map((r) => [r.id, r]));
            const revision = rows.reduce((max, r) => Math.max(max, r.sheet?.rev || 0), 0);
            return { n: epoch, name: current(), scope, path, byId, revision, books: new Map() };
        },
        async apply(key, body, batch) {
            const { n, name } = batch.session;
            const turn = { n, name, query: batch.query, replay: batch };
            const result = await saveTurn(key, body, turn, true);
            if (!result) throw Error('第 ' + key.floor + ' 楼已变化，已停止重算');
        },
    });
    before.cardModules = 1;
    before.historyStart = () => (enabled() && active?.name === current() ? active.history?.floor || 0 : 0);
    async function before(outgoing, size, abort, type) {
        stopDesign();
        if (!['normal', 'swipe', 'regenerate', 'continue', undefined, ''].includes(type)) return;
        // A newer generation supersedes only the old pre-send work. Never
        // let its retry timer send requests while a new turn is already running.
        active?.reader.abort();
        active?.association?.stop();
        clearTimeout(endTimer);
        clear();
        active = null;
        if (!enabled()) return;
        const n = epoch,
            name = current();
        const { chat } = context();
        const end = chat.findLastIndex((m) => m.is_user && !m.is_hidden && !m.is_system);
        if (end < 0) return;
        const query = storyText(chat[end].mes);
        const turn = { n, name, end, query, reader: new AbortController(), started: Date.now(), spec: template() };
        const continuation = type === 'continue';
        const through = continuation ? chat.findLastIndex((m) => !m.is_system && !m.is_hidden && m.mes) : end;
        if (continuation && (through <= end || chat[through].is_user)) return;
        const { historyTurns, novelRadius } = contextWindow(config);
        turn.history = limitHistory(outgoing, chat, historyTurns, continuation);
        active = turn;
        update({ preview: '', capture: '', cardReference: null, catalog: '', error: '', held: '' });
        try {
            const data = await read(through, turn.spec);
            const previous = data.turns.at(-1);
            const waiting =
                previous && previous.floor > 0 && !data.active.some((r) => r.id === previous.id && r.delta);
            const plan = contextPlan(size);
            const recent = chat
                .slice(0, end)
                .filter((m) => !m.is_hidden && !m.is_system)
                .slice(-4)
                .map((m) => [m.is_user ? '玩家' : '正文', recentText(storyText(m.mes), plan.recent)]);
            // A swipe or a branch can still have the previous page on screen.
            // Choose the edition from the same path used to recall this turn.
            const runtime = use(turn.spec);
            turn.runtime = runtime;
            const facts = runtime.scene(data.state, through, waiting);
            const currentEra = runtime.era(data.state, facts);
            const sourceBook = await loadBook(currentEra, turn.spec);
            turn.reader.signal.throwIfAborted();
            guard(n, name);
            const { world, profiles } = sourceBook;
            const visible = currentRoles(contextState(data.state, waiting), profiles);
            turn.sourceBook = sourceBook;
            view.powerKey = sourceBook.key;
            view.powers = profiles;
            const player = playerName(data.state) || context().name1;
            const last = continuation ? storyText(chat[through].mes) : recent.at(-1)?.[1] || '';
            function planPlot(snapshot, scene) {
                const result = runtime.plan({
                    snapshot,
                    scene,
                    currentEra,
                    sourceBook,
                    player,
                    query,
                    continuation,
                    last,
                });
                turn.plots = result.references.plots;
                turn.reading = !!result.timeline.reading;
                turn.managed = result.timeline.scripted || result.timeline.covered.size > 0;
                return result;
            }
            let { timeline, references, history, plotNote } = planPlot(data, facts);
            if (continuation) {
                // Continue the actual reply. Never reconstruct a chapter after
                // the author has already started a different sequence of events.
                if (turn.managed || turn.reading || turn.plots.length || turn.history)
                    update({
                        preview: publish(turn, '', turn.plots),
                        catalog: [turn.history?.note, turn.reading ? '续写沿用当前正文' : plotNote]
                            .filter(Boolean)
                            .join(' · '),
                    });
                return;
            }
            let focused = focusState(visible, query, world);
            const initial = describeStateParts(focused, query, plan.status, timeline.preview.时间);
            const check = () => {
                guard(n, name);
                if (
                    active !== turn ||
                    sourceBook.key !== bookKey(currentEra, turn.spec) ||
                    storyText(context().chat[end]?.mes) !== query
                )
                    throw new DOMException('资料已切换', 'AbortError');
            };
            const stateTitle = (jump) =>
                jump
                    ? '本轮已到' +
                      [jump.to !== jump.from ? jump.to : '', jump.site].filter(Boolean).join('，') +
                      '。以下是上一场景结束时的记录，在场情况也对应当时。'
                    : '当前状态';
            const makeStatus = (index) =>
                [
                    index.route.transition ? stateTitle(index.route.transition) : '',
                    initial.text,
                    ...(!index.reference ? references.schedule.map((s) => '排期参考，非亲历 ' + s) : []),
                ]
                    .filter(Boolean)
                    .join('\n');
            await secretsReady;
            check();
            const retrieval = resolveRetrievalConfig(config, keys);
            const find = (text, ranked) =>
                search.find(retrieval, retrieval.key, data.scope, text, ranked, (work) => runJob('retrieval', work, turn.reader.signal));
            const {
                index,
                selection,
                notes,
                association,
                error: readerError,
            } = await readTurn({
                data,
                chat,
                query,
                world,
                visible,
                recent,
                last,
                budget: plan.directory,
                linkTerms:linkTerms(turn.spec,query),
                player,
                history,
                timeline,
                archive,
                find,
                task: (role, payload) =>
                    task(
                        role,
                        recallPayload(turn.spec,payload,context(),world,query,last),
                        undefined,
                        turn.reader.signal,
                        turn.spec
                    ),
                check,
                makeStatus,
                currentEra,
                hiddenBefore: turn.history?.floor ?? 0,
                searchQuotes: retrieval.vector === true || retrieval.rerank === true,
                allowRaw: rawPermit(name),
            });
            turn.association = association;
            if (turn.history?.note) notes.unshift(turn.history.note);
            let error = readerError,
                recall = null;
            guard(n, name);
            if (active !== turn || storyText(context().chat[end]?.mes) !== query) return;
            if (selection) log.add('recallPlan',readerError ? 'fallback' : 'selected',{
                items:index.byId.size,
                count:new Set(selection.picks.filter(p=>index.byId.has(p?.id)).map(p=>p.id)).size,
            });
            const warning = waiting ? '上楼状态尚未补齐，有变化以最近正文为准。' : '';
            let notice = warning,
                calendarData = data;
            if (waiting) {
                const latest = await read(end, turn.spec);
                guard(n, name);
                if (latest.active.some((r) => r.id === previous.id && r.delta)) {
                    notice = '';
                    calendarData = latest;
                    // The previous turn may have moved or cancelled the current scene.
                    // Resolve the window against the committed path before reading it.
                    ({ timeline, references, plotNote } = planPlot(
                        latest,
                        runtime.scene(latest.state, through, false)
                    ));
                    focused = focusState(currentRoles(latest.state, profiles), query, world);
                }
            }
            // A status receipt can land while the selector is running. Date
            // all evidence once against the same clock used for the scene.
            const stateHead = { key: 'state', text: stateTitle(timeline.route.transition) };
            if (selection) {
                const refs = [],
                    asOf = timeline.preview.时间;
                const items = materialize(
                    selection,
                    { ...index, asOf, archived: calendarData.archived },
                    chat,
                    query,
                    plan.recall,
                    refs
                );
                const heading = error ? '本地检索参考' : '相关记录';
                if (items.length)
                    recall = {
                        heading:
                            heading +
                            (refs.length
                                ? '（' + (asOf ? '本轮 ' + asOf + '，' : '') + '引文里的相对时间按原楼日期理解）'
                                : ''),
                        items,
                        refs,
                    };
            }
            const relevant = recall?.items.join('\n') || '';
            const state = describeStateParts(
                writerState(focused, calendarData.events, query, relevant),
                query,
                plan.status,
                timeline.preview.时间,
                relevant
            );
            if (plotNote) notes.push(plotNote);
            if (turn.reading) {
                const scope = sourceBook.novelLibrary?.scope;
                try {
                    const result = await runtime.plotReadings(
                        references,
                        { ...index, route: timeline.route, scene: timeline.preview },
                        {
                            db: (kind, request) => {
                                check();
                                if (kind !== 'novels' || !scope || !['read','expand'].includes(request.action))
                                    throw Error('无效的参考资料请求');
                                return db(kind, { ...request, scope });
                            },
                            scope,
                            query,
                            size,
                            check,
                            novelRadius,
                            rerank: (text, ranked) =>
                                search.find(
                                    retrieval,
                                    retrieval.key,
                                    scope,
                                    text,
                                    ranked,
                                    (work) => runJob('novels', work, turn.reader.signal),
                                    'novel'
                                ),
                        }
                    );
                    check();
                    turn.plots = result.plots;
                    if (result.report) notes.push(result.report);
                } catch (e) {
                    check();
                    if (e.name === 'AbortError') throw e;
                    turn.plots = runtime.readingFallback?.(references, index) ?? [];
                    notes.push(
                        turn.plots.length ? '原著读取失败，使用当前场次的剧情条目' : '原著读取失败，本轮保留本局记录'
                    );
                }
            }
            const entries = [];
            if (notice) entries.push({ text: notice });
            const schedule = index.reference ? [] : references.schedule;
            const when = timeline.preview.时间;
            const agenda = schedule.length
                ? [
                      '剧情排期（本轮 ' + when + '）',
                      '按下列日期区分通知与正式发生的时间。原文的相对时间以排期为准。未到日期不提前发生，不自动跳时。本局已经改期或改变经过的，按本局走。',
                      ...schedule,
                  ].join('\n')
                : '';
            if (agenda) entries.push({ text: agenda });
            const dates = eventCalendar(calendarData, chat, timeline.preview.时间, query, recall?.refs);
            const calendarHead = { key: 'dates', text: '本局亲历日期（本轮 ' + timeline.preview.时间 + '）' };
            for (const text of dates) entries.push({ text, heads: [calendarHead] });
            const consequences = references.facts.filter((f) => !recall?.refs.some((r) => r.id === f.id));
            const changes = consequences.length
                ? '本局已发生的变化\n' + consequences.map((f) => f.kind + ' · ' + f.text).join('\n')
                : '';
            if (changes) entries.push({ text: changes });
            for (const line of state.fields) entries.push({ text: line, heads: [stateHead] });
            for (const line of state.agreements)
                entries.push({ text: line, heads: [stateHead, { key: 'agreements', text: state.heading }] });
            if (recall)
                for (const text of recall.items)
                    entries.push({ text, heads: [{ key: 'recall', text: recall.heading }] });

            for (const text of worldHints(
                calendarData.active,
                currentEra,
                visible,
                query,
                timeline.route,
                world,
                calendarData.events
            ))
                entries.push({
                    text,
                    heads: [{ key: 'world', text: '幕后动向（尚待剧情印证，人物只知道亲历或获知的事）' }],
                });
            const existing = [state.text, ...(recall?.items || [])].join('\n');
            entries.push(...runtime.notes(index.profiles, visible, query));
            const { voices, backgrounds } = dialogueProfiles(index.profiles, query, focused, existing);
            for (const text of voices)
                entries.push({ text, heads: ['人物性格与语气参考（不表示在场，以本局当前阶段为准）'] });
            for (const text of backgrounds)
                entries.push({
                    text,
                    heads: ['人物背景（仅供把握说话分寸，按本局经历取用，不代表在场、已发生或旁人知情）'],
                });
            const traits = index.people
                .filter(
                    (p) =>
                        !existing.includes(p.appearance) &&
                        !focused.some((s) => s.name === p.name && s.field === '面容')
                )
                .map((p) => p.name + '：' + p.appearance);
            if (traits.length) {
                const heading = '角色卡外貌参考（不表示在场，已有变化以本局为准）';
                for (const text of traits) entries.push({ text, heads: [{ key: 'traits', text: heading }] });
            }
            for (const text of highlights(data.modules, query))
                entries.push({ text, heads: [{ key: 'modules', text: '相关记录' }] });
            const api = context();
            const countTokens =
                typeof api.getTokenCountAsync === 'function' ? (text) => api.getTokenCountAsync(text) : null;
            const memory = await packInjection(entries, {
                maxChars: plan.maxChars,
                tokenBudget: plan.tokenBudget,
                countTokens,
            });
            check();
            // Recheck the entire prefix, not just the newest user message. A swipe
            // earlier in the branch invalidates otherwise identical quotations.
            const latest = (await lineage(context(), through)).turns.at(-1);
            check();
            if (latest?.id !== previous?.id) throw new DOMException('聊天内容已变更', 'AbortError');
            const preview = publish(turn, memory, turn.plots);
            turn.agenda = agenda && memory.includes(agenda) ? agenda : '';
            if (turn.agenda) notes.push('剧情排期 ' + schedule.length + ' 天');
            turn.dates = dates.filter((text) => memory.includes(text));
            turn.calendarHead = calendarHead.text;
            turn.recalled = [...(recall?.items || []), changes].filter((text) => text && memory.includes(text));
            turn.recallRefs = (recall?.refs || []).filter((ref) => memory.includes(ref.text));
            update({
                preview,
                error,
                catalog: ['目录 ' + index.byId.size + ' 项，超出预算 ' + index.omitted + ' 项', ...notes].join(' · '),
            });
        } catch (e) {
            if (e.name === 'AbortError') {
                if (!active || active === turn) abort?.(true);
            } else if (epoch === n && active === turn) {
                log.add('assembly','failed',diagnostic(e));
                if ((turn.managed || turn.reading || turn.plots?.length) && turn.preview === undefined)
                    update({ preview: publish(turn, '', turn.plots) });
                fail(e);
            }
        }
    }
    function capture(event) {
        if (!active || event?.dryRun || !enabled() || active.name !== current()) return;
        // Historical card output must not become the format example for a new reply.
        const { historyText } = use(active.spec);
        for (const [i, m] of (event.chat || []).entries()) {
            if (m.role !== 'assistant') continue;
            let content = m.content;
            if (typeof content === 'string') content = historyText(content);
            else if (Array.isArray(content))
                content = content.map((p) => (typeof p?.text === 'string' ? { ...p, text: historyText(p.text) } : p));
            if (content !== m.content) event.chat[i] = { ...m, content };
        }
        const parts =
            event.chat?.flatMap((m) =>
                typeof m.content === 'string' ? [m.content] : (m.content || []).map((p) => p.text || '')
            ) || [];
        const plots = active.plots || [];
        // Presets can fold whitespace after the extension slot is inserted.
        // Do not append the same original a second time for a formatting change.
        const compact = (text) => text.replace(/\s+/gu, '');
        const normalized = parts.map(compact);
        const present = (text) => {
            const key = compact(text);
            return !!key && normalized.some((t) => t.includes(key));
        };
        const assembled = (p) => (p.novel ? present(p.body) : present(p.heading));
        const missing = plots.filter((p) => !assembled(p));
        const records = (active.recalled || []).filter((text) => !present(text));
        const dates = active.dates || [],
            missingDates = dates.filter((text) => !present(text));
        const missingAgenda = active.agenda && !present(active.agenda);
        // A preset may drop the entire extension slot. Restore exactly
        // what was packed, including state, without replaying a partial slot.
        const slotAbsent =
            active.preview &&
            !present(active.preview) &&
            !active.preview.split('\n').some((line) => line && present(line));
        if (
            (missing.length || records.length || missingDates.length || missingAgenda || slotAbsent) &&
            event.chat?.length
        ) {
            const pos = event.chat.findLastIndex((m) => m.role === 'user');
            const memory = slotAbsent
                ? active.preview
                : [
                      ...(missingAgenda ? [active.agenda] : []),
                      ...(missingDates.length ? [active.calendarHead, ...missingDates] : []),
                      ...(records.length ? ['相关记录', ...records] : []),
                  ].join('\n');
            const content = combine(memory, missing);
            event.chat.splice(pos < 0 ? event.chat.length : pos, 0, { role: 'system', content });
            normalized.push(compact(content));
        }
        const ok = !active.preview || present(active.preview);
        const count = plots.filter(assembled).length;
        const status = view.preview
            ? ok && count === plots.length
                ? '已在酒馆组装的请求中找到'
                : '没有找到完整注入内容'
            : '本轮无注入';
        const history = active.recallRefs?.filter((ref) => present(ref.text));
        active.sentReferences = history;
        const originals = plots.filter((p) => p.novel);
        const books = plots.filter((p) => !p.novel);
        const sent = originals.filter(assembled);
        const focus = originals.find((p) => p.current);
        log.add('assembly', !view.preview ? 'absent' : ok && count === plots.length ? 'assembled' : 'missing',
            { count:history?.length });
        update({
            cardReference: sent.find((p) => p.current)?.cardReference ?? null,
            capture: [
                status,
                books.length ? '剧情 ' + books.filter(assembled).length + '/' + books.length : '',
                originals.length
                    ? '原文注入 ' +
                      sent.length +
                      '/' +
                      originals.length +
                      (focus?.whole ? ' 章 · ' : ' 段 · ') +
                      sent.reduce((n, p) => n + p.body.length, 0) +
                      ' 字'
                    : '',
                focus?.whole
                    ? assembled(focus)
                        ? '当前整章已注入' + (focus.edited ? '（已排除改写部分）' : '')
                        : '当前整章未注入'
                    : focus
                      ? assembled(focus)
                          ? '当前选段已注入 ' + focus.body.length + ' 字'
                          : '当前选段未注入'
                      : originals.length
                        ? '仅有邻近或另查片段'
                        : '',
                history ? '旧记忆 ' + history.length + ' 条' : '',
                active.agenda ? (present(active.agenda) ? '剧情排期已注入' : '剧情排期未注入') : '',
                dates.length ? '亲历日期 ' + dates.filter(present).length + '/' + dates.length + ' 天' : '',
            ]
                .filter(Boolean)
                .join(' · '),
        });
    }
    async function persist(floor, body, turn, correct = false) {
        guard(turn.n, turn.name);
        await secretsReady;
        const key = (await lineage(context(), floor)).turns.at(-1);
        guard(turn.n, turn.name);
        if (key?.floor !== floor || body !== context().chat[floor]?.mes) return;
        const run = async () => {
            guard(turn.n, turn.name);
            if (turn.recover && (!pending(key.id) || turn.recover !== key.id)) return;
            if (!correct) {
                running.add(key.id);
                if (!turn.recover)
                    pending(key.id, JSON.stringify(['memory', 'delta'].filter((k) => roleConfig(k).key)));
            }
            try {
                const completed = await saveTurn(key, body, turn, correct);
                if (completed && !correct && turn.n === epoch) pending(key.id, null);
            } finally {
                running.delete(key.id);
            }
        };
        if (globalThis.navigator?.locks) return navigator.locks.request(ticket(key.id), run);
        return run();
    }
    async function saveTurn(expected, body, turn, correct) {
        const floor = expected.floor;
        const { n, name, spec = template() } = turn;
        const runtime = use(spec);
        guard(n, name);
        const session = turn.replay?.session;
        let data,
            existing,
            key = expected;
        if (session) {
            turn.replay.check();
            existing = session.byId.get(key.id);
            // Reuse one branch snapshot. Feed back committed rows in floor order, never future state.
            const { scope, path, revision } = session,
                seed = runtime.seed(floor);
            const prior = Array.from(session.byId.values())
                .filter((r) => r.floor < floor)
                .sort((a, b) => a.floor - b.floor);
            const past = project(prior, path, seed);
            data = { ...past, ...shelf([], past.active, scope), revision, path, seed };
        } else {
            data = await read(floor, spec);
            key = data.turns.at(-1);
            if (key?.id !== expected.id || context().chat[floor]?.mes !== body) return;
            existing = data.active.find((r) => r.id === key.id);
            if (!correct && existing?.memory && existing?.delta) return true;
        }
        if (turn.recover) {
            const required = JSON.parse(pending(key.id) || '[]');
            if (required.some((k) => !existing?.[k] && !roleConfig(k).key)) {
                update({ held: '后台任务中断，请在设置中重新填写本页密钥后继续。' });
                return false;
            }
            if (view.held) update({ held: '' });
        }
        const parts = segments(body);
        if (!parts.length) {
            // A clean transport stop can still contain only a private block.
            // This text cannot be recovered by retrying the extraction jobs.
            pending(key.id, null);
            update({
                held: '第 ' + floor + ' 楼没有可识别的正文，记忆和状态暂未写入。请检查分隔标签，编辑正文或重新生成。',
            });
            return false;
        }
        const generic = spec.base === 'generic' && !runtime.provider?.sourceContextHandled;
        const header = runtime.header(body);
        const payload = { user: turn.query, parts, header };
        const turnEra = runtime.era(data.state);
        const material = async (target) => {
            const key = bookKey(target, spec);
            if (turn.sourceBook?.key === key) return turn.sourceBook;
            if (session?.books.has(key)) return session.books.get(key);
            const source = await loadBook(target, spec).catch(() => runtime.readBook(null, target));
            if (source.key === key) session?.books.set(key, source);
            return source;
        };
        const { world, profiles } = await material(turnEra);
        guard(n, name);
        const promises = outstanding(data.state, data.events, body);
        const attributes = directory(data.modules, turn.query + '\n' + body);
        const powers = {
            template: spec,
            excludedFields: runtime.excludedFields,
            book: profiles,
            state: data.state,
            seed: data.seed,
            header,
            user: turn.query,
            playerName: playerName(data.seed),
            promises,
        };
        const prose = parts.map((p) => p.text).join('');
        if (generic) Object.assign(payload, sourceContext(context(), world, turn.query + '\n' + prose));
        const specialty = runtime.facts(world, data.state, body, powers.book);
        const inventories = inventoryOf(data.state, body);
        const basis = inventoryBasis(data, inventories);
        powers.inventoryBasis = basis;
        const missingItems = missingNotes(data.state);
        const glossary = missingItems.length
            ? Object.fromEntries(missingItems.map(({ name }, i) => [i + 1, name]))
            : undefined;
        let writing = Promise.resolve(),
            version = existing?.version || 0;
        const rows = {};
        const turnTask = (role, payload) => task(role, payload, rows, turn.replay?.signal, spec);
        let worldError = '';
        const preserveEdits = (value) => ({
            ...value,
            ...(existing?.memory?.edits ? { edits: existing.memory.edits } : {}),
            ...(existing?.memory?.stateEdits ? { stateEdits: existing.memory.stateEdits } : {}),
        });
        const evolve = async (memory, delta) => {
            guard(n, name);
            const past = data.active.filter((r) => r.id !== key.id);
            const next = project([...past, { ...key, memory, delta }], data.path, data.seed);
            const nextEra = runtime.era(next.state);
            const nextWorld = nextEra === turnEra ? world : (await material(nextEra)).world;
            const director = runtime.provider?.director ?? { evolutionInput, plannerRequest, acceptWorld };
            const input = director.evolutionInput({
                previous: data.state,
                state: next.state,
                changes: delta.changes,
                events: next.events,
                active: past,
                world: nextWorld,
                template: spec,
                era: nextEra,
                body,
                floor,
                player: powers.playerName || context().name1,
            });
            guard(n, name);
            if (!input) return;
            const service = roleConfig('world');
            let result = { people: [], developments: [] };
            if (service?.model && service.url && (input.localWorld || input.actors.length)) {
                try {
                    result = await turnTask('world', {
                        ...director.plannerRequest(input),
                        ...(payload.setting ? { setting: payload.setting } : {}),
                    });
                } catch (e) {
                    guard(n,name);
                    if (e.name === 'AbortError' || !runtime.provider?.director || session) throw e;
                    if (rows.world) rows.world.status = '失败';
                    worldError = '世界演化 · ' + e.message;
                }
            }
            return director.acceptWorld(result, { ...input, template: spec }, floor);
        };
        const commit = async (lane, value, currentMemory) => {
            if (lane === 'memory') value = preserveEdits(value);
            if (lane === 'delta') {
                value = mergeScene(value, header);
                const cfg = roleConfig('world');
                if (runtime.provider?.director || (cfg?.url && cfg.model)) {
                    try {
                        const event = await evolve(await currentMemory(), value);
                        if (event) value.world = event;
                    } catch (e) {
                        guard(n, name);
                        if (rows.world) rows.world.status = '失败';
                        worldError = '世界演化 · ' + e.message;
                    }
                }
            }
            // Serialize only the short SQLite writes. A slow model must not hide a finished result.
            const next = writing.then(async () => {
                guard(n, name);
                const saved = await writeReceipt(
                    db,
                    { ...key, version, [lane]: value, correct },
                    async () => {
                        guard(n, name);
                        const check = await lineage(context(), floor);
                        guard(n, name);
                        if (check.path.get(floor) !== key.id) throw new DOMException('楼层已更换', 'AbortError');
                    },
                    () => {
                        guard(n, name);
                        rows[lane].record('storage');
                        update({ error: '存档连接中断，正在核对这一楼的保存结果' });
                    }
                );
                version = saved.version;
                guard(n, name);
                const updated = await read();
                if (lane === 'memory' || rawEnabled()) void prepareArchive(updated).catch(fail);
                const savedDetail = (count) => '已保存' + (count ? ' · 过滤 ' + count + ' 项未通过校验的记录' : '');
                rows[lane].record('saved',{count:value.omitted});
                rows[lane].detail = savedDetail(value.omitted);
                if (value.world && rows.world) rows.world.record('saved',{count:value.world.unmatched});
                if (value.world && rows.world) rows.world.detail = savedDetail(value.world.unmatched);
            });
            writing = next.catch(() => {});
            return next;
        };
        const { checked, connections, extend, snapshot } = writerHistory(data, floor, {
            query: turn.query,
            body,
            preview: turn.preview,
            refs: turn.sentReferences ?? turn.recallRefs,
            chat: context().chat,
            association: turn.association,
            names: () => memoryNames(world, data.state),
            live: () => n === epoch && !turn.replay?.signal.aborted,
        });
        const goals = roleConfig('world').url ? goalChecks(data.active, turnEra, data.events, data.state, body) : [];
        // A structural change is a hint for this turn only. Never make the
        // ordinary state receipt depend on the optional design request.
        const review = workshopApi.auto();
        let needsDesign = false;
        const jobs = {
            memory: async () => {
                if (extend) await extend();
                guard(n, name);
                return turnTask('memory', { ...payload, ...snapshot(), ...(goals.length ? { goals } : {}) });
            },
            delta: async () => {
                const focused = currentRoles(focusState(data.state, prose, world), profiles);
                const value = await turnTask('delta', {
                    ...payload,
                    profileReview: profileReview(focused),
                    ...(spec.fields.some((f) => f.target === 'items') ? { itemDetails: itemContext(focused) } : {}),
                    ...(review ? { reviewStructure: true } : {}),
                    ...(attributes.length ? { attributes } : {}),
                    ...(promises.length ? { promises } : {}),
                    inventories,
                    ...(basis.length ? { inventoryBasis: basis } : {}),
                    glossary,
                    ...specialty,
                    playerName: powers.playerName,
                    ...appearanceContext(
                        focused,
                        powers.book,
                        mentionedPeople(world, prose, [...profiles.keys()]),
                        data.state
                    ),
                    current: describeState(
                        focused.filter((s) => s.field !== '物品'),
                        body
                    ),
                    scene: turn.preview || '',
                });
                needsDesign = review && value?.design === true;
                return value;
            },
        };
        if (turn.replay) {
            const { signal, check, chosen } = turn.replay;
            const refreshState = [...stateKeys, 'modules'].some((k) => chosen.has(k));
            const skip = {
                memory: chosen.has('memory') ? undefined : existing?.memory || true,
                delta: !refreshState,
            };
            const { out, errors } = await summarizeTurn(
                parts,
                jobs,
                skip,
                null,
                inventories,
                checked,
                missingItems,
                powers,
                connections
            );
            check();
            if (errors.length) throw Error(errors.join(' / '));
            const memory = out.memory ? preserveEdits(out.memory) : existing?.memory;
            const delta = combineState(existing?.delta, out.delta && mergeScene(out.delta, header), chosen);
            const packet = { ...key, version };
            if (out.memory) packet.memory = memory;
            if (refreshState) packet.delta = delta;
            const next = delta || { changes: [] };
            if (chosen.has('world')) {
                const result = await evolve(memory, next);
                check();
                if (result) packet.delta = { ...next, world: result };
                else if (next.world) {
                    packet.delta = { ...next };
                    delete packet.delta.world;
                }
            }
            if (chosen.has('modules')) {
                const opt = workshopApi.settings().templates || [];
                const templates = workshopApi
                    .templates()
                    .filter((t) => opt.includes(t.key))
                    .map((t) => t.data);
                const result = await turnTask(
                    'modules',
                    designInput({ ...payload, changes: next.changes }, data.modules, templates)
                );
                check();
                const items = proposal(result, data.modules, parts);
                // Retain manual changes and stable IDs referenced by later turns.
                const prior = existing?.sheet?.items || [];
                const changes = new Map(prior.map((m) => [m.id, m]));
                for (const item of items) {
                    const old = prior.find((m) => m.name === item.name && m.group === item.group);
                    const id = old?.id || item.id;
                    changes.set(id, { ...item, id });
                }
                packet.sheets = [...changes.values()];
                packet.revision = data.revision;
            }
            if (!packet.delta && !packet.memory) return true;
            const verified = await lineage(context(), floor);
            check();
            if (verified.path.get(floor) !== key.id) throw Error('楼层已变更，已停止重算');
            // All selected lanes for this floor share one optimistic transaction.
            const saved = await db('rebuild', packet);
            const updated = { ...existing, ...saved };
            session.byId.set(key.id, updated);
            if (updated.sheet) session.revision = Math.max(session.revision, updated.sheet.rev);
            for (const row of Object.values(rows)) {row.detail = '已重新保存';row.record('saved');}
            return true;
        }
        const { out, errors } = await summarizeTurn(
            parts,
            jobs,
            correct ? { delta: true } : existing,
            commit,
            inventories,
            checked,
            missingItems,
            powers,
            connections
        );
        guard(n, name);
        const completed = !!((existing?.memory || out.memory) && (existing?.delta || out.delta));
        if (worldError) errors.push(worldError);
        for (const lane of ['memory', 'delta']) {
            if (!out[lane] && rows[lane]?.status === '已返回') {
                rows[lane].status = '失败';
                rows[lane].failure = {issue:'save'};
                rows[lane].record('failed', rows[lane].failure);
            }
        }
        if (!completed && !errors.length) errors.push('记忆或状态尚未保存');
        if (completed && !errors.length && Object.keys(out).length) finished++;
        if (errors.length) update({ error: errors.join(' / ') });
        if (completed && out.delta && !correct && needsDesign) workshopApi.start(key, payload);
        notify();
        return completed;
    }
    function enqueue(floor, turn, correct = false) {
        const m = context().chat[floor];
        if (!m?.mes || m.is_user || m.is_system || m.is_hidden) return;
        const body = m.mes;
        tail = tail
            .then(() => persist(floor, body, turn, correct))
            .catch((e) => {
                if (turn.n === epoch) fail(e);
            });
        return tail;
    }
    async function recover() {
        if (!enabled()) return;
        const n = epoch,
            name = current();
        const { turns } = await lineage(context());
        guard(n, name);
        for (const { id, floor } of turns) {
            const token = pending(id);
            if (!token || running.has(id)) continue;
            const query = storyText(
                context()
                    .chat.slice(0, floor)
                    .findLast((m) => m.is_user)?.mes
            );
            await enqueue(floor, { n, name, query, recover: id });
            guard(n, name);
        }
    }
    function receive(floor, type) {
        const turn = active;
        if (!turn || type === 'first_message' || floor <= turn.end || !enabled() || current() !== turn.name) return;
        const stream = context().streamingProcessor;
        turn.reader.abort();
        turn.association?.stop();
        active = null;
        clear();
        if (stream?.isStopped || stream?.abortController?.signal.aborted) return;
        // Older hosts have no terminal signal. Keep their ordinary message lifecycle.
        const reason = stream?.generator?.finishReason;
        // A transport terminator alone is not a model result on PG. Providers
        // that normally end with [DONE] alone retain their existing behavior.
        if (reason !== undefined && reason !== 'stop' && (reason !== 'done' || turn.expectsFinishReason)) {
            const detail = reason === 'length' ? '达到输出上限' : '未正常结束';
            update({
                held:
                    '第 ' +
                    floor +
                    ' 楼' +
                    detail +
                    '，记忆和状态暂未写入。可续写或重新生成，确认正文完整时可在后台任务里补齐最近一楼。',
            });
            return;
        }
        if (view.held) update({ held: '' });
        turn.association?.seal(context().chat[floor]?.mes || '');
        void enqueue(Number(floor), turn);
    }
    function generationSettings(data) {
        if (!active || !enabled() || active.name !== current()) return;
        active.expectsFinishReason = supportsPG(data?.model);
        if (
            data?.chat_completion_source === 'custom' &&
            data.messages?.some(
                (m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes(active.query)
            )
        )
            if (active.expectsFinishReason && !minimumPG(data))
                update({ error: '未能合并自定义请求体，已保留原参数。请在本轮请求中核对推理设置。' });
    }
    async function refresh() {
        try {
            const data = await read();
            // A UI refresh must not supersede an in-flight player's search.
            void prepareArchive(data).catch(fail);
        } catch (e) {
            fail(e);
        }
    }
    return {
        backups,
        get storageDriver(){return storage.driver;},
        closeStorage(){backups.close();storage.close();},
        detectStorage: storage.detect,
        modelsChanged,
        authorTemplate,
        editionAware,
        template,
        book,
        loadBook,
        scene,
        era,
        syncEra,
        ensureAutoEnable,
        setMaster,
        activateScope,
        configured,
        secretsReady,
        setSecret,
        schemeKeys: keys,
        listModels: async (data) => {
            const record=log.begin('models');
            try{
                await secretsReady;
                const result=await modelList(context,db,keys,data,AbortSignal.timeout(17000));
                record('returned',{items:result.models.length});
                return result;
            }catch(error){
                record(error.name==='AbortError'?'stopped':'failed',diagnostic(error));
                throw error;
            }
        },
        avatars: (data) => db('avatars', data),
        novels: async (data, key) => {
            if (!key || library.key() !== key) throw Error('角色卡或资料世界书已变更');
            const scope = await digest(key);
            if (library.key() !== key) throw Error('角色卡或资料世界书已变更');
            return db('novels', { ...data, scope }, AbortSignal.timeout(120000));
        },
        workshop: workshopApi,
        library,
        config,
        keys,
        saved,
        current,
        enabled,
        editEvent,
        editState,
        replay,
        hasWorld: () => !!(roleConfig('world').url && roleConfig('world').model),
        removePerson: (name) => editState('removePerson', { name }),
        removeItem: (target) => editState('removeItem', target),
        removeWorld: (target) => editState('removeWorld', target),
        loadPowers,
        before,
        capture,
        generationSettings,
        receive,
        reset,
        cancel,
        fail,
        tasks,
        log,
        get data() {
            return view;
        },
        get finished() {
            return finished;
        },
        get action() {
            return jobs.size
                ? [...jobs.keys()].some((t) => t.role === 'recall' || t.role === 'retrieval' || t.role === 'novels')
                    ? 'reading'
                    : 'writing'
                : 'idle';
        },
        stream(text) {
            active?.association?.preview(text);
        },
        refresh,
        rawEnabled,
        setRaw,
        retry(floor, correct = false) {
            if (!enabled()) return;
            if (view.held && floor === context().chat.length - 1) update({ held: '' });
            const query = storyText(
                context()
                    .chat.slice(0, floor)
                    .findLast((m) => m.is_user)?.mes
            );
            return enqueue(floor, { n: epoch, name: current(), query }, correct);
        },
        stop,
        recover: () => recover().catch(fail),
        // The streaming frontend can release the UI just before MESSAGE_RECEIVED.
        end() {
            const last = active;
            clear();
            clearTimeout(endTimer);
            endTimer = setTimeout(() => {
                if (active === last) {
                    last?.reader.abort();
                    last?.association?.stop();
                    active = null;
                }
            }, 1200);
        },
        settle: () => tail,
    };
}
