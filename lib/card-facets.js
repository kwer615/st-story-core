import { splitList, itemDetails } from './item-details.js';
import { escapeHtml as h } from './html.js';

// The original unscoped fields remain regular workshop attributes.
export const targets = { player: '主角', scene: '场景', people: '人物', items: '物品', world: '世界演化' };
export const stateTargets = Object.keys(targets).filter((k) => k !== 'world');
const fieldKey = (f) => JSON.stringify([f.target, f.group, f.name]);
const short = (s, n) => (typeof s === 'string' && s.trim().length <= n ? s.trim() : '');
export function readFacets(raw, template, verify) {
    if (!Array.isArray(raw) || !template?.fields?.length) return {};
    const allowed = new Set(template.fields.filter((f) => stateTargets.includes(f.target)).map(fieldKey));
    const result = {},
        seen = new Set();
    for (const f of raw.slice(0, 128)) {
        if (!f || !allowed.has(fieldKey(f))) continue;
        const { target, group, name } = f;
        const owner = ['people', 'items'].includes(target) ? short(f.owner, 64) : targets[target];
        const item = target === 'items' ? short(f.item, 80) : '';
        const value = short(f.value, 400),
            q = short(f.quote, 100);
        if (!owner || !value || q.length < 2 || (target === 'items' && !item)) continue;
        const quote = verify(q);
        if (!quote) continue;
        const id = JSON.stringify([owner, item, target, group, name]);
        if (seen.has(id)) continue;
        seen.add(id);
        (result[target + 'Details'] ??= []).push({ owner, item, group, name, value, quote });
    }
    return result;
}
export function developmentDetails(row, template) {
    if (!Array.isArray(row.details)) return [];
    const source = template?.fields?.filter((x) => x.target === 'world') || [];
    return source.flatMap(({ name, group }) => {
        const value = short(row.details.find((d) => d?.group === group && d.name === name)?.value, 400);
        return value ? [{ group, name, value }] : [];
    });
}
export function detailList(details) {
    if (!details?.length) return '';
    return (
        '<dl class="card-details">' +
        details
            .map((d) => '<div><dt>' + h(d.group) + ' · ' + h(d.name) + '</dt><dd>' + h(d.value) + '</dd></div>')
            .join('') +
        '</dl>'
    );
}
export function itemContext(state) {
    return state.flatMap((r) => (r.field === '物品' && r.cardDetails?.length ? r.cardDetails : []));
}
export function projectFacets(state, row, resetScene) {
    const d = row.delta || {};
    if (resetScene) for (const [key, r] of state) if (r.type === '场景' && r.cardGroup) state.delete(key);
    for (const target of ['player', 'scene', 'people']) {
        const source = d[target + 'Details'];
        if (!Array.isArray(source)) continue;
        const type = targets[target];
        const actors =
            target === 'people'
                ? new Set([...state.values()].filter((s) => s.type === type && !s.cardGroup).map((s) => s.name))
                : null;
        for (const f of source) {
            if (!f?.value || (actors && !actors.has(f.owner))) continue;
            const field = f.group + ' · ' + f.name;
            const record = {
                type,
                name: f.owner,
                field,
                value: f.value,
                quote: f.quote,
                cardGroup: f.group,
                cardLabel: f.name,
                floor: row.floor,
            };
            state.set(JSON.stringify([type, f.owner, 'custom', f.group, f.name]), record);
        }
    }
}
export function updateItemFacets(state, details) {
    const updates = Array.isArray(details) ? details : [];
    for (const [key, r] of state) {
        if (r.field !== '物品' || (!r.cardDetails && !updates.length)) continue;
        const names = new Set(splitList(r.value).map((x) => itemDetails(x).name));
        const found = new Map();
        for (const f of [...(r.cardDetails || []), ...updates]) {
            if (f?.owner !== r.name || !names.has(f.item)) continue;
            found.set(JSON.stringify([f.item, f.group, f.name]), f);
        }
        if (found.size || r.cardDetails) state.set(key, { ...r, cardDetails: [...found.values()] });
    }
}
