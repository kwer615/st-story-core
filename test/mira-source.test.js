import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passageMemory } from '../lib/passage-memory.js';
import { lineage, memoryResult, segments } from '../lib/ledger.js';
import { readTurn } from '../lib/turn-recall.js';
import { materialize, followup, candidates } from '../lib/recall.js';
import { compile } from '../lib/mira.js';
import { instruction } from '../lib/memory-prompts.js';

async function scenario({
    user = '我关上柜门。',
    words = '他撑开那把绸伞，伞骨末端凿着“雁归”。',
    notes = [],
    signals = [],
    lookup = [],
    gap = 0,
} = {}) {
    const tip = '她认出了那件旧物，停了一会儿。';
    const chat = [{ mes: '开篇。' }, { is_user: true, mes: user }, { mes: words }];
    for (let i = 0; i < gap; i++)
        chat.push({ is_user: true, mes: '沿街走。' }, { mes: '第' + i + '日，晚班车绕路去西市。' });
    chat.push({ is_user: true, mes: '我让她看看。' }, { mes: tip });
    const flow = await lineage({ chat, chatId: '构造', name2: '演练' });
    const old = memoryResult({ events: [], signals, playerNotes: notes }, segments(words), [], [], user);
    const now = memoryResult(
        { events: [], lookback: lookup.map((search) => ({ part: 1, quote: tip, search })) },
        segments(tip)
    );
    const data = {
        ...flow,
        active: flow.turns.slice(1).map((r) => ({
            ...r,
            version: 1,
            memory: r.floor === 2 ? old : r.floor === chat.length - 1 ? now : { events: [] },
        })),
        events: [],
        state: [],
    };
    const archive = passageMemory();
    await archive.sync(data, chat);
    const prior = () => archive.prior(data, chat, () => []);
    async function recalled(filter) {
        const calls = [];
        const query = '我点头。';
        const turn = await readTurn({
            data,
            chat,
            archive,
            query,
            world: [],
            visible: [],
            recent: [],
            last: '',
            budget: 5400,
            player: '甲',
            find: async () => ({ selected: [] }),
            makeStatus: () => '',
            check() {},
            task: async (role, d) => {
                calls.push(d.directory);
                return { picks: d.directory.filter(filter).map((s) => ({ id: s.split(' ')[0] })) };
            },
        });
        const lines = turn.selection ? materialize(turn.selection, turn.index, chat, query) : [];
        return { calls, text: lines.join('\n') };
    }
    return { words, chat, data, archive, prior, recalled };
}

