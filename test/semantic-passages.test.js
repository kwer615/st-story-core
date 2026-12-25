import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passageMemory } from '../lib/passage-memory.js';
import { readTurn } from '../lib/turn-recall.js';
import { materialize } from '../lib/recall.js';
import { memoryResult, segments } from '../lib/ledger.js';
import { searchClient } from '../lib/retrieval.js';
import { retrieve } from '../server/retrieval.mjs';
import { openStore } from '../server/store.mjs';

const query = '我把收音机的旋钮拧到底，依然没动静。';
const quote = '停电后，爸爸拆下两节干电池装进手电筒。';
const cue = '照明工具突然熄灭';
function setup() {
    const archive = passageMemory();
    const chat = [{}, {}, { mes: quote + '隔壁又在装修。' }];
    const memory = memoryResult({ events: [], signals: [{ part: 1, quote, cues: [cue] }] }, segments(chat[2].mes));
    const row = { id: 'a', floor: 2, memory };
    const data = { scope: 'a'.repeat(64), path: new Map([[2, 'a']]), turns: [row], active: [row], events: [] };
    const calls = [];
    const params = {
        data,
        chat,
        archive,
        query,
        world: [],
        recent: [],
        visible: [],
        last: '',
        budget: 6000,
        searchQuotes: true,
        check() {},
        makeStatus: () => [],
        task: async (role, payload) => {
            calls.push(payload);
            return {
                picks: payload.directory.filter((s) => s.includes(quote)).map((line) => ({ id: line.split(' ')[0] })),
            };
        },
        find: async (text, ranked) => ({ selected: ranked.map((x) => x.row.id) }),
    };
    return { params, calls, data, chat, row, archive };
}
function display(turn, params) {
    return materialize(turn.selection ?? { picks: [] }, turn.index, params.chat, params.query).join('\n');
}
function service(t) {
    const store = openStore(':memory:');
    t.after(() => store.close());
    const sent = [];
    async function api(route, body) {
        sent.push({ route, body });
        if (route === 'embeddings')
            return {
                data: body.input.map((s, index) => ({
                    index,
                    embedding: s === quote || s === query ? [1, 0] : [0, 1],
                })),
            };
        return {
            results: body.documents
                .map((text, index) => ({ index, relevance_score: text === quote ? 1 : 0 }))
                .sort((a, b) => b.relevance_score - a.relevance_score)
                .slice(0, body.top_n),
        };
    }
    const client = searchClient(
        (body, signal) => retrieve(store, body, signal, api),
        () => {}
    );
    const find = (config, scope) => (query, rows) =>
        client.find(config, 'stub', scope, query, rows, (fn) => fn(new AbortController().signal, {}));
    return { store, api, sent, find };
}
for (const config of [{ vector: true }, { rerank: true }, { vector: true, rerank: true }]) {
    test('空事件也能在首次目录看到原句 ' + JSON.stringify(config), async (t) => {
        const { params, calls, data } = setup();
        const { sent, find } = service(t);
        params.find = find(config, data.scope);
        const turn = await readTurn(params);
        assert.equal(calls.length, 1);
        assert.ok(display(turn, params).includes(quote));
        assert.deepEqual(
            sent.map((x) => x.route),
            [...(config.vector ? ['embeddings'] : []), ...(config.rerank ? ['rerank'] : [])]
        );
        for (const { body } of sent) {
            assert.ok(JSON.stringify(body).includes(quote));
            assert.doesNotMatch(JSON.stringify(body), /突然熄灭|隔壁又在装修/);
        }
        assert.doesNotMatch(JSON.stringify(calls), /突然熄灭/);
        assert.ok(turn.notes.some((n) => n.includes('原句语义候选')));
    });
}
test('关闭语义检索不发送原句，原本的精确查询仍在', async () => {
    const { params } = setup();
    params.searchQuotes = false;
    params.find = async (_, rows) => {
        assert.equal(rows.length, 0);
        return {};
    };
    const first = await readTurn(params);
    assert.equal(display(first, params), '');
    params.query = '爸爸拆下两节干电池';
    assert.ok(display(await readTurn(params), params).includes(quote));
});
test('有事件和原句时合用一次向量和重排，重开后同句不重新嵌入', async (t) => {
    const { params, data, chat } = setup();
    const { find, sent } = service(t);
    chat[4] = { mes: '下班时大门口有只猫。' };
    data.events = [
        {
            id: 'E4-0',
            part: 1,
            floor: 4,
            title: '下班',
            summary: '楼下的猫',
            quote: chat[4].mes,
            people: [],
            knownBy: [],
            kind: '亲历',
        },
    ];
    params.find = find({ vector: true, rerank: true }, data.scope);
    for (let n = 0; n < 2; n++) {
        params.archive = passageMemory();
        const turn = await readTurn(params);
        assert.ok(display(turn, params).includes(quote));
        assert.ok(turn.index.byId.has('E4-0'));
    }
    assert.deepEqual(
        sent.map((x) => x.route),
        ['embeddings', 'rerank', 'embeddings', 'rerank']
    );
    assert.equal(sent[0].body.input.length, 3);
    assert.deepEqual(sent[2].body.input, [query]);
});
for (const kind of ['隐藏', '换文', '手动修订', '撤回', '未核实', '切分支']) {
    test(kind + ' 的原话不能入库或参与排序', async () => {
        const { params, data, chat, row } = setup();
        if (kind === '隐藏') chat[2].is_hidden = true;
        if (kind === '换文') chat[2].mes = '重新整理房间。';
        if (kind === '手动修订')
            data.events = [{ id: 'E2-0', floor: 2, part: 1, manual: true, people: [], quote: '隔壁又在装修。' }];
        if (kind === '撤回') data.archived = [{ floor: 2, part: 1 }];
        if (kind === '未核实') row.memory.signals[0].quote = '从来没有这句话。';
        if (kind === '切分支') data.path.set(2, 'b');
        params.find = async (_, rows) => {
            assert.ok(!rows.some((x) => x.row.id.startsWith('P')));
            return { selected: ['P2-1-0'] };
        };
        const result = await readTurn(params);
        assert.ok(!result.index.byId.has('P2-1-0'));
    });
}
for (const mode of ['拒选', '接口报错', '未知编号', '检索期间改楼', '检索期间归档']) {
    test('语义命中仍需核实和选择 ' + mode, async () => {
        const { params, calls, chat, data } = setup();
        params.find = async (_, rows) => {
            assert.ok(rows.length);
            if (mode === '检索期间改楼') chat[2].mes = '换了回复。';
            if (mode === '检索期间归档') data.archived = [{ floor: 2, part: 1 }];
            return { selected: mode === '未知编号' ? ['P2-1-98'] : rows.map((r) => r.row.id) };
        };
        if (mode === '拒选' || mode === '接口报错')
            params.task = async (role, payload) => {
                calls.push(payload);
                if (mode === '接口报错') throw Error('offline');
                return { picks: [] };
            };
        const turn = await readTurn(params);
        assert.equal(display(turn, params), '');
        assert.equal(calls.length, mode === '拒选' || mode === '接口报错' ? 1 : 0);
    });
}
test('服务端分开校验原句和章节格式，混排不压掉八条旧事件', async (t) => {
    const { store, api } = service(t);
    const docs = Array.from({ length: 10 }, (_, i) => ({ id: 'E' + i + '-0', text: '旧事' + i }));
    const pointers = Array.from({ length: 6 }, (_, i) => ({ id: 'P2-1-' + i, text: quote }));
    const request = (changes) =>
        retrieve(
            store,
            {
                scope: 'a'.repeat(64),
                key: 'stub',
                query,
                documents: [...pointers, ...docs],
                rerank: true,
                ...changes,
            },
            undefined,
            api
        );
    const result = await request({});
    assert.equal(result.selected.filter((x) => x.startsWith('E')).length, 8);
    assert.equal(result.selected.filter((x) => x.startsWith('P')).length, 4);
    await assert.rejects(request({ source: 'novel' }), TypeError);
    for (const id of ['P2-1', 'P-2-1-0', 'P2-0-4', 'P2-1-0x', 'P0-1-2'])
        await assert.rejects(request({ documents: [{ id, text: quote }] }), TypeError);
});
test('同楼同段的两个独立短引文相隔不到一行也要分别保留', async () => {
    const { params, chat, row, archive, data } = setup();
    const second = '抽屉里另外两节是漏液的。';
    chat[2].mes = quote + second;
    row.memory = memoryResult(
        {
            events: [],
            signals: [
                { part: 1, quote, cues: [cue] },
                { part: 1, quote: second, cues: ['电解液弄脏桌面'] },
            ],
        },
        segments(chat[2].mes)
    );
    await archive.sync(data, chat);
    const result = archive.evidence(data, chat);
    const matches = result.resolve(result.rows.map((r) => r.id));
    assert.deepEqual(
        matches.map((p) => p.quote),
        [quote, second]
    );
    assert.equal(new Set(matches.map((p) => p.id)).size, 2);
    params.task = async (role, req) => ({ picks: req.directory.map((s) => ({ id: s.split(' ')[0] })) });
    const out = display(await readTurn(params), params);
    assert.ok(out.includes(quote) && out.includes(second));
});
test('换引文后旧异步任务及其后台批次不能带回来', async () => {
    const { data, chat, archive } = setup();
    await archive.sync(data, chat);
    const snapshot = archive.evidence(data, chat);
    const one = snapshot.rows[0];
    await archive.sync({ ...data, archived: [{ floor: 2, part: 1 }] }, chat);
    assert.deepEqual(snapshot.resolve([one.id]), []);
    assert.deepEqual(snapshot.liveBatch([{ id: one.id, text: one.label }]), []);
});
