import { cardKey, character } from './card-sync.js';
import { playerChanges, playerGroups } from './player.js';
import { personalFields,groups } from './people.js';
import { fieldDescriptions } from './field-guide.js';
import { visualFields } from './appearance.js';
import { matchesDouluo, specialFields } from './douluo-profile.js';
import { targets } from './card-facets.js';
import { embeddedTemplate, parseTemplate, templateRoles, guidance } from './template-definition.js';
export { parseTemplate, templateRoles, embeddedTemplate };
// Code is offered by a live, card-scoped provider. It is never parsed from the template.
export function withStatus(template,status) {
    return status ? Object.defineProperty({...template},'status',{value:status}) : template;
}
export function basicLayout(){
    const layout=[];
    for(const [target,source] of Object.entries({scene:[['场景',['时间','地点','天气','阶段','下一步']]],player:playerGroups,people:groups})){
        for(const [title,keys] of source)for(const name of keys){
            if(specialFields.has(name))continue;
            layout.push({target,group:title==='修炼'?'能力与装备':title,name});
        }
    }
    return layout;
}
export function defaultTemplate(base='generic') {
    return base==='generic'?parseTemplate({version:2,name:'通用',layout:basicLayout()}):
        parseTemplate({version:1,base,name:'通用'});
}
// Replace preferences as a whole on save. The editor always edits a copy.
const defaults=new Map();
function fallback(ctx) {
    const base=matchesDouluo(ctx)?'douluo':'generic';
    if(!defaults.has(base))defaults.set(base,defaultTemplate(base));
    return defaults.get(base);
}
export function templateSource(ctx, cfg={}) {
    const id=cardKey(ctx), local=id&&Object.hasOwn(cfg?.cardTemplates??{},id);
    const embedded=embeddedTemplate(ctx);
    let invalid=embedded===null;
    if(local){
        try{
            const value=parseTemplate(cfg.cardTemplates[id]);
            return {value,source:'个人',invalid};
        }catch{invalid=true;}
    }
    return {value:embedded||fallback(ctx),source:embedded?'卡内':'默认',invalid};
}
export function cardTemplate(ctx,cfg){return templateSource(ctx,cfg).value;}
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
    const notes = [base,...guidance(template,role)];
    if(role==='recall'&&template.links?.length)notes.push('associations 是本轮相关的查找方向，优先找对应的亲历、原话和后续改变。与本轮无关的联想忽略，其他记忆照常召回。');
    if (role === 'delta') {
        const simple = template.fields.filter((f) => !f.target);
        if (simple.length)
            notes.push(
                '按本卡的自定义栏目更新 extras，沿用 group 和 name，value 写现状，quote 摘本楼依据。未发生变化的栏目不用重复。' +
                    JSON.stringify(simple)
            );
        const typed = template.fields.filter((f) => f.target && f.target !== 'world')
            .map(({target,group,name,description,unit,display})=>({target,group,name,description,unit,...(display==='tree'?{path:'每个独立对象用路径区分，层级以 > 分开。只写变化的末级，例：药剂 > 复原剂'}:{})}));
        if(template.version===2&&typed.length)notes.push('确有原句证明某一专属记录失效时，该项填 remove:true，value 写移除前的值。只移除对应对象，沉默不代表删除。');
        if (typed.length)
            notes.push(
                '本卡有专属栏目。将有变化的内容放入 facets 数组。每项照录 target、group、name，value 写现状，quote 摘本轮连续原话。people 的 owner 填人物姓名，items 的 owner 填主角或持有人姓名，item 填背包内物名。分开记录每个人和每件物品。未变化或依据不足的栏目省略。基本状态、在场、物品数量仍用原有字段。' +
                    JSON.stringify(typed)
            );
    }
    if (role === 'world') {
        const fields = template.fields.filter((f) => f.target === 'world').map(({group,name,description})=>({group,name,description}));
        if (fields.length)
            notes.push(
                '有依据的世界变化可在对应的 developments 项中增加 details 数组。' +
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
