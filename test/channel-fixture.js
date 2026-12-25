import assert from 'node:assert/strict';
import { presetTail } from '../lib/preset-tail.js';
// Inspect the task instructions the provider receives, never a private schema
// object reachable only from the test process.
export function taskDefinition(frame) {
    const source = frame.messages.find((m) => m.tool_call_id === 'call_init_context_00')?.content;
    const delimiter = '\n【game_content JSON Schema】\n';
    assert.ok(source?.includes(delimiter), '缺少副模型输出结构');
    const suffix = presetTail(frame);
    assert.ok(source.endsWith(suffix), '缺少预设原始尾段');
    return JSON.parse(source.slice(source.lastIndexOf(delimiter) + delimiter.length, -suffix.length));
}
