import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelResult, channelFrame } from '../lib/kcat.js';
import { openStore } from '../server/store.mjs';
import { segments, memoryResult, lineage, project } from '../lib/ledger.js';
import { passageMemory } from '../lib/passage-memory.js';
import { readTurn } from '../lib/turn-recall.js';
import { materialize } from '../lib/recall.js';
import { taskDefinition } from './channel-fixture.js';

const quote = '临行前祖母将银指环套了上来，内壁刻着一双燕子。';
const query = '我下意识地摸了摸左手无名指。';
const signal = { part: 1, quote, cues: ['摸左手无名指', '旋转戒指'] };
const old = { events: [], signals: [signal] };
function unpack(input, mode = 'required') {
    const content = JSON.stringify(input);
    return channelResult(
        'memory',
        mode,
        mode === 'json'
            ? { content }
            : {
                  tool_calls: [
                      {
                          function: {
                              name: 'kmiao_reply',
                              arguments: JSON.stringify({ think_nya: '', game_content: content }),
                          },
                      },
                  ],
              }
    );
}
function fixture() {
    const archive = passageMemory();
    const chat = [{}, {}, { mes: quote }];
    const row = { floor: 2, id: 'a', version: 1, memory: memoryResult(unpack(old), segments(quote)) };
    const data = { scope: 'branch', path: new Map([[2, 'a']]), events: [], active: [row], turns: [row] };
    const sync = () => archive.sync(data, chat);
    const hits = (q = query) => archive.trigger(q, data, chat);
    return { archive, chat, data, row, hits, sync };
}
test('三种请求都保留联想，不能伪造段号、原句、检索词或泛用极短词', () => {
    for (const mode of ['required', 'auto', 'json']) {
        const x = unpack(
            {
                events: [],
                signals: [
                    { ...signal, quote: '编造的挂件' },
                    { ...signal, part: 2 },
                    { ...signal, cues: ['看', {}, '  ', null, '一二'] },
                    signal,
                    signal,
                ],
            },
            mode
        );
        const memory = memoryResult(x, segments(quote));
        assert.deepEqual(memory.signals, [signal]);
        assert.deepEqual(memory.events, []);
    }
    assert.deepEqual(
        taskDefinition(channelFrame('memory', 'required', '任务', {})).properties.signals.items.required,
        ['part', 'quote', 'cues']
    );
});
test('旧文和新动作没有共同双字，无事件摘要也能回到原句，不输出联想词', async () => {
    const { archive, data, chat, sync, hits } = fixture();
    await sync();
    assert.equal(archive.find(query, data, chat).length, 0);
    assert.equal(hits().length, 1);
    assert.equal(hits()[0].quote, quote);
    assert.ok(hits()[0].background);
    assert.ok(!JSON.stringify(hits()).includes('旋转戒指'));
    assert.deepEqual(hits('我把左手伸到水龙头下。'), []);
    assert.deepEqual(hits('我旋转钥匙，拧开房门。'), []);
});
test('同版本异步补写和清空，改文、隐藏、换分支、撤回以及手动修订即时失效', async () => {
    const { archive, data, row, chat, hits, sync } = fixture();
    const original = row.memory;
    row.memory = null;
    row.delta = { changes: [] };
    await sync();
    assert.deepEqual(hits(), []);
    row.memory = original;
    await sync();
    assert.equal(hits().length, 1);
    for (const props of [
        { archived: [{ floor: 2, part: 1 }] },
        { events: [{ floor: 2, part: 1, manual: true }] },
        { scope: 'other' },
        { path: new Map([[2, 'swipe']]) },
    ]) {
        assert.deepEqual(archive.trigger(query, { ...data, ...props }, chat), []);
    }
    chat[2].is_hidden = true;
    assert.deepEqual(hits(), []);
    chat[2].is_hidden = false;
    chat[2].mes = '这次她什么都没送。';
    assert.deepEqual(hits(), []);
    await sync();
    assert.deepEqual(hits(), []);
    chat[2].mes = quote;
    await sync();
    assert.equal(hits().length, 1);
    row.memory = { events: [] };
    await sync();
    assert.deepEqual(hits(), []);
    row.memory = original;
    await sync();
    archive.clear();
    assert.deepEqual(hits(), []);
});
test('只在同一小段内匹配动作，禁止将远处散落的词拼成一次联想', async () => {
    const { hits, sync } = fixture();
    await sync();
    assert.deepEqual(hits('我摸左手。' + '大街人来人往。'.repeat(12) + '她看着无名指。'), []);
});
for (const action of ['pick', 'decline', 'failure'])
    test('已通过原句校验的联想也由召回选择，不能自动填入 ' + action, async () => {
        const { archive, data, chat } = fixture();
        const turn = await readTurn({
            data,
            chat,
            query,
            world: [],
            visible: [],
            recent: [],
            last: '',
            budget: 6000,
            archive,
            find: async () => ({ selected: [] }),
            check() {},
            makeStatus: () => ({}),
            task: async (role, payload) => {
                if (action === 'failure') throw Error('offline');
                assert.equal(role, 'recall');
                assert.match(payload.directory.join('\n'), /燕子/);
                assert.doesNotMatch(JSON.stringify(payload), /旋转戒指/);
                return { picks: action === 'pick' ? [{ id: 'P2-1' }] : [] };
            },
        });
        assert.ok(turn.index.byId.has('P2-1'));
        if (action !== 'failure') assert.equal(turn.error, '');
        const out = materialize(turn.selection, turn.index, chat, query).join('\n');
        assert.equal(out.includes('燕子'), action === 'pick');
        assert.doesNotMatch(out, /旋转戒指/);
    });

