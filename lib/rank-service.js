import { defaults, endpointUrl, validTimeout } from './schemes.js';

function wait(delay,signal) {
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},delay);
        function abort(){clearTimeout(timer);reject(signal.reason);}
        signal.addEventListener('abort',abort,{once:true});
    });
}
const windows = new Map();
// Both services share one rolling allowance, including background indexing.
export function reserve(key, now = Date.now()) {
    for (const [id, times] of windows) if (times.at(-1) <= now - 60000) windows.delete(id);
    const id = key,
        times = windows.get(id) || [];
    while (times.length && times[0] <= now - 60000) times.shift();
    if (times.length >= 100) return false;
    times.push(now);
    windows.set(id, times);
    return true;
}
async function postModel(route, data, key, signal, url) {
    const response = await fetch(url, {
        method: 'POST',
        redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal,
        headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    });
    if (!response.ok)
        throw Object.assign(Error('HTTP ' + response.status), {
            status: response.status,
            after: response.headers.get('Retry-After'),
        });
    return response.json();
}
function unitVector(values) {
    if (!Array.isArray(values) || !values.length || values.length > 8192 || !values.every(Number.isFinite))
        throw Error();
    const length = Math.sqrt(values.reduce((n, x) => n + x * x, 0));
    if (!Number.isFinite(length) || !length) throw Error();
    return Float32Array.from(values, (x) => x / length);
}
function ordered(rows, size, limit = size) {
    const seen = new Set();
    if (!Array.isArray(rows) || rows.length !== limit) throw Error();
    for (const { index } of rows) {
        if (!Number.isInteger(index) || index < 0 || index >= size || seen.has(index)) throw Error();
        seen.add(index);
    }
    return rows;
}
function merge(local, semantic) {
    const choices = new Set();
    for (let i = 0; i < Math.max(local.length, semantic.length) && choices.size < 24; i++) {
        if (semantic[i]) choices.add(semantic[i]);
        if (local[i]) choices.add(local[i]);
    }
    return [...choices].slice(0, 24);
}
function reason(e) {
    if(Number.isInteger(e?.status)&&e.status>=100&&e.status<=599)return 'HTTP '+e.status;
    if(/^HTTP [1-5]\d{2}$/.test(e?.message))return e.message;
    return e?.name==='TimeoutError'?'超时':'服务或返回格式异常';
}
export async function retrieve(store, body, signal = new AbortController().signal, call = postModel, hash) {
    const { scope, query, documents, vector, rerank, warm } = body || {};
    // A chapter window is already a shortlist. Score the entire batch including
    // new passages, and let the caller keep one winner per timeline entry.
    const novel = body?.source === 'novel' && !warm;
    const documentId = novel ? /^N\d+-\d+$/ : /^(?:E\d+-\d+|P[1-9]\d*-[1-9]\d*-\d+)$/;
    function service(role, active) {
        if (!active) return {};
        const base = defaults[role],
            custom = body[role + 'Url'];
        const url = endpointUrl(custom ?? base.url, role);
        const key = body[role + 'Key'] ?? body.key ?? '';
        const model = body[role + 'Model'] ?? base.model;
        const seconds = body[role + 'Timeout'];
        if (
            typeof key !== 'string' ||
            (!custom && !key.trim()) ||
            key.length > 4096 ||
            typeof model !== 'string' ||
            !model.trim() ||
            model.length > 512 ||
            (seconds != null && !validTimeout(seconds))
        )
            throw new TypeError('invalid service');
        return { key, url, model, ms: 1000 * (seconds ?? (warm ? 30 : base.timeout)) };
    }
    const vectorsApi = service('vector', vector === true),
        rankingApi = service('rerank', rerank === true && !warm);
    const embedding = vectorsApi.model,
        reranker = rankingApi.model;
    const cacheModel =
        vectorsApi.url === defaults.vector.url ? embedding : JSON.stringify([vectorsApi.url, embedding]);
    if (
        !/^[a-f0-9]{64}$/.test(scope || '') ||
        !(vector === true || rerank === true) ||
        (!warm && (typeof query !== 'string' || !query || query.length > 2000)) ||
        !Array.isArray(documents) ||
        !documents.length ||
        documents.length > (novel ? 24 : warm ? 32 : 50000) ||
        !documents.every(
            (d) =>
                typeof d?.id === 'string' &&
                documentId.test(d.id) &&
                typeof d.text === 'string' &&
                d.text.length > 0 &&
                d.text.length <= 640
        ) ||
        new Set(documents.map((d) => d.id)).size !== documents.length
    )
        throw new TypeError('invalid retrieval');
    const report = [],
        pending = [],
        stats = {};
    // One request budget per attempt. A repeat belongs to the failed
    // service only. Do not pay for a second embedding when ranking times out.
    const combined = !warm && vector === true && rerank === true;
    const budget = AbortSignal.timeout((vectorsApi.ms || 0) + (rankingApi.ms || 0));
    let repeated = false;
    async function request(route, data) {
        const embed = route === 'embeddings';
        const count = embed ? body.vectorRetries : body.rerankRetries;
        const limit = Number.isSafeInteger(count) && count > 0 ? count : 0;
        for (let attempt = 0; ; attempt++) {
            signal.throwIfAborted();
            const { key, url, ms: own } = embed ? vectorsApi : rankingApi;
            const deadline =
                repeated || body[embed ? 'vectorTimeout' : 'rerankTimeout'] != null
                    ? AbortSignal.any([signal, AbortSignal.timeout(own)])
                    : AbortSignal.any(
                          combined && embed ? [signal, budget, AbortSignal.timeout(own)] : [signal, budget]
                      );
            try {
                deadline.throwIfAborted();
                if (!reserve(hash(key))) throw Error('HTTP 429');
                const result = await call(route, data, key, deadline, url);
                deadline.throwIfAborted();
                return result;
            } catch (error) {
                signal.throwIfAborted();
                const transient =
                    error?.name === 'TimeoutError' ||
                    error instanceof TypeError ||
                    error instanceof SyntaxError ||
                    [408, 429, 500, 502, 503, 504].includes(error.status);
                if (!transient || attempt >= limit) throw error;
                const delay = Math.max(
                    Math.min(4000, 400 * 2 ** Math.min(attempt, 4)),
                    1000 * (Number(error.after) || 0)
                );
                if (delay > 5000) throw error;
                await wait(delay, signal);
                repeated = true;
                stats[route + 'Retries'] = attempt + 1;
            }
        }
    }
    let semantic = [];
    if (vector === true) {
        const start = Date.now();
        try {
            const rows = documents.map(d => ({ ...d, hash: hash(d.text) }));
            if (store.loadVectors) await store.loadVectors(scope, cacheModel, rows);
            const cache = new Map(),
                missing = new Map();
            for (const { hash: id, text } of rows) {
                if (cache.has(id) || missing.has(id)) continue;
                const v = store.vector(scope, cacheModel, id);
                if (v) cache.set(id, v);
                else missing.set(id, text);
            }
            // Keep the cold start bounded. The caller can warm further batches after recall.
            const unique = cache.size + missing.size;
            const batch = [...missing].slice(0, novel ? 24 : warm ? 32 : 7);
            const input = batch.map(([, text]) => text);
            if (!warm) input.unshift(query);
            if (input.length) {
                const { data } = await request('embeddings', { model: embedding, input });
                const vectors = ordered(data, input.length)
                    .sort((a, b) => a.index - b.index)
                    .map((row) => unitVector(row.embedding));
                if (vectors.some((v) => v.length !== vectors[0].length)) throw Error();
                const q = warm ? null : vectors.shift();
                if (q && [...cache.values()].some((v) => v.length !== q.length)) {
                    await store.clearVectors(scope, cacheModel);
                    cache.clear();
                }
                const pairs = batch.map(([id], i) => [id, vectors[i]]);
                await store.saveVectors(scope, cacheModel, pairs);
                for (const [id, v] of pairs) cache.set(id, v);
                if (q) {
                    const matches = [];
                    for (const row of rows) {
                        const v = cache.get(row.hash);
                        if (!v) {
                            pending.push(row.id);
                            continue;
                        }
                        let score = 0;
                        for (let i = 0; i < q.length; i++) score += v[i] * q[i];
                        matches.push({ id: row.id, score });
                    }
                    semantic = matches
                        .sort((a, b) => b.score - a.score)
                        .slice(0, 24)
                        .map((x) => x.id);
                }
            }
            stats.indexed = rows.length - pending.length;
            // These count unique material texts, never the query, HTTP
            // attempts or the potentially different number of source IDs.
            stats.vectorAdded = batch.length;
            stats.vectorReused = cache.size - batch.length;
            stats.vectorDuplicates = rows.length - unique;
            report.push('向量 ' + stats.indexed + '/' + rows.length);
        } catch (e) {
            signal.throwIfAborted();
            stats.vectorError=reason(e);
            report.push('向量' + stats.vectorError);
        }
        stats.vectorMs = Date.now() - start;
    }
    const local = documents.map((d) => d.id);
    const pool = merge(local, semantic);
    const mixed = pool.some((id) => id.startsWith('P')) || semantic.some((id) => id.startsWith('P'));
    let selected = semantic.slice(0, novel || mixed ? 24 : 8);
    if (!warm && rerank === true) {
        const start = Date.now();
        try {
            const texts = new Map(documents.map((d) => [d.id, d.text]));
            const count = novel || mixed ? pool.length : Math.min(pool.length, 8);
            const { results } = await request('rerank', {
                model: reranker,
                query,
                documents: pool.map((id) => texts.get(id)),
                top_n: count,
            });
            const rows = ordered(results, pool.length, count);
            if (!rows.every((r) => Number.isFinite(r.relevance_score))) throw Error();
            selected = rows.sort((a, b) => b.relevance_score - a.relevance_score).map((r) => pool[r.index]);
            stats.reranked = pool.length;
            report.push('重排 ' + pool.length + ' 条');
        } catch (e) {
            signal.throwIfAborted();
            stats.rerankError=reason(e);
            report.push('重排' + stats.rerankError);
        }
        stats.rerankMs = Date.now() - start;
    }
    for (const [op, title] of [
        ['embeddings', '向量'],
        ['rerank', '重排'],
    ])
        if (stats[op + 'Retries']) report.push(title + '重试 ' + stats[op + 'Retries'] + ' 次');
    if (mixed) {
        let events = 0,
            quotes = 0;
        selected = selected.filter((id) => (id.startsWith('P') ? ++quotes <= 4 : ++events <= 8));
    }
    return { selected, pending, stats, report: report.join(' · ') };
}
