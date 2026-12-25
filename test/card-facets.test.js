import test from 'node:test';
import assert from 'node:assert/strict';
import { cardTemplate, parseTemplate, saveTemplate, instructionsFor } from '../lib/card-template.js';
import { project, stateResult, describeState } from '../lib/ledger.js';
import { combineState } from '../lib/rebuild.js';
import { personSheet } from '../lib/person-dialog.js';
import { inventoryHtml } from '../lib/bag.js';
import { worldPage } from '../lib/sections.js';
import { acceptWorld, evolutionInput } from '../lib/evolution.js';
import { channelResult } from '../lib/kcat.js';
import { cardRuntime } from '../lib/card-runtime.js';
const ctx = {
    characterId: 0,
    characters: [
        { name: '岛上邮局', avatar: 'a.png' },
        { name: '斗罗纪元·四时长卷 v3.2', avatar: 'b.png' },
    ],
    chatMetadata: { variables: { douluo_era: 'D3' } },
};
const fields = ['player', 'scene', 'people', 'items', 'world'].map((target, i) => ({
    target,
    group: '航行',
    name: '项目' + i,
    description: '来自' + i,
}));
const template = parseTemplate({ version: 1, base: 'generic', fields });
const quote = '罗苇打开蓝色信匣。';
const rows = [
    { type: '人物', name: '罗苇', field: '在场', value: '是', quote },
    { type: '主角', name: '主角', field: '物品', value: '信匣', quote },
];
const facets = fields.map((f, i) => ({
    ...f,
    owner: i === 2 ? '罗苇' : '主角',
    item: i === 3 ? '信匣' : '',
    value: '结果' + i,
    quote,
}));
const run = (arr) => project(arr, new Map(arr.map((x) => [x.floor, x.id])));
test('模板按卡隔离，聊天遗留变量不接管另一张卡，专属模板导出后可以直接使用', () => {
    const cfg = {};
    assert.equal(cardTemplate(ctx, cfg).base, 'generic');
    const special = cardTemplate({ ...ctx, characterId: 1 }, cfg);
    assert.equal(special.base, 'douluo');
    assert.deepEqual(special.fields, []);
    assert.ok(Object.values(special.prompts).every((s) => s === ''));
    const personal = { ...template, base: special.base, name: '独立样板' };
    const second = { ...ctx, characterId: 1 };
    saveTemplate(second, cfg, 'b.png', personal);
    assert.deepEqual(cardTemplate(second, cfg), personal);
    saveTemplate(second, cfg, 'b.png', null);
    const roundtrip = parseTemplate(JSON.parse(JSON.stringify(special)));
    assert.deepEqual(special, roundtrip);
    saveTemplate(ctx, cfg, 'a.png', template);
    assert.deepEqual(cardTemplate(ctx, cfg).fields, fields);
    assert.deepEqual(cardTemplate({ ...ctx, characterId: 1 }, cfg), special);
    assert.doesNotThrow(() => parseTemplate({ ...template, fields: fields.map((f) => ({ ...f, name: '同名' })) }));
    assert.throws(() => parseTemplate({ ...template, fields: [{ ...fields[0], target: 'wrong' }] }));
});
test('各渠道只收到自己的栏目，字段可随两种返回通道写入', () => {
    const delta = instructionsFor(template, 'delta', '要求');
    assert.match(delta, /来自3/);
    assert.doesNotMatch(delta, /来自4/);
    const w = instructionsFor(template, 'world', '世界');
    assert.match(w, /来自4/);
    assert.doesNotMatch(w, /来自1/);
    for (const mode of ['json', 'required']) {
        const raw = { changes: [], facets };
        const m =
            mode === 'json'
                ? { content: JSON.stringify(raw) }
                : {
                      tool_calls: [
                          { function: { name: 'kmiao_reply', arguments: JSON.stringify({ game_content: raw }) } },
                      ],
                  };
        assert.deepEqual(channelResult('delta', mode, m, template).facets, facets);
    }
});
test('人物与物品各自显示，物品消耗后不带到同名新物，重算只更新所选项', () => {
    const raw = {
        changes: rows,
        facets: [
            ...facets,
            { ...facets[2], name: '虚假', value: '越界' },
            { ...facets[2], quote: '未发生', value: '伪造' },
        ],
    };
    const delta = stateResult(raw, [{ id: 1, text: quote }], {}, [], { template });
    const d = run([{ floor: 2, id: 'a', delta }]);
    const items = d.state.filter((r) => r.name === '罗苇');
    assert.match(personSheet({ name: '罗苇', items }), /结果2/);
    assert.match(inventoryHtml(d.state), /结果3/);
    assert.doesNotMatch(inventoryHtml(d.state), /结果2/);
    assert.match(describeState(d.state), /结果0/);
    assert.match(describeState(d.state), /结果1/);
    assert.doesNotMatch(JSON.stringify(d.state), /越界|伪造|结果4/);
    const merged = combineState(delta, { changes: [] }, new Set(['items']));
    assert.ok(JSON.stringify(merged).includes('结果2'));
    assert.ok(!JSON.stringify(merged).includes('结果3'));
    const gone = run([
        { floor: 2, id: 'a', delta },
        { floor: 4, id: 'b', delta: { changes: [{ ...rows[1], value: '无' }] } },
        { floor: 6, id: 'c', delta: { changes: rows } },
    ]);
    assert.doesNotMatch(inventoryHtml(gone.state), /结果3/);
});
test('世界动态只接受与有效事件绑定的栏目，不会建立独立剧情', () => {
    const input = {
        scene: {},
        facts: [{ id: 'E1', text: quote }],
        canon: [],
        actors: [],
        anchor: '',
        era: '',
        waitingFor: [],
        ongoing: [],
        template,
    };
    const payload = {
        people: [],
        developments: [
            {
                basis: 'E1',
                subject: '邮局',
                progress: '整理旧物',
                details: [{ group: '航行', name: '项目4', value: '封存' }],
            },
        ],
    };
    const world = acceptWorld(payload, input, 2);
    assert.match(worldPage([{ floor: 2, delta: { world } }], '', [], []), /封存/);
    assert.doesNotMatch(JSON.stringify(acceptWorld(payload, { ...input, facts: [] }, 2)), /封存/);
});
test('自定义世界演化在无主线无离场者时也能依据已发生的场景变化启动', () => {
    const change = { type: '场景', name: '场景', field: '阶段', value: '码头停航', quote: '港务处宣布停航' };
    const p = {
        previous: [],
        state: [change],
        events: [],
        active: [],
        changes: [change],
        world: [],
        era: '',
        body: change.quote,
        floor: 2,
        player: '周临',
    };
    assert.equal(evolutionInput(p), null);
    const input = evolutionInput({ ...p, template });
    assert(input.localWorld);
    assert.equal(input.anchor, '');
    assert.deepEqual(input.actors, []);
    assert.equal(input.facts[0].quote, change.quote);
    const details = [{ group: '航行', name: '项目4', value: '停航期间暂存信件' }];
    const accepted = acceptWorld(
        { people: [], developments: [{ basis: input.facts[0].id, subject: '邮局', progress: '延期投递', details }] },
        { ...input, template },
        2
    );
    assert.deepEqual(accepted.developments[0].details, details);
    assert.equal(evolutionInput({ ...p, template, changes: [] }), null);
});
test('有原著线时，局势栏随已核验的当前推进写入一次', () => {
    const basis = 'D3·003#1';
    const arc = { anchor: basis, steps: [{ step: 1, text: '甲队上场' }] };
    const input = {
        template: { ...template, base: 'douluo' },
        actor: [],
        actors: [],
        canon: [{ id: basis, text: '甲队上场' }],
        facts: [],
        scene: {},
        anchor: basis,
        arc,
        ongoing: [],
        waitingFor: [],
        era: 'D3',
    };
    const details = [{ group: '航行', name: '项目4', value: '赛场已经开放' }];
    const plot = { basis, progress: '甲队准备上场', subject: '比赛', stage: '推进', step: 1, details };
    const result = acceptWorld({ people: [], developments: [plot], plot }, input, 2);
    assert.equal(result.developments.length, 1);
    assert.deepEqual(result.developments[0].details, details);
});
