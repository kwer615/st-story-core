import test from 'node:test';
import assert from 'node:assert/strict';
import { project, stateResult } from '../lib/ledger.js';
import { candidates, materialize } from '../lib/recall.js';
import { outstanding, resolved } from '../lib/agreements.js';
import { personalEvents, tracks, advance } from '../lib/continuity.js';
import { evolutionInput, plannerRequest, worldHints } from '../lib/evolution.js';
import { compile } from '../lib/mira.js';

const pair = ['罗青', '田牧'];
const pact = (quote, knownBy = pair) => ({
    quote,
    kind: '约定',
    part: 1,
    offset: 0,
    people: pair,
    knownBy,
    summary: '摘要错写成星期日交货',
    title: '同行',
});
const a = pact('两人在周五到北门取回铜锁。');
const b = pact('下月一起修船。');
const state = (name, source) => ({ name, type: '人物', field: '约定', value: source.quote, quote: source.quote });
const away = (name) => ({ type: '人物', field: '在场', name, value: '否' });
const at = (floor, events = [], changes = [], closed = []) => ({
    floor,
    id: 't' + floor,
    memory: { events },
    delta: { changes, closed },
});
const start = at(
    2,
    [a],
    pair.map((n) => state(n, a))
);
const first = (...rows) => project(rows, new Map(rows.map((r) => [r.floor, r.id])));
const plan = (name, basis = 'E2-0') => ({
    name,
    basis,
    rootBasis: basis,
    stage: '等待',
    activity: '在北门等候',
    goal: '取锁',
    origin: 3,
});
const record = { floor: 3, people: pair.map((n) => plan(n)), developments: [] };
const actors = (data) =>
    evolutionInput({
        ...data,
        active: [],
        floor: 22,
        state: [...data.state, ...pair.map(away)],
        previous: [],
        world: [],
        body: '',
        changes: pair.map(away),
    });
const close = { name: pair[0], floor: 2, quote: '罗青已经取回了铜锁。', result: '已履行' };

test('一人办完旧约，保留历史，另一人没有自动知道。回退和同轮新约各自生效', () => {
    const done = at(10, [], [state(pair[0], a)], [close]);
    const current = first(start, done);
    assert.deepEqual(
        current.state.map((x) => x.name),
        [pair[1]]
    );
    assert.equal(current.events[0].quote, a.quote);
    assert.deepEqual([...tracks([record], current.events).keys()], [pair[1]]);
    assert.equal(
        worldHints([{ floor: 3, delta: { world: record } }], '', current.state, '罗青', null, [], current.events)
            .length,
        0
    );
    const after = personalEvents(current.events, pair[0], new Map(), 10)[0];
    assert.match(after.update, /已履行/);
    assert.equal(advance({ name: pair[0] }, after, { goal: '取锁', activity: '再赴北门' }, 11), undefined);
    assert.equal(personalEvents(current.events, pair[0], new Map(), 6)[0].update, undefined);
    assert.equal(personalEvents(current.events, pair[1], new Map(), 10)[0].update, undefined);
    assert.equal(tracks([record], first(start).events).size, 2);
    assert.equal(a.settlements, undefined);
    assert.equal(
        first(start, at(10, [b], [state(pair[0], b)], [close])).state.find((r) => r.name === pair[0]).value,
        b.quote
    );
});

test('Mira 按听者处理私下改约，状态副本不能重新变成计划依据', () => {
    const revision = {
        ...pact('罗青收到改到南门的短信。', [pair[0]]),
        kind: '亲历',
        refutes: 'E2-0',
        refutedQuote: a.quote,
    };
    const data = first(start, at(8, [revision]));
    assert.deepEqual(
        data.state.map((s) => s.name),
        [pair[1]]
    );
    const view = compile(data.events);
    assert.equal(view.perspective(pair[0], 8).changes.get('E2-0').quote, revision.quote);
    assert.equal(view.perspective(pair[1], 8).changes.size, 0);
    assert.equal(view.perspective(pair[0], 6).changes.size, 0);
    assert.deepEqual([...tracks([record], data.events).keys()], [pair[1]]);
    const input = actors(data);
    const [told, waiting] = pair.map((name) => input.actors.find((x) => x.name === name));
    assert.equal(told.evidence.find((x) => x.id === 'E2-0').update, revision.quote);
    assert.ok(!told.evidence.some((x) => x.id === 'S2-约定'));
    assert.doesNotMatch(JSON.stringify(waiting.evidence), /南门|短信/);
    assert.doesNotMatch(JSON.stringify(plannerRequest(input)), /摘要错写/);
    assert.equal(waiting.evidence.find((x) => x.id === 'E2-0').text, a.quote);
    assert.deepEqual(
        outstanding(data.state, data.events, '罗青和田牧').map((x) => x.name),
        [pair[1]]
    );
});

