import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { createEngine } from '../lib/engine.js';
import { passageMemory } from '../lib/passage-memory.js';
import { candidates, eventIndex, materialize } from '../lib/recall.js';
import { lineage, liveScope, memoryResult, segments } from '../lib/ledger.js';
import { openStore } from '../server/store.mjs';

const original = '乐队在栈桥等船。纸鹤胸针背面刻着一朵雪绒花。';
const actual = '纸鹤胸针背面刻着一朵雪绒花。';
const prompt = '纸鹤胸针背面';
const question = '我点点头，等她往下说。';
function row(quote, other = {}) {
    return {
        floor: 2,
        id: 'E2-0',
        part: 1,
        title: '开演',
        people: ['苗青青'],
        knownBy: ['苗青青'],
        kind: '亲历',
        quote,
        summary: quote,
        ...other,
    };
}
async function archive(text, events = []) {
    const db = passageMemory();
    const chat = [{}, {}, { mes: text }];
    const data = {
        scope: 'a',
        events,
        active: [{ id: 'v', floor: 2, memory: { events } }],
        path: new Map([[2, 'v']]),
    };
    await db.sync(data, chat);
    return { db, chat, data, find: (q) => db.find(q, data, chat) };
}
function fromHit(evidence, events, chat, q) {
    const index = candidates(events, [], q, '', [], 6000, eventIndex(events, q, { passages: evidence }));
    return materialize({ picks: evidence.map(({ id }) => ({ id })) }, index, chat, q).join('\n');
}

test('摘要用过所有关键词，也能查到当时没记下的图案', async () => {
    const events = [row('乐队在栈桥等船。', { summary: '等船时查看纸鹤胸针背面。' })];
    const { chat, find } = await archive(original, events);
    assert.match(fromHit(find(prompt), events, chat, prompt), /雪绒花/);
});
test('同段相距较远的两个物件可分别入选，不能只带出其中一个', async () => {
    const second = '旧唱片内袋上留有手写编号壬九。';
    const { chat, find } = await archive(original + '车窗外雨线交织。'.repeat(42) + second);
    const q = '纸鹤胸针背面和旧唱片内袋的编号';
    const out = fromHit(find(q), [], chat, q);
    assert.match(out, /雪绒花/);
    assert.match(out, /壬九/);
});
test('只选原文也要带出后来取消的约定，知情人不能丢', async () => {
    const prior = '积木箱的备用锁匙交给罗婶保管。';
    const later = '这项交接已经取消，钥匙仍然由我收着。';
    const events = [
        row(prior, { kind: '约定', clarification: { floor: 6, id: 'E6-0', part: 1, quote: later } }),
        row(later, { floor: 6, id: 'E6-0' }),
    ];
    const { chat, find } = await archive(prior, events);
    chat[6] = { mes: later };
    const q = '积木箱的备用锁匙';
    const out = fromHit(find(q), events, chat, q);
    assert.match(out, /罗婶/);
    assert.match(out, /知情人 苗青青/);
    assert.match(out, /交接已经取消/);
});
test('同一段原文的已删除记录不能从旁路搜回，恢复后可重新检索', async () => {
    const { data, find } = await archive(original);
    assert.ok(find(prompt).length);
    data.archived = [row(actual, { inactive: true })];
    assert.deepEqual(find(prompt), []);
    data.archived = [];
    assert.ok(find(prompt).length);
});
test('切换到旧分支重新同步时清掉失效片段', async () => {
    const { data, find, chat, db } = await archive(original);
    assert.ok(find(prompt).length);
    chat[2] = { mes: '大家都还没有出门。' };
    data.active[0].id = 'other';
    data.path.set(2, 'other');
    await db.sync(data, chat);
    assert.deepEqual(find(prompt), []);
});

