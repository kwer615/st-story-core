import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passageMemory } from '../lib/passage-memory.js';
import { materialize, followup } from '../lib/recall.js';
import { lineage, memoryResult, segments, summarizeTurn } from '../lib/ledger.js';
import { readTurn } from '../lib/turn-recall.js';
import { cues } from '../lib/association.js';
import { taskDefinition } from './channel-fixture.js';
import { channelFrame } from '../lib/kcat.js';

const first = '我只对小禾说：“从前一到雨天，妈妈就要很晚才回家。”';
const cue = '伞面传来雨点声';
const note = { kind: '说话', quote: first, heardBy: ['小禾', '旁听者'], cues: [cue] };
const question = '雨天妈妈回家有多晚？';
const user = (mes) => ({ is_user: true, mes });
async function fixture(text = first, playerNotes = [], tail = '船夫合上账册。') {
    const chat = [
        { mes: '开场。' },
        user(text),
        { mes: '天色暗了。' },
        user('继续。'),
        { mes: tail },
        user('等一会儿。'),
    ];
    const flow = await lineage({ chat, name2: '潮汐', chatId: '样例' });
    const active = flow.turns.slice(1).map((row) => ({
        ...row,
        version: 1,
        memory: memoryResult(
            { events: [], playerNotes },
            segments(chat[row.floor].mes),
            [],
            [],
            chat[row.floor - 1].mes
        ),
    }));
    const data = { ...flow, active, events: [], state: [] };
    const archive = passageMemory();
    await archive.sync(data, chat, () => true);
    const find = (q = question) => archive.find(q, data, chat).filter((x) => x.id.startsWith('U'));
    const write = (row) =>
        materialize(
            { picks: [{ id: row.id, original: true }] },
            { byId: new Map([[row.id, row]]), events: [] },
            chat,
            question
        ).join(' ');
    return { data, chat, archive, find, write };
}
test('旧档即便没有摘录也能找到玩家实际输入，当前输入、角色标签和隐藏内容不能混入', async () => {
    const { chat, archive, data, find, write } = await fixture(
        first + '\n<OOC>换成蓝色雨衣</OOC>\n<think>非正文</think>'
    );
    const [row] = find();
    assert.ok(row);
    assert.match(write(row), /玩家.*妈妈/);
    assert.doesNotMatch(write(row), /蓝色雨衣|非正文/);
    assert.equal(find('等一会儿').length, 0);
    assert.ok(archive.evidence(data, chat, () => true).rows.every((r) => !r.label.includes('妈妈')));
    chat[1].mes = '我没有开口。';
    assert.equal(write(row), '');
    assert.equal(find().length, 0);
});
test('跨轮追问能找到只写在玩家输入里的物品，记忆保留原来的知情范围', async () => {
    const target = '信筒由程音保管，里面塞着两张黄纸。';
    const question = '我问她信筒里有什么？';
    for (const [kind, prefix, label] of [
        ['心想', '我心想，', '仅玩家知晓'],
        ['计划', '我打算让', '未确认发生，旁人不知'],
        ['说话', '我对石桥说：', '听者 石桥'],
    ]) {
        const quote = prefix + target;
        const { data, chat, archive, write } = await fixture(quote, [{ kind, quote, heardBy: ['石桥'] }], '程音在我对面坐下。');
        const rows = archive.prior(data, chat, cues, question).filter(r => r.playerSource);
        assert.equal(rows.length, 1);
        assert.ok(write(rows[0]).includes(label));
        assert.ok(write(rows[0]).includes(quote));
        assert.ok(!archive.evidence(data, chat, () => true).rows.some(r => r.label.includes('黄纸')));
        chat[1].is_hidden = true;
        assert.equal(write(rows[0]), '');
        await archive.sync(data, chat);
        assert.deepEqual(archive.prior(data, chat, cues, question), []);
    }
});
test('玩家联想不跨两句话、不串备注或场外说明、不挪用当前楼', async () => {
    const query = '我问她信筒里有什么？';
    for (const text of ['程音在码头等我。信筒已经寄出了。', '<OOC>程音拿着信筒。</OOC>', '程音坐在我身边。']) {
        const { data, chat, archive } = await fixture(text, [], '程音在我对面坐下。');
        chat[3].mes = '我把信筒交到程音手里。';
        await archive.sync(data, chat);
        assert.deepEqual(archive.prior(data, chat, cues, query), []);
    }
});
test('写入沿用记忆通道，严格核对引文，受众不从同场名单推断', async () => {
    const { out } = await summarizeTurn(
        segments('天暗了。'),
        { memory: async () => ({ events: [], playerNotes: [note, { ...note, quote: '虚构经历' }] }) },
        { delta: true },
        null,
        [],
        [],
        [],
        { user: first }
    );
    assert.equal(out.memory.playerNotes?.length, 1);
    assert.deepEqual(out.memory.playerNotes[0].heardBy, ['小禾']);
    assert.ok(taskDefinition(channelFrame('memory', 'required', '任务', {})).properties.playerNotes);
    const { find, write } = await fixture(first, [note]);
    const [row] = find(cue);
    assert.ok(row);
    assert.match(write(row), /听者.*小禾/);
    assert.doesNotMatch(write(row), /旁听者|伞面传来雨点声/);
});
test('上一轮出现触景线索，玩家只点头也能联想到早年的话，外部向量仍不含玩家输入', async () => {
    const { archive, data, chat } = await fixture(first, [note], cue + '，她停了一下。');
    const rows = archive.prior(data, chat, cues);
    assert.ok(rows.some((r) => r.quote === first && r.background));
    assert.ok(!archive.evidence(data, chat, () => true).rows.some((r) => r.label.includes('妈妈')));
});
test('同一输入的对白、独白、假设与场外指令互相隔离，不能给独白添加听者', async () => {
    const secret = '我心想，小禾的金色车票还在我手里。',
        plan = '假如冬天渡口结冰就去坐车。',
        off = '换成红色标题。';
    const { find, write } = await fixture([first, secret, plan, off].join('\n'), [
        note,
        { kind: '心想', quote: secret, heardBy: ['小禾'] },
        { kind: '假设', quote: plan },
        { kind: '场外', quote: off },
    ]);
    const [row] = find('金色车票');
    assert.ok(row);
    assert.match(write(row), /仅玩家/);
    assert.doesNotMatch(write(row), /妈妈|听者|红色标题/);
    assert.match(write(find('渡口结冰')[0]), /假设/);
    assert.deepEqual(find('红色标题'), []);
});
test('改口只取修正后的内容，删除、回退、隐藏、撤销和换分支后旧命中失效', async () => {
    for (const action of ['hide', 'remove', 'branch', 'edit', 'withdraw']) {
        const { find, archive, chat, data } = await fixture();
        assert.ok(find().length);
        if (action === 'hide') chat[1].is_hidden = true;
        if (action === 'remove') chat.splice(2);
        if (action === 'branch') data.path.delete(2);
        if (action === 'edit') chat[1].mes = '我改口说，天气和她下班时间没有关系。';
        if (action === 'withdraw') data.archived = [{ floor: 2, part: 1 }];
        await archive.sync(data, chat);
        assert.equal(find().length, 0, action);
    }
});
test('二次追查可以选择玩家旧话，不能伪装成 AI 证据', async () => {
    const { archive, data, chat } = await fixture();
    const index = { byId: new Map(), events: [] };
    const next = followup({ picks: [], search: '妈妈 回家' }, index, chat, '谁来接我？', { rows: [] }, [], (q) =>
        archive.trace(q, data, chat)
    );
    assert.ok(next?.directory.some((s) => s.includes('玩家') && s.includes('雨天')));
    const id = next.directory.find((s) => s.startsWith('U')).split(' ')[0];
    const picked = next.accept({ picks: [{ id }] });
    assert.match(materialize(picked, index, chat, question).join(''), /玩家/);
});

