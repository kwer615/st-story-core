import { projectRelations } from './memory-relations.js';
import { stateLimit, stateBudget } from './field-guide.js';
import { applyManualEdits, applyStateEdits, revise } from './revisions.js';
import { clip, items, evidence } from './memory-citation.js';
import { memoryResult, groundedEvent, correctEvent } from './memory-write.js';
import { storageAvatar } from './card-storage.js';
import { readExtras } from './modules.js';
import { readFacets, projectFacets, updateItemFacets } from './card-facets.js';
import { resolved, applyClosures, retireChanged } from './agreements.js';
import { readSkills, readRings, readPlayerPowers, projectSkills } from './soul-skills.js';
import { personalFields, copiedBiography } from './people.js';
import { favorText } from './favor.js';
import { playerField, playerFields, playerName, playerOpening, reconcilePlayer } from './player.js';
import {
    normalizeProfiles,
    afterRemoval,
    wear,
    visualChanges,
    losesVisualDetail,
    bodyRecord,
    femaleField,
    bodyFingerprint,
} from './appearance.js';
import { inventoryChange } from './inventory.js';
import { reviewItems, itemClock, itemMentions } from './item-lifetime.js';
import { relativeDate, storyDays, sceneTime, dayWords, datedRecord } from './story-days.js';
import { readNotes, addedNotes, projectNotes } from './item-notes.js';

// Immutable branch identity. A swipe or an edit changes that turn and every descendant.
export { memoryResult } from './memory-write.js';
const cache = new WeakMap();
export async function digest(text) {
    if (!globalThis.crypto?.subtle) throw Error('独立存档需要 localhost 或 HTTPS');
    const value = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(value), (n) => n.toString(16).padStart(2, '0')).join('');
}
// The public identity follows the active card. Only persisted data follows a local rename.
export function liveScope(ctx, avatar = ctx.characters?.[ctx.characterId]?.avatar) {
    const key = ctx.getCurrentChatId?.() || ctx.chatId;
    if (!key) return '';
    return JSON.stringify([ctx.groupId ?? avatar ?? ctx.name2, key]);
}
export function scopeName(ctx) {
    return liveScope(ctx, storageAvatar(ctx));
}
export async function lineage(ctx, through = Infinity) {
    const name = scopeName(ctx);
    if (!name) throw Error('请先打开一段聊天');
    const scope = await digest(name);
    let prev = scope,
        parent = '';
    const path = new Map(),
        turns = [];
    const rows = ctx.chat.slice(0, through + 1);
    for (const [floor, m] of rows.entries()) {
        if (!m || m.is_system || m.is_hidden || !m.mes) continue;
        let c = cache.get(m);
        if (
            !c ||
            c.prev !== prev ||
            c.text !== m.mes ||
            c.swipe !== m.swipe_id ||
            c.user !== m.is_user ||
            c.floor !== floor
        ) {
            c = {
                prev,
                text: m.mes,
                user: m.is_user,
                swipe: m.swipe_id,
                floor,
                id: await digest(JSON.stringify([prev, floor, m.is_user, m.swipe_id || 0, m.mes])),
            };
            cache.set(m, c);
        }
        prev = c.id;
        if (!m.is_user) {
            path.set(floor, prev);
            turns.push({ scope, floor, id: prev, parent });
            parent = prev;
        }
    }
    return { scope, path, turns };
}
// Standalone copy of core/protocol.js (normalizeThoughtMarkers).
function normalizeThoughtMarkers(input, streaming = true) {
    let text = String(input ?? '');
    if (!/[<&-]/.test(text)) return text;
    // Only decode a candidate suffix for prefix comparison, never the prose.
    if (streaming) {
        let start = -1;
        for (const match of text.matchAll(/(?:<|&lt;)!/gi)) start = match.index;
        if (start >= 0) {
            const tail = text
                .slice(start)
                .toLowerCase()
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&(?:[lg]t?)?$/, '')
                .replace(/\s/g, '');
            const markers = [
                '<!---->',
                ...['think', 'thought', 'thinking', 'think_nya'].map((t) => '<!--</' + t + '>-->'),
            ];
            if (markers.some((m) => m.startsWith(tail) && m !== tail)) text = text.slice(0, start);
        }
        text = text
            .replace(/(?:<|&(?:l(?:t;?)?)?)$/i, '')
            .replace(/(?:^|(?<=[>\n]))[ \t]*-(?:-(?:&(?:gt?)?)?)?$/i, '');
    }
    // Protect ordinary comments, including their closing lines. A footer may
    // be the only end of an open thought. Preserve that boundary for parsing.
    const open = new Set();
    const tokens =
        /(?:<|&lt;)!--\s*(?:(?:<|&lt;)\/(think|thought|thinking|think_nya)\s*(?:>|&gt;)(?:\s*--(?:>|&gt;))?|--(?:>|&gt;))|((?:<|&lt;)!--[\s\S]*?--(?:>|&gt;))|(?:<|&lt;)(\/?)(think|thought|thinking|think_nya)(?=\s|>|&gt;)([^<>]*?)(?:>|&gt;)|(^|<douluo_scene\b[^>]*>|<\/style\s*>)(?:[ \t]*--(?:>|&(?:amp;)?gt;))+/gim;
    return text.replace(tokens, (token, footer, comment, slash, tag, attrs, head) => {
        if (comment) return comment;
        if (head !== undefined) return head;
        if (tag) {
            // The formatter escapes examples inside a real thought block.
            if (token.startsWith('&') && open.size && !open.has('&' + tag.toLowerCase())) return token;
            const key = (token.startsWith('&') ? '&' : '') + tag.toLowerCase();
            if (slash) open.delete(key);
            else open.add(key);
            return '<' + slash + tag + attrs + '>';
        }
        if (!footer) return '';
        const key = footer.toLowerCase();
        return open.delete(key) || open.delete('&' + key) ? '</' + footer + '>' : '';
    });
}

