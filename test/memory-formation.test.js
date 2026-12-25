import { taskDefinition } from './channel-fixture.js';
import { personalEvents } from '../lib/continuity.js';
import { createEngine } from '../lib/engine.js';
import { openStore } from '../server/store.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from '../lib/models.js';
import { associate } from '../lib/association.js';
import { memoryNames } from '../lib/focus.js';
import { memoryResult, project, segments, lineage, liveScope } from '../lib/ledger.js';
import { candidates, materialize } from '../lib/recall.js';
import { passageMemory } from '../lib/passage-memory.js';

const detail = '玻璃珠的细孔里穿着一截朱红色的线。';
const now = '她摸了摸领口的旧饰物，什么也没说。';
const idea = { part: 1, quote: '她摸了摸领口的旧饰物', search: '玻璃珠的细孔' };
const heard = '船夫转告裴冬，红棉渡的末班船停航了。';
const later = '裴冬把红棉渡末班船停航的消息告诉了庄芸。';
const correction = '渡口贴出了盖章的更正，红棉渡末班船照常开航。';

function record(floor, kind, quote, knownBy = ['船夫']) {
    return {
        id: 'E' + floor + '-0',
        floor,
        part: 1,
        kind,
        quote,
        title: '船期',
        summary: quote,
        knownBy,
        people: ['船夫'],
    };
}
function wire(data) {
    return {
        tool_calls: [
            {
                type: 'function',
                function: {
                    name: 'kmiao_reply',
                    arguments: JSON.stringify({ think_nya: '', game_content: JSON.stringify(data) }),
                },
            },
        ],
    };
}
function branch(raw) {
    const rows = raw.map((e, i) => ({ id: 'v' + i, floor: 2 * i + 2, memory: { events: [e] } }));
    return project(rows, new Map(rows.map((r) => [r.floor, r.id]))).events;
}
for (const mode of ['required', 'auto', 'json']) {
    test(mode + ' 真实请求封装与解析保留追查问题，经过存储格式后仅用问题找到原话', async (t) => {
        const reply = {
            events: [],
            lookback: [idea, { ...idea, quote: '模型编的另一句', search: '月光' }],
            foreign: 10,
        };
        let body;
        t.mock.method(globalThis, 'fetch', async (_, opt) => {
            body = JSON.parse(opt.body);
            const message = mode === 'required' ? wire(reply) : { content: JSON.stringify(reply) };
            return Response.json({ choices: [{ message }] });
        });
        const parts = segments(now);
        const raw = await request(
            'memory',
            { toolMode: mode, url: 'https://mock.invalid/v1', model: 'fixture' },
            '',
            { parts },
            new AbortController().signal
        );
        if (mode !== 'json') {
            const shape = taskDefinition(body);
            assert.deepEqual(shape.properties.lookback?.items.required, ['part', 'quote', 'search']);
            assert.deepEqual(shape.required, ['events']);
        }
        assert.equal(raw.foreign, undefined);
        const saved = JSON.parse(JSON.stringify(memoryResult(raw, parts)));
        assert.deepEqual(saved.lookback, [idea]);
        const turns = [
            { id: 'old', floor: 2, memory: { events: [] } },
            { id: 'new', floor: 4, parent: 'old', memory: saved },
        ];
        const data = {
            active: turns,
            turns,
            path: new Map([
                [2, 'old'],
                [4, 'new'],
            ]),
            scope: 'a',
            events: [],
        };
        const chat = [{}, {}, { mes: detail }, {}, { mes: now }];
        const db = passageMemory();
        await db.sync(data, chat);
        const result = db.prior(data, chat, () => []);
        assert.equal(result[0]?.quote, detail);
        assert.equal(result[0].background, true);
    });
}
test('早先听闻的事可进入写入核对，同一轮的三个常见匹配已在简表里时不耗掉新位置', async () => {
    const old = record(2, '听闻', heard);
    const other = Array.from({ length: 4 }, (_, i) => record(4 + 2 * i, '亲历', heard + '他又看了眼信。'));
    const all = [old, ...other];
    const f = associate(all, memoryNames());
    const chosen = await f.finish(heard, all, other, () => true);
    assert.deepEqual(
        chosen.map((e) => e.id),
        [old.id]
    );
});
test('额外提供的旧原话可作为转述或更正的来源，不能改旧摘要或把听过旧话的人加到新版里', () => {
    const old = record(2, '听闻', heard, ['船夫', '裴冬']);
    const report = record(4, '听闻', later, ['裴冬', '庄芸']);
    const fixed = record(6, '亲历', correction, ['站务员']);
    function save(row, fields) {
        return memoryResult(
            {
                events: [{ ...row, ...fields }],
                corrections: [{ id: old.id, quote: old.quote, wrong: '青石渡', right: '红棉渡' }],
            },
            segments(row.quote),
            [],
            [{ ...old, summary: '青石渡暂时封闭' }]
        );
    }
    const a = save(report, { priorId: old.id, priorQuote: '伪造' });
    const b = save(fixed, { refutes: old.id, refutedQuote: '伪造' });
    assert.equal(a.events[0].priorQuote, heard);
    assert.equal(b.events[0].refutedQuote, heard);
    assert.equal(a.corrections, undefined);
    const events = branch([old, a.events[0], b.events[0]]);
    assert.equal(events[0].clarification.quote, correction);
    assert.deepEqual(events[2].knownBy, ['站务员']);
    const chat = [];
    for (const e of events) chat[e.floor] = { mes: e.quote };
    const sent = materialize(
        { picks: [{ id: 'E4-0' }] },
        candidates(events, [], '末班船', '', []),
        chat,
        '末班船'
    ).join('\n');
    for (const e of events) assert.ok(sent.includes(e.quote), sent);
});
test('传闻中提到取消不能单凭这种传闻作废原约，旧约仍可成为转述来源', () => {
    const old = record(2, '约定', '我们约好明早在戏院门外碰面。');
    const event = record(4, '听闻', '据说有人想取消明早在戏院门外的会面。');
    const result = memoryResult({ events: [{ ...event, priorId: old.id, refutes: old.id }] }, segments(event.quote), [
        old,
    ]);
    assert.equal(result.events[0].priorId, old.id);
    assert.equal(result.events[0].refutes, undefined);
});
test('来源换楼、失效时不挂回同编号的新原话，删掉失效指针但保留本轮确实说过的话', () => {
    const old = record(2, '听闻', heard);
    const report = { ...record(4, '听闻', later), priorId: old.id, priorQuote: old.quote };
    const revise = { ...record(6, '亲历', correction), refutes: old.id, refutedQuote: old.quote };
    for (const prior of [
        { ...old, inactive: true },
        { ...old, quote: '码头的油漆干了。' },
    ]) {
        const events = branch([prior, report, revise]);
        const r = events.find((e) => e.floor === 4),
            c = events.find((e) => e.floor === 6);
        assert.equal(r.quote, later);
        assert.equal(r.priorId, undefined);
        assert.equal(r.priorQuote, undefined);
        assert.equal(c.refutes, undefined);
        assert.equal(c.refutedQuote, undefined);
    }
    assert.equal(report.priorId, old.id);
});
test('收回的原话不能成为任一种关系的来源，旧的兼容调用也要过滤掉', () => {
    const old = { ...record(2, '计划', heard), inactive: true };
    const raw = {
        events: [
            { ...record(4, '听闻', later), priorId: old.id },
            { ...record(4, '亲历', correction), refutes: old.id, follows: old.id },
        ],
    };
    const out = memoryResult(raw, segments(later + correction), [old], [old]);
    assert.equal(out.events[0].priorId, undefined);
    assert.equal(out.events[1].refutes, undefined);
    assert.equal(out.events[1].follows, undefined);
});

