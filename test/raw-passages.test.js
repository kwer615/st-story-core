import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passageMemory } from '../lib/passage-memory.js';
import { segments } from '../lib/ledger.js';
import { evidenceSearch } from '../lib/evidence-search.js';
import { sourceHtml } from '../lib/model-settings.js';
import { createEngine } from '../lib/engine.js';
const allow = () => true;
function fixture(...replies) {
    const chat = [{}, ...replies.map((mes) => (typeof mes === 'string' ? { mes } : mes))];
    const active = replies.map((_, i) => ({ floor: i + 1, id: 'a' + i, delta: { changes: [] } }));
    return { chat, data: { active, scope: 'test', events: [], path: new Map(active.map((r) => [r.floor, r.id])) } };
}
test('无事件无摘录的完整楼层可按原句找回，原句有准确位置，并覆盖中间和结尾', async () => {
    const { data, chat } = fixture(
        '<think>不要传</think>第一句。' +
            '冷风吹过空站台，没有人来。'.repeat(159) +
            '调度室的钟停在四点十分。' +
            '长'.repeat(998) +
            '🎁最后一刻。<script>不要传</script>'
    );
    const a = passageMemory();
    await a.sync(data, chat, allow);
    assert.deepEqual(a.evidence(data, chat).rows, []);
    const e = a.evidence(data, chat, allow);
    const parts = segments(chat[1].mes);
    assert.ok(e.rows.length > 10);
    assert.equal(new Set(e.rows.map((r) => r.id)).size, e.rows.length);
    for (const p of parts) {
        const covered = new Set();
        for (const row of e.rows) {
            const ref = e.resolve([row.id])[0];
            assert.ok(ref);
            if (ref.part !== p.id) continue;
            assert.equal(p.text.slice(ref.offset, ref.offset + row.label.length), row.label);
            assert.ok(row.label.length <= 220 && row.label.isWellFormed());
            assert.ok(!row.label.includes('不要传'));
            for (let k = 0; k < row.label.length; k++) covered.add(k + ref.offset);
        }
        assert.ok([...p.text].length && covered.size === p.text.length);
    }
});
test('先前引文没有涵盖的同楼细节也可检索，关闭后只允许原引文', async () => {
    const { data, chat } = fixture('列车晚点了。她在门边放了一支剥掉商标的蓝铅笔。');
    const quote = '列车晚点了。';
    data.active[0].memory = { events: [], signals: [{ part: 1, quote, cues: ['模型猜想'] }] };
    const a = passageMemory();
    let on = true;
    const permit = () => on;
    await a.sync(data, chat, permit);
    const e = a.evidence(data, chat, permit);
    const wanted = e.rows.find((r) => r.label.includes('蓝铅笔'));
    assert.ok(wanted);
    assert.ok(!e.rows.some((r) => r.label.includes('模型猜想')));
    const batch = [{ id: wanted.id, text: wanted.label }];
    assert.deepEqual(e.liveBatch(batch), batch);
    on = false;
    assert.deepEqual(e.resolve([wanted.id]), []);
    assert.deepEqual(e.liveBatch(batch), []);
    assert.deepEqual(
        a.evidence(data, chat, permit).rows.map((r) => r.label),
        [quote]
    );
});
test('玩家、隐藏、系统、无记录草稿、临时票和已改写段均不能外发，异步期间换页或撤回立即失效', async () => {
    const { data, chat } = fixture(
        '有效旧文。',
        { mes: '第一人称', is_user: true },
        { mes: '旁白', is_system: true },
        { mes: '不选', is_hidden: true },
        '撤回。',
        '有修订。',
        '已手改。',
        '已归档。',
        '草稿。',
        '临时票。'
    );
    data.active.splice(-2);
    data.archived = [{ floor: 8, part: 1 }];
    data.events = [
        { floor: 5, part: 1, inactive: true },
        { floor: 6, part: 1, revisions: [{}] },
        { floor: 7, part: 1, manual: true },
    ];
    const a = passageMemory((id) => id === 'a9');
    await a.sync(data, chat, allow);
    const e = a.evidence(data, chat, allow);
    assert.deepEqual(
        e.rows.map((r) => r.label),
        ['有效旧文。']
    );
    const [r] = e.rows,
        doc = { id: r.id, text: r.label };
    for (const change of [
        () => {
            chat[1].mes = '另一个版本。';
        },
        () => {
            chat[1].is_hidden = true;
        },
        () => data.events.push({ floor: 1, part: 1, inactive: true }),
        () => data.path.delete(1),
    ]) {
        change();
        assert.deepEqual(e.resolve([r.id]), []);
        assert.deepEqual(e.liveBatch([doc]), []);
        chat[1] = { mes: '有效旧文。' };
        data.events.length = 3;
    }
});
test('在第二次查找前重新检查旧楼是否仍可发送', async () => {
    const { data, chat } = fixture('外套里的字条。');
    const a = passageMemory();
    await a.sync(data, chat, allow);
    const e = a.evidence(data, chat, allow);
    const seen = [];
    const find = evidenceSearch(
        async (q, ranked) => {
            seen.push(ranked.map((x) => x.row.label));
            return {};
        },
        e,
        () => {}
    );
    await find('遗失物品', []);
    chat[1].mes = '新版本';
    await find('口袋', []);
    assert.deepEqual(seen, [['外套里的字条。'], []]);
});
test('按聊天授权，过期的表单不能开启另一聊天的正文外发', () => {
    const ctx = {
        chatId: '构造&聊天',
        name2: '试验',
        extensionSettings: {},
        getWorldInfoNames: () => [],
        saveSettingsDebounced() {},
        setExtensionPrompt() {},
    };
    const engine = createEngine(
        () => ctx,
        () => {}
    );
    const initial = engine.current();
    assert.match(sourceHtml(ctx, engine), /name="rawScope"[^>]*&amp;聊天/);
    assert.equal(engine.rawEnabled(), false);
    assert.equal(engine.setRaw(initial, true), true);
    assert.match(sourceHtml(ctx, engine), /value="raw" selected/);
    ctx.chatId = '另一个';
    assert.equal(engine.setRaw(initial, true), false);
    assert.equal(engine.rawEnabled(), false);
    ctx.chatId = '构造&聊天';
    assert.equal(engine.rawEnabled(), true);
    engine.setRaw(initial, false);
    assert.equal(engine.rawEnabled(), false);
});
test('原有分段边界落在表情中间时，两个方向都不发送半个字符', async () => {
    const { data, chat } = fixture('山'.repeat(649) + '🚢' + '船尾藏着半片树叶。');
    const archive = passageMemory();
    await archive.sync(data, chat, allow);
    const items = archive.evidence(data, chat, allow);
    assert.ok(items.rows.every((row) => row.label.isWellFormed()));
    const hit = items.rows.find((r) => r.label.includes('树叶'));
    assert.equal(items.resolve([hit.id])[0].offset, 1);
});
