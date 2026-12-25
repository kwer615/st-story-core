import { taskDefinition } from './channel-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from '../lib/models.js';
import { channelFrame, channelResult } from '../lib/kcat.js';
const payloads = {
    recall: { picks: [{ id: 'E4-1' }] },
    memory: { events: [] },
    delta: { changes: [] },
    world: { people: [], developments: [] },
};
const tool = (args, name = 'kmiao_reply') => ({
    type: 'function',
    id: 'submit',
    function: { name, arguments: JSON.stringify(args) },
});
for (const [role, result] of Object.entries(payloads)) {
    test(role + ' uses 预设 K猫 context and exactly one submission in one request', async (t) => {
        const saved = globalThis.fetch;
        t.after(() => {
            globalThis.fetch = saved;
        });
        const data = { query: '问旧事', parts: [{ id: 1, text: '画舫到了。' }], earlier: [{ title: '起航' }] };
        let count = 0;
        globalThis.fetch = async (_, options) => {
            count++;
            const frame = JSON.parse(options.body);
            assert.equal(frame.tool_choice, 'required');
            assert.deepEqual(
                frame.tools.map((r) => r.function.name),
                ['kmiao_reply', 'context']
            );
            const props = frame.tools[0].function.parameters.properties;
            assert.equal(props.game_content.type, 'string');
            assert.deepEqual(taskDefinition(frame).required, Object.keys(result));
            assert.equal(props.think_nya.type, 'string');
            assert.deepEqual(
                frame.messages.map((x) => x.role),
                ['system', 'user', 'assistant', 'assistant', 'tool', 'assistant', 'assistant', 'tool']
            );
            for (const [index, query] of [
                [3, 'init_world'],
                [6, 'sync'],
            ]) {
                const [call] = frame.messages[index].tool_calls,
                    answer = frame.messages[index + 1];
                assert.equal(answer.tool_call_id, call.id);
                assert.equal(call.function.name, 'context');
                assert.equal(JSON.parse(call.function.arguments).query, query);
            }
            const { mode, status, user_input, ...rest } = JSON.parse(frame.messages.at(-1).content);
            assert.equal(mode, 'theater');
            assert.ok(status);
            assert.deepEqual({ query: user_input, ...rest }, data);
            assert.ok(frame.messages[4].content.includes(Object.keys(result)[0]));
            return Response.json({
                choices: [
                    {
                        finish_reason: 'tool_calls',
                        message: {
                            content: null,
                            tool_calls: [
                                tool({
                                    think_nya: '',
                                    game_content: JSON.stringify({ ...result, think_nya: 'discard', foreign: 1 }),
                                }),
                            ],
                        },
                    },
                ],
            });
        };
        const out = await request(
            role,
            { model: 'fixture', url: 'https://example.invalid' },
            '',
            data,
            new AbortController().signal
        );
        assert.deepEqual(out, result);
        assert.equal(count, 1);
    });
}
test('Forced channel rejects text, context, mixed calls, missing and wrong-task payloads', () => {
    const valid = tool({ game_content: payloads.memory });
    for (const message of [
        { content: JSON.stringify(payloads.memory) },
        { tool_calls: [tool({ query: 'sync' }, 'context')] },
        { tool_calls: [valid, valid] },
        { function_call: valid.function, tool_calls: [valid] },
        { tool_calls: [tool({ events: [] })] },
        { tool_calls: [tool({ game_content: payloads.recall })] },
        { tool_calls: [tool({ game_content: { events: null } })] },
        { tool_calls: [tool({ game_content: '{' })] },
    ])
        assert.throws(() => channelResult('memory', 'required', message));
});
test('Auto accepts JSON or a wrapped result, plain JSON sends no tools', () => {
    const json = JSON.stringify(payloads.memory);
    for (const content of [json, JSON.stringify({ game_content: json })])
        assert.deepEqual(channelResult('memory', 'auto', { content }), payloads.memory);
    assert.equal(channelFrame('memory', 'auto', 'rules', {}).tool_choice, 'auto');
    const direct = channelFrame('memory', 'json', 'rules', { parts: [] });
    assert.deepEqual(Object.keys(direct), ['messages']);
    assert.deepEqual(channelResult('memory', 'json', { content: json }), payloads.memory);
    const call = tool({ game_content: json });
    assert.deepEqual(channelResult('memory', 'required', { function_call: call.function }), payloads.memory);
});
test('Indexed inventories and descriptions survive constrained tool schemas', () => {
    const raw = {
        changes: [],
        itemScope: '{"舟子":{"1":"临时"}}',
        itemNotes: '{"1":"票据"}',
        inventory: [{ owner: '舟子', consume: '{"2":3}' }],
    };
    const value = channelResult('delta', 'required', { tool_calls: [tool({ game_content: JSON.stringify(raw) })] });
    assert.deepEqual(value.inventory[0].consume, { 2: 3 });
    assert.equal(value.itemScope.舟子[1], '临时');
    assert.equal(value.itemNotes[1], '票据');
});
test('A truncated or filtered submission cannot commit a partial turn', async (t) => {
    const saved = globalThis.fetch;
    t.after(() => {
        globalThis.fetch = saved;
    });
    for (const finish_reason of ['length', 'content_filter']) {
        globalThis.fetch = async () =>
            Response.json({
                choices: [
                    {
                        finish_reason,
                        message: {
                            tool_calls: [tool({ game_content: payloads.memory })],
                        },
                    },
                ],
            });
        await assert.rejects(
            request(
                'memory',
                { model: 'fixture', url: 'https://example.invalid' },
                '',
                {},
                new AbortController().signal
            ),
            /截断|拦截/
        );
    }
});
