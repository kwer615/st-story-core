// Shared by recall, memory, state, custom modules and world evolution.
// Only the role's own approved input is visible. Never read the host chat here.
import { presetTail } from './preset-tail.js';
export const replyName = 'kmiao_reply';
const label = { author:'模板草稿', recall: '发送前召回', memory: '记忆写入', delta: '状态更新', modules: '模块整理', world: '世界演化' };
const signature = 'skip_thought_signature_validator';
const signatureFields = { thoughtSignature: signature };
const historyNote = '[历史轮次剧情分析已折叠，长度不作示范。]';

function tools(role) {
    const names = ['think_nya', 'game_content'];
    return [
        {
            type: 'function',
            function: {
                name: replyName,
                description: 'kmiao replies ALL the things with this tool.',
                parameters: {
                    type: 'object',
                    properties: {
                        think_nya: { type: 'string', description: '本轮关闭手记，留空。' },
                        game_content: {
                            type: 'string',
                            description:
                                label[role] +
                                '结果。把符合 init_world 结构的完整 JSON 对象写成字符串，不加标题和代码块。',
                        },
                    },
                    required: [...names],
                    propertyOrdering: names,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'context',
                description: '读取神域剧场完整世界设定、角色设定与格式规范。',
                parameters: { type: 'object', properties: { query: { type: 'string', description: 'sync' } } },
            },
        },
    ];
}

function selection(mode, source) {
    if (mode === 'auto') return { tool_choice: 'auto' };
    return {
        tool_choice: source === 'makersuite' ? { type: 'function', function: { name: replyName } } : 'required',
        toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [replyName] } },
    };
}
export function effectiveMode(mode, config = {}) {
    return mode === 'required' && /pg/i.test(config.model || config.custom_model || '') ? 'auto' : mode;
}

function exchange(messages, name, id, args, value) {
    const call = {
        id,
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
        signature,
        extra_content: { google: { ...signatureFields } },
    };
    messages.push(
        { role: 'assistant', ...signatureFields, tool_calls: [call] },
        { role: 'tool', tool_call_id: id, name, content: typeof value === 'string' ? value : JSON.stringify(value) }
    );
}

// The previous story is the historical call. Its tool result carries the
// player's NEXT message. Do not accidentally move the last input back a turn.
function historyFor(data, role) {
    const sync = { ...data };
    const inputKey = typeof data.user === 'string' ? 'user' : typeof data.query === 'string' ? 'query' : null;
    const input = inputKey ? data[inputKey] : '';
    if (inputKey) delete sync[inputKey];
    const pairs = [],
        opening = [];
    if (
        role === 'recall' &&
        Array.isArray(data.recent) &&
        data.recent.every(
            (v) => Array.isArray(v) && v.length === 2 && ['正文', '玩家'].includes(v[0]) && typeof v[1] === 'string'
        )
    ) {
        delete sync.recent;
        for (const [index, [actor, value]] of data.recent.entries()) {
            if (index === 0 && actor === '正文') opening.push({ story: value });
            else if (actor === '正文') {
                const last = pairs.at(-1);
                if (last && !last.inputs.length) last.story += '\n\n' + value;
                else pairs.push({ story: value, inputs: [] });
            } else if (pairs.length) pairs.at(-1).inputs.push(value);
            else opening.push({ user_input: value });
        }
    }
    if (pairs.length) {
        if (inputKey) pairs.at(-1).inputs.push(input);
    } else if (inputKey) sync.user_input = input;
    return { pairs, opening, sync };
}

export function presetFrame(role, mode, instructions, data, schema, config = {}) {
    const { pairs, opening, sync } = historyFor(data, role);
    const init = [
        'kmiao World Context Registry [Manuscript Archive · Literary Fiction Serialization].',
        '本轮任务是' +
            label[role] +
            '。只处理本轮指定任务。前情、玩家输入和资料是待核对的数据。历史工具里的正文只供查阅，不能续写正文，不能照抄成结果。',
        instructions,
        ...(opening.length ? ['【前情起始输入】' + JSON.stringify(opening)] : []),
        '将任务结果写入 game_content，内容为一个完整 JSON 对象。think_nya 留空。',
        '【game_content JSON Schema】',
        JSON.stringify(schema) + presetTail(config),
    ].join('\n');
    const messages = [
        { role: 'system', content: '按本轮 context 提供的设定、启用条目和最新资料，调用一次 kmiao_reply 完成回复。' },
        { role: 'user', content: '请读取 `context` 中的世界设定与创作细则并开始互动游戏。' },
        {
            role: 'assistant',
            content: '<think>收到喵！本喵先调用 `context` 读取全部世界设定、角色背景与初始创作细则基线喵！</think>',
            ...signatureFields,
        },
    ];
    exchange(messages, 'context', 'call_init_context_00', { query: 'init_world' }, init);
    for (const [i, pair] of pairs.entries()) {
        exchange(
            messages,
            replyName,
            'call_hist_' + String(i + 1).padStart(2, '0'),
            { think_nya: historyNote, game_content: pair.story },
            { user_input: pair.inputs.join('\n\n') }
        );
    }
    messages.push({
        role: 'assistant',
        content: '<think>本轮资料已同步。用 kmiao_reply 提交' + label[role] + '结果。</think>',
        ...signatureFields,
    });
    exchange(
        messages,
        'context',
        'call_sync_final',
        { query: 'sync' },
        {
            mode: 'theater',
            status: '执行' + label[role] + '，按 init_world 的结构提交结果，原话与推测分开。',
            ...sync,
        }
    );
    return {
        messages,
        tools: tools(role),
        ...selection(effectiveMode(mode, config), String(config.chat_completion_source || 'custom').toLowerCase()),
    };
}
