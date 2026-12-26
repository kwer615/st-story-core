// Every remote result is only a suggestion for the recall menu. The source
// paragraph is still verified locally before any event enters the story.
import { retries } from './retry.js';
function serviceOptions(config, role) {
    const options = {};
    for (const suffix of ['Url', 'Model', 'Key', 'Timeout', 'Retries']) {
        const name = role + suffix;
        if (config[name] != null) options[name] = config[name];
    }
    return options;
}
const budget = (seconds, count) => 1000 * (seconds + (seconds + 5) * count);
// Document IDs are available even when an older server reports only the
// number of indexed rows. Only the owner of the SQLite cache knows its hits.
function materialReport(result, documents) {
    const { stats, report } = result;
    if (!Number.isInteger(stats?.indexed) || typeof report !== 'string') return report;
    const ready = '向量 ' + stats.indexed + '/' + documents.length;
    if (!report.startsWith(ready)) return report;
    const quotes = documents.reduce((n, item) => n + Number(item.id.startsWith('P')), 0);
    const kinds = [
        quotes < documents.length && '事件 ' + (documents.length - quotes),
        quotes && '原句 ' + quotes,
    ].filter(Boolean);
    const { vectorReused, vectorAdded, vectorDuplicates } = stats;
    const cache = Number.isInteger(vectorReused) && Number.isInteger(vectorAdded)
        ? '，复用 ' + vectorReused + '、新算 ' + vectorAdded + (vectorDuplicates ? '、同文 ' + vectorDuplicates : '')
        : '';
    return ready + '（' + kinds.join('、') + cache + '）' + report.slice(ready.length);
}
export function searchClient(post, notify) {
    let warming, preparedScope, latest;
    const prepared = new Map();
    const cancel = () => {
        latest = undefined;
        warming?.abort();
        warming = undefined;
        prepared.clear();
        preparedScope = undefined;
    };
    async function warm(options, pending, evidence) {
        if (warming || !pending.length) return;
        const ctl = (warming = new AbortController());
        let resume;
        try {
            let size = 32;
            for (let i = 0; i < pending.length; ) {
                ctl.signal.throwIfAborted();
                const batch = pending.slice(i, i + size);
                const documents = evidence ? evidence.liveBatch(batch) : batch;
                if (!documents.length) {
                    i += batch.length;
                    continue;
                }
                const result = await post(
                    {
                        scope: options.scope,
                        key: options.key,
                        ...serviceOptions(options, 'vector'),
                        vector: true,
                        warm: true,
                        documents,
                    },
                    AbortSignal.any([
                        ctl.signal,
                        AbortSignal.timeout(
                            Math.min(2147483647, 4000 + budget(options.vectorTimeout || 30, options.vectorRetries))
                        ),
                    ])
                );
                if (result.stats?.indexed !== documents.length) {
                    // Keep progress after slow large batches. Never retry authentication or rate errors.
                    if (size > 8 && result.report?.includes('超时')) {
                        size /= 2;
                        continue;
                    }
                    throw Error();
                }
                ctl.signal.throwIfAborted();
                if (evidence) for (const { id, text } of documents) prepared.set(id, text);
                i += batch.length;
                notify('记忆向量索引 · 已处理 ' + i + ' / ' + pending.length + ' 条');
                // A new snapshot supersedes unsent pages. Keep completed
                // ids, then diff once against the most recent branch.
                if (latest && evidence) break;
            }
            if (warming === ctl) resume = latest;
        } catch {
            if (!ctl.signal.aborted) notify('旧记忆索引暂缓，下一轮续建');
        } finally {
            if (warming === ctl) {
                warming = undefined;
                latest = undefined;
            }
        }
        if (resume) return prepare(...resume);
    }
    // Warm only verified excerpts in an enabled chat. Preparing or cancelling
    // this optional work never blocks a normal search or queues a chat request.
    function prepare(config, scope, evidence) {
        if (!config.vector) {
            cancel();
            return;
        }
        if (!evidence || scope !== evidence.scope || (!config.key && !config.vectorKey && !config.vectorUrl)) return;
        const identity = JSON.stringify([scope, config.vectorUrl, config.vectorModel]);
        if (preparedScope !== undefined && preparedScope !== identity) cancel();
        preparedScope = identity;
        if (warming) {
            latest = [config, scope, evidence];
            return;
        }
        const current = new Set(evidence.rows.map((row) => row.id));
        for (const id of prepared.keys()) if (!current.has(id)) prepared.delete(id);
        const todo = evidence.rows
            .filter((r) => prepared.get(r.id) !== r.label)
            .map((r) => ({ id: r.id, text: r.label }));
        return warm(
            {
                scope,
                key: config.key,
                ...serviceOptions(config, 'vector'),
                vectorRetries: retries(config.vectorRetries),
            },
            todo,
            evidence
        );
    }
    async function find(config, key, scope, query, ranked, run, source = 'memory') {
        const novel = source === 'novel';
        const vector = config?.vector === true,
            rerank = config?.rerank === true;
        if (!vector) cancel();
        if (!(vector || rerank) || !ranked.length || !query.trim()) return {};
        key ??= config.key;
        if (
            !key &&
            ((vector && !config.vectorUrl && !config.vectorKey) || (rerank && !config.rerankUrl && !config.rerankKey))
        )
            return { report: '未填检索密钥，使用本地检索' };
        const documents = (vector ? ranked : ranked.slice(0, 24)).map(({ row }) => ({
            id: row.id,
            text: row.label.slice(0, 640),
        }));
        const vectorRetries = vector ? retries(config.vectorRetries) : 0,
            rerankRetries = rerank ? retries(config.rerankRetries) : 0;
        const ms =
            2000 +
            (vector ? budget(config.vectorTimeout || 10, vectorRetries) : 0) +
            (rerank ? budget(config.rerankTimeout || 7, rerankRetries) : 0);
        const options = {
            scope,
            key,
            ...(novel ? { source } : {}),
            ...(vector ? serviceOptions(config, 'vector') : {}),
            ...(rerank ? serviceOptions(config, 'rerank') : {}),
            query: query.slice(0, 2000),
            vector,
            rerank,
            documents,
            vectorRetries,
            rerankRetries,
        };
        try {
            const result = await run(async (signal, row) => {
                const result = await post(
                    options,
                    AbortSignal.any([signal, AbortSignal.timeout(Math.min(2147483647, ms))])
                );
                const report = novel ? result.report : materialReport(result, documents);
                row.channel = report;
                return { ...result, report };
            });
            if (novel) return result;
            if (!warming && !result.pending?.length && result.stats?.indexed === documents.length) notify('');
            if (vector && result.pending?.length) {
                const wanted = new Set(result.pending);
                // Excerpts have their own live validation during prepare().
                // Never resend them here from a stale foreground snapshot.
                void warm(
                    options,
                    documents.filter((d) => d.id.startsWith('E') && wanted.has(d.id))
                );
            }
            return result;
        } catch (e) {
            if (e.name === 'AbortError') throw e;
            return { report: '检索服务不可用，使用本地检索' };
        }
    }
    return { find, cancel, prepare };
}
