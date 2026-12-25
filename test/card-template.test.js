import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    parseTemplate,
    saveTemplate,
    cardTemplate,
    sourceContext,
    instructionsFor,
    templateRoles,
} from '../lib/card-template.js';
import { cardRuntime, ordinaryBook } from '../lib/card-runtime.js';
import { sectionNav } from '../lib/sections.js';
import { templatePanel } from '../lib/template-panel.js';
import { stateHtml } from '../lib/layout.js';
import { personSheet } from '../lib/person-dialog.js';
import { stateResult, segments } from '../lib/ledger.js';
import { projectSheets } from '../lib/modules.js';
import { request } from '../lib/models.js';
import { channelFrame, channelResult } from '../lib/kcat.js';
const make = () => ({
    characterId: 0,
    characters: [
        {
            name: '新月旅社',
            avatar: 'inn.jpg',
            data: { description: '旅社的厨房傍晚开放。', scenario: '旧城区停电。' },
        },
        { name: '斗罗纪元·四时长卷', avatar: 'dl.png' },
    ],
    name1: '小满',
    chat: [{ is_user: true, name: '小满', mes: '去前台' }],
});
const source = {
    version: 1,
    base: 'generic',
    name: '旅社',
    fields: [{ name: '房号', group: '住宿', description: '只记办完入住的房间' }],
    prompts: { recall: '检索锁匙', memory: '记下来客', delta: '先看交接', world: '留意街坊' },
};
const sample = parseTemplate(source);
test('卡片切换沿用显式选择，存档名变化不覆盖，迟到的表单无权写入另一张卡', () => {
    const ctx = make(),
        cfg = {};
    assert.equal(cardTemplate(ctx, cfg).base, 'generic');
    saveTemplate(ctx, cfg, 'inn.jpg', source);
    ctx.chatId = '另一个分支';
    assert.deepEqual(cardTemplate(ctx, cfg), sample);
    ctx.characterId = 1;
    assert.equal(cardTemplate(ctx, cfg).base, 'douluo');
    assert.throws(() => saveTemplate(ctx, cfg, 'inn.jpg', null), /切换/);
    saveTemplate(ctx, cfg, 'dl.png', source);
    assert.equal(cardTemplate(ctx, cfg).base, 'generic');
    saveTemplate(ctx, cfg, 'dl.png', null);
    assert.equal(cardTemplate(ctx, cfg).base, 'douluo');
    assert.deepEqual(cfg.cardTemplates['inn.jpg'], sample);
});
test('模板只导出白名单字段，拒绝重名、未知版本、超长内容和失效结构', () => {
    assert.deepEqual(parseTemplate({ ...source, key: 'fake', script: 'test', secrets: { other: 'fake' } }), sample);
    for (const other of [
        { fields: [null] },
        { fields: [...source.fields, { group: '住宿', name: '房 号' }] },
        { prompts: { delta: 3 } },
        { version: 9 },
        { base: 'unknown' },
        { fields: Array(65).fill(source.fields[0]) },
        { prompts: { memory: 'a'.repeat(4001) } },
    ])
        assert.throws(() => parseTemplate({ ...source, ...other }));
    const ctx = make();
    ctx.characters[0].avatar = '__proto__';
    const cfg = {};
    saveTemplate(ctx, cfg, '__proto__', source);
    assert.equal(Object.getPrototypeOf(cfg.cardTemplates), Object.prototype);
    assert.deepEqual(cardTemplate(ctx, cfg), sample);
});
test('渠道提示词彼此隔离，只有状态通道接收可填栏目', () => {
    for (const role of templateRoles) {
        const t = instructionsFor(sample, role, '原提示');
        assert.ok(t.includes(source.prompts[role]));
        for (const r of templateRoles) if (r !== role) assert.ok(!t.includes(source.prompts[r]));
        assert.equal(t.includes('房号'), role === 'delta');
    }
});
test('空世界书或无剧情角色卡不推断斗罗场景、时代、武魂或排期', () => {
    const ctx = make(),
        cfg = {},
        runtime = cardRuntime(
            () => ctx,
            () => ctx.chatId,
            cfg
        );
    const plain = runtime.use();
    assert.deepEqual(plain.header('<douluo_scene>时间：联邦历9年</douluo_scene>'), []);
    assert.equal(plain.syncEra('D3'), '');
    assert.equal(plain.seed(0)[0].value, '小满');
    const scene = plain.scene([{ type: '场景', field: '地点', value: '厨房' }]);
    const { references, timeline } = plain.plan({
        snapshot: { active: [] },
        sourceBook: plain.readBook(null),
        scene,
        query: '前台',
        last: '到家',
    });
    assert.equal(timeline.preview.地点, '厨房');
    assert.deepEqual(references.plots, []);
    ctx.characterId = 1;
    assert.equal(runtime.use().syncEra('D3'), 'D3');
    ctx.characterId = 0;
    assert.equal(runtime.use().era(), '');
    assert.doesNotMatch(sectionNav(1, '剧情', false), /剧情/);
    assert.match(sectionNav(1, '剧情', false), /全部" aria-pressed="true"/);
    assert.match(sectionNav(1, '剧情', true), /剧情" aria-pressed="true"/);
});
test('普通世界书取本卡匹配的正文资料，保留条目的别名，排除空项和未提到的条目', () => {
    const ctx = make();
    const { world } = ordinaryBook({
        entries: {
            1: { key: ['前台', '柜台'], content: '在一楼' },
            2: { comment: '花园', content: '在二楼' },
            3: { key: ['空项'] },
        },
    });
    const { setting } = sourceContext(ctx, world, '我走到柜台');
    assert.equal(world.length, 2);
    assert.equal(setting.entries.length, 1);
    assert.equal(setting.entries[0].text, '在一楼');
    assert.match(setting.card, /厨房/);
    assert.match(setting.card, /停电/);
    assert.deepEqual(sourceContext({}, [], '查询'), {});
});
test('同一份模板在 JSON 和强制工具中都隔离原著专属字段，保留原有工具结构', async (t) => {
    const records = [];
    t.mock.method(globalThis, 'fetch', async (_u, o) => {
        const b = JSON.parse(o.body);
        records.push(b);
        const game_content = { events: [], changes: [], picks: [], people: [], developments: [] };
        const message = b.tools
            ? { tool_calls: [{ function: { name: 'kmiao_reply', arguments: JSON.stringify({ game_content }) } }] }
            : { content: JSON.stringify(game_content) };
        return Response.json({ choices: [{ finish_reason: 'stop', message }] });
    });
    for (const toolMode of ['json', 'required'])
        for (const role of templateRoles) {
            const controller = new AbortController();
            await request(
                role,
                {
                    url: 'https://example.invalid',
                    model: 'fixture',
                    timeout: 3,
                    retries: 0,
                    toolMode,
                    template: sample,
                },
                '',
                {},
                controller.signal
            );
            const frame = records.at(-1),
                sent = JSON.stringify(frame);
            assert.ok(sent.includes(source.prompts[role]));
            assert.doesNotMatch(sent, /武魂|魂师|斗罗|魂力|魂环|斗铠|playerSkills|soulSkills|原著线/);
            if (toolMode === 'required') {
                assert.equal(frame.tool_choice, 'required');
                const fn = frame.tools.find((x) => x.function.name === 'kmiao_reply').function;
                assert.ok(fn.parameters.properties.game_content);
            }
        }
    const spec = channelFrame('delta', 'required', '测试', {}, { template: { base: 'douluo' } });
    assert.match(JSON.stringify(spec.messages), /soulRings/);
    const json = JSON.stringify({ changes: [], soulRings: [{}] });
    assert.equal(channelResult('delta', 'json', { content: json }, sample).soulRings, undefined);
});
test('未经本楼引文支持的附加栏目不会成为记忆，房号更改只更新同一个栏目', () => {
    const ctx = make(),
        rt = cardRuntime(
            () => ctx,
            () => '',
            {}
        ).use();
    const receipt = (id, n) => {
        const quote = '办好入住，房号' + n + '。';
        const raw = {
            changes: [{ type: '主角', name: '主角', field: '武魂', value: '无', quote }],
            extras: [
                { group: '住宿', name: '房号', value: n, quote },
                { group: '仓储', name: '包裹', value: 4, quote: '这句话不存在' },
            ],
        };
        const delta = stateResult(raw, segments(quote), {}, [], { excludedFields: rt.excludedFields });
        assert.equal(delta.changes.length, 0);
        assert.equal(delta.extras.length, 1);
        return { id, delta };
    };
    const sheets = projectSheets([receipt('aaa', 13), receipt('bbb', 24)]);
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].cells[0].value, 24);
});
test('模板编辑器转义所有自定义文本，普通人物和主角不默认展示修炼分类', () => {
    const ctx = make();
    const t = parseTemplate({ ...source, name: '"><img src=x>', prompts: { recall: '</textarea><img>' } });
    const markup = templatePanel(ctx, { template: () => t });
    assert.doesNotMatch(markup, /<img|<script/);
    assert.match(markup, /&lt;img/);
    const item = { field: '能力', value: '维修' };
    assert.match(stateHtml([{ ...item, type: '主角', name: '主角' }], '主角', '小满', 'generic'), /能力与装备/);
    assert.match(
        personSheet({ name: '罗云', items: [item], presence: '是' }, null, null, [], 'generic'),
        /能力与装备/
    );
});