const rawLine = '老唱片的内袋上印着一艘歪歪扭扭的帆船。';
const memoryLine = '她想起小时候反复看过的那只小船。';
const oldText = { id: 'P2-1', floor: 2, part: 1, passage: true, quote: rawLine + '林沐把它装进盒子。' };
function savePassage(source = oldText, raw = {}) {
    return memoryResult(
        {
            events: [
                { ...record(4, '回忆', memoryLine, ['林沐']), priorId: oldText.id, priorQuote: rawLine, ...raw },
            ],
        },
        segments(memoryLine),
        [],
        [source]
    ).events[0];
}
test('找回旧正文里从未写成事件的细节后可保留可核对的出处，不必制造一条前情摘要', () => {
    const e = savePassage();
    assert.deepEqual(e.priorPassage, { floor: 2, part: 1, quote: rawLine });
    assert.equal(e.priorId, undefined);
    const data = branch([record(2, '亲历', '门开着。'), e]);
    const chat = [{}, {}, { mes: '门开着。' + oldText.quote }, {}, { mes: memoryLine }];
    const index = candidates(data, [], '小时候看过什么', '', []);
    const send = () => materialize({ picks: [{ id: 'E4-0' }] }, index, chat, '小时候看过什么').join('\n');
    assert.ok(send().includes(rawLine));
    assert.doesNotMatch(send(), /把它装进盒子/);
    index.archived = [{ ...oldText, inactive: true }];
    assert.ok(!send().includes(rawLine));
    index.archived = [];
    chat[2].mes = '她买了一幅挂画。';
    assert.ok(!send().includes(rawLine));
    assert.ok(send().includes(memoryLine));
});
test('独立原文只能作为可核的回忆来源，不得据此取消、跟进或猜出一段未见证的旧事', () => {
    for (const fields of [
        { priorQuote: '不存在的另一艘帆船。' },
        { priorQuote: '上印' },
        { priorQuote: undefined },
        { kind: '亲历' },
        { priorId: 'P500-2' },
    ]) {
        const e = savePassage(oldText, { ...fields, refutes: oldText.id, follows: oldText.id });
        for (const key of ['priorPassage', 'priorId', 'refutes', 'follows']) assert.equal(e[key], undefined, key);
    }
});
test('只能把上一场实际带入的旧原话提交写入，过期、收回、隐藏与错楼一并排除', async () => {
    const { passageSources } = await import('../lib/memory-history.js');
    const chat = [{}, {}, { mes: oldText.quote }, {}, { mes: memoryLine }];
    const text = '[旧事] ' + oldText.quote;
    const refs = [{ ...oldText, text }];
    const data = {
        events: [],
        active: [{ floor: 2, id: 'old', memory: { events: [] } }],
        path: new Map([[2, 'old']]),
    };
    const read = (override = {}) => passageSources(data, 4, { preview: text, refs, chat, ...override });
    assert.deepEqual(read(), [oldText]);
    assert.deepEqual(read({ preview: '未装入' }), []);
    assert.deepEqual(read({ refs: [{ ...oldText, text: '[旧事]' }] }), []);
    assert.deepEqual(read({ refs: [{ ...oldText, floor: 4, text }] }), []);
    assert.deepEqual(read({ refs: [{ ...oldText, id: 'P2-11', text }] }), []);
    data.archived = [{ ...oldText, inactive: true }];
    assert.deepEqual(read(), []);
    data.archived = [];
    chat[2].is_hidden = true;
    assert.deepEqual(read(), []);
    chat[2].is_hidden = false;
    data.path.set(2, 'other');
    assert.deepEqual(read(), []);
});