async function rehearsal(t, { select = true, lookback = [] } = {}) {
    const db = openStore(':memory:');
    const calls = [];
    const ctx = {
        name1: '文良',
        name2: '旅行剧团',
        chatId: '虚构的巡演',
        extensionSettings: {},
        getRequestHeaders: () => ({}),
        getWorldInfoNames: () => [],
        saveSettingsDebounced() {},
        setExtensionPrompt() {},
        chat: [{ mes: '入夏了。' }],
    };
    const chat = ctx.chat;
    for (const mes of [original, '阿珍在晒台晾起白帆。', '我去银行给柜员送午饭。', '剧团结束了排练。']) {
        chat.push({ mes: '继续走。', is_user: true }, { mes });
    }
    const { turns } = await lineage(ctx);
    for (const info of turns.slice(1))
        db.write({ ...info, version: 0, delta: { changes: [] }, memory: { events: [] } });
    t.mock.method(globalThis, 'fetch', async (url, opt) => {
        const q = JSON.parse(opt.body);
        if (url.endsWith('/read')) return Response.json(db.read(q.scope));
        if (url.endsWith('/write')) return Response.json(db.write(q));
        if (url.endsWith('/library')) return Response.json({ items: [], rev: 0, books: [] });
        if (url.endsWith('/secrets')) return Response.json({ secrets: {} });
        throw Error('unexpected ' + url);
    });
    const engine = createEngine(
        () => ctx,
        () => {},
        async (role, cfg, key, data) => {
            calls.push({ role, data });
            if (role === 'memory') return { events: [], lookback };
            if (role === 'delta') return { changes: [] };
            if (typeof select === 'function') return select(data, chat);
            if (select === 'offline') throw Error('offline');
            return {
                picks: select
                    ? data.directory.filter((s) => s.startsWith('P')).map((s) => ({ id: s.split(' ')[0] }))
                    : [],
            };
        }
    );
    for (const role of ['memory', 'recall', 'delta'])
        engine.config.profiles[role] = { url: 'https://mock.invalid/v1', model: 'fixture' };
    engine.config.activeScope = liveScope(ctx);
    t.after(() => {
        engine.cancel();
        db.close();
    });
    const ask = async (q) => {
        chat.push({ is_user: true, mes: q });
        await engine.before([], 32000, null, 'normal');
        return engine.data;
    };
    const deliver = async (text, draft = text, reason = 'stop') => {
        await ask('我推门进去。');
        engine.stream(draft);
        if (draft !== text) await wait(210);
        ctx.streamingProcessor = { generator: { finishReason: reason } };
        chat.push({ mes: text });
        engine.receive(chat.length - 1, 'normal');
        await engine.settle();
    };
    return { engine, chat, ask, deliver, calls };
}
const scene = '她低头辨认纸鹤胸针背面的图案。\n' + '远处车队转弯了。\n'.repeat(160) + '请进。';
test('玩家只点头，上一轮开头的线索能从没有事件记录的旧正文找回原话', async (t) => {
    const { ask, deliver, calls } = await rehearsal(t);
    await deliver(scene);
    const result = await ask(question);
    assert.equal(result.error, '');
    assert.match(result.preview, /雪绒花/);
    assert.match(result.catalog, /上轮联想/);
    const requests = calls.filter((c) => c.role === 'recall');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].data.query, question);
    assert.ok(requests[0].data.directory.some((s) => s.includes('雪绒花')));
});
test('重开页面后仍能从最后定稿重建联想，不依赖流式缓存', async (t) => {
    const { engine, deliver, ask } = await rehearsal(t);
    await deliver(scene);
    engine.reset();
    await engine.refresh();
    assert.match((await ask(question)).preview, /雪绒花/);
});
test('草稿、异常中止和改楼都不能触发上轮联想', async (t) => {
    const { ask, deliver, chat } = await rehearsal(t);
    await deliver('她走进了厨房。', scene);
    assert.doesNotMatch((await ask(question)).preview, /雪绒花/);
    await deliver(scene, scene, 'length');
    assert.doesNotMatch((await ask(question)).preview, /雪绒花/);
    await deliver(scene);
    chat.at(-1).mes = '屋里没人。';
    assert.doesNotMatch((await ask(question)).preview, /雪绒花/);
});
test('模型没有选择的上轮猜测不强行进正文', async (t) => {
    const { ask, deliver } = await rehearsal(t, { select: false });
    await deliver(scene);
    const result = await ask(question);
    assert.match(result.catalog, /上轮联想/);
    assert.doesNotMatch(result.preview, /雪绒花/);
});
test('只有明确提到的唯一长原话在召回服务中断时就地恢复', async (t) => {
    const { ask } = await rehearsal(t, { select: 'offline' });
    const result = await ask('我看向纸鹤胸针背面。');
    assert.match(result.preview, /雪绒花/);
    assert.match(result.error, /offline/);
});