test('候选空也能换说法追查，二次只查证据，不把猜测交给正文', async () => {
    const { archive, data, chat, row } = fixture();
    row.memory = { events: [] };
    const calls = [];
    const turn = await readTurn({
        archive,
        data,
        chat,
        query,
        hiddenBefore: 3,
        world: [],
        visible: [],
        recent: [],
        last: '',
        budget: 6000,
        find: async () => ({}),
        makeStatus: () => [],
        check() {},
        task: async (role, payload) => {
            calls.push(payload);
            if (!payload.followup) return { picks: [], search: '银指环 宝石婚戒' };
            return { picks: [{ id: 'P2-1' }] };
        },
    });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].directory, []);
    assert.ok(calls[0].traceAvailable);
    assert.match(calls[1].directory.join(' '), /一双燕子/);
    const out = materialize(turn.selection, turn.index, chat, query).join('\n');
    assert.match(out, /一双燕子/);
    assert.doesNotMatch(out, /宝石婚戒/);
});
test('检索词与原文没有交集，也能二次查到经核验的联想', async () => {
    const { archive, data, chat } = fixture();
    const q = '我又做起那个习惯动作。';
    const turn = await readTurn({
        archive,
        data,
        chat,
        query: q,
        hiddenBefore: 3,
        world: [],
        visible: [],
        recent: [],
        last: '',
        budget: 6000,
        find: async () => ({}),
        makeStatus: () => [],
        check() {},
        task: async (role, payload) => {
            if (!payload.followup) return { picks: [], search: '旋转戒指' };
            return { picks: [{ id: payload.directory[0].split(' ')[0] }] };
        },
    });
    assert.ok(turn.selection);
    const out = materialize(turn.selection, turn.index, chat, q).join('\n');
    assert.match(out, /一双燕子/);
    assert.doesNotMatch(out, /旋转戒指/);
});
test('没有可见原文时不为追查空跑模型', async () => {
    const { archive, data, chat } = fixture();
    data.archived = [{ floor: 2, part: 1 }];
    let calls = 0;
    const turn = await readTurn({
        archive,
        data,
        chat,
        query,
        hiddenBefore: 3,
        world: [],
        visible: [],
        recent: [],
        last: '',
        budget: 6000,
        find: async () => ({}),
        makeStatus: () => [],
        check() {},
        task: async () => {
            calls++;
            return { picks: [] };
        },
    });
    assert.equal(calls, 0);
    assert.equal(turn.selection, null);
});

