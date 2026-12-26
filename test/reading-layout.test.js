import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewHtml, navHtml } from '../lib/layout.js';
import { sectionNav } from '../lib/sections.js';
test('读档时先看场景、人物和本档进度，再翻近期事件', () => {
    const html = overviewHtml({
        data: { events: [{ title: '雨中寄信', summary: '雨中寄信', kind: '亲历', floor: 22 }] },
    });
    assert.ok(html.indexOf('stats-line') < html.indexOf('timeline-item'));
    assert.equal(html.match(/雨中寄信/g)?.length, 1);
    const nav = navHtml(Array.from({ length: 8 }, (_, i) => ['书页' + i, 'M3 3']));
    assert.equal(nav.match(/class="nav-group"/g)?.length, 3);
});
test('记忆维护与事件筛选分开，手机只缩短显示文字，旧的页名仍可恢复', () => {
    const html = sectionNav(1, '计划与约定', false);
    assert.match(html, /class="section-tool".*data-sub="重新总结"/);
    assert.match(html, /data-sub="计划与约定" aria-pressed="true"/);
    assert.ok(!html.includes('剧情'));
    assert.doesNotMatch(sectionNav(1, '剧情', true), /剧情|原著库/);
    assert.match(sectionNav(1, '剧情', true), /data-sub="全部" aria-pressed="true"/);
});
