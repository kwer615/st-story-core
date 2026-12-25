import test from 'node:test';
import assert from 'node:assert/strict';
import { lineage, memoryResult, segments } from '../lib/ledger.js';
import { passageMemory } from '../lib/passage-memory.js';
import { readTurn } from '../lib/turn-recall.js';
import { materialize } from '../lib/recall.js';

const user = '我心想，八音盒是弟弟离家前留给我的。';
const old = '那只八音盒的底盖里嵌着银杏叶。';
const tip = '她瞥见桌角的八音盒，手停在了半空。';
async function sample({ text = old, latest = tip, notes = [], words = user, gap = 30 } = {}) {
    const chat = [{ mes: '开场。' }, { is_user: true, mes: words }, { mes: text }];
    for (let i = 0; i < gap; i++)
        chat.push({ is_user: true, mes: '经过停车场。' }, { mes: '第' + i + '次经过停车场，今天仍然要交费。' });
    chat.push({ is_user: true, mes: '我等她。' }, { mes: latest });
    const flow = await lineage({ chat, chatId: '样例', name2: '雨中' });
    const data = {
        ...flow,
        state: [],
        events: [],
        active: flow.turns.slice(1).map((r) => ({
            ...r,
            version: 1,
            memory:
                r.floor === 2
                    ? memoryResult({ events: [], signals: notes }, segments(text), [], [], words)
                    : { events: [] },
        })),
    };
    const archive = passageMemory();
    const args = {
        archive,
        data,
        chat,
        query: '好。',
        last: latest,
        recent: [['正文', latest.slice(-80)]],
        visible: [],
        world: [],
        player: '我',
        budget: 4600,
        hiddenBefore: chat.length - 8,
        check() {},
        makeStatus: () => '',
        find: async () => ({}),
    };
    const directory = [];
    async function run(overrides = {}) {
        const turn = await readTurn({
            ...args,
            task: async (role, d) => {
                directory.push(...d.directory);
                return { picks: d.directory.filter((l) => /^[PU]/.test(l)).map((l) => ({ id: l.split(' ')[0] })) };
            },
            ...overrides,
        });
        return materialize(turn.selection || { picks: [] }, turn.index, chat, args.query).join('\n');
    }
    return { args, run, directory };
}
test('只说好，上轮短物名能找回玩家与人物的原话，不靠事件、触发词或回查问题', async () => {
    const { run, args } = await sample({ latest: tip + '台风将至。'.repeat(350) });
    const out = await run();
    assert.ok(out.includes(old));
    assert.ok(out.includes(user));
    assert.match(out, /仅玩家知晓/);
    assert.equal(await run({ task: async () => ({ picks: [] }) }), '');
    args.chat.at(-1).mes = '她推开窗。';
    assert.equal(await run(), '');
});
test('常见的重复行程不塞入旧事，零散的相同字也不能拼出一个物件', async () => {
    const { run } = await sample({ latest: '他拐进了停车场。那本书共八音节，音乐声盖过盒子响声。' });
    assert.equal(await run(), '');
});
test('上一楼有动作，下一轮刚好转到另一个话题时，候选不替模型决定', async () => {
    const { run } = await sample();
    let offered = false;
    const out = await run({
        query: '我去找会计核账。',
        task: async (role, d) => {
            offered = d.directory.some((s) => s.includes('银杏叶'));
            return { picks: [] };
        },
    });
    assert.equal(offered, true);
    assert.equal(out, '');
});
test('同一个正文段有两个独立触发动作，分别保留两句，重复线索不重复占位', async () => {
    const one = '窗帘缝里藏着一张纸条。',
        two = '地板下压着一枚铜板。';
    const notes = [
        { part: 1, quote: one, cues: ['拉开帷幕', '掀开帷幕'] },
        { part: 1, quote: two, cues: ['跺脚三下'] },
    ];
    const { run, directory } = await sample({ text: one + two, notes, latest: '他拉开帷幕，又跺脚三下。' });
    const out = await run();
    assert.ok(out.includes(one));
    assert.ok(out.includes(two));
    const ids = directory.filter((s) => s.startsWith('P2-')).map((s) => s.split(' ')[0]);
    assert.equal(new Set(ids).size, 2);
});
test('首次语义查找零命中，模型换词追查仍能用启用的检索渠道，不发送旧玩家独白', async () => {
    const { run } = await sample({ latest: '她问，那东西呢？' });
    const requests = [];
    const text = await run({
        searchQuotes: true,
        allowRaw: () => true,
        find: async (q, ranked) => {
            requests.push(q);
            assert.ok(ranked.every((r) => !r.row.label.includes('弟弟')));
            return {
                selected:
                    q === '旋律纪念品'
                        ? ranked.filter((r) => r.row.label.includes('银杏叶')).map((r) => r.row.id)
                        : [],
            };
        },
        task: async (role, d) =>
            d.followup
                ? { picks: d.directory.filter((l) => l.includes('银杏叶')).map((l) => ({ id: l.split(' ')[0] })) }
                : { picks: [], search: '旋律纪念品' },
    });
    assert.deepEqual(requests, ['好。', '旋律纪念品']);
    assert.ok(text.includes(old));
});
test('上轮中段被截去时只向召回模型补那句触发原文，模型已经能看到时不重复发送', async () => {
    const latest = '屋外车声远了。'.repeat(210) + tip + '她等了一会儿。'.repeat(210);
    const { run } = await sample({ latest });
    let seen = [];
    const task = async (role, d) => {
        seen.push(d);
        return { picks: d.directory.filter((x) => x.includes('银杏叶')).map((s) => ({ id: s.split(' ')[0] })) };
    };
    const sent = await run({ task, last: '屋外车声远了。…她等了一会儿。' });
    assert.ok(sent.includes('银杏叶'));
    assert.ok(!sent.includes(tip));
    assert.equal(seen[0].reminders?.length, 1);
    assert.equal(seen[0].reminders[0].quote, tip);
    assert.equal(seen[0].reminders[0].ids.length, 2);
    assert.ok(!JSON.stringify(seen[0].reminders).includes('弟弟'));
    await run({ task, recent: [['正文', latest]], last: latest });
    assert.equal(seen[1].reminders, undefined);
});
test('同义触发只传定稿中的动作，联想词本身不能冒充上轮经历', async () => {
    const words = '墙角那本书沾了油渍。';
    const notes = [{ part: 1, quote: words, cues: ['抖落书页灰尘'] }];
    const { run } = await sample({ text: words, notes, latest: '她抖落书页上的灰尘。' });
    let payload;
    await run({
        recent: [],
        task: async (role, d) => {
            payload = d;
            return { picks: [] };
        },
    });
    assert.ok(payload?.reminders?.some((r) => r.quote.includes('她抖落书页上的灰尘')));
    assert.doesNotMatch(JSON.stringify(payload), /抖落书页灰尘/);
});
