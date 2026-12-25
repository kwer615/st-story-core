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
