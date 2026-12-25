import { cardKey, character } from './card-sync.js';
import { playerChanges } from './player.js';
import { personalFields } from './people.js';
import { fieldDescriptions } from './field-guide.js';
import { visualFields } from './appearance.js';
import { matchesDouluo, specialFields } from './douluo-profile.js';
import { targets } from './card-facets.js';
export const templateRoles = ['recall', 'memory', 'delta', 'world'];
const text = (value, n) => {
    if (typeof value !== 'string' || value.length > n) throw Error('模板含无效内容或文字过长');
    return value.trim();
};
export function parseTemplate(input) {
    if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        input.version !== 1 ||
        !['generic', 'douluo'].includes(input.base)
    )
        throw Error('请选择书页之间的角色卡模板');
    const fields = input.fields ?? [],
        prompts = input.prompts ?? {};
    if (
        !Array.isArray(fields) ||
        fields.length > 64 ||
        !prompts ||
        typeof prompts !== 'object' ||
        Array.isArray(prompts)
    )
        throw Error('模板格式不正确');
    const unique = new Set();
    const items = fields.map((f) => {
        const group = text(f?.group, 36),
            name = text(f?.name, 36),
            description = text(f.description ?? '', 300);
        const target = f.target ?? '';
        if (typeof target !== 'string' || (target && !Object.hasOwn(targets, target))) throw Error('未知的栏目归属');
        const key = JSON.stringify(
            [target, group, name].map((t) => t.normalize('NFKC').replace(/\s/g, '').toLowerCase())
        );
        if (!group || !name || unique.has(key)) throw Error('栏目分组和名称不能为空或重复');
        unique.add(key);
        return { ...(target ? { target } : {}), group, name, description };
    });
    return {
        version: 1,
        base: input.base,
        name: text(input.name ?? '', 60) || '通用',
        fields: items,
        prompts: Object.fromEntries(templateRoles.map((r) => [r, text(prompts[r] ?? '', 4000)])),
    };
}
export function defaultTemplate(base) {
    // A card adapter can change scene handling. Only imported templates supply custom fields and prompts.
    return parseTemplate({ version: 1, base: base ?? 'generic', name: '通用' });
}
export function cardTemplate(ctx, cfg) {
    const id = cardKey(ctx);
    if (id && Object.hasOwn(cfg.cardTemplates ?? {}, id)) return parseTemplate(cfg.cardTemplates[id]);
    return defaultTemplate(matchesDouluo(ctx) ? 'douluo' : 'generic');
}
export function saveTemplate(ctx, cfg, id, value) {
    if (!id || id !== cardKey(ctx)) throw Error('角色卡已切换，请重新打开模板');
    const copy = { ...cfg.cardTemplates };
    if (value === null) delete copy[id];
    else Object.defineProperty(copy, id, { value: parseTemplate(value), enumerable: true, configurable: true });
    cfg.cardTemplates = copy;
}
const general = (fields) => fields.filter((k) => !specialFields.has(k) && !Object.hasOwn(visualFields, k));
const basic = {
    场景: ['时间', '地点', '天气', '阶段', '下一步'],
    主角: general(playerChanges),
    人物: general(personalFields),
};
export const commonFields = Object.entries(basic)
    .map(([type, list]) => type + '可更新 ' + list.join('、'))
    .join('。');
const descriptions = {
    ...fieldDescriptions,
    等级: '沿用本卡已有的等级和单位，未设等级时留空',
    称号: '写明所得职衔或称号和授予缘由',
};
export const commonGuide = [...new Set(Object.values(basic).flat())]
    .filter((k) => descriptions[k])
    .map((k) => '【' + k + '】' + descriptions[k])
    .join('。');
export function instructionsFor(template, role, base) {
    if (!template) return base;
    const notes = [base];
    if (role === 'delta') {
        const simple = template.fields.filter((f) => !f.target);
        if (simple.length)
            notes.push(
                '按本卡的自定义栏目更新 extras，沿用 group 和 name，value 写现状，quote 摘本楼依据。未发生变化的栏目不用重复。' +
                    JSON.stringify(simple)
            );
        const typed = template.fields.filter((f) => f.target && f.target !== 'world');
        if (typed.length)
            notes.push(
                '本卡有专属栏目。将有变化的内容放入 facets 数组。每项照录 target、group、name，value 写现状，quote 摘本轮连续原话。people 的 owner 填人物姓名，items 的 owner 填主角或持有人姓名，item 填背包内物名。分开记录每个人和每件物品。未变化或依据不足的栏目省略。基本状态、在场、物品数量仍用原有字段。' +
                    JSON.stringify(typed)
            );
    }
    if (role === 'world') {
        const fields = template.fields.filter((f) => f.target === 'world');
        if (fields.length)
            notes.push(
                '有依据的世界变化可在对应的 developments 项中增加 details 数组。' +
                    (template.base === 'douluo'
                        ? '原著线的新变化直接写进 plot.details，不重复填入 developments。'
                        : '') +
                    '每项照录 group、name，value 写这件事的变化。没有新动向时不用填。' +
                    JSON.stringify(fields)
            );
    }
    return [...notes, template.prompts?.[role]].filter(Boolean).join('\n');
}
export function sourceContext(ctx, world, text) {
    const data = character(ctx)?.data;
    const parts = [data?.description, data?.scenario, data?.personality]
        .filter((s) => typeof s === 'string' && s.trim())
        .map((s) => s.trim());
    let remaining = 4200 - Math.max(0, parts.length - 1);
    const limits = parts.map(() => 0);
    for (const i of parts.map((_, i) => i).sort((a, b) => parts[a].length - parts[b].length)) {
        const left = limits.filter((l) => !l).length;
        limits[i] = Math.min(parts[i].length, Math.floor(remaining / left));
        remaining -= limits[i];
    }
    const card = parts
        .map((p, i) => p.slice(0, limits[i]))
        .join('\n')
        .slice(0, 4200);
    const entries = world
        .filter((r) => !r.plot && !r.foreign && !r.control && r.body && r.matches?.some((k) => text.includes(k)))
        .sort(
            (a, b) =>
                b.matches.filter((k) => text.includes(k)).length - a.matches.filter((k) => text.includes(k)).length
        )
        .slice(0, 6)
        .map((r) => ({ title: r.title, text: r.body.slice(0, 700) }));
    return card || entries.length ? { setting: { card, entries } } : {};
}
