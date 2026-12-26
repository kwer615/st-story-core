import { issue } from './channel-issues.js';
import { effectiveMode } from './preset-channel.js';
import { readChannelResponse, filteredError } from './channel-response.js';
import { endpointUrl, schemeTimeout } from './schemes.js';
import { repeatRequest, retryAfter } from './retry.js';
import { channelFrame, channelMode, channelResult } from './kcat.js';
import { taskPrompt } from './task-prompts.js';

export function supportsPG(model) {
    return /^playground-gemini-(?:helium|4-(?:hydrogen|neon))$/.test(model);
}
export function minimumPG(data) {
    if (!supportsPG(data?.model)) return false;
    data.reasoning_effort = 'none';
    data.include_reasoning = false;
    const extra = { google: { thinking_config: { include_thoughts: false, thinking_budget: 0 } } };
    if (data.chat_completion_source === 'custom') {
        // ST forwards provider metadata for Custom via its YAML/JSON body option.
        let params = {};
        if (data.custom_include_body?.trim()) {
            try {
                params = (globalThis.SillyTavern?.libs?.yaml?.parse ?? JSON.parse)(data.custom_include_body);
                if (Array.isArray(params))
                    params = Object.assign(
                        {},
                        ...params.filter((x) => x && typeof x === 'object' && !Array.isArray(x))
                    );
            } catch {
                return false;
            }
            if (!params || typeof params !== 'object' || Array.isArray(params)) return false;
        }
        const google = params.extra_body?.google || {};
        data.custom_include_body = JSON.stringify({
            ...params,
            reasoning_effort: 'none',
            extra_body: {
                ...params.extra_body,
                google: { ...google, thinking_config: extra.google.thinking_config },
            },
        });
    } else data.extra_body = extra;
    return true;
}
export async function request(role, config, key, data, signal, report) {
    const url = new URL(endpointUrl(config.url, 'chat'));
    if (!config.model?.trim()) throw Error('没有选择模型');
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    const mode = effectiveMode(channelMode(config.toolMode), config);
    const body = {
        model: config.model,
        stream: mode !== 'json' && config.stream === true,
        ...channelFrame(role, mode, taskPrompt(role, config.template, data), data, config),
    };
    if (config.effort) body.reasoning_effort = config.effort;
    if (config.effort === 'none') minimumPG(body);
    const contents = JSON.stringify(body);
    return repeatRequest(
        () => send(url, headers, contents, role, mode, config, signal, report),
        config.retries,
        signal,
        report
    );
}
async function send(url, headers, contents, role, mode, config, signal, report) {
    const seconds = Number(config.timeout) || schemeTimeout.default;
    const timeout = AbortSignal.timeout(Math.min(schemeTimeout.max, Math.max(schemeTimeout.min, seconds)) * 1000);
    const deadline = AbortSignal.any([signal, timeout]);
    let r;
    try {
        r = await fetch(url, {
            method: 'POST',
            headers,
            body: contents,
            signal: deadline,
            redirect: 'error',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
        });
    } catch (error) {
        deadline.throwIfAborted();
        if (error instanceof TypeError) throw issue('network');
        throw error;
    }
    if (!r.ok) {
        const problem = await r.json().catch(() => null);
        deadline.throwIfAborted();
        const error = issue(filteredError(problem) ? 'blocked' : 'http', r.status);
        error.after = retryAfter(r.headers?.get?.('Retry-After'));
        throw error;
    }
    try {
        const reply = await readChannelResponse(r, deadline);
        deadline.throwIfAborted();
        return validateReply(reply, role, mode, config.template, r.status, report);
    } catch (error) {
        signal.throwIfAborted();
        if (timeout.aborted) throw issue('timeout', r.status);
        // HTTP success does not make a schema error a transient network error.
        if (error instanceof Error) error.http = r.status;
        throw error;
    }
}
function validateReply(reply, role, mode, template, http, report) {
    const choice = reply?.choices?.[0];
    if (['malformed_function_call', 'unexpected_tool_call'].includes(choice?.finish_reason))
        throw issue('invalidCall');
    const message = choice?.message;
    const usage = reply?.usage,
        reasoning = usage?.completion_tokens_details?.reasoning_tokens;
    if (['content_filter', 'safety'].includes(choice?.finish_reason)) throw issue('blocked');
    if (message?.refusal) throw issue('refused');
    if (choice?.finish_reason === 'length') {
        if (!String(message?.content || '').trim() && reasoning > 0 && reasoning === usage?.completion_tokens)
            throw issue('reasoning');
        throw issue('length');
    }
    if (!message || (!message.tool_calls?.length && !message.function_call && !String(message.content || '').trim()))
        throw issue('empty');
    const result = channelResult(role, mode, message, template);
    report?.({
        http,
        channel: message.tool_calls?.length || message.function_call ? 'K 猫' : 'JSON',
        ...(Number.isSafeInteger(reasoning) ? { reasoning } : {}),
    });
    return result;
}