test('短检索词只扩展二次候选，普通输入不放宽，不发送猜想内容', async () => {
    const { archive, chat, data, row, sync, hits } = fixture();
    const oldCue = '钟楼正午鸣响';
    row.memory = memoryResult({ events: [], signals: [{ part: 1, quote, cues: [oldCue] }] }, segments(quote));
    await sync();
    assert.deepEqual(hits('正午'), []);
    assert.equal(archive.trace('正午', data, chat)[0]?.quote, quote);
    assert.equal(archive.trace('戒指 无名指', data, chat)[0]?.quote, quote);
    assert.equal(archive.trace('木门 门栓 门槛', data, chat).length, 0);
    assert.equal(archive.trace('手指 手指 手指', data, chat).length, 0);
    assert.equal(archive.trace('正午', { ...data, archived: [{ floor: 2, part: 1 }] }, chat).length, 0);
    assert.ok(!JSON.stringify(archive.trace('正午', data, chat)).includes(oldCue));
    row.memory = { events: [] };
    await sync();
    assert.equal(archive.trace('正午', data, chat).length, 0);
    assert.equal(archive.trace('指环', data, chat)[0]?.quote, quote);
});
test('同字出现在两个搜索词只能成为候选，拒选时也不交给正文', async () => {
    const { archive, data, chat, row } = fixture();
    row.memory = memoryResult({ events: [], signals: [{ part: 1, quote, cues: ['转动银指环'] }] }, segments(quote));
    const recent = [['正文', '桌上有只小盒。']];
    const calls = [];
    const turn = await readTurn({
        archive,
        data,
        chat,
        query,
        hiddenBefore: 3,
        world: [],
        visible: [],
        recent,
        last: '',
        budget: 6000,
        find: async () => ({}),
        makeStatus: () => [],
        check() {},
        task: async (role, payload) => {
            calls.push(payload);
            return payload.followup ? { picks: [] } : { picks: [], search: '戒指 无名指' };
        },
    });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].recent, recent);
    assert.match(calls[1].directory.join('\n'), /燕子/);
    assert.deepEqual(turn.selection, { picks: [] });
});

test('二次查找按原话和提示里的独立字词证据排序，保留叫法换序的来源', async () => {
    const { archive, chat, data, row, sync } = fixture();
    const text = '我在诊所外向对方出示了装在蓝套里的病历本。';
    chat[2].mes = text;
    row.memory = memoryResult(
        { events: [], signals: [{ part: 1, quote: text, cues: ['翻开看诊记录'] }] },
        segments(text)
    );
    await sync();
    assert.equal(archive.trace('诊病', data, chat)[0]?.quote, text);
    assert.equal(archive.trace('翻唱', data, chat).length, 0);
    assert.equal(archive.trigger('诊病', data, chat).length, 0);
});

test('工具结果写入 SQLite 后从当前分支重建，切换回复后旧证据不可用', async (t) => {
    const db = openStore(':memory:');
    t.after(() => db.close());
    const chat = [{ mes: '车站。' }, { mes: '我挥手告别。', is_user: true }, { mes: quote }];
    const ctx = { name1: '秋', name2: '远行', chatId: '独立构造', extensionSettings: {}, chat };
    const line = await lineage(ctx);
    const memory = memoryResult(unpack(old), segments(quote));
    db.write({ ...line.turns.at(-1), version: 0, memory, delta: { changes: [] } });
    const archive = passageMemory();
    async function readBack() {
        const path = await lineage(ctx);
        const data = { ...path, ...project(db.read(path.scope), path.path) };
        assert.equal(data.events.length, 0);
        await archive.sync(data, chat);
        return archive.trigger(query, data, chat);
    }
    assert.equal((await readBack())[0]?.quote, quote);
    chat[2].swipe_id = 1;
    assert.deepEqual(await readBack(), []);
    chat[2].swipe_id = 0;
    assert.equal((await readBack())[0]?.quote, quote);
    chat.pop();
    assert.deepEqual(await readBack(), []);
});
test('明确追查也不会把没有引文的联想词当作原话', async () => {
    const { chat, data, row, archive, sync } = fixture();
    row.memory = { events: [], signals: [{ ...signal, quote: '这是一句误传的原话。' }] };
    await sync();
    assert.deepEqual(archive.trace('旋转戒指', data, chat), []);
});
