import { character } from './card-sync.js';
export const specialFields = new Set([
    '武魂',
    '武魂说明',
    '魂力',
    '先天魂力',
    '魂环配比',
    '魂灵',
    '魂核',
    '魂骨',
    '斗铠',
    '剧情编号',
]);
export function matchesDouluo(ctx) {
    if (ctx.groupId != null) return false;
    const ch = character(ctx),
        data = ch?.data;
    const names = [ch?.name, data?.name, data?.extensions?.world, data?.character_book?.name, ch?.avatar];
    if (!ch) names.push(ctx.name2);
    if (names.some((s) => typeof s === 'string' && /四时长卷|斗罗(?:纪元|大陆)/u.test(s))) return true;
    const vars = ctx.chatMetadata?.variables;

    // A renamed card can identify itself by its opening or embedded book.
    // On card changes the previous chat metadata can survive for a frame.
    if (!ch?.avatar && (vars?.douluo_era || vars?.douluo_state)) return true;
    return (
        /douluo[_:-]|四时长卷/u.test(data?.first_mes || ch?.first_mes || '') ||
        Object.values(data?.character_book?.entries || {}).some((row) =>
            /^D[1-4](?:·神界)?\|(?:剧情\||人物·)/u.test(row?.comment || '')
        )
    );
}

export const fourSeasons = {
    version: 1,
    base: 'douluo',
    name: '四时长卷',
    fields: [
        ['scene', '赛程', '当前环节', '比赛或考核实际进入哪一环节，写明已经完成的部分。没有开赛时不填。'],
        ['player', '修炼', '正在练习', '本次在练的技巧、遇到的困难和刚取得的进展。'],
        ['player', '修炼', '身体负担', '使用能力后仍未消退的负担，恢复时写明变化。'],
        ['people', '实战', '惯用战法', '这个人实际用过的战法、出手时机与配合对象。区分常用招式与临场试验。'],
        ['people', '经历', '师承与归属', '根据本局确认的师承、学院或组织变动，保留当前关系。'],
        ['people', '修炼', '能力变化', '武魂或魂技确有变动时，记清变化前后和原因。'],
        ['items', '装备', '品级与适配', '写明已知品级、可用者与使用条件。没有品级的普通用品不填。'],
        ['items', '装备', '使用状况', '记下充能、损耗、修理或封存状况。数量由背包记录。'],
        ['world', '局势', '涉及势力', '只列本次行动牵涉的学院、宗门、组织及其行动。'],
        ['world', '局势', '可见影响', '当地人能实际看见的变化，区分已经发生和仍在筹备。'],
    ].map(([target, group, name, description]) => ({ target, group, name, description })),
    prompts: {
        recall: '回看交手、修炼或约定时，用当时的地点、对手、招式和后续变化核对原话。别把原著里发生的事当作玩家的经历。',
        memory: '记录谁亲眼见到能力、谁只听人转述，记下交手的条件和结果。玩家改变了经过时，保留改变发生的那一刻和影响。',
        delta: '主角和人物分别记录每个武魂、所属魂环和魂技。沿用本局已确认的名称与效果。区分当前魂力余量和修为等级。只报到、抽签或接到通知时，不把赛程写成已经开打。',
        world: '离场人物只根据自己知道的事行动。人物仍有原来的动机时，沿用它能产生的后续。玩家已经改变条件时，根据新条件推演，别补回失效的场次。',
    },
};
