import test from 'node:test';
import assert from 'node:assert/strict';
import { followup } from '../lib/recall-picks.js';
import { writerState } from '../lib/agreements.js';
import { materialize } from '../lib/recall.js';
const old = '南坡的观测站明天停电，仪器要迁到水库。';
const fact = '她把紫色风筝交给了修理店的老师傅，约好周日来取。';
const part = old + '\n' + fact;
const entry = (id, quote, kind = '亲历') => ({
    id,
    kind,
    part: 1,
    floor: 2,
    quote,
    offset: part.indexOf(quote),
    title: '旧事',
    knownBy: ['穆青'],
    people: ['穆青'],
});
const prior = entry('E2-0', old);
const main = entry('E2-1', fact, '约定');
const raw = (id, quote) => ({ ...entry(id, quote), passage: true });
function run(events, rows, focus, mes = part, tail = '') {
    const chat = [{}, {}, { mes }, {}, { mes: tail }];
    const index = { events, byId: new Map(rows.map((x) => [x.id, x])) };
    return materialize(
        { picks: rows.map((e, i) => ({ id: e.id, original: true, focus: Array.isArray(focus) ? focus[i] : focus })) },
        index,
        chat,
        '我又问了一遍。'
    ).join('\n');
}
test('单段指向明确时，玩家随口用过的相同字词不应带出别段的后续', () => {
    const msg = '我又问了一遍。' + part;
    const p = { ...raw('P2-1', msg), offset: 0 };
    const result = run([], [p], '紫色风筝修理店', msg);
    assert.match(result, /紫色风筝/);
    assert.doesNotMatch(result, /停电/);
    const all = run([], [p], '观测站和风筝', msg);
    assert.match(all, /停电/);
    assert.match(all, /风筝/);
});
test('事件和跨行引文同时被选中时，只合并指向同一件事的原话', () => {
    const a = raw('P2-1', part);
    const next = {
        ...entry('E4-0', '水库的仪器已经调试好了。'),
        floor: 4,
        offset: 0,
        follows: prior.id,
        previousQuote: old,
    };
    for (const rows of [
        [a, main],
        [main, a],
    ]) {
        const text = run([prior, main, next], rows, '紫色风筝什么时候去取', part, next.quote);
        assert.equal(text.split(fact).length, 2, text);
        assert.match(text, /穆青/);
        assert.doesNotMatch(text, /水库|观测站/);
    }
});
test('二次追查命中同一个位置的长短两种窗口，保留一份原文，两个独立要点都选中时不能丢', () => {
    const a = raw('P2-1', part),
        b = raw('P2-1-4', part.slice(4));
    const text = run([], [a, b], '修理店的紫色风筝');
    assert.equal(text.split(fact).length, 2, text);
    assert.doesNotMatch(text, /水库/);
    const both = run([prior, main], [a, b], ['观测站停电', '紫色风筝']);
    assert.match(both, /观测站/);
    assert.match(both, /紫色风筝/);
    const joined = run([prior, main], [a], '观测站和紫色风筝');
    assert.match(joined, /观测站/);
    assert.match(joined, /紫色风筝/);
});
test('仅选中旧楼原话时也能跟到履行证明，不泄露隐藏或已失效的证明', () => {
    const result = '老师傅把风筝还给穆青了。';
    const event = {
        ...main,
        settlements: [{ name: '穆青', result: '已履行', floor: 4, evidenceFloor: 4, quote: result }],
    };
    const p = raw('P2-1', fact);
    assert.match(run([event], [p], '风筝', part, result), /已履行.*老师傅把风筝还给穆青了/);
    assert.doesNotMatch(run([event], [p], '风筝', part, '当日无事。'), /已履行/);
});
test('私下约定不随同场人物到处出现。本轮提及、召回、定期约定及无原文的旧档仍能使用', () => {
    const row = {
        type: '人物',
        name: '穆青',
        field: '约定',
        value: '穆青请我别告诉唐林，留出奖金给奶奶做手术。',
        floor: 2,
        quote: '别告诉唐林',
    };
    const source = {
        ...main,
        kind: '听闻',
        quote: '留出奖金。别告诉唐林。',
        knownBy: ['穆青', '我'],
        people: ['穆青', '我', '唐林'],
    };
    const visible = ['穆青', '唐林'].map((name) => ({ type: '人物', field: '在场', value: '是', name }));
    const view = (query, recall = '', slot = row, events = [source]) =>
        writerState([...visible, slot], events, query, recall).find((x) => x.field === '约定');
    assert.equal(view('我和穆青下楼买菜。'), undefined);
    assert.equal(
        writerState([visible[0], row], [source], '一个新客人走进来。').some((x) => x.field === '约定'),
        false
    );
    assert.match(view('这次奖金还够吗？').value, /当时知情：穆青、我/);
    assert.ok(view('我点点头。', source.quote));
    assert.ok(view('我点点头。', '', { ...row, value: '明天给奶奶送药' }));
    assert.equal(view('我点点头。', '', row, []).value, row.value);
    assert.equal(row.value.endsWith('手术。'), true);
});

test('半截旧段落和完整事件只算一次，保留句尾细节', () => {
    const p = raw('P2-1', part.slice(0, -9));
    const out = run([prior, main], [p, main], '紫色风筝');
    assert.equal(out.split('紫色风筝').length, 2, out);
    assert.match(out, /周日来取/);
    assert.doesNotMatch(out, /水库/);
});
test('同一秘密也被好感变动引用时，保留分值，不把私事带进无关场景', () => {
    const quote = '我自己想办法。';
    const row = {
        field: '好感',
        value: '45（信赖） · 跟我说了欠款的事。',
        type: '人物',
        floor: 2,
        name: '穆青',
        quote,
    };
    const e = { ...main, quote: '她说：“我自己想办法。欠款不用我帮忙。”', knownBy: ['我', '穆青'] };
    const state = [row, { name: '陆琴', type: '人物', field: '在场', value: '是' }];
    const out = writerState(state, [e], '我自己去谈店里的事。');
    assert.equal(out[0].value, '45');
    assert.match(writerState(state, [e], '欠款呢？')[0].value, /欠款/);
});

test('同一位置追查得到更明确的线索，原来的短提示不覆盖它', () => {
    const p = raw('P2-1', part);
    const chat = [{}, {}, { mes: part }];
    const index = { events: [], byId: new Map([[p.id, p]]) };
    const answer = { picks: [{ id: p.id, focus: '风筝', original: true }], search: '后来怎样了' };
    const trace = followup(answer, index, chat, '再看看。', { rows: [] }, [], () => [p]);
    const result = trace.accept({ picks: [{ id: p.id, focus: '修理店和紫色风筝' }] });
    const out = materialize(result, index, chat, '再看看。').join('\n');
    assert.match(out, /紫色风筝/);
    assert.doesNotMatch(out, /水库/);
});
