import fs from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { defaultTemplate } from '../lib/card-template.js';
import {clientVersion} from '../lib/diagnostics.js';

const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw Error('请指定一个新目录');
const dest = resolve(process.argv[2]);
const front = 'public/scripts/extensions/third-party/st-story-core',
    back = 'plugins/st-story-core';
const json = (f) => JSON.parse(fs.readFileSync(join(root, f), 'utf8'));
const { name, type, version } = json('package.json');
assert.equal(version, json('manifest.json').version);
assert.equal(version, clientVersion);
assert.deepEqual(json('templates/通用.json'), defaultTemplate('generic'));
fs.mkdirSync(dest);
function copy(file, base = '') {
    const path = join(root, file),
        to = join(dest, base, file);
    if (!fs.lstatSync(path).isFile()) throw Error('不是常规文件 ' + file);
    fs.mkdirSync(dirname(to), { recursive: true });
    fs.copyFileSync(path, to, fs.constants.COPYFILE_EXCL);
}
// Only ship the live module graph. Reference readers and their scene data
// are compiled into the owning character, never installed by this package.
const reachable = new Set();
function walk(file) {
    if (reachable.has(file)) return;
    reachable.add(file);
    const text = fs.readFileSync(join(root,file),'utf8');
    for(const [,name] of text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"](\.\/(?:lib\/)?[a-z][a-z0-9-]*\.js)['"]/gu)) {
        const child = join(dirname(file),name).replaceAll('\\','/');
        if(child.startsWith('lib/')) walk(child);
    }
}
walk('index.js');
walk('lib/local-worker.js');
const lib = fs
    .readdirSync(join(root, 'lib'))
    .filter((f) => reachable.has('lib/'+f))
    .map((f) => 'lib/' + f);
for (const f of [
    'index.js',
    'style.css',
    'manifest.json',
    'capability-contract.json',
    'package.json',
    'assets/cat.png',
    'vendor/sha256/sha256.js',
    'vendor/sha256/LICENSE.txt',
    ...['sqlite3.js','sqlite3.wasm','sqlite3-opfs-async-proxy.js','LICENSE.md','ORIGIN.md'].map(f=>'vendor/sqlite/'+f),
    ...lib,
])
    copy(f, front);
for (const file of [
    'lib/schemes.js',
    'lib/story-store.js',
    'lib/archive-format.js',
    'lib/archive-service.js',
    'server/archive.mjs',
    'server/archive-worker.mjs',
    'vendor/sha256/sha256.js',
    'vendor/sha256/LICENSE.txt',
    'lib/novel-store.js',
    'lib/novel-query.js',
    'lib/provider-service.js',
    'lib/rank-service.js',
    'lib/id.js',
    'lib/avatar-url.js',
    'server/index.mjs',
    'server/novel-worker.mjs',
    'server/novels.mjs',
    'server/retrieval.mjs',
    'server/store.mjs',
])
    copy(file, back);
fs.writeFileSync(
    join(dest, back, 'package.json'),
    JSON.stringify({ name, type, version, private: true, main: 'server/index.mjs' }, null, 2) + '\n',
    { flag: 'wx' }
);
for (const f of ['README.md', 'templates/通用.json']) copy(f);
console.log('安装包目录已生成', dest);
