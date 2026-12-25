import test from 'node:test';
import assert from 'node:assert/strict';
import { cardRuntime } from '../lib/card-runtime.js';
import { datedRecord } from '../lib/story-days.js';
import { turnTimeline } from '../lib/recall.js';

const previous = Object.freeze({ 时间: '2031年12月30日 早晨', 地点: '校门' });
const runtime = cardRuntime(
    () => ({}),
    () => '',
    {}
).use({ base: 'generic' });
function plan(query, scene = previous) {
    return runtime.plan({ query, scene, sourceBook: runtime.readBook(null), snapshot: { active: [] }, last: '' })
        .timeline;
}
test('无剧情卡也按玩家写明的本轮日期计算旧事间隔，保留上轮记录', () => {
    const q = '2032-01-02 我撑开伞，站在路口。';
    const p = plan(q);
    assert.equal(p.preview.时间, '2032年1月2日');
    assert.equal(p.route.transition.from, previous.时间);
    assert.equal(p.route.transition.to, p.preview.时间);
    assert.match(datedRecord(previous.时间, p.preview.时间), /3天前/);
    assert.deepEqual(p.route.nodes, []);
    assert.equal(turnTimeline([], [], [], '', previous, q, '').preview.时间, p.preview.时间);
    assert.equal(plan('三天后，我撑开伞。').preview.时间, p.preview.时间);
    assert.equal(plan('2032年1月2日 我去车站。').preview.时间, p.preview.时间);
    assert.equal(plan('2032-01-02 夜里有雾。我走出站台。').preview.时间, p.preview.时间 + ' 夜里');
});
test('旧日期、台词、假设和约定不能当成新场景日期', () => {
    for (const q of [
        '2031-12-03 我离开了学校。',
        '2032-02-30 我陪她去学校。',
        '“2032-01-02 我去学校。”',
        '约在2032-01-02 车站见。',
        '2032-01-02 之前得回学校。',
        '2032-01-02 要是没到怎么办？',
        '2032-01-02 的车票还在包里。',
        '2032-01-02 我们约好到时再见。',
        '2032-01-02 13:00 的列车已经停运。',
        '我想起2032-01-02 她走过的路。',
        '三天后再说吧。',
    ])
        assert.equal(plan(q).preview, previous, q);
});
