import {localArchive} from './local-archive.js';
import sha256 from '../vendor/sha256/sha256.js';
import {randomId} from './id.js';
import {openLocal} from './sqlite-browser.js';
import {storyStore} from './story-store.js';
import {novelStore} from './novel-store.js';
import {listModels, preferences} from './provider-service.js';
import {retrieve} from './rank-service.js';

const tasks = new Map();
let opening, archive;
const story = (run, write, job) => run('story.sqlite', write, db => job(storyStore(db)));
const novels = (run, write, job) => run('novels.sqlite', write, db => job(novelStore(db, randomId)));

// Vector cache lookups are batched. Release the file before a slow model call.
function vectors(run) {
    let hits;
    return {
        async loadVectors(scope, model, rows) {
            hits = await story(run, false, store => {
                const cache = new Map();
                for (const {hash} of rows) {
                    if (cache.has(hash)) continue;
                    const v = store.vector(scope, model, hash);
                    if (v) cache.set(hash, v);
                }
                return cache;
            });
        },
        vector: (scope, model, hash) => hits.get(hash),
        clearVectors: (...args) => story(run, true, store => store.clearVectors(...args)),
        saveVectors: (...args) => args[2].length && story(run, true, store => store.saveVectors(...args)),
    };
}

async function dispatch(run, action, data, signal) {
    switch (action) {
        case 'read':
            return story(run, false, store => store.read(data.scope));
        case 'write':
        case 'rebuild':
            return story(run, true, store => store.write(data, action === 'rebuild'));
        case 'modules':
            return story(run, true, store => store.modules(data));
        case 'secrets':
        case 'avatars':
            return story(run, data.action !== 'list', store => preferences(store, action, data));
        case 'library': {
            const write = data.items !== undefined;
            const result = await story(run, write, store => store.library(data));
            if (!write) result.books = await novels(run, false, store => store.books(data.scope));
            return result;
        }
        case 'novels':
            return novels(run, ['import','delete'].includes(data.action), store => store.run(data));
        case 'models': {
            const secrets = data.schemeId && !data.key ? await story(run, false, store => store.getSecrets()) : {};
            return listModels({getSecrets: () => secrets}, data, signal);
        }
        case 'retrieve':
            return retrieve(vectors(run), data, signal, undefined, sha256);
        default:
            throw Error('未知存档操作');
    }
}

function describe(error, action) {
    if (error.backupCode) return {backupCode:error.backupCode,message:error.message};
    if (error.message === 'conflict') return {status:409, message: action === 'novels'
        ? '原著已在其他窗口变更，请重新打开剧情页' : '其他窗口已保存，请刷新后再试'};
    if (error.name === 'QuotaExceededError') return {message:'本机存储空间不足，请腾出空间后重试'};
    if (error.upstream) return {message:'模型接口返回 HTTP ' + error.upstream};
    if (error.name === 'TimeoutError') return {message:'请求超时，请检查地址和网络'};
    if (action === 'models') return {message:error instanceof SyntaxError ? '接口未返回模型列表'
        : '直连失败，请检查接口地址和网络。接口限制跨域时可在方案里选择酒馆转发。'};
    if (action === 'novels' && error instanceof TypeError) return {message:error.message};
    return {message:'本机 SQLite 读写失败，请检查浏览器存储权限和剩余空间'};
}

self.onmessage = async ({data: {id, cancel, account, driver, action, data}}) => {
    if (cancel) return tasks.get(id)?.abort();
    const controller = new AbortController();
    tasks.set(id, controller);
    try {
        if (!opening) {
            const canUseFiles = navigator.locks && navigator.storage?.getDirectory &&
                self.FileSystemFileHandle && 'createSyncAccessHandle' in FileSystemFileHandle.prototype;
            const backend = driver || (canUseFiles ? 'opfs' : 'images');
            if (!driver) self.postMessage({backend});
            opening = openLocal(account, backend);
        }
        const access = await opening;
        const run = (file, write, job) => access(file, write, db => {
            controller.signal.throwIfAborted();
            return job(db);
        });
        const result = action === 'backup'
            ? await (archive ??= localArchive(account,access))(data)
            : await dispatch(run, action, data, controller.signal);
        self.postMessage({id, result});
    } catch (error) {
        if (!controller.signal.aborted) self.postMessage({id, error:describe(error, action)});
    } finally {
        tasks.delete(id);
    }
};