test('跨轮接口回放：摘要漏写的原话能成为新回忆的出处，重新加载 SQLite 后选回忆能读到旧细节', async (t) => {
    const db = openStore(':memory:');
    const ctx = {
        name1: '阿叶',
        name2: '唱片行',
        chatId: '独立构造',
        extensionSettings: {},
        getWorldInfoNames: () => [],
        getRequestHeaders: () => ({}),
        setExtensionPrompt() {},
        saveSettingsDebounced() {},
        chat: [{ mes: '唱片行开门了。' }, { is_user: true, mes: '翻一张旧唱片。' }, { mes: oldText.quote }],
    };
    const line = await lineage(ctx);
    db.write({ ...line.turns.at(-1), version: 0, memory: { events: [] }, delta: { changes: [] } });
    const seen = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        const q = JSON.parse(options.body);
        if (url instanceof URL && url.hostname === 'mock.invalid') {
            const data = JSON.parse(q.messages.at(-1).content);
            const properties = taskDefinition(q).properties;
            let payload;
            if (properties.events) {
                seen.push(data);
                const source = data.connections?.find((p) => p.id.startsWith('P'));
                payload = {
                    events: [
                        {
                            kind: '回忆',
                            title: '想起旧日',
                            summary: '记起儿时的往事',
                            part: 1,
                            quote: memoryLine,
                            people: ['林沐'],
                            knownBy: ['林沐'],
                            priorId: source?.id,
                            priorQuote: rawLine,
                        },
                    ],
                    lookback: [{ part: 1, quote: memoryLine, search: '旧唱片' }],
                };
            } else if (properties.picks) {
                const id = data.directory.find((s) => s.startsWith(ctx.chat.length < 6 ? 'P' : 'E4-'))?.split(' ')[0];
                payload = { picks: id ? [{ id }] : [] };
            } else payload = { changes: [] };
            return Response.json({ choices: [{ message: wire(payload) }] });
        }
        if (url.endsWith('/read')) return Response.json(db.read(q.scope));
        if (url.endsWith('/write')) return Response.json(db.write(q));
        if (url.endsWith('/secrets')) return Response.json({ secrets: {} });
        if (url.endsWith('/library')) return Response.json({ items: [], books: [], rev: 0 });
        throw Error('unexpected local route');
    });
    const engine = createEngine(
        () => ctx,
        () => {}
    );
    t.after(() => {
        engine.cancel();
        db.close();
    });
    for (const role of ['memory', 'delta', 'recall'])
        engine.config.profiles[role] = {
            url: 'https://mock.invalid/v1',
            model: 'fixture',
            toolMode: 'required',
            retries: 0,
        };
    engine.config.activeScope = liveScope(ctx);
    await engine.refresh();
    const ask = async (q) => {
        ctx.chat.push({ is_user: true, mes: q });
        await engine.before([], 32000, null, 'normal');
        assert.equal(engine.data.error, '');
        engine.capture({
            chat: [
                { role: 'system', content: engine.data.preview },
                { role: 'user', content: q },
            ],
        });
        return engine.data.preview;
    };
    assert.match(await ask('老唱片的内袋上印着什么？'), /帆船/);
    ctx.chat.push({ mes: memoryLine });
    engine.receive(4, 'normal');
    await engine.settle();
    assert.equal(engine.data.error, '');
    assert.equal(seen.length, 1);
    assert.ok(seen[0].connections?.some((e) => e.id.startsWith('P') && e.quote.includes(rawLine)));
    const saved = db.read(line.scope).find((e) => e.floor === 4)?.memory;
    assert.equal(saved?.events[0]?.priorPassage?.quote, rawLine);
    assert.equal(saved.lookback[0].search, '旧唱片');
    engine.reset();
    await engine.refresh();
    const packed = await ask('她想起了什么？');
    assert.equal(packed.split(rawLine).length - 1, 1, packed);
});

