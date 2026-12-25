import { lineage, memoryResult, segments } from '../lib/ledger.js';
import { createEngine } from '../lib/engine.js';
import { openStore } from '../server/store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Standalone offline integration test. The selector returns every P/U candidate,
// so this measures delivery and privacy labels, not a model's judgement.
const N = 1000;
let slot = '';
const chat = [{ mes: '序幕。' }];
const ctx = {
    name1: '穆青',
    name2: '山野集市',
    chatId: '构造长档',
    extensionSettings: {},
    getRequestHeaders: () => ({}),
    getWorldInfoNames: () => [],
    saveSettingsDebounced() {},
    setExtensionPrompt(k, v) {
        slot = v;
    },
    chat,
};
const user = '我心想，风筝线轴里藏着一封写给罗珊的信。';
const old = '梅安把铁盒放回抽屉，盒底刻着“远行无恙”，最右边一个字缺了半笔。';
const now = '她望着那些快被忘掉的纪念物，伸手在暗处摸索。';
chat.push({ is_user: true, mes: user }, { mes: old });
const places = ['渡口', '火车站', '市集', '杂货铺', '旅社', '北山', '空地', '书馆', '南塔', '车库', '船厂'];
for (let i = 0; i < N; i++) {
    let mes = '';
    for (let j = 0; mes.length < 4200; j++)
        mes +=
            '第' +
            (i + 1) +
            '天，' +
            places[(i + j) % places.length] +
            '的值班员把第' +
            (i * 100 + j) +
            '笔收支写进册子。邻居收起摊位，拖着木车回家了。\n';
    chat.push({ is_user: true, mes: '我去' + places[i % places.length] + '看一看。' }, { mes: mes.slice(0, 4200) });
}
chat.push({ is_user: true, mes: '等她一会儿。' }, { mes: now });
const { turns, scope } = await lineage(ctx);
const name = join(tmpdir(), 'st-story-mira-' + process.pid + '-' + Date.now() + '.sqlite');
let db = openStore(name);
for (const t of turns.slice(1)) {
    const raw = { events: [] };
    if (t.floor === 2) raw.playerNotes = [{ kind: '心想', quote: user }];
    if (t.floor === chat.length - 1)
        raw.lookback = ['风筝线轴 口信', '铁盒 刻痕'].map((search) => ({ part: 1, quote: now, search }));
    db.write({
        ...t,
        version: 0,
        delta: { changes: [] },
        memory: memoryResult(raw, segments(chat[t.floor].mes), [], [], chat[t.floor - 1].mes),
    });
}
db.close();
db = openStore(name);
assert(db.read(scope).every((row) => row.memory.events.length === 0));
globalThis.fetch = async (url, opt) => {
    const q = JSON.parse(opt.body);
    if (url.endsWith('/read')) return Response.json(db.read(q.scope));
    if (url.endsWith('/write')) return Response.json(db.write(q));
    if (url.endsWith('/library')) return Response.json({ items: [], books: [], rev: 0 });
    if (url.endsWith('/secrets')) return Response.json({ secrets: {} });
    throw Error('offline only');
};
const calls = [];
const engine = createEngine(
    () => ctx,
    () => {},
    async (role, cfg, key, data) => {
        if (role !== 'recall') throw Error('unexpected model');
        calls.push(data.directory.map((s) => s.split(' ')[0]));
        return { picks: data.directory.filter((s) => /^[PU]/.test(s)).map((s) => ({ id: s.split(' ')[0] })) };
    }
);
try {
    engine.config.activeScope = engine.current();
    engine.config.historyTurns = 5;
    engine.config.profiles.recall = { model: 'fixture', url: 'mock://fixture' };
    chat.push({ is_user: true, mes: '我点头。' });
    const context = chat.slice();
    await engine.before(context, 131072, null, 'normal');
    const request = {
        chat: [
            { role: 'system', content: slot },
            { role: 'user', content: chat.at(-1).mes },
        ],
    };
    engine.capture(request);
    const sent = request.chat.map((m) => m.content).join('\n');
    const report = {
        intervening: N,
        perAI: 4200,
        events: 0,
        window: context.length,
        calls: calls.map((c) => c.length),
        private: sent.includes(user),
        scope: sent.includes('仅玩家知晓'),
        literal: sent.includes(old),
        noGuess: !/刻痕|口信/.test(sent),
        errors: engine.data.error || '',
    };
    console.log(report);
    assert(context.length <= 11);
    assert(
        report.private && report.literal && report.noGuess && report.scope && !report.errors && calls.length === 1
    );
} finally {
    engine.reset();
    db.close();
    for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(name + suffix)) fs.unlinkSync(name + suffix);
}
