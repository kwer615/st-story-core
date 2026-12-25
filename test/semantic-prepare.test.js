import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchClient } from '../lib/retrieval.js';
import { passageMemory } from '../lib/passage-memory.js';
import { openStore } from '../server/store.mjs';
import { retrieve } from '../server/retrieval.mjs';
import { createEngine } from '../lib/engine.js';
import { lineage, liveScope } from '../lib/ledger.js';
import { setImmediate as tick } from 'node:timers/promises';
const scope = 'a'.repeat(64);
const config = { vector: true, key: 'mock', rerank: true };
function sample() {
    const chat = [{}],
        active = [];
    for (let i = 1; i <= 35; i++) {
        const floor = i * 2,
            quote = '有编号的物件' + i + '。';
        chat[floor] = { mes: quote + '无关句不要外发。' };
        active.push({
            floor,
            id: 'id' + i,
            memory: { events: [], signals: [{ part: 1, quote, cues: ['假设的动作'] }] },
        });
    }
    const data = { scope, active, path: new Map(active.map((x) => [x.floor, x.id])), events: [] };
    return { data, chat };
}
test('后台仅预热已核验的原句，反复触发不重复请求，向量关闭后不启动', async (t) => {
    const { data, chat } = sample(),
        archive = passageMemory();
    const db = openStore(':memory:');
    t.after(() => db.close());
    data.archived = [{ floor: 2, part: 1 }];
    await archive.sync(data, chat);
    const requests = [],
        external = [];
    const client = searchClient(
        async (req, signal) => {
            requests.push(req);
            return retrieve(db, req, signal, async (route, body) => {
                assert.equal(route, 'embeddings');
                external.push(...body.input);
                return { data: body.input.map((_, index) => ({ index, embedding: [0, 1] })) };
            });
        },
        () => {}
    );
    const snapshot = () => archive.evidence(data, chat);
    await client.prepare({ ...config, vector: false }, scope, snapshot());
    assert.equal(requests.length, 0);
    await client.prepare(config, scope, snapshot());
    await client.prepare(config, scope, snapshot());
    assert.deepEqual(
        requests.map((r) => r.documents.length),
        [32, 2]
    );
    assert.equal(external.length, 34);
    assert.doesNotMatch(JSON.stringify(requests), /无关句|假设的动作|有编号的物件1。/);
    assert.ok(requests.every((m) => m.warm && m.vector && !m.query && !m.rerank));
    await client.prepare({ ...config, vectorModel: 'different' }, scope, snapshot());
    assert.equal(external.length, 68);
});
test('索引未完成时换楼，后续批次不再上传旧引文，取消也会终止', async () => {
    for (const stop of [true, false]) {
        const { data, chat } = sample(),
            archive = passageMemory();
        await archive.sync(data, chat);
        const submitted = [];
        const client = searchClient(
            async (req, signal) => {
                submitted.push(...req.documents);
                if (stop) client.cancel();
                else chat[70].mes = '原楼层已修改';
                signal.throwIfAborted();
                return { stats: { indexed: req.documents.length } };
            },
            () => {}
        );
        await client.prepare(config, scope, archive.evidence(data, chat));
        assert.equal(submitted.length, stop ? 32 : 34);
        assert.ok(!submitted.some((d) => d.id.startsWith('P70-')));
    }
});
test('预热期间发送不等后台完成，准备结果只归当前聊天', async () => {
    let done;
    const { data, chat } = sample(),
        archive = passageMemory();
    await archive.sync(data, chat);
    const seen = [];
    const client = searchClient(
        async (req, signal) => {
            seen.push(req.scope);
            if (req.warm && !done)
                await new Promise((resolve) => {
                    done = resolve;
                });
            return { stats: { indexed: req.documents.length }, selected: [] };
        },
        () => {}
    );
    const task = client.prepare(config, scope, archive.evidence(data, chat));
    await tick();
    const result = await client.find(
        config,
        'mock',
        scope,
        '查询',
        [{ row: { id: 'E2-0', label: '旧事' } }],
        (work) => work(new AbortController().signal, {})
    );
    assert.deepEqual(result.selected, []);
    done();
    await task;
    assert.equal(seen.length, 3);
    await client.prepare(config, 'b'.repeat(64), archive.evidence(data, chat));
    assert.equal(seen.length, 3);
});
test('模拟宿主打开已启用分支和刷新，预热不重复，不带假设词', async (t) => {
    const store = openStore(':memory:');
    const ctx = {
        name1: '莹',
        name2: '夜车',
        chatId: '构造存档',
        extensionSettings: {},
        getRequestHeaders: () => ({}),
        getWorldInfoNames: () => [],
        saveSettingsDebounced() {},
        setExtensionPrompt() {},
        chat: [
            { mes: '出发了。' },
            { mes: '摸索口袋。', is_user: true },
            { mes: '车票背面印着秋海棠。车窗外天黑了。' },
        ],
    };
    const line = await lineage(ctx);
    store.write({
        ...line.turns.at(-1),
        version: 0,
        memory: { events: [], signals: [{ part: 1, quote: '车票背面印着秋海棠。', cues: ['列车汽笛'] }] },
        delta: { changes: [] },
    });
    const warm = [],
        requests = [],
        menu = [];
    t.mock.method(globalThis, 'fetch', async (url, opt) => {
        const body = JSON.parse(opt.body);
        if (url.endsWith('/read')) return Response.json(store.read(body.scope));
        if (url.endsWith('/secrets')) return Response.json({ secrets: {} });
        if (url.endsWith('/library')) return Response.json({ items: [], books: [], rev: 0 });
        if (url.endsWith('/retrieve')) {
            if (body.warm) warm.push(body);
            return Response.json(
                await retrieve(store, body, opt.signal, async (route, payload) => {
                    requests.push(payload.input);
                    return { data: payload.input.map((text, index) => ({ index, embedding: [0, 1] })) };
                })
            );
        }
        throw Error('unexpected request');
    });
    const engine = createEngine(
        () => ctx,
        () => {},
        async (role, profile, key, data) => {
            assert.equal(role, 'recall');
            menu.push(data.directory);
            return {
                picks: data.directory.filter((s) => s.includes('秋海棠')).map((s) => ({ id: s.split(' ')[0] })),
            };
        }
    );
    engine.config.profiles.recall = { url: 'https://mock.invalid/v1', model: 'fixture' };
    t.after(() => {
        engine.cancel();
        store.close();
    });
    engine.config.activeScope = liveScope(ctx);
    engine.config.retrieval = { vector: false };
    engine.keys.retrieval = 'mock';
    await engine.refresh();
    await tick();
    assert.equal(warm.length, 0);
    engine.config.retrieval.vector = true;
    for (let i = 0; i < 2; i++) {
        await engine.refresh();
        await tick();
    }
    assert.equal(warm.length, 1);
    assert.deepEqual(warm[0].documents, [{ id: 'P2-1-0', text: '车票背面印着秋海棠。' }]);
    const query = '我翻过上次那张乘车凭证。';
    for (const s of ['夜色深了。', '他靠着窗睡着了。', '乘务员推着餐车走来。'])
        ctx.chat.push({ is_user: true, mes: '继续。' }, { mes: s });
    ctx.chat.push({ is_user: true, mes: query });
    await engine.before([], 32000, null, 'normal');
    assert.equal(engine.data.error, '');
    assert.equal(menu.length, 1);
    assert.match(menu[0].join(' '), /语义相似.*秋海棠/);
    assert.deepEqual(requests, [['车票背面印着秋海棠。'], [query]]);
    assert.match(engine.data.preview, /秋海棠/);
    assert.doesNotMatch(engine.data.preview, /列车汽笛/);
});
