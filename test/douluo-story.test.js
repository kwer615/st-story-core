import test from 'node:test';
import assert from 'node:assert/strict';
import { cardRuntime } from './support/card-script.js';
import { candidates } from '../lib/recall.js';
import { sourceContext } from '../lib/card-template.js';

const entries = [
    { comment: 'D3|剧情|001|日常', content: '1. (联邦历9年3月18日·东海学院·训练室·晚上) 同学们训练蓝银草控制。' },
    { comment: 'D3|剧情|002|通知', content: '1. (联邦历9年6月1日·东海学院·教室·上午) 老师通知即将举行升班赛。' },
    {
        comment: 'D3|剧情|003|开赛',
        content: '1. (联邦历9年6月16日·东海学院·大操场·上午) 升班赛首场，甲队与乙队上场。',
    },
    { comment: 'D3|剧情|004|返校', content: '1. (联邦历9年7月7日·东海学院·礼堂·中午) 学员换上新制服。' },
    { comment: 'D2|剧情|003|别处', content: '1. (魂导历9年6月16日·另一学院) 升班赛首场，其他选手入场。' },
    { comment: '比赛规则', key: ['升班赛'], content: '赛前需要登记。' },
];
const scene = { 时间: '联邦历9年6月1日 上午', 地点: '东海学院·教室', 阶段: '公布赛程', 剧情编号: 'D3·002#1' };
const ctx = {
    characterId: 0,
    characters: [{ name: '改名后的卡', avatar: 'demo.png', data: { character_book: { entries } } }],
};
const adapter = cardRuntime(
    () => ctx,
    () => '',
    {}
);
function start(query, book = true) {
    const runtime = adapter.use();
    const sourceBook = runtime.readBook({ entries, ...(book && { novelLibrary: { books: [{ era: 'D3' }] } }) }, 'D3');
    const snapshot = { events: [], active: [] };
    const state = Object.entries(scene).map(([field, value]) => ({ type: '场景', name: '场景', field, value }));
    const plan = runtime.plan({ snapshot, scene, currentEra: 'D3', sourceBook, player: '玩家', query, last: '' });
    const index = candidates([], sourceBook.world, query, '', state, 21000, undefined, [], '玩家', [], plan.timeline);
    return { ...plan, index, runtime };
}
test('斗罗卡按活动跳时，时间从事件取，旧编号与其他卷不占用召回目录', () => {
    const { timeline, references, index } = start('来到升班赛这天', false);
    assert.equal(timeline.preview.时间, '联邦历9年6月16日 上午');
    assert.equal(timeline.preview.地点, '东海学院·大操场');
    assert.equal(references.center.code, 'D3·003#1');
    assert.equal(scene.剧情编号, 'D3·002#1');
    assert.match(references.plots[0].text, /甲队与乙队/);
    assert.equal(index.pin, null);
    assert(![...index.byId.values()].some((r) => r.plot));
    assert(index.directory.join('').includes('比赛规则'));
});
test('已有小说时常规剧情交给脚本。读取出错也只能退回已确认且未改写的当前场次', () => {
    const { timeline, references, index, runtime } = start('时间到了升班赛那一天');
    assert(timeline.scripted && timeline.reading);
    assert.deepEqual(references.plots, []);
    assert.deepEqual(
        runtime.readingFallback(references, index).map((r) => r.code),
        ['D3·003']
    );
    assert.deepEqual(runtime.readingFallback(references, { ...index, reference: true }), []);
    assert.deepEqual(runtime.readingFallback(references, { ...index, route: { ...index.route, side: true } }), []);
    references.affected.add('D3·003');
    assert.deepEqual(runtime.readingFallback(references, index), []);
});
test('通用卡无剧情，换卡后旧变量不带出剧情编号，也不会把角色简介当作已发生的事', () => {
    const other = {
        characterId: 0,
        characters: [
            {
                name: '邮局',
                avatar: 'mail.png',
                data: { description: '邮'.repeat(6000), scenario: '群岛航线', personality: '碰到陌生人会拘谨' },
            },
        ],
        chatMetadata: { variables: { douluo_era: 'D3' } },
    };
    const cards = cardRuntime(
        () => other,
        () => '',
        {}
    );
    assert.equal(cards.template().base, 'generic');
    const runtime = cards.use();
    const sourceBook = runtime.readBook({ entries: [] });
    const { references, timeline } = runtime.plan({
        snapshot: { active: [] },
        scene: {},
        sourceBook,
        query: '去码头。',
        last: '',
    });
    assert.deepEqual(references.plots, []);
    assert(!timeline.scripted);
    const { setting } = sourceContext(other, [], '');
    assert.match(setting.card, /群岛航线/);
    assert.match(setting.card, /会拘谨/);
    assert(setting.card.length <= 4200);
});
