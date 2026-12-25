import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createEngine } from '../lib/engine.js';
import { passageMemory } from '../lib/passage-memory.js';
import { lineage, liveScope } from '../lib/ledger.js';
import { openStore } from '../server/store.mjs';
import { retrieve } from '../server/retrieval.mjs';
import { searchClient } from '../lib/retrieval.js';

test('建索引时保存新楼，下一批只按最新分支补齐，不继续发已撤回或过期的片段', async () => {
    const data = { scope: 'a'.repeat(64), active: [], events: [], path: new Map() },
        chat = [{}],
        archive = passageMemory();
    function add(mes) {
        const floor = chat.length,
            id = 'r' + floor;
        chat.push({ mes });
        data.active.push({ floor, id, delta: { changes: [] } });
        data.path.set(floor, id);
    }
    for (let i = 1; i <= 34; i++) add('第' + i + '处的旧记录。');
    const submitted = [];
    let unblock;
    const waiting = new Promise((done) => (unblock = done));
    const client = searchClient(
        async (body) => {
            submitted.push(body.documents.map((d) => d.id));
            if (submitted.length === 1) await waiting;
            return { stats: { indexed: body.documents.length } };
        },
        () => {}
    );
    const allow = () => true;
    async function prepare() {
        await archive.sync(data, chat, allow);
        return client.prepare({ vector: true, key: 'mock' }, data.scope, archive.evidence(data, chat, allow));
    }
    const first = prepare();
    await tick();
    add('仅在临时分支出现。');
    const second = prepare();
    await tick();
    chat[35].is_hidden = true;
    data.archived = [{ floor: 34, part: 1 }];
    add('最近一次的定稿。');
    const final = prepare();
    await tick();
    unblock();
    await Promise.all([first, second, final]);
    assert.equal(submitted.length, 2);
    assert.deepEqual(submitted[1], ['P33-1-0', 'P36-1-0']);
});
test('模拟宿主无记忆记录只有状态，开启后自动补建，下一次发送只算查询向量，关闭后不再送出旧文', async (t) => {
    const source = '梧桐在银镯内侧刻了两道斜杠。';
    const ctx = {
        name1: '客人',
        name2: '街角',
        chatId: '构造街角',
        extensionSettings: {},
        getRequestHeaders: () => ({}),
        getWorldInfoNames: () => [],
        saveSettingsDebounced() {},
        setExtensionPrompt() {},
        chat: [{ mes: '开场。' }, { mes: '我把它存好。', is_user: true }, { mes: '<think>排除掉</think>' + source }],
    };
    const store = openStore(':memory:');
    const line = await lineage(ctx);
    store.write({ ...line.turns.at(-1), version: 0, delta: { changes: [] } });
    const submits = [],
        menus = [];
    t.mock.method(globalThis, 'fetch', async (url, opt) => {
        const body = JSON.parse(opt.body);
        if (url.endsWith('/read')) return Response.json(store.read(body.scope));
        if (url.endsWith('/secrets')) return Response.json({ secrets: {} });
        if (url.endsWith('/library')) return Response.json({ items: [], books: [], rev: 0 });
        if (url.endsWith('/retrieve'))
            return Response.json(
                await retrieve(store, body, opt.signal, async (route, payload) => {
                    assert.equal(route, 'embeddings');
                    submits.push(payload.input);
                    return { data: payload.input.map((text, index) => ({ index, embedding: [0, 1] })) };
                })
            );
        throw Error('unexpected mock request');
    });
    const engine = createEngine(
        () => ctx,
        () => {},
        async (role, profile, key, req) => {
            assert.equal(role, 'recall');
            menus.push(req.directory);
            return { picks: req.directory.filter((s) => s.includes(source)).map((s) => ({ id: s.split(' ')[0] })) };
        }
    );
    t.after(() => {
        engine.cancel();
        store.close();
    });
    engine.config.profiles.recall = { url: 'https://mock.invalid/v1', model: 'fixture' };
    engine.config.activeScope = liveScope(ctx);
    engine.config.retrieval = { vector: true };
    engine.keys.retrieval = 'mock';
    await engine.refresh();
    await tick();
    assert.equal(submits.length, 0);
    assert.equal(engine.setRaw(engine.current(), true), true);
    for (let i = 0; !submits.length && i < 30; i++) await tick();
    assert.deepEqual(submits, [[source]]);
    const query = '我摩挲着腕上的饰品。';
    for (const s of ['钟声远去。', '过了几天。', '清早开始下雨。'])
        ctx.chat.push({ is_user: true, mes: '继续。' }, { mes: s });
    ctx.chat.push({ is_user: true, mes: query });
    await engine.before([], 32000, null, 'normal');
    assert.equal(engine.data.error, '');
    assert.deepEqual(submits, [[source], [query]]);
    assert.equal(menus.length, 1);
    assert.match(engine.data.preview, /两道斜杠/);
    assert.doesNotMatch(engine.data.preview, /排除掉/);
    engine.setRaw(engine.current(), false);
    engine.cancel();
    await engine.refresh();
    await tick();
    await engine.before([], 32000, null, 'normal');
    assert.equal(submits.length, 2);
    assert.doesNotMatch(engine.data.preview, /两道斜杠/);
});
test('后台有更新等待时，取消索引或鉴权失败都不能重发', async () => {
    for (const cancel of [true, false]) {
        const data = {
            scope: 'c'.repeat(64),
            active: [{ id: 'r', floor: 1, delta: { changes: [] } }],
            events: [],
            path: new Map([[1, 'r']]),
        };
        const chat = [{}, { mes: '留给客人的字条。' }],
            a = passageMemory();
        await a.sync(data, chat, () => true);
        const evidence = a.evidence(data, chat, () => true);
        let count = 0,
            finish;
        const client = searchClient(
            async (req, signal) => {
                count++;
                if (count === 1) await new Promise((resolve) => (finish = resolve));
                signal.throwIfAborted();
                return { stats: { indexed: 0 }, report: 'HTTP 401' };
            },
            () => {}
        );
        const options = { vector: true, key: 'fixture' };
        const first = client.prepare(options, data.scope, evidence);
        client.prepare(options, data.scope, evidence);
        if (cancel) client.cancel();
        finish();
        await first;
        assert.equal(count, 1);
    }
});