function appointment() {
    const a = record(2, '约定', '周三，周婉和施冉在北站寄存处碰头。', ['周婉', '施冉']);
    const b = {
        ...record(4, '亲历', '值班员只给周婉打了电话，通知见面取消。', ['周婉']),
        refutes: a.id,
        refutedQuote: a.quote,
    };
    const rest = Array.from({ length: 6 }, (_, n) =>
        record(6 + n * 2, '亲历', '旧书店换了第' + n + '块招牌。', ['施冉', '周婉'])
    );
    return branch([a, b, ...rest]);
}
test('世界演化按指定楼层读个人经历，不能把后来私下取消的事带回过去', () => {
    const events = appointment();
    const before = personalEvents(events, '周婉', new Map(), 2);
    assert.deepEqual(
        before.map((x) => x.id),
        ['E2-0']
    );
    assert.equal(before[0].update, undefined);
    const after = personalEvents(events, '周婉', new Map(), 4);
    assert.equal(after.find((x) => x.id === 'E2-0')?.update, events[1].quote);
});
test('取消只有一人知道，另一人过了几件小事仍保留旧约，不能因全局发生改变就提前失忆', () => {
    const events = appointment();
    const waiting = personalEvents(events, '施冉', new Map(), 16);
    assert.equal(waiting.find((e) => e.id === 'E2-0')?.quote, events[0].quote);
    assert.doesNotMatch(JSON.stringify(waiting), /取消|打了电话/);
    const told = personalEvents(events, '周婉', new Map(), 16);
    assert.equal(
        told.some((e) => e.id === 'E2-0' && !e.update),
        false
    );
});
test('个人只看到自己确实见过的后续，跟进、履约、取消分开', () => {
    const a = record(2, '约定', '周一把旧地图交还给朱师傅。', ['小黎', '朱师傅']);
    const b = {
        ...record(4, '亲历', '小黎把地图带到了车站，还没见到朱师傅。', ['小黎']),
        follows: a.id,
        previousQuote: a.quote,
    };
    const rest = Array.from({ length: 6 }, (_, i) =>
        record(i * 2 + 6, '亲历', '剧院的椅子又换了一批。', ['小黎', '朱师傅'])
    );
    const events = branch([a, b, ...rest]);
    const get = (name) => personalEvents(events, name, new Map(), 16).find((e) => e.id === a.id);
    assert.equal(get('小黎').followup, b.quote);
    assert.equal(get('小黎').update, undefined);
    assert.equal(get('朱师傅').followup, undefined);
});