test('在查询期间修改触发联想的上一楼，整次旧分支结果作废', async (t) => {
    const { ask, deliver } = await rehearsal(t, {
        select: (data, chat) => {
            chat[chat.length - 2].mes = '写稿改为在屋里打电话。';
            return { picks: data.directory.filter((s) => s.startsWith('P')).map((s) => ({ id: s.split(' ')[0] })) };
        },
    });
    await deliver(scene);
    const result = await ask(question);
    assert.doesNotMatch(result.preview, /雪绒花/);
});
test('选择最初的原句时，沿后续关系追到最后一次更正，短预算不单放失效原话', async () => {
    const initial = '河岸的城墙集合，带好夜间通行证。';
    const change = '改在正阳门见面。';
    const end = '班次停运，约会作废。';
    const records = [
        row(initial, { kind: '约定' }),
        row(change, {
            id: 'E4-0',
            floor: 4,
            follows: 'E2-0',
            previousQuote: initial,
            kind: '约定',
            clarification: { floor: 6, id: 'E6-0', part: 1, quote: end },
        }),
        row(end, { floor: 6, id: 'E6-0' }),
    ];
    const { chat, find } = await archive(initial, records);
    chat[4] = { mes: change };
    chat[6] = { mes: end };
    const q = '夜间通行证',
        hits = find(q);
    assert.match(fromHit(hits, records, chat, q), /约会作废/);
    const index = candidates(records, [], q, '', [], 6000, eventIndex(records, q, { passages: hits }));
    const short = materialize({ picks: hits.map(({ id }) => ({ id })) }, index, chat, q, 35).join('');
    assert.doesNotMatch(short, /带好/);
});
test('相隔多次转述仍能找回首个来源，不把最初的私信当成所有人都知道的事', async () => {
    const root = '纪敏当面听到，诊所将在芒种停业。';
    const repeat = '吴晏听说诊所停业是因为欠租。';
    const last = '黄煦听说诊所的房租拖欠了三月。';
    const records = [
        row(root, { knownBy: ['纪敏'] }),
        row(repeat, { knownBy: ['吴晏'], id: 'E4-0', floor: 4, kind: '听闻', priorId: 'E2-0', priorQuote: root }),
        row(last, { knownBy: ['黄煦'], id: 'E6-0', floor: 6, kind: '听闻', priorId: 'E4-0', priorQuote: repeat }),
    ];
    const chat = [];
    for (const e of records) chat[e.floor] = { mes: e.quote };
    const query = '黄煦说的拖欠房租一事，最初是谁知道的？';
    const index = candidates(records, [], query, '', [], 6000, eventIndex(records, query));
    const output = () => materialize({ picks: [{ id: 'E6-0' }] }, index, chat, query).join('\n');
    assert.match(output(), /芒种/);
    assert.match(output(), /知情人 纪敏/);
    assert.doesNotMatch(output(), /知情人 纪敏、黄煦/);
    chat[4].is_hidden = true;
    assert.doesNotMatch(output(), /芒种|因为欠租/);
});