const withoutNotes = (s) =>
    normalizeThoughtMarkers(s)
        .replace(
            /<(thought|think|thinking|cot|kcat|kcat_think|kcat_thought|K猫|推演|思考|think_nya|report_nya)~?(?=[\s>])[^>]*>[\s\S]*?<\/\1~?\s*>/gi,
            ''
        )
        .replace(
            /<(?:thought|think|thinking|cot|kcat|kcat_think|kcat_thought|K猫|推演|思考|think_nya|report_nya)~?(?=[\s>])[^>]*>[\s\S]*?(?=<douluo_scene\b|$)/gi,
            ''
        )
        .replace(
            /<(douluo_state|UpdateVariable|douluo_memory|douluo_choices|parallel_world|action_choices|selection|selections|options|script|style|math)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
            ''
        );
export const storyText = (s) =>
    normalizeThoughtMarkers(
        withoutNotes(s)
            // Inline ring artwork can otherwise split a spoken skill across two parts.
            .replace(/<svg\b[^>]*?\/>|<svg\b[^>]*>[\s\S]*?<\/svg\s*>/gi, '')
            .replace(/<douluo_scene\b[^>]*>|<\/?span\b[^>]*>/gi, ''),
        false
    ).trim();
export function sceneFields(body) {
    const tag = withoutNotes(body).match(/<douluo_scene\b([^>]*)>/i)?.[1] || '';
    const fields = { time: '时间', location: '地点', weather: '天气', stage: '阶段' };
    return [...tag.matchAll(/(?:^|\s)(time|location|weather|stage)\s*=\s*(["'])([^"'<>]{1,600})\2/g)]
        .map(([, key, , v]) => ({ type: '场景', name: '场景', field: fields[key], value: v.trim(), quote: v.trim() }))
        .filter((s) => s.value && !/X年|历法名|具体场所|本局当前阶段|当前天气/.test(s.value));
}
export function mergeScene(delta, header) {
    // A scene heading describes the opening. Explicit end-of-turn changes take priority.
    const fields = new Set(delta.changes.filter((c) => c.type === '场景').map((c) => c.field));
    const missing = header.filter((c) => !fields.has(c.field));
    const clock = header.find((c) => c.field === '时间')?.value;
    if (clock)
        for (const c of delta.changes) {
            if (
                c.type !== '场景' ||
                c.field !== '时间' ||
                relativeDate(c.value) ||
                /\d+日|明日|\d+[-/.]\d+[-/.]\d+/.test(c.value)
            )
                continue;
            const date = clock.match(/^.*?\d+月\d+日/)?.[0];
            if (date) c.value = date + ' ' + c.value;
        }
    const relative = delta.changes.some((c) => c.type === '场景' && c.field === '时间' && relativeDate(c.value));
    return {
        ...delta,
        ...(relative && clock && !relativeDate(clock) ? { openingDate: clock } : {}),
        changes: [...delta.changes, ...missing].slice(0, 200),
    };
}
export function segments(raw, limit = 650) {
    const text = storyText(raw),
        rows = [];
    let start = 0;
    while (start < text.length) {
        let end = Math.min(text.length, start + limit);
        if (end < text.length) {
            const part = text.slice(start, end);
            const cut = Math.max(...['。', '！', '？', '\n'].map((c) => part.lastIndexOf(c)));
            if (cut > limit * 0.55) end = start + cut + 1;
        }
        rows.push({ id: rows.length + 1, text: text.slice(start, end) });
        start = end;
    }
    return rows;
}
const fields = {
    场景: ['时间', '地点', '天气', '阶段', '剧情编号', '下一步'],
    人物: ['在场', '物品', ...personalFields],
    主角: playerFields,
};
// Resolve aliases before validation and replay. null = redundant identity;
// undefined = a real update without a valid destination.
function stateOwner(row, lead) {
    if (typeof row?.type !== 'string' || typeof row.field !== 'string') return;
    const kind = row.type.trim();
    if (!Object.hasOwn(fields, kind)) return;
    const actor = kind === '人物' ? clip(row.name, 28) : kind;
    if (!actor) return;
    const name = kind === '人物' && actor === lead ? '主角' : actor;
    const type = name === '主角' ? '主角' : kind;
    const key = row.field.trim();
    const field = type === '场景' ? key : type === '人物' && key === '好感度' ? '好感' : playerField(key);
    if (type === '主角' && field === '在场') return null;
    if (type !== '场景' && field === '姓名') {
        const value = typeof row.value === 'string' ? row.value.trim() : '';
        if (value === name || (type === '主角' && value === lead)) return null;
        return;
    }
    if (!fields[type].includes(field)) return;
    return { type, name, field };
}
export function stateResult(raw, parts, inventories = {}, pending = [], powers) {
    if (!Array.isArray(raw?.changes)) throw Error('缺少状态变更清单');
    const lead =
        playerName(powers?.state) ||
        playerName(powers?.seed) ||
        powers?.playerName ||
        (!powers?.seed && playerOpening(powers?.user).name);
    const changes = new Map();
    const cast = items(raw.cast, 40).map((p) => ({
        type: '人物',
        name: p?.name,
        field: '在场',
        value: p?.presence,
        quote: p?.quote,
    }));
    const additions = [],
        itemLife = reviewItems(raw.itemScope, inventories, parts);
    const inventory = items(raw.inventory, 40)
        .map((edit) => inventoryChange(edit, inventories, lead))
        .filter((row) => row !== null);
    const updates = [...cast, ...items(raw.changes, 200), ...visualChanges(items(raw.appearance, 40)), ...inventory];
    const omittedReasons = {};
    const reject = (reason) => {
        omittedReasons[reason] = (omittedReasons[reason] || 0) + 1;
    };
    const seenBody = new Map();
    for (const existing of powers?.state || []) {
        if ((existing?.type !== '人物' && existing?.type !== '主角') || !femaleField(existing.field)) continue;
        const fp = bodyFingerprint(existing.value);
        if (fp.length >= 12)
            seenBody.set(existing.field + '\0' + fp, existing.type === '主角' ? '主角' : existing.name);
    }
    for (const row of updates) {
        const owner = stateOwner(row, lead);
        if (owner === null) continue;
        if (!owner) {
            reject(row === undefined ? 'inventory' : 'field');
            continue;
        }
        const { type, field, name } = owner;
        if (powers?.excludedFields?.has(field)) {
            reject('field');
            continue;
        }
        const numeric =
            Number.isFinite(row.value) &&
            ['等级', '年龄', '魂力', '先天魂力', '资金', '好感', '体魄'].includes(field);
        const value = numeric
            ? String(row.value)
            : bodyRecord(field, row.value)
              ? row.value.trim()
              : clip(row.value, field === '物品' ? 2048 : stateLimit);
        // Opening scene fields are merged once, after end-of-turn changes.
        // Never treat a copied heading as evidence of movement in the prose.
        if (
            type === '场景' &&
            powers?.header?.some((h) => h.field === field && h.value === value && h.quote === row.quote)
        )
            continue;
        let quote = clip(row.quote, 110);
        if (!value || quote.length < 2) {
            reject(!value ? 'value' : 'quote');
            continue;
        }
        const hit = evidence(parts, quote)[0];
        if (hit) quote = hit.quote;
        else {
            // A copied player line may identify a location, but only narration can certify arrival.
            const location = (type === '场景' && field === '地点') || (type === '主角' && field === '位置');
            if (!location || value.length < 2 || !quote.includes(value)) {
                reject('quote');
                continue;
            }
            const opening = parts[0]?.text.trim().split(/[。！？\n]/)[0] || '';
            if (!opening.startsWith(value) || opening.startsWith(value + '的方向')) {
                reject('quote');
                continue;
            }
            quote = opening.slice(0, 100);
        }
        if (field === '在场' && !['是', '否', '附近', '远程', '不明'].includes(value)) {
            reject('presence');
            continue;
        }
        if (field === '剧情编号' && !/^(?:支线|D[1-4](?:·神界)?·\d{3}(?:#\d+)?)$/.test(value)) {
            reject('plot');
            continue;
        }
        const key = JSON.stringify([type, name, field]);
        if (type === '人物' && field === '身份' && copiedBiography(value, powers?.book?.get(name), quote)) {
            reject('biography');
            continue;
        }
        if (field === '物品' && !inventory.includes(row) && powers?.state) {
            // A whole-bag rewrite would bypass slot ownership, intake checks and expiration.
            reject('inventory');
            continue;
        }
        if (field === '物品' && inventory.includes(row)) {
            additions.push(...(row.notes || []));
            itemLife.push(...row.tracking);
        }
        if (femaleField(field)) {
            const fp = bodyFingerprint(value);
            if (fp.length >= 12) {
                const prevOwner = seenBody.get(field + '\0' + fp);
                if (prevOwner && prevOwner !== name) {
                    reject('duplicateBody');
                    continue;
                }
                seenBody.set(field + '\0' + fp, name);
            }
        }
        const remove = wear.has(field) && row.remove === true;
        if (!remove && losesVisualDetail(field, value, changes.get(key)?.value, quote)) continue;
        changes.set(key, { type, name, field, value, quote, ...(remove ? { remove: true } : {}) });
    }
    const verified = (q) => evidence(parts, q)[0]?.quote;
    const user = storyText(powers?.user || '');
    const player = powers?.excludedFields
        ? {}
        : readPlayerPowers(raw, lead, verified, user ? [...parts, { text: user }] : parts);
    const npc = (rows) => items(rows, 60).filter((r) => !lead || clip(r?.name, 28) !== lead);
    const rings = powers?.excludedFields ? [] : readRings(npc(raw.soulRings), verified);
    const skills = powers?.excludedFields ? [] : readSkills(npc(raw.soulSkills), powers, verified, rings);
    const omitted = Object.values(omittedReasons).reduce((sum, n) => sum + n, 0);
    const result = {
        changes: normalizeProfiles([...changes.values()]),
        omitted,
        ...(omitted ? { omittedReasons } : {}),
        ...player,
    };
    const extras = readExtras(
        raw.extras,
        parts.map((p) => p.text)
    );
    if (extras.length) result.extras = extras;
    const facets = readFacets(raw.facets, powers?.template, verified);
    Object.assign(result, facets);
    const closed = resolved(raw.closed, powers?.promises, verified);
    if (closed.length) result.closed = closed;
    const notes = [...readNotes(raw.itemNotes, pending), ...addedNotes(additions)];
    if (skills.length) result.soulSkills = skills;
    if (rings.length) result.soulRings = rings;
    if (notes.length) result.itemNotes = notes;
    if (itemLife.length) result.itemLife = itemLife;
    if (
        omitted &&
        !result.changes.length &&
        !skills.length &&
        !rings.length &&
        !Object.keys(player).length &&
        !extras.length &&
        !Object.keys(facets).length &&
        !closed.length &&
        !notes.length &&
        !itemLife.length
    )
        throw Error('状态变更缺少有效字段或正文依据');
    const mentions = itemMentions(inventories, parts);
    if (mentions.length) result.itemMentions = mentions;
    if (
        raw.sceneChanged === true &&
        result.changes.some((s) => s.field === '地点' || (s.type === '主角' && s.field === '位置'))
    )
        result.sceneChanged = true;
    return result;
}
// A more specific label inside one venue does not move nearby people.
// A new path, another room number or an explicit transition ends the scene.
function refinesVenue(a, b) {
    const [base, full] = [a, b].sort((x, y) => x.length - y.length);
    const leaf = base.split(/[·/＞>]/u).at(-1);
    const detail = full.slice(base.length);
    return (
        leaf.length >= 2 &&
        full.startsWith(base) &&
        !!detail &&
        !/[·/＞>]/u.test(detail) &&
        !(/\d$/u.test(base) && /^\d/u.test(detail))
    );
}
export function project(rows, path, seed = []) {
    const state = new Map(),
        events = [],
        byId = new Map(),
        active = [],
        tick = itemClock(),
        calendar = storyDays();
    const lead = playerName(seed);
    for (const row of seed) state.set(JSON.stringify([row.type, row.name, row.field]), row);
    let day = 0;
    for (const r of rows) {
        if (path.get(r.floor) !== r.id) continue;
        active.push(r);
        const changes = normalizeProfiles(r.delta?.changes || []);
        const now = changes.find((d) => d.type === '场景' && d.field === '地点');
        const old = state.get(JSON.stringify(['场景', '场景', '地点']));
        const clock = changes.find((d) => d.type === '场景' && d.field === '时间');
        const lastTime = state.get(JSON.stringify(['场景', '场景', '时间']))?.value;
        const recordedAt = sceneTime(clock?.value, lastTime, r.delta?.openingDate);
        const priorDay = day;
        const nextDay = recordedAt ? calendar(recordedAt) : day;
        const moved = r.delta?.sceneChanged || (now && old && now.value !== old.value);
        const local = moved && !r.delta?.sceneChanged && refinesVenue(old.value, now.value);
        // The protagonist's activity belongs to one scene. A rejected update
        // cannot silently promote an action from a prior day or place.
        if (moved || nextDay > day) state.delete(JSON.stringify(['主角', '主角', '位置']));
        if ((moved && !local) || nextDay > day) {
            for (const field of ['状态', '近身状态']) state.delete(JSON.stringify(['主角', '主角', field]));
            // Rebuild the scene cursor from this floor. Sparse deltas often
            // contain only a new clock or venue; the old task did not move too.
            for (const field of ['阶段', '剧情编号', '下一步']) {
                const key = JSON.stringify(['场景', '场景', field]);
                if (field !== '剧情编号' || state.get(key)?.value !== '支线') state.delete(key);
            }
        }
        day = nextDay;
        const markHistory = (name) => {
            for (const field of ['位置', '状态', '近身状态']) {
                const prior = state.get(JSON.stringify(['人物', name, field]));
                if (prior && prior.floor < r.floor) prior.lastKnown = true;
            }
        };
        if (moved) {
            // Leaving a scene invalidates its attendance, not the characters' last known positions.
            for (const [k, v] of state) {
                if (v.type !== '人物' || v.field !== '在场' || v.value === '否') continue;
                if (local && v.value === '附近') continue;
                if (!local) markHistory(v.name);
                state.delete(k);
            }
        }
        const removed = applyClosures(state, events, byId, items(r.delta?.closed, 12), r.floor);
        for (const d of changes) {
            const owner = stateOwner(d, lead);
            if (!owner) continue;
            const key = JSON.stringify([owner.type, owner.name, owner.field]);
            if (owner.field === '近身状态' && /^(?:无|已无|已解除)$/u.test(d.value)) {
                state.delete(key);
                continue;
            }
            if (d.remove && wear.has(owner.field)) {
                const value = afterRemoval(state.get(key)?.value, d.value);
                state.set(key, { ...owner, value, quote: d.quote, floor: r.floor });
                continue;
            }
            if (losesVisualDetail(owner.field, d.value, state.get(key)?.value, d.quote)) continue;
            if (owner.field === '在场' && d.value !== '是' && state.get(key)?.value !== d.value)
                markHistory(owner.name);
            const agreement = owner.field === '约定';
            if (agreement && removed.has(key)) {
                const previous = removed.get(key);
                if (previous.value === d.value || (previous.quote && previous.quote === d.quote)) continue;
            }
            const needsDate = agreement || (d !== clock && dayWords(d.value).size > 0);
            const previous = state.get(key);
            if (
                previous &&
                needsDate &&
                previous.value === d.value &&
                (agreement || (previous.recordedAt && previous.quote === d.quote))
            )
                continue;
            const bag = owner.field === '物品' && state.get(key);
            const itemNotes = bag?.itemNotes;
            const cardDetails = bag?.cardDetails;
            const value =
                d === clock
                    ? recordedAt
                    : owner.field === '好感'
                      ? favorText(d.value, state.get(key)?.value)
                      : d.value;
            state.set(key, {
                ...d,
                ...owner,
                value,
                floor: r.floor,
                ...(needsDate && recordedAt ? { recordedAt } : {}),
                ...(itemNotes ? { itemNotes } : {}),
                ...(cardDetails ? { cardDetails } : {}),
            });
        }
        reconcilePlayer(state, r.floor);
        projectSkills(state, r.delta, r.floor, lead);
        const expired = tick(state, r.delta);
        if (expired.length || r.delta?.itemNotes?.length || changes.some((d) => d.field === '物品'))
            projectNotes(state, changes.concat(expired), r.delta?.itemNotes || []);
        for (const correction of items(r.memory?.corrections, 6)) {
            const original = byId.get(correction?.id);
            const changes = correctEvent(original, correction);
            if (changes) revise(original, changes, r.floor, '原文核对');
        }
        for (const [index, raw] of (r.memory?.events || []).entries()) {
            const e = groundedEvent(raw);
            // The date describes the source floor. A report may refer to a much
            // older event even if the narrator uses no relative time words.
            events.push({
                ...e,
                ...(recordedAt ? { recordedAt } : {}),
                floor: r.floor,
                id: 'E' + r.floor + '-' + index,
            });
            byId.set(events.at(-1).id, events.at(-1));
        }
        projectFacets(state, r, (moved && !local) || nextDay > priorDay);
        applyStateEdits(state, r);
        if (
            r.delta?.itemsDetails ||
            expired.length ||
            changes.some((d) => d.field === '物品') ||
            r.memory?.stateEdits?.length
        )
            updateItemFacets(state, r.delta?.itemsDetails);
        applyManualEdits(byId, r);
    }
    const archived = events.filter((e) => e.inactive);
    const current = archived.length ? events.filter((e) => !e.inactive) : events;
    projectRelations(current);
    retireChanged(state, current);
    return { state: [...state.values()], events: current, active, ...(archived.length ? { archived } : {}) };
}
const persistentFields = new Set([
    '姓名',
    '性别',
    '先天魂力',
    '武魂说明',
    '面容',
    '身材',
    '武魂',
    '魂技',
    '魂环',
    '能力',
    '等级',
    '关系',
    '好感',
]);
export function contextState(state, waiting) {
    if (!waiting) return state;
    return state.filter((r) => r.type !== '场景' && persistentFields.has(r.field));
}
export function describeStateParts(
    state,
    input = '',
    budget = stateBudget,
    asOf = state.find((s) => s.type === '场景' && s.field === '时间')?.value,
    noteFocus
) {
    const visible = new Set(
        state
            .filter((r) => r.type === '人物' && r.field === '在场' && ['是', '附近', '远程'].includes(r.value))
            .map((r) => r.name)
    );
    const personal = new Map();
    for (const r of state)
        if (r.type === '人物' && ['关系', '性格'].includes(r.field)) {
            if (!personal.has(r.name)) personal.set(r.name, {});
            personal.get(r.name)[r.field === '关系' ? 'relation' : 'personality'] = r.value;
        }
    const weight = (r) =>
        r.type === '场景'
            ? 10
            : r.type === '主角'
              ? ['状态', '体魄', '位置', '近身状态', '魂力'].includes(r.field)
                  ? 9
                  : r.field === '经历'
                    ? 0
                    : 6
              : input.includes(r.name)
                ? 9
                : r.field === '在场' || (r.field === '好感' && visible.has(r.name))
                  ? 8
                  : visible.has(r.name)
                    ? 5
                    : 1;
    const sorted = [...state].sort((a, b) => weight(b) - weight(a) || b.floor - a.floor);
    const lines = sorted
        .filter((r) => r.field !== '约定' && r.value !== '')
        .map((r) => {
            const privateLedger = r.type === '主角' && ['资金', '物品'].includes(r.field);
            const history =
                r.type === '人物' &&
                (r.lastKnown || !visible.has(r.name)) &&
                r.field !== '在场' &&
                !persistentFields.has(r.field);
            const qualifier = privateLedger ? '（个人账册，旁人知情程度另见正文）' : '';
            const current =
                r.field === '好感' && (visible.has(r.name) || input.includes(r.name))
                    ? favorText(r.value, undefined, personal.get(r.name) || {})
                    : r.value;
            const time = r.recordedAt && dayWords(current).size ? datedRecord(r.recordedAt, asOf, current) : '';
            const anchor = time && time !== r.recordedAt ? '［记录于' + time + '］' : '';
            return (history ? '上次记录 · ' : '') + r.name + '·' + r.field + qualifier + ' ' + anchor + current;
        });
    // Notes are descriptive context only. Keep them separate from quantities
    // and include a whole note or none, after the actual current state.
    const notes = sorted
        .filter((r) => r.field === '物品')
        .flatMap((r) =>
            (r.itemNotes || [])
                .filter((n) => noteFocus == null || input.includes(n.name) || noteFocus.includes(n.name))
                .map((n) => r.name + '·物品简介（仅供参考，不代表旁人知情） ' + n.name + ' ' + n.note)
        );
    const itemFields = sorted.flatMap((r) =>
        r.field === '物品'
            ? (r.cardDetails || []).map((f) => r.name + '·' + f.item + '·' + f.name + ' ' + f.value)
            : []
    );
    const fields = fit(lines.concat(notes, itemFields), budget);
    const current = fields.join('\n');
    const heading = '约定记录（按原楼时间理解，是否兑现看后续事实）';
    const agreements = fit(
        sorted
            .filter((r) => r.field === '约定')
            .map(
                (r) =>
                    r.name + '（' + (datedRecord(r.recordedAt, asOf, r.value) || '楼层 ' + r.floor) + '） ' + r.value
            ),
        budget - current.length - heading.length - 2
    );
    const text = [current, ...(agreements.length ? [heading, ...agreements] : [])].filter(Boolean).join('\n');
    return { fields, agreements, heading: agreements.length ? heading : '', text };
}
export function describeState(state, input = '', budget) {
    return describeStateParts(state, input, budget).text;
}
export function fit(lines, limit) {
    const out = [];
    for (const line of lines)
        if (line && line.length + 1 <= limit) {
            out.push(line);
            limit -= line.length + 1;
        }
    return out;
}
// A cast citation is never evidence on its own. Use a separately verified
// departure sentence, never a guessed name or a synthesized quote.
function sameDeparture(copy, source) {
    if (copy.length !== source.length) return false;
    let i = 0;
    while (i < copy.length && copy[i] === source[i]) i++;
    if (i === copy.length || copy.slice(i + 1) !== source.slice(i + 1)) return false;
    return !/[未无没不别非否将欲拟要能想留返来去进出回走离到\d]/u.test(copy[i] + source[i]);
}
async function departureEvidence(raw, parts, current) {
    const unresolved = items(raw?.cast, 40).filter(
        (p) =>
            p?.presence === '否' &&
            p.name &&
            typeof p.quote === 'string' &&
            p.quote.length >= 16 &&
            !evidence(parts, p.quote).length
    );
    if (!unresolved.length) return raw;
    const exits = (await current())?.events?.filter((e) => e.kind === '离场安排' && evidence(parts, e.quote).length);
    if (!exits?.length) return raw;
    const matches = new Map();
    const cast = items(raw.cast, 40).map((p) => {
        if (!unresolved.includes(p)) return p;
        const candidates = exits.filter(
            (e) =>
                e.people?.includes(p.name) &&
                e.quote.includes(p.name) &&
                p.quote.includes(p.name) &&
                sameDeparture(p.quote, e.quote)
        );
        if (candidates.length !== 1) return p;
        const quote = candidates[0].quote;
        matches.set(p.name, { copy: p.quote, quote });
        return { ...p, quote };
    });
    if (!matches.size || !Array.isArray(raw.changes)) return raw;
    const changes = raw.changes.map((c) => {
        const pair = c?.type === '人物' && c.field === '位置' && matches.get(c.name);
        if (
            !pair ||
            typeof c.quote !== 'string' ||
            c.quote.length < 8 ||
            !pair.copy.includes(c.quote) ||
            evidence(parts, c.quote).length
        )
            return c;
        return { ...c, quote: pair.quote };
    });
    return { ...raw, cast, changes };
}

export async function summarizeTurn(
    parts,
    jobs,
    existing = {},
    commit,
    inventories,
    earlier = [],
    pending = [],
    powers,
    connections = []
) {
    const lanes = [
        ['memory', memoryResult],
        ['delta', stateResult],
    ].filter(([name]) => !existing?.[name]);
    // Both jobs start together. Only a disputed exit needs the other result before parsing.
    const pendingLanes = {};
    for (const [name, parse] of lanes) {
        pendingLanes[name] = (async () => {
            const current = () => pendingLanes.memory?.catch(() => null) ?? existing?.memory;
            const raw = await jobs[name]();
            const input = name === 'delta' ? await departureEvidence(raw, parts, current) : raw;
            const value =
                name === 'memory'
                    ? parse(input, parts, earlier, connections, powers?.user)
                    : parse(input, parts, inventories, pending, powers);
            if (commit) await commit(name, value, current);
            return value;
        })();
    }
    const result = await Promise.allSettled(lanes.map(([name]) => pendingLanes[name]));
    const out = {},
        errors = [];
    result.forEach((r, i) => {
        if (r.status === 'fulfilled') out[lanes[i][0]] = r.value;
        else errors.push((lanes[i][0] === 'memory' ? '记忆' : '状态') + ' · ' + r.reason.message);
    });
    return { out, errors };
}