test('两字联想需要原句提供依据，上一轮有该线索时本轮点头仍能送到正文', async () => {
    const { archive, data, chat, find } = await fixture(
        first,
        [{ ...note, cues: ['雨天', '快走'] }],
        '又是雨天，天很黑。'
    );
    assert.equal(find('雨天')[0]?.quote, first);
    assert.deepEqual(find('快走'), []);
    assert.ok(archive.prior(data, chat, cues).some((r) => r.quote === first && r.signal));
    const query = '我点点头。';
    const t = await readTurn({
        archive,
        data,
        chat,
        query,
        world: [],
        visible: [],
        recent: [],
        last: '',
        budget: 5400,
        player: '阿文',
        find: async () => ({ selected: [] }),
        task: async (role, d) => ({
            picks: d.directory.filter((s) => s.startsWith('U')).map((s) => ({ id: s.split(' ')[0] })),
        }),
        check() {},
        makeStatus: () => '',
        hiddenBefore: 4,
    });
    assert.ok(t.selection);
    const sent = materialize(t.selection, t.index, chat, query).join('\n');
    assert.ok(sent.includes(first));
    assert.doesNotMatch(sent, /旁听者|快走/);
});
test('对白中提到第三人，不足以证明他也听到了', async () => {
    const quote = '我只对小禾说：“别让阿临听说旧票的事。”';
    const { find } = await fixture(quote, [{ kind: '说话', quote, heardBy: ['小禾', '阿临'] }]);
    assert.deepEqual(find('旧票的事')[0].heardBy, ['小禾']);
});
test('Mira 按人物和时间读原话，修正不能倒流，转述只传本人的版本', async () => {
    const chat = [
        {},
        { mes: '齐岚与余夏约好午后去东门。' },
        { mes: '齐岚决定取消东门会面。' },
        { mes: '秦凝说她听到了取消的消息。' },
    ];
    const events = chat.slice(1).map((m, i) => ({
        id: 'E' + (i + 1) + '-0',
        part: 1,
        floor: i + 1,
        quote: m.mes,
        kind: ['约定', '亲历', '听闻'][i],
        title: '会面',
        summary: m.mes,
        people: ['齐岚', '余夏', '秦凝'],
        knownBy: [['齐岚', '余夏'], ['齐岚'], ['秦凝']][i],
    }));
    const [a, b, c] = events;
    Object.assign(b, { refutes: a.id, refutedQuote: a.quote });
    Object.assign(c, { priorId: b.id, priorQuote: b.quote });
    const index = { events, byId: new Map(events.map((e) => [e.id, e])), roster: ['齐岚', '余夏', '秦凝'] };
    const text = materialize({ picks: [{ id: c.id }, { id: a.id }] }, index, chat, '午后有人等我吗？').join('\n');
    assert.match(text, /余夏[^。\n]*仅有[^。\n]*#1/);
    assert.match(text, /秦凝[^。\n]*听闻[^。\n]*#3/);
    const { compile } = await import('../lib/mira.js');
    const mira = compile(events, (e) => chat[e.floor].mes === e.quote);
    assert.deepEqual(mira.read(a.id, { as: '秦凝', at: 2 }), []);
    assert.deepEqual(
        mira.read(a.id, { as: '秦凝' }).map((e) => e.id),
        [c.id]
    );
    assert.deepEqual(
        mira.read(b.id, { as: '余夏' }).map((e) => e.id),
        [a.id]
    );
    assert.deepEqual(
        mira.read(a.id, { as: '齐岚', at: 1 }).map((e) => e.id),
        [a.id]
    );
    assert.deepEqual(compile(events, (e) => e !== b).read(a.id, { as: '秦凝' }), []);
    c.priorQuote = '从未说过的话';
    assert.deepEqual(compile(events, () => true).read(a.id, { as: '秦凝' }), []);
});
test('同一份 Mira 关系索引分开查进展、转述和更正，预选后改文仍须复核', async () => {
    const { eventLinks } = await import('../lib/memory-links.js');
    const rows = ['答应周四去北极馆', '听说要去北极馆', '改到周五去北极馆', '周五进了北极馆'].map((quote, i) => ({
        id: 'E' + i,
        floor: i + 1,
        kind: ['约定', '听闻', '约定', '亲历'][i],
        quote,
        knownBy: ['晓霞'],
    }));
    const [a, b, c, d] = rows;
    Object.assign(b, { priorId: a.id, priorQuote: a.quote });
    Object.assign(c, { refutes: a.id, refutedQuote: a.quote, follows: a.id, previousQuote: a.quote });
    Object.assign(d, { follows: c.id, previousQuote: c.quote });
    const view = eventLinks(rows);
    assert.deepEqual(view.related(a.id), [c, d]);
    assert.deepEqual(view.read(a.id, { via: 'report' }), [a, b]);
    assert.deepEqual(view.read(a.id, { via: 'revise' }), [a, c]);
    assert.deepEqual(view.read(a.id, { via: 'continue', at: 3 }), [a, c]);
    assert.deepEqual(view.scope((e) => e !== c).related(a.id), []);
    assert.deepEqual(view.scope((e) => e !== a).read(a.id), []);
    assert.deepEqual(view.scope(() => true).related(a.id), [c, d]);
    assert.deepEqual(eventLinks([...rows, { ...c }]).related(a.id), []);
});
test('记忆与召回两条模型指令分开，通用卡和斗罗卡都能识别玩家引文', async () => {
    for (const base of ['generic', 'douluo'])
        for (const role of ['memory', 'recall']) {
            const { instruction } = await import('../lib/memory-prompts.js');
            const prompt = instruction(role, base === 'douluo');
            assert.match(prompt, role === 'memory' ? /playerNotes/ : /U .*玩家/);
            assert.doesNotMatch(prompt, /剧情章节|选剧情|剧情节点/);
        }
});

test('按卡组装每个渠道的指令，卡片补充、物品和约定检查各用一次', async () => {
    const { taskPrompt } = await import('../lib/task-prompts.js');
    const data = { promises: ['待核对'], glossary: { 1: '雨伞' } };
    for (const base of ['generic', 'douluo'])
        for (const role of ['memory', 'recall', 'world', 'delta', 'modules']) {
            const template = { base, fields: [{ name: '车票余量', group: '出行' }], prompts: { [role]: '本卡补充' } };
            const prompt = taskPrompt(role, template, data);
            assert.equal(prompt.split('本卡补充').length, 2);
            assert.equal(prompt.includes('车票余量'), role === 'delta');
            assert.equal(prompt.includes('检查 promises'), role === 'delta');
            assert.equal(prompt.includes('另为 glossary'), role === 'delta');
            assert.equal(prompt.includes('playerNotes'), role === 'memory');
            if (base === 'generic') assert.doesNotMatch(prompt, /魂技|魂环|剧情章节|纪元/);
        }
});