test('模型回查请求必须能指回本轮原句，不接受伪引文、越段和重复线索', () => {
    const quote = '她把那枚饰品翻到背后。';
    const lookback = [
        { part: 1, quote, search: '纸鹤胸针' },
        { part: 1, quote: '她把那枚饰品扔了。', search: '废品店' },
        { part: 2, quote, search: '无关杂货' },
    ];
    const saved = memoryResult({ events: [], lookback: [...lookback, ...lookback] }, segments(quote));
    assert.deepEqual(saved.lookback, [lookback[0]]);
    assert.equal(saved.events.length, 0);
});
test('没有共用关键词时，写入模型提的线索只用于回查原文，不进事实记录', async (t) => {
    const text = '她把那枚饰品翻到背后。';
    const { ask, deliver, calls } = await rehearsal(t, {
        lookback: [{ part: 1, quote: text, search: '纸鹤胸针 铜质假说' }],
    });
    await deliver(text);
    const result = await ask(question);
    assert.match(result.preview, /雪绒花/);
    assert.doesNotMatch(result.preview, /铜质假说/);
    assert.equal(calls.filter((r) => r.role === 'memory').length, 1);
    assert.equal(calls.filter((r) => r.role === 'recall').length, 1);
});
test('没有任何可核实原话的猜测不能产生候选', async (t) => {
    const { ask, deliver } = await rehearsal(t, {
        lookback: [{ part: 1, quote: '没人说过的事。', search: '纸鹤胸针' }],
    });
    await deliver('她把那枚饰品翻到背后。');
    assert.doesNotMatch((await ask(question)).preview, /雪绒花/);
});
test('预读和冷启动遇到同一段正文的两个话题时都要能选到两件事', async (t) => {
    const { ask, deliver, engine } = await rehearsal(t);
    const two = '她看着纸鹤胸针背面。\n' + '不远处有人在晒台晾起白帆。\n' + '我拿了条长凳坐下。'.repeat(64);
    await deliver(two);
    await wait(20);
    const result = await ask(question);
    assert.match(result.preview, /雪绒花/);
    assert.match(result.preview, /阿珍/);
    engine.reset();
    const cold = await ask(question);
    assert.match(cold.preview, /雪绒花/);
    assert.match(cold.preview, /阿珍/);
});

test('传闻原话没有金额，摘要把金额补错时不能送给正文', () => {
    const report = row('陶叔说过店里可能收了押金。', { kind: '听闻', summary: '陶叔交了八百元。' });
    const index = candidates([report], [], '押金', '', [], 6000);
    const out = materialize({ picks: [{ id: report.id }] }, index, [{}, {}, { mes: report.quote }], '押金').join('');
    assert.match(out, /可能收了押金/);
    assert.doesNotMatch(out, /八百元/);
});
test('只有听过更正的人能获得新说法，旧事的听众不会自动继承', () => {
    const first = row('宋梨对贺晓说渡船要停开。', { kind: '听闻', knownBy: ['宋梨', '贺晓'] });
    const later = row('船长通知宋梨今天照常开船。', { id: 'E4-0', floor: 4, knownBy: ['船长', '宋梨'] });
    first.clarification = { id: later.id, floor: 4, part: 1, quote: later.quote };
    const chat = [];
    chat[2] = { mes: first.quote };
    chat[4] = { mes: later.quote };
    const index = candidates([first, later], [], '渡船', '', [], 6000);
    const out = materialize({ picks: [{ id: first.id }] }, index, chat, '渡船').join('');
    assert.match(out, /知情人 船长、宋梨/);
    assert.doesNotMatch(out, /知情人 船长、宋梨、贺晓/);
});
test('原句与事件指向同一处时，保留原句额外细节且正文不重复', async () => {
    const e = row('乐队在栈桥等船。');
    const { chat, find } = await archive(original, [e]);
    const passages = find(prompt);
    const index = candidates([e], [], prompt, '', [], 6000, eventIndex([e], prompt, { passages }));
    for (const ids of [
        [e.id, passages[0].id],
        [passages[0].id, e.id],
    ]) {
        const out = materialize({ picks: ids.map((id) => ({ id })) }, index, chat, prompt).join('');
        assert.equal(out.split('乐队在栈桥等船。').length - 1, 1);
        assert.match(out, /雪绒花/);
    }
});

test('同一段对话中的人和物隔了几句仍能作为一条原文被找到', async () => {
    const gap = '她走过门厅，弯腰捡起道具。'.repeat(6);
    const separate = await archive('金澜，' + gap + '谁拿走了月琴？');
    const hits = separate.find('金澜借的月琴');
    assert.equal(hits.length, 1);
    assert.match(hits[0].quote, /金澜.*月琴/);
});