test('上轮换了说法，写入时留下的检索词能回查玩家和 AI 原话，不靠任何事件摘要', async () => {
    const user = '我心想，蓝釉碗底下还有两枚铜钱。';
    const { recalled, data } = await scenario({
        user,
        notes: [{ kind: '心想', quote: user }],
        gap: 420,
        lookup: ['蓝釉碗 暗格', '绸伞 雕文'],
    });
    assert.ok(data.active.every((r) => !r.memory.events.length));
    const { text, calls } = await recalled((s) => /^[PU]/.test(s));
    assert.equal(calls.length, 1);
    assert.match(text, /仅玩家知晓.*两枚铜钱/);
    assert.match(text, /雁归/);
    assert.doesNotMatch(text, /暗格|雕文/);
});
test('主动联想能用旧文留的触发词，不能把猜测和当前楼当作过去', async () => {
    const words = '屋檐下的铃铛只响了一次。';
    const signals = [{ part: 1, quote: words, cues: ['走过檐廊'] }];
    const { prior, data, chat, archive } = await scenario({ words, signals, lookup: ['走过檐廊', '认出了那件旧物'] });
    assert.deepEqual(
        prior().map((r) => r.quote),
        [words]
    );
    data.archived = [{ floor: 2, part: 1 }];
    await archive.sync(data, chat);
    assert.deepEqual(prior(), []);
});
test('触发问题的来处被撤销后，连同问题一起停用，不对玩家旧话越权查找', async () => {
    const user = '我打算把行李放进琥珀仓。';
    const { prior, data, chat, archive } = await scenario({ user, lookup: ['琥珀仓'] });
    assert.equal(prior()[0]?.quote, user);
    data.archived = [{ floor: chat.length - 1, part: 1 }];
    await archive.sync(data, chat);
    assert.deepEqual(prior(), []);
});
test('追查同一楼同一段的新细节，原有两条引文地址不能互相覆盖', async () => {
    const words = '岚桥旧账记着甲户欠银六两。' + '街上的风吹起树叶。'.repeat(36) + '画框背面印着一行编号F108。';
    const { archive, chat, data } = await scenario({ words });
    const first = archive.find('岚桥旧账', data, chat)[0];
    const index = { byId: new Map([[first.id, first]]), events: [] };
    const step = followup(
        { picks: [{ id: first.id }], search: '画框背面' },
        index,
        chat,
        '看背面',
        { rows: [] },
        [],
        (q) => archive.trace(q, data, chat)
    );
    const row = step.directory.find((s) => s.includes('F108'));
    const id = row.split(' ')[0];
    const out = materialize(step.accept({ picks: [{ id }] }), index, chat, '看背面').join('');
    assert.match(out, /欠银六两/);
    assert.match(out, /F108/);
    assert.notEqual(id, first.id);
    assert.equal(index.byId.get(first.id), first);
});
test('同样原句在同段出现两次时，展开选中的位置，不能凭第一处还原上下文', () => {
    const quote = '她指着标记。',
        mes = '早班开往南站。' + quote + '风平浪静。'.repeat(58) + '晚班开往东站。' + quote + '船名是双鱼号。';
    const chat = [{}, { mes }];
    const row = { id: 'P1-1', passage: true, part: 1, floor: 1, quote, offset: mes.lastIndexOf(quote) };
    const index = { events: [], byId: new Map([[row.id, row]]) };
    const read = () => materialize({ picks: [{ id: row.id, original: true }] }, index, chat, '班次').join('');
    assert.match(read(), /东站/);
    assert.doesNotMatch(read(), /南站/);
    chat[1].mes = mes.replace('双鱼号', '红鱼号').slice(0, row.offset);
    assert.equal(read(), '');
});
test('Mira 从转述只沿来源向前读，不串到同源传闻、后来的改口和失效的中间人', () => {
    const a = { id: 'E2-0', kind: '约定', quote: '周末在北门见。', floor: 2, knownBy: ['黎'] };
    const report = (s, k) => ({
        id: 'E' + k + '-0',
        floor: k,
        kind: '听闻',
        priorId: s.id,
        priorQuote: s.quote,
        knownBy: ['程'],
        quote: '第' + k + '楼的人复述了约定。',
    });
    const b = report(a, 4),
        c = report(b, 8),
        side = report(a, 6);
    const m = compile([a, b, c, side]);
    assert.deepEqual(m.sources(c), [a, b]);
    assert.deepEqual(m.sources(c, { at: 6 }), []);
    assert.deepEqual(m.scope((e) => e !== b).sources(c), []);
    assert.deepEqual(m.sources({ ...c, quote: '改写' }), []);
    assert.deepEqual(compile([a, b, c, { ...b }]).sources(c), []);
    assert.deepEqual(m.sources(c, { as: '程' }), [b]);
    assert.deepEqual(m.sources(c, { as: '黎' }), []);
});
test('写入和召回指令区分原话、摘要、触发词与追查，避免双方互相猜', () => {
    const write = instruction('memory', false),
        read = instruction('recall', false);
    assert.match(write, /原话.*(?:摘要|概括)/);
    assert.match(write, /没有.*事件.*(?:playerNotes|signals|lookback)/);
    assert.match(read, /摘要.*原话/);
    assert.match(read, /同一.*(?:楼|段)/);
});
test('摘要即使写错，同一事件的直接选择和转述追溯也只向正文交原话，保留玩家明确修订', () => {
    const input = {
        id: 'E1-0',
        floor: 1,
        part: 1,
        kind: '亲历',
        title: '存放',
        summary: '钥匙寄存在白塔。',
        quote: '我把钥匙留在了北站寄存处。',
        knownBy: ['纪夏'],
    };
    const first = memoryResult({ events: [input] }, segments(input.quote));
    const a = { ...first.events[0], id: input.id, floor: 1 };
    assert.equal(a.offset, 0);
    const directory = candidates([a], [], '钥匙呢', '', [], 1200).directory.join(' ');
    assert.match(directory, /北站寄存处/);
    assert.doesNotMatch(directory, /白塔/);
    const b = {
        id: 'E2-0',
        floor: 2,
        part: 1,
        kind: '听闻',
        title: '转告',
        quote: '有人转告我钥匙的去向。',
        priorId: a.id,
        priorQuote: a.quote,
    };
    const chat = [{}, { mes: a.quote }, { mes: b.quote }];
    const index = {
        events: [a, b],
        byId: new Map([
            [a.id, a],
            [b.id, b],
        ]),
    };
    const send = (id) => materialize({ picks: [{ id }] }, index, chat, '钥匙呢').join('');
    for (const e of [a, b]) {
        assert.match(send(e.id), /北站寄存处/);
        assert.doesNotMatch(send(e.id), /白塔/);
    }
    a.manual = true;
    a.summary = '更正，北站也叫北驿。';
    assert.match(send(a.id), /北驿/);
});
test('首轮十二条已满，追查选中的旧话不会在交给正文时被二次截掉', () => {
    const chat = [{}],
        rows = [];
    for (let i = 1; i <= 13; i++) {
        const quote = '第' + i + '处藏着编号' + (1000 + i) + '的信封。';
        chat.push({ mes: quote });
        rows.push({ id: 'P' + i + '-1', floor: i, passage: true, part: 1, quote, offset: 0 });
    }
    const first = rows.slice(0, 12);
    const index = { events: [], byId: new Map(first.map((p) => [p.id, p])) };
    const answer = { picks: first.map((p) => ({ id: p.id })), search: '最后的信封' };
    const step = followup(answer, index, chat, '核对信封', { rows: [] }, [], () => [rows[12]]);
    const second = step.accept({ picks: [{ id: rows[12].id }] });
    const output = materialize(second, index, chat, '信封', 5400).join('');
    for (const p of rows) assert.ok(output.includes(p.quote), p.quote);
});
test('旧档的索引提示单独标出，原文失效时不能只交提示', () => {
    const old = {
        id: 'E1-0',
        floor: 1,
        part: 1,
        kind: '亲历',
        people: [],
        quote: '船已驶离。',
        summary: '赶上了末班船。',
    };
    const index = { events: [old], byId: new Map([[old.id, old]]) };
    const send = (mes) => materialize({ picks: [{ id: old.id }] }, index, [{}, { mes }], '船').join('');
    assert.match(send(old.quote), /旧摘要（待核对）.*末班船.*\n原文 船已驶离/);
    assert.equal(send('房间里很安静。'), '');
});
