import { splitList, itemDetails } from './item-details.js';
export {formatDetails as detailList} from './template-view.js';

// The original unscoped fields remain regular workshop attributes.
export const targets = { player: '主角', scene: '场景', people: '人物', items: '物品', world: '世界演化' };
export const stateTargets = Object.keys(targets).filter((k) => k !== 'world');
const fieldKey = (f) => JSON.stringify([f.target, f.group, f.name]);
const short = (s, n) => (typeof s === 'string' && s.trim().length <= n ? s.trim() : '');
export function readFacets(raw, template, verify) {
    if (!Array.isArray(raw) || !template?.fields?.length) return {};
    const allowed = new Map(template.fields.filter((f) => stateTargets.includes(f.target)).map(f=>[fieldKey(f),f]));
    const result = {},
        seen = new Set();
    for (const f of raw.slice(0, 128)) {
        if (!f || !allowed.has(fieldKey(f))) continue;
        const { target, group, name } = f;
        const spec=allowed.get(fieldKey(f));
        const branch=spec.display==='tree'?short(f.path,180).split('>').map(p=>p.trim()):[];
        if(branch.length>6||branch.some(p=>!p||p.length>48))continue;
        const path=branch.join(' > ');
        const owner = ['people', 'items'].includes(target) ? short(f.owner, 64) : targets[target];
        const item = target === 'items' ? short(f.item, 80) : '';
        const value = short(f.value, 400),
            q = short(f.quote, 100);
        if (!owner || !value || q.length < 2 || (target === 'items' && !item)) continue;
        const quote = verify(q);
        if (!quote) continue;
        const id = JSON.stringify([owner, item, target, group, name,path]);
        if (seen.has(id)) continue;
        seen.add(id);
        (result[target + 'Details'] ??= []).push({ owner, item, group, name, value, quote,
            ...(spec.id?{id:spec.id}:{}),...(path?{path}:{}),
            ...(spec.persistent?{persistent:true}:{}),...(template.version===2&&f.remove===true?{remove:true}:{}) });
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
            const field = [f.group,f.name,f.path].filter(Boolean).join(' · ');
            const key=JSON.stringify([type, f.owner, 'custom', f.group, f.name,...(f.path?[f.path]:[])]);
            // Keep the same cell across renames. The first update also adopts pre-id records.
            if(f.id)for(const [old,r] of state){
                if(r.type===type&&r.name===f.owner&&r.cardId===f.id&&r.cardPath===f.path)state.delete(old);
            }
            if(f.remove){state.delete(key);continue;}
            const record = {
                type,
                name: f.owner,
                field,
                value: f.value,
                quote: f.quote,
                cardGroup: f.group,
                cardLabel: f.name,
                ...(f.id?{cardId:f.id}:{}),...(f.path?{cardPath:f.path}:{}),
                ...(f.persistent?{cardPersistent:true}:{}),
                floor: row.floor,
            };
            state.set(key, record);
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
            const key=JSON.stringify([f.item,f.group,f.name]);
            if(f.id)for(const [k,old] of found)if(old.item===f.item&&old.id===f.id)found.delete(k);
            if(f.remove)found.delete(key);else found.set(key,f);
        }
        if (found.size || r.cardDetails) state.set(key, { ...r, cardDetails: [...found.values()] });
    }
}