test('只点选事件时，原文能回答的细节优先用原话，剔除相反的机器概括', async () => {
    const e = row('乐队在栈桥等船。', { summary: '有人发现纸鹤胸针背面刻着四朵玫瑰。' });
    const { chat, find } = await archive(original, [e]);
    const index = candidates([e], [], prompt, '', [], 6000, eventIndex([e], prompt, { passages: find(prompt) }));
    const out = materialize({ picks: [{ id: e.id }] }, index, chat, prompt).join('');
    assert.match(out, /雪绒花/);
    assert.doesNotMatch(out, /玫瑰/);
});
test('收回同段内一件旧事后，独立搜索和上一轮联想都不能绕过收回操作', async () => {
    const { db, data, find, chat } = await archive(original);
    const turn = { id: 'end', parent: 'v', floor: 4, memory: { events: [] } };
    data.turns = [data.active[0], turn];
    data.active.push(turn);
    data.path.set(4, 'end');
    chat[4] = { mes: scene };
    await db.sync(data, chat);
    assert.ok(db.prior(data, chat, () => [prompt]).length);
    data.archived = [row(actual, { inactive: true })];
    assert.deepEqual(
        db.prior(data, chat, () => [prompt]),
        []
    );
    assert.deepEqual(
        find(prompt).filter((e) => e.floor === 2),
        []
    );
});

test('一个问题有很多近似记录，不能挤掉第二个独立问题', async () => {
    const { data, chat } = await archive('换票的凭据在抽屉。');
    const db = passageMemory();
    for (let n = 0; n < 12; n++) {
        const floor = 4 + 2 * n,
            id = 'run' + n;
        const mes =
            n < 3
                ? '小帆船的海图标尺和北面罗盘已经登记。' +
                  ('夜班交接。'.repeat(180) + '小帆船的海图标尺和北面罗盘，收好。').repeat(5)
                : '山洞外围仍可通行。';
        data.path.set(floor, id);
        data.active.push({ floor, id, delta: { changes: [] } });
        chat[floor] = { mes };
    }
    await db.sync(data, chat);
    const q = '小帆船的海图标尺和北面罗盘呢？换票的凭据呢？';
    const found = db.find(q, data, chat);
    assert.ok(found.some((r) => r.quote.includes('小帆船')));
    assert.ok(found.some((r) => r.quote.includes('抽屉')));
    assert.equal(new Set(found.map((r) => r.id)).size, found.length);
    assert.ok(found.length <= 7);
});
test('写入任务未完成也能查正常结束的原文，未确认的残稿不进入索引', async () => {
    const { chat, data } = await archive(original);
    data.active = [];
    const db = passageMemory((id) => id === 'v');
    data.path.set(4, 'never-finished');
    chat[4] = { mes: '残稿里写了银色手镯。' };
    await db.sync(data, chat);
    assert.match(db.find(prompt, data, chat)[0].quote, /雪绒花/);
    assert.deepEqual(db.find('银色手镯', data, chat), []);
});

test('二次搜索报错时保留首次选中的旧事，取消则终止整个请求', async () => {
    const { data, db, chat } = await archive(original, [row(actual)]);
    const { readTurn } = await import('../lib/turn-recall.js');
    data.turns = data.active;
    const first = { picks: [{ id: 'E2-0' }], search: '另一件旧物' };
    const run = async (error) => {
        let lookups = 0;
        const turn = await readTurn({
            data,
            chat,
            query: prompt,
            world: [],
            visible: [],
            recent: [],
            last: '',
            budget: 6000,
            history: [],
            archive: db,
            find: async () => {
                if (++lookups === 2) throw error;
                return { selected: ['E2-0'] };
            },
            task: async () => first,
            check() {},
            makeStatus: () => '',
        });
        assert.equal(lookups, 2);
        return turn;
    };
    const turn = await run(new Error('模拟重排故障'));
    assert.deepEqual(turn.selection.picks, [{ id: 'E2-0' }]);
    assert.match(turn.notes.join(' '), /保留首次结果/);
    await assert.rejects(run(new DOMException('取消', 'AbortError')), { name: 'AbortError' });
});
