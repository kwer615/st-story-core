import {serverBackup} from './backup-client.js';
import {randomId} from './id.js';
import {localClient} from './local-client.js';

// Only an absent route is evidence that this host lacks the optional plugin.
// Never treat login errors, network outages or a failed write as a fresh install.
const missing = /Unsupported endpoint:\s*\/api\/plugins\/st-story-core\/read\b/i;
export async function detectStorage(post) {
    let response;
    try {
        response = await post('read', {scope:'0'.repeat(64)}, AbortSignal.timeout(6000));
    } catch (e) {
        if (missing.test(String(e?.message || e))) return 'local';
        throw Error('暂时连不上酒馆，未切换存档。请检查网络后刷新');
    }
    if ([401,403].includes(response.status)) throw Error('酒馆登录已过期，请重新登录');
    if ([404,405,501].includes(response.status)) return 'local';
    const text = await response.text();
    if (missing.test(text)) return 'local';
    if (response.ok) {
        try {
            if (Array.isArray(JSON.parse(text))) return 'server';
        } catch {}
    }
    throw Error('无法确定酒馆存档状态，未切换数据库。请检查服务端后刷新');
}

export function createStorage(context, config) {
    let choosing, local, closed = false;
    const post = (action, data, signal) => fetch('/api/plugins/st-story-core/' + action, {
        method:'POST', headers:context().getRequestHeaders(), body:JSON.stringify(data), signal,
    });
    async function choose() {
        const mode = config.storageMode || await detectStorage(post);
        const changed = config.storageMode !== mode || (mode === 'local' && !config.localDatabaseId);
        if (closed) throw new DOMException('扩展已关闭','AbortError');
        if (mode === 'local') {
            if (!globalThis.Worker || !globalThis.WebAssembly) throw Error('请使用支持 WebAssembly 和后台线程的浏览器');
            config.localDatabaseId ??= randomId().replaceAll('-', '');
            if (!/^[0-9a-f]{32}$/.test(config.localDatabaseId)) throw Error('本机存档标识无效，未打开数据库');
            local = localClient(config.localDatabaseId);
        }
        if (changed) {
            config.storageMode = mode;
            context().saveSettingsDebounced?.();
        }
        return local?.request || remote;
    }
    async function db(action, data, signal = AbortSignal.timeout(8000)) {
        if (closed) throw new DOMException('扩展已关闭','AbortError');
        if (typeof window === 'undefined') return remote(action,data,signal);
        choosing ??= choose().catch(e=>{choosing=undefined;throw e;});
        const request = await choosing;
        signal.throwIfAborted();
        return request(action,data,signal);
    }
    async function remote(action, data, signal = AbortSignal.timeout(8000)) {
        if(action==='backup')return serverBackup(context,data,signal);
        const res = await post(action, data, signal);
        if (res.status === 404 && (action === 'rebuild' || action === 'novels')) {
            const feature = action === 'novels' ? '原著库' : '重新总结';
            throw Error(
                '酒馆服务端还没加载「' +
                    feature +
                    '」。请重启酒馆服务，再刷新网页。若仍有提示，请核对书页之间的服务端插件。'
            );
        }
        if (!res.ok && action === 'novels') {
            const error = await res.json().catch(() => ({}));
            throw Error(error.error || '原著导入或读取失败');
        }
        if (!res.ok && action === 'models') {
            const data = await res.json().catch(() => ({}));
            throw Error(data.error || '拉取模型失败，请检查服务端插件');
        }
        if (!res.ok)
            throw Object.assign(
                Error(res.status === 409 ? '其他窗口已保存，请刷新后再试' : '酒馆 SQLite 暂时无法访问，已保留原存档，请检查服务端连接'),
                { status: res.status }
            );
        return res.json();
    }
    return {db,detect:()=>detectStorage(post),get driver(){return local?.driver||(local?'local':choosing?'server':'');},
        close(){closed=true;local?.close();}};
}
