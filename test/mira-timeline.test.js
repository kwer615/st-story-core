import test from 'node:test';
import assert from 'node:assert/strict';
import { materialize } from '../lib/recall.js';

function note(floor, quote, extra = {}) {
    return {
        floor,
        id: 'E' + floor + '-0',
        kind: '亲历',
        part: 1,
        title: '交接',
        summary: '仅作索引',
        people: ['萧成', '金蕊'],
        knownBy: ['萧成', '金蕊'],
        place: '车间',
        quote,
        ...extra,
    };
}
const start = note(2, '金蕊托我送回七号木版，她亲自到门房才能签字。', { kind: '约定' });
const middle = note(12, '来人称金蕊让他先收七号木版，我没交。', {
    kind: '听闻',
    people: ['萧成', '访客'],
    knownBy: ['萧成'],
});
const finish = note(96, '金蕊亲自收回了七号木版。');
function ask({
    records = [start, middle, finish],
    picks = [start, finish],
    change = () => {},
    budget = 4000,
    archived = [],
} = {}) {
    const chat = [],
        refs = [];
    for (const e of records) chat[e.floor] = { mes: e.quote };
    change(chat);
    const result = materialize(
        { picks: picks.map((e) => ({ id: e.id, original: true })) },
        { events: records, byId: new Map(records.map((e) => [e.id, e])), player: '萧成', archived },
        chat,
        '讲讲那趟交接。',
        budget,
        refs
    );
    return { text: result.join('\n'), refs };
}
test('两端已选，缺失的中段仍标明原来知情人和听闻性质', () => {
    const { text, refs } = ask();
    assert.match(text, /听闻.*知情人 萧成.*来人称金蕊/);
    assert.equal(refs.filter((e) => e.id === middle.id).length, 1);
    assert.ok(text.indexOf(middle.quote) < text.indexOf(finish.quote));
    assert.equal(ask({ picks: [start, middle, finish] }).text.split(middle.quote).length, 2);
});
test('不能凭单个端点、索引、同名、人名加地点或异号物品补写经过', () => {
    for (const e of [
        note(12, '金蕊自己到了门房。', { summary: middle.quote }),
        note(12, '金蕊交出八号木版。'),
        note(12, '路人取走了七号木版。'),
        note(112, middle.quote),
    ]) {
        assert.ok(!ask({ records: [start, e, finish] }).text.includes(e.quote));
    }
    assert.ok(!ask({ picks: [finish] }).text.includes(middle.quote));
});
test('中间经过必须仍在本分支，玩家知情，原句有效且没有被单独排除', () => {
    for (const extra of [
        { inactive: true },
        { manual: true },
        { revisions: ['x'] },
        { knownBy: ['金蕊'] },
        { kind: '计划' },
    ])
        assert.ok(!ask({ records: [start, { ...middle, ...extra }, finish] }).text.includes(middle.quote));
    for (const change of [(c) => (c[12].is_hidden = true), (c) => (c[12].mes = '这段改了。'), (c) => delete c[12]])
        assert.ok(!ask({ change }).text.includes(middle.quote));
    assert.ok(!ask({ archived: [middle] }).text.includes(middle.quote));
    const budget = ask({ records: [start, finish] }).text.length + 4;
    const brief = ask({ budget });
    assert.ok(
        !brief.text.includes(middle.quote) && brief.text.includes(finish.quote) && brief.text.includes(start.quote)
    );
});
test('短动作也可用前后原话中另一个独立用词互证', () => {
    const a = note(3, '金蕊亲自打电话我才会停工。', { kind: '约定' });
    const b = note(10, '有人催我停工。金蕊没亲自来过。', { kind: '听闻' });
    const c = note(30, '金蕊亲自撤回了停工要求。');
    assert.ok(ask({ records: [a, b, c], picks: [a, c] }).text.includes(b.quote));
});
test('物件换手后，能通过两处特征找到最初的交接，不要求同一当事人', () => {
    const given = note(3, '店员给我一枚黑铜扣，背面刻着折尾鱼。', {
        people: ['萧成', '店员'],
        knownBy: ['萧成', '店员'],
    });
    const gone = note(61, '我把刻有折尾鱼的黑铜扣交给金蕊。');
    const query = (prior, more = []) => ask({ records: [prior, ...more, gone], picks: [gone] });
    const result = query(given);
    assert.ok(result.text.includes(given.quote));
    assert.equal(result.refs.filter((r) => r.id === given.id).length, 1);
    for (const wrong of [
        note(7, '我昨天看见过折尾鱼。', { summary: given.quote }),
        note(8, '街坊说，黑铜扣背面刻了折尾鱼。', { kind: '听闻' }),
        { ...given, knownBy: ['店员'] },
        { ...given, manual: true },
    ])
        assert.ok(!query(wrong).text.includes(wrong.quote));
    assert.ok(!query(given, [note(10, '另有一枚黑铜扣，正面刻着折尾鱼。')]).text.includes(given.quote));
    const one = note(31, '我带走了荷塘边的东门钥匙串。');
    const last = note(52, '我交出了荷塘边的东门钥匙串。');
    assert.ok(!ask({ records: [one, last], picks: [last] }).text.includes(one.quote));
});
