// Transport only. No partial event, state patch or story fragment ever reaches
// a writer. A complete response is normalized to a single OpenAI-style choice.
const call = (name, args) => ({ type: 'function', function: { name, arguments: args } });
function finish(reason) {
    const value = String(reason || '').toLowerCase();
    if (
        [
            'safety',
            'prohibited_content',
            'blocklist',
            'recitation',
            'spii',
            'content_filter',
            'image_safety',
        ].includes(value)
    )
        return 'content_filter';
    if (value === 'max_tokens' || value === 'max_output_tokens') return 'length';
    return value || undefined;
}
export function filteredError(problem) {
    const error = problem?.error ?? problem;
    return [error?.code, error?.type, error?.message, problem?.detail, typeof error === 'string' ? error : ''].some(
        (v) => typeof v === 'string' && /PROHIBITED_CONTENT|SAFETY|CONTENT_FILTER|内容策略拦截/i.test(v)
    );
}
function normalize(payload) {
    if (!payload) return payload;
    if (payload.error || payload.type === 'error') {
        if (filteredError(payload))
            throw Object.assign(Error('模型服务拦截了本次内容，未写入'), { transient: false });
        throw Object.assign(Error('接口返回错误，未收到模型结果'), { transient: false });
    }
    const candidate = payload.candidates?.[0];
    const parts = payload.responseContent?.parts ?? candidate?.content?.parts ?? payload.content;
    const choice = payload.choices?.[0];
    const reason = finish(
        payload.responseContent?.finishReason ??
            candidate?.finishReason ??
            payload.stop_reason ??
            choice?.finish_reason ??
            payload.promptFeedback?.blockReason
    );
    if (Array.isArray(parts)) {
        const calls = [],
            texts = [];
        for (const item of parts) {
            if (item?.functionCall) calls.push(call(item.functionCall.name, item.functionCall.args));
            else if (item?.type === 'tool_use') calls.push(call(item.name, item.input));
            else if (typeof item?.text === 'string' && !item.thought) texts.push(item.text);
        }
        if (calls.length || !choice) {
            return {
                choices: [
                    {
                        finish_reason: reason,
                        message: { content: texts.join(''), ...(calls.length ? { tool_calls: calls } : {}) },
                    },
                ],
                usage: payload.usage,
            };
        }
    }
    if (choice && reason && reason !== choice.finish_reason)
        return { ...payload, choices: [{ ...choice, finish_reason: reason }] };
    if (!choice && reason) return { choices: [{ finish_reason: reason, message: {} }] };
    return payload;
}

function collect() {
    let content = '',
        reason,
        usage,
        refusal,
        legacy;
    const calls = new Map();
    function append(index, fragment) {
        if (!Number.isSafeInteger(index) || index < 0) throw Error('无效的工具序号');
        const prev = calls.get(index) || { name: '', arguments: '' };
        const { name = '', arguments: args = '' } = fragment || {};
        if (name && name !== prev.name) prev.name += name;
        if (typeof args !== 'string') prev.arguments = JSON.stringify(args);
        else if (args) {
            // Some relays emit the entire accumulated object on every packet.
            const snapshot = prev.arguments && args.startsWith('{') && args.startsWith(prev.arguments);
            prev.arguments = snapshot ? args : prev.arguments + args;
        }
        calls.set(index, prev);
    }
    function add(raw) {
        if (raw?.error || raw?.type === 'error') return normalize(raw);
        if (raw.type === 'content_block_start' && raw.content_block?.type === 'tool_use') {
            const b = raw.content_block;
            append(raw.index, { name: b.name, arguments: Object.keys(b.input || {}).length ? b.input : '' });
            return;
        }
        if (raw.type === 'content_block_delta') {
            if (raw.delta?.type === 'input_json_delta') append(raw.index, { arguments: raw.delta.partial_json });
            if (raw.delta?.type === 'text_delta') content += raw.delta.text;
            return;
        }
        if (raw.type === 'message_delta') {
            reason = finish(raw.delta?.stop_reason) || reason;
            return;
        }
        const packet = normalize(raw);
        usage = packet.usage || usage;
        const choice = packet.choices?.find((c) => (c.index ?? 0) === 0);
        if (!choice) return;
        const more = choice.delta ?? choice.message ?? {};
        if (more.refusal) refusal = true;
        if (typeof more.content === 'string') content += more.content;
        if (more.function_call) {
            if (!legacy && calls.size) throw Error('工具返回格式错误');
            legacy = true;
            append(0, more.function_call);
        }
        if (more.tool_calls) {
            if (legacy || !Array.isArray(more.tool_calls)) throw Error('工具返回格式错误');
            for (const [i, entry] of more.tool_calls.entries()) append(entry.index ?? i, entry.function);
        }
        if (
            choice.finish_reason &&
            !['content_filter', 'length', 'malformed_function_call', 'unexpected_tool_call'].includes(reason)
        )
            reason = finish(choice.finish_reason);
    }
    function result(done) {
        if (!done && !reason) throw Error('上游连接中断，工具回复未结束，未写入');
        const message = { content, refusal };
        if (calls.size) message.tool_calls = [...calls.values()].map((f) => call(f.name, f.arguments));
        return { choices: [{ message, finish_reason: reason }], usage };
    }
    return { add, result };
}

async function readEvents(body, signal) {
    const reader = body.getReader(),
        decoder = new TextDecoder(),
        acc = collect();
    let buffer = '',
        pending = [],
        done = false;
    const abort = () => {
        void reader.cancel(signal.reason).catch(() => {});
    };
    signal.addEventListener('abort', abort, { once: true });
    function emit() {
        if (!pending.length) return;
        const data = pending.join('\n').trim();
        pending = [];
        if (data === '[DONE]') {
            done = true;
            return;
        }
        if (data) acc.add(JSON.parse(data));
    }
    function consume(line) {
        if (!line) emit();
        else if (line.startsWith('data:')) pending.push(line.slice(5).replace(/^ /, ''));
    }
    try {
        while (!done) {
            signal.throwIfAborted();
            const chunk = await reader.read();
            signal.throwIfAborted();
            buffer += decoder.decode(chunk.value, { stream: !chunk.done });
            let start = 0;
            while (!done) {
                const at = buffer.indexOf('\n', start);
                if (at === -1) break;
                consume(buffer.slice(start, at).replace(/\r$/, ''));
                start = at + 1;
            }
            buffer = buffer.slice(start);
            if (chunk.done) {
                if (buffer && !done) consume(buffer.replace(/\r$/, ''));
                if (!done) emit();
                break;
            }
        }
        return acc.result(done);
    } finally {
        signal.removeEventListener('abort', abort);
        void reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}
export async function readChannelResponse(response, signal) {
    if (response.headers?.get?.('content-type')?.toLowerCase().includes('text/event-stream')) {
        return readEvents(response.body, signal);
    }
    return normalize(await response.json());
}