test('多件旧约经长时间后分别保留，谁知道、谁在场、谁被提及分开处理', () => {
    const log = Array.from({ length: 15 }, (_, i) =>
        at(6 + 2 * i, [{ ...pact('第' + i + '次练习。'), kind: '亲历' }])
    );
    const data = first(start, at(4, [b], [state(pair[0], b)]), ...log);
    const list = personalEvents(data.events, pair[0], new Map(), 40);
    assert.deepEqual(
        list.filter((e) => e.kind === '约定').map((e) => e.quote),
        [a.quote, b.quote]
    );
    const pending = outstanding([...data.state, { ...away(pair[0]), value: '是' }], data.events, '他递了过来。');
    assert.deepEqual(pending.map((x) => x.floor).sort(), [2, 4]);
    const older = pending.find((p) => p.floor === 2);
    assert.equal(older.eventId, 'E2-0');
    const decisions = resolved([close], pending, (q) => q === close.quote);
    const next = first(start, at(4, [b], [state(pair[0], b)]), ...log, at(44, [], [], decisions));
    assert.equal(next.state.find((r) => r.name === pair[0]).value, b.quote);
    assert.deepEqual(
        outstanding(next.state, next.events, pair[0]).map((x) => x.floor),
        [4]
    );
    assert.deepEqual([...tracks([record], next.events).keys()], [pair[1]]);
});

test('同楼两项约定分开核销。不能用另一个人的亲历或相同编号的新原句结案', () => {
    const same = at(2, [a, b], [state(pair[0], a)]);
    const data = first(same, at(4, [{ ...pact(close.quote, [pair[1]]), kind: '亲历' }]));
    const pending = outstanding(data.state, data.events, pair[0]);
    assert.equal(pending.length, 2);
    assert.deepEqual(
        resolved([close], pending, () => true),
        []
    );
    assert.deepEqual(
        resolved([{ ...close, eventId: 'E2-0' }], pending, () => false),
        []
    );
    const done = resolved([{ ...close, eventId: 'E2-1' }], pending, () => true);
    assert.equal(done[0].eventId, 'E2-1');
    const end = at(6, [], [], done);
    assert.equal(first(same, end).state[0].value, a.quote);
    const changed = first(at(2, [a, pact('他另约去南山。')], [state(pair[0], a)]), end);
    assert.equal(tracks([{ floor: 3, people: [plan(pair[0], 'E2-1')] }], changed.events).size, 1);
});

test('状态更新到正文召回带回履约原话，改楼或隐藏证据时不拿旧结果作证', () => {
    const { state, events } = first(start);
    const promises = outstanding(state, events, '罗青');
    const delta = stateResult(
        { changes: [], closed: [{ ...close, quote: close.quote.replace('。', '.') }] },
        [{ id: 1, text: close.quote }],
        {},
        [],
        { promises }
    );
    assert.equal(delta.closed[0].quote, close.quote);
    const data = first(start, { id: 't10', floor: 10, delta });
    const q = '罗青去北门取锁了吗？';
    const menu = candidates(data.events, [], q, '', []);
    const chat = Array.from({ length: 11 }, () => ({}));
    chat[2] = { mes: a.quote };
    const render = (msg) => {
        chat[10] = msg;
        return materialize({ picks: [{ id: 'E2-0' }] }, menu, chat, q).join('\n');
    };
    const output = render({ mes: close.quote });
    assert.ok(output.includes(a.quote) && output.includes(close.quote), output);
    assert.match(output, /罗青 · 已履行/);
    assert.doesNotMatch(output, /田牧 · 已履行/);
    for (const msg of [
        { mes: '铜锁还在。' },
        { mes: close.quote, is_hidden: true },
        { mes: close.quote, is_user: true },
    ]) {
        assert.doesNotMatch(render(msg), /已履行|已经取回/);
    }
});

test('状态编号不能复活旧计划，提及人物不能让他知道私下约定', () => {
    const prior = { floor: 3, people: [plan(pair[0], 'S2-约定')] };
    const data = first(start, at(8, [], [], [close]));
    assert.equal(tracks([prior], data.events, data.state).size, 0);
    const visible = first(start);
    assert.equal(tracks([prior], visible.events, visible.state).size, 1);
    const hidden = first(at(2, [pact(a.quote, [pair[1]])], [state(pair[0], a)]));
    assert.deepEqual(outstanding(hidden.state, hidden.events, pair[0]), []);
    const choices = actors(hidden).actors.find((x) => x.name === pair[0])?.evidence || [];
    assert.deepEqual(choices, []);
});

test('同一个人积压十几件事时，最早和最新的原话都能按本轮提及的物件进入检查', () => {
    const data = first(
        start,
        ...Array.from({ length: 14 }, (_, i) => at(4 + 2 * i, [pact('预定场地第' + i + '号。')])),
        at(38, [b])
    );
    const pending = outstanding(data.state, data.events, '罗青先去北门取回铜锁，改天一起修船。');
    assert.equal(pending.length, 12);
    for (const quote of [a.quote, b.quote]) assert.ok(pending.some((e) => e.value === quote));
});
