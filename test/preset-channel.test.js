import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from '../lib/models.js';
import { channelFrame } from '../lib/kcat.js';
const base = { url: 'https://mock.invalid/v1', model: 'fixture', toolMode: 'required', stream: true, retries: 0 };
const value = {
    events: [{ quote: '白色“颈圈”\\布\n铃铛🔔', part: 1 }],
    lookback: [{ part: 1, quote: '旧胸针', search: '花朵' }],
};
const payload = { think_nya: '界面附注不写入', game_content: JSON.stringify(value) };
const args = JSON.stringify(payload);
function stub(t, reply) {
    let captured;
    t.mock.method(globalThis, 'fetch', async (_, options) => {
        captured = JSON.parse(options.body);
        return reply();
    });
    return async (config = {}, signal = new AbortController().signal) => {
        const data = await request(
            'memory',
            { ...base, ...config },
            '',
            { parts: [], user: '我要检查车票。' },
            signal
        );
        return { data, captured };
    };
}
function sse(parts, done = true) {
    const bytes = new TextEncoder().encode(
        ': ping\r\n\r\n' +
            parts.map((v) => 'data: ' + JSON.stringify(v) + '\r\n\r\n').join('') +
            (done ? 'data: [DONE]\n\n' : '')
    );
    let at = 0;
    return new Response(
        new ReadableStream({
            pull(c) {
                if (at === bytes.length) c.close();
                else {
                    const end = Math.min(at + 7, bytes.length);
                    c.enqueue(bytes.slice(at, end));
                    at = end;
                }
            },
        }),
        { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }
    );
}
function delta(name, chunk, finish_reason = null, index = 0) {
    return {
        choices: [
            { index: 0, delta: { tool_calls: [{ index, function: { name, arguments: chunk } }] }, finish_reason },
        ],
    };
}
test('同一份玩家输入在历史和同步里只出现一次，连续角色的回答都保留', () => {
    const recent = [
        ['玩家', '开门'],
        ['正文', '甲回头。'],
        ['正文', '乙走近。'],
        ['玩家', '去前台。'],
        ['正文', '桌上有钥匙。'],
    ];
    const x = channelFrame('recall', 'required', '规则', { recent, query: '我看向门外。', directory: ['试验'] });
    const tools = x.messages.filter((m) => m.role === 'tool');
    assert.deepEqual(
        tools.map((m) => m.tool_call_id),
        ['call_init_context_00', 'call_hist_01', 'call_hist_02', 'call_sync_final']
    );
    assert.ok(tools[0].content.includes('开门'));
    assert.equal(JSON.parse(tools[1].content).user_input, '去前台。');
    assert.equal(JSON.parse(tools[2].content).user_input, '我看向门外。');
    assert.ok(!JSON.parse(tools.at(-1).content).user_input);
    for (const [, s] of [...recent, ['玩家', '我看向门外。']]) assert.equal(JSON.stringify(x).split(s).length - 1, 1);
});
test('流式工具参数分包、半个转义、半个汉字、末尾用量包，完整解析一次', async (t) => {
    const send = stub(t, () =>
        sse([
            delta('kmiao_', args.slice(0, 14)),
            delta('reply', args.slice(14, 27)),
            delta(undefined, args.slice(27), 'tool_calls'),
            { usage: { completion_tokens: 74 }, choices: [] },
        ])
    );
    const { data, captured } = await send();
    assert.equal(captured.stream, true);
    assert.deepEqual(data, value);
    assert.equal(captured.messages.at(-1).tool_call_id, 'call_sync_final');
});
test('服务端整包响应与流式请求同时兼容，保留预设自动渠道选择', async (t) => {
    const send = stub(t, () =>
        Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] })
    );
    const { data, captured } = await send({ model: 'pg-test' });
    assert.equal(captured.tool_choice, 'auto');
    assert.equal(captured.toolConfig, undefined);
    assert.deepEqual(data, value);
});
for (const [kind, body] of [
    ['Google', { responseContent: { parts: [{ functionCall: { name: 'kmiao_reply', args: payload } }] } }],
    [
        'Google candidate',
        {
            candidates: [
                { finishReason: 'STOP', content: { parts: [{ functionCall: { name: 'reply', args: payload } }] } },
            ],
        },
    ],
    ['Anthropic', { content: [{ type: 'tool_use', name: 'kmiao_reply', input: payload }], stop_reason: 'tool_use' }],
    ['旧版 function_call', { choices: [{ message: { function_call: { name: 'kmiao_reply', arguments: args } } }] }],
])
    test(kind + ' 完整返回只保留任务结果', async (t) => {
        const send = stub(t, () => Response.json(body));
        assert.deepEqual((await send({ stream: false })).data, value);
    });
for (const [label, chunks, done, rule] of [
    ['断开时已有合法 JSON 也不能当作成功', [delta('kmiao_reply', args)], false, /中断|未结束/],
    ['上游截断', [delta('kmiao_reply', args, 'length')], true, /截断/],
    ['工具返回两次', [delta('kmiao_reply', args), delta('kmiao_reply', args, 'tool_calls', 1)], true, /多个/],
    ['响应最后一包报错', [delta('kmiao_reply', args), { error: { type: 'service_error' } }], true, /接口返回错误/],
    ['只返回部分参数', [delta('kmiao_reply', args.slice(0, -2), 'tool_calls')], true, /有效 JSON/],
    ['未提交指定工具', [delta('context', args, 'tool_calls')], true, /未提交/],
])
    test(label, async (t) => {
        const send = stub(t, () => sse(chunks, done));
        await assert.rejects(send(), rule);
    });
test('累计快照不会重复上一包，自动模式的直接正文仅接收完整 JSON', async (t) => {
    const send = stub(t, () =>
        sse([delta('kmiao_reply', args.slice(0, 20)), delta('kmiao_reply', args, 'tool_calls')])
    );
    assert.deepEqual((await send()).data, value);
});
test('主动取消挂起的流立即退出且不保存', async (t) => {
    const ctl = new AbortController();
    const send = stub(
        t,
        () =>
            new Response(
                new ReadableStream({
                    start() {
                        setTimeout(() => ctl.abort(), 10);
                    },
                }),
                { headers: { 'content-type': 'text/event-stream' } }
            )
    );
    await assert.rejects(send({}, ctl.signal), { name: 'AbortError' });
});

test('SSE 明确拦截后不重试，也不接受前面完整的结果', async (t) => {
    let attempts = 0;
    const send = stub(t, () => {
        attempts++;
        return sse([delta('kmiao_reply', args), { error: { code: 'prohibited_content' } }]);
    });
    await assert.rejects(send({ retries: 1 }), /拦截/);
    assert.equal(attempts, 1);
});
for (const [reason, rule] of [
    ['MAX_TOKENS', /截断/],
    ['SAFETY', /拦截/],
    ['MALFORMED_FUNCTION_CALL', /工具调用/],
]) {
    test('完整参数不能覆盖渠道终止状态 ' + reason, async (t) => {
        const send = stub(t, () =>
            Response.json({
                responseContent: {
                    finishReason: reason,
                    parts: [{ functionCall: { name: 'kmiao_reply', args: payload } }],
                },
            })
        );
        await assert.rejects(send(), rule);
    });
}
test('流里混入另一种工具格式要保留失败，不拼接结果', async (t) => {
    const send = stub(t, () =>
        sse([
            delta('kmiao_reply', args),
            { choices: [{ delta: { function_call: { name: 'kmiao_reply', arguments: args } } }] },
        ])
    );
    await assert.rejects(send(), /格式/);
});