test('最近简表和可引用原话必须是同一批，换掉的旧楼不应以摘要形式混回写入', async () => {
    const { writerHistory } = await import('../lib/memory-history.js');
    const source = record(2, '听闻', heard);
    const data = { events: [source], active: [], path: new Map() };
    const h = writerHistory(data, 4, {
        query: '',
        body: later,
        chat: [{}, {}, { mes: '已重写。' }],
        preview: '',
        names: () => memoryNames(),
    });
    if (h.extend) await h.extend();
    assert.deepEqual(h.snapshot(), { earlier: [], checks: [] });
});
test('两条关系都叫跟进，一件交还、一件没交还，保留各自原句，不擅自结清任何一件', () => {
    const people = ['纪雨', '小苗'];
    const a = record(2, '约定', '约好周六把调音器送回。', people);
    const b = record(4, '约定', '过两天再把新谱夹交给小苗。', people);
    const left = record(6, '亲历', '纪雨将调音器交到小苗手里。', people);
    const right = record(6, '亲历', '谱夹仍然留在修理铺。', ['纪雨']);
    const memory = memoryResult(
        {
            events: [
                { ...left, follows: a.id },
                { ...right, follows: b.id },
            ],
        },
        segments(left.quote + right.quote),
        [],
        [a, b]
    );
    const path = new Map([
        [2, 'a'],
        [4, 'b'],
        [6, 'both'],
    ]);
    const { events } = project(
        [
            { id: 'a', floor: 2, memory: { events: [a] } },
            { id: 'b', floor: 4, memory: { events: [b] } },
            { id: 'both', floor: 6, memory },
        ],
        path
    );
    const chat = [{}, {}, { mes: a.quote }, {}, { mes: b.quote }, {}, { mes: left.quote + right.quote }];
    for (const [source, own, foreign] of [
        [a, left, right],
        [b, right, left],
    ]) {
        const question = source === a ? '调音器送回了吗？' : '新谱夹交给他了吗？';
        const menu = candidates(events, [], question, '', []);
        assert.ok(menu.byId.has(source.id));
        const detail = materialize({ picks: [{ id: source.id }] }, menu, chat, question).join('\n');
        assert.ok(detail.includes(own.quote), detail);
        assert.ok(!detail.includes(foreign.quote), detail);
    }
});
