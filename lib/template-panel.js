import { escapeHtml as h } from './layout.js';
import { cardKey, character } from './card-sync.js';
import { targets } from './card-facets.js';
import { defaultTemplate, parseTemplate, saveTemplate, templateRoles } from './card-template.js';

const channels = { recall: '召回', memory: '记忆', delta: '状态更新', world: '世界演化' };
const hints = {
    recall: '需要重点查找的旧事',
    memory: '哪些细节需要留下证据',
    delta: '时间、地点和属性怎样变化',
    world: '场外人物能知道什么、能做什么',
};
const cmd = (id, label, cls = 'link') =>
    '<button type="button" class="' + cls + '" data-tpl-action="' + id + '">' + label + '</button>';
const entry = (key, label, value = '', limit = 36) =>
    '<label class="field"><span>' +
    label +
    '</span><input data-tpl="' +
    key +
    '" maxlength="' +
    limit +
    '" value="' +
    h(value) +
    '"></label>';
const owners = { ...targets, '': '自定义' };
function choices(target, fields) {
    return Object.entries(owners)
        .map(
            ([key, name]) =>
                '<option value="' +
                key +
                '"' +
                (target === key ? ' selected' : '') +
                '>' +
                name +
                (fields ? ' · ' + fields.filter((f) => (f.target || '') === key).length : '') +
                '</option>'
        )
        .join('');
}
function filterRows(panel) {
    const filter = panel.querySelector('[data-tpl-filter]');
    const rows = [...panel.querySelectorAll('.tpl-row')];
    for (const row of rows)
        row.hidden = filter.value !== '*' && row.querySelector('[data-tpl="target"]').value !== filter.value;
    for (const opt of filter.options) {
        const total =
            opt.value === '*'
                ? rows.length
                : rows.filter((row) => row.querySelector('[data-tpl="target"]').value === opt.value).length;
        opt.textContent = (opt.value === '*' ? '全部栏目' : owners[opt.value]) + ' · ' + total;
    }
}
function field(item = {}) {
    return (
        '<div class="tpl-row"><label class="field"><span>归属</span><select data-tpl="target">' +
        choices(item.target || '') +
        '</select></label>' +
        entry('group', '分组', item.group) +
        entry('name', '栏目', item.name) +
        '<label class="field tpl-description"><span>填写说明</span><textarea rows="2" maxlength="300" data-tpl="description">' +
        h(item.description || '') +
        '</textarea></label>' +
        '<button type="button" aria-label="移除这一栏" class="tpl-drop" data-tpl-action="remove">×</button></div>'
    );
}
function controls(ctx, t) {
    const card = character(ctx)?.name || ctx.name2 || cardKey(ctx);
    return (
        '<div class="tpl-top"><b>' +
        h(card) +
        '</b>' +
        cmd('load', '导入') +
        cmd('download', '导出') +
        '<input hidden type="file" data-tpl-file accept=".json,application/json"></div>' +
        '<div class="tpl-layout">' +
        entry('title', '模板名称', t.name, 60) +
        '<label class="field"><span>基础模板</span><select data-tpl="base">' +
        [
            ['generic', '通用'],
            ['douluo', '斗罗 · 四时长卷'],
        ]
            .map(([k, v]) => '<option value="' + k + '"' + (t.base === k ? ' selected' : '') + '>' + v + '</option>')
            .join('') +
        '</select></label>' +
        cmd('apply', '套用') +
        '</div><div class="tpl-line"><select data-tpl-filter aria-label="筛选栏目"><option value="*">全部栏目 · ' +
        t.fields.length +
        '</option>' +
        choices(null, t.fields) +
        '</select>' +
        cmd('add', '＋ 添加栏目') +
        '</div>' +
        '<div data-tpl-fields>' +
        t.fields.map(field).join('') +
        '</div>' +
        '<div class="tpl-line"><strong>渠道提示词</strong><small>留空沿用默认</small></div>' +
        templateRoles
            .map(
                (k) =>
                    '<details class="tpl-role"><summary>' +
                    channels[k] +
                    '<span aria-hidden="true"></span></summary>' +
                    '<textarea rows="4" maxlength="4000" data-tpl="' +
                    k +
                    '" aria-label="' +
                    channels[k] +
                    '提示词" placeholder="' +
                    h(hints[k]) +
                    '">' +
                    h(t.prompts[k]) +
                    '</textarea></details>'
            )
            .join('') +
        '<div class="actions settings-submit">' +
        cmd('save', '保存到当前卡', 'action primary') +
        cmd('reset', '恢复默认') +
        '<output aria-live="polite"></output></div>'
    );
}
export function templatePanel(ctx, engine) {
    const id = cardKey(ctx);
    return (
        '<div class="settings-group tpl" data-template-card="' +
        h(id) +
        '">' +
        (id ? controls(ctx, engine.template()) : '<p class="empty-inline">请先打开角色卡</p>') +
        '</div>'
    );
}
function draft(panel) {
    const get = (k, el = panel) => el.querySelector('[data-tpl="' + k + '"]').value;
    const fields = Array.from(panel.querySelectorAll('.tpl-row'), (r) => ({
        target: get('target', r),
        name: get('name', r),
        group: get('group', r),
        description: get('description', r),
    }));
    return parseTemplate({
        version: 1,
        name: get('title'),
        base: get('base'),
        fields,
        prompts: Object.fromEntries(templateRoles.map((k) => [k, get(k)])),
    });
}
function download(t) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' }));
    a.download = t.name.replace(/[^\p{L}\p{N}._ -]/gu, '_') + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
export function bindTemplate(pane, context, engine, signal, afterSave) {
    const message = (panel, note, fail = false) => {
        const el = panel.querySelector('output');
        el.textContent = note;
        el.toggleAttribute('data-error', fail);
    };
    pane.addEventListener(
        'input',
        (e) => {
            const panel = e.target.closest('[data-template-card]');
            if (panel && e.target.matches('[data-tpl]')) {
                panel.dataset.dirty = 'yes';
                message(panel, '未保存');
            }
        },
        { signal }
    );
    pane.addEventListener(
        'click',
        (e) => {
            const button = e.target.closest('[data-tpl-action]');
            if (!button) return;
            const panel = button.closest('[data-template-card]');
            const key = panel.dataset.templateCard;
            const rows = panel.querySelector('[data-tpl-fields]');
            try {
                switch (button.dataset.tplAction) {
                    case 'apply': {
                        if (cardKey(context()) !== key) throw Error('角色卡已切换');
                        const t = defaultTemplate(panel.querySelector('[data-tpl="base"]').value);
                        if (!confirm('用「' + t.name + '」替换当前编辑的栏目和提示词？保存后生效。')) return;
                        panel.innerHTML = controls(context(), t);
                        filterRows(panel);
                        panel.dataset.dirty = 'yes';
                        message(panel, '已套用，保存后生效');
                        return;
                    }
                    case 'load':
                        panel.querySelector('[data-tpl-file]').click();
                        return;
                    case 'download':
                        download(draft(panel));
                        return;
                    case 'add':
                        if (rows.children.length >= 64) throw Error('最多添加 64 栏');
                        const target = panel.querySelector('[data-tpl-filter]').value;
                        rows.insertAdjacentHTML('beforeend', field({ target: target === '*' ? 'player' : target }));
                        filterRows(panel);
                        panel.dataset.dirty = 'yes';
                        rows.lastElementChild.querySelector('input').focus();
                        message(panel, '未保存');
                        return;
                    case 'remove':
                        button.closest('.tpl-row').remove();
                        filterRows(panel);
                        panel.dataset.dirty = 'yes';
                        message(panel, '未保存');
                        return;
                    case 'save':
                    case 'reset': {
                        const reset = button.dataset.tplAction === 'reset';
                        if (reset && !confirm('恢复这张卡的默认模板？已写入的状态和记忆会保留。')) return;
                        saveTemplate(context(), engine.config, key, reset ? null : draft(panel));
                        engine.saved();
                        if (reset) panel.innerHTML = controls(context(), engine.template());
                        delete panel.dataset.dirty;
                        filterRows(panel);
                        message(panel, reset ? '已恢复默认' : '已保存');
                        afterSave?.();
                        return;
                    }
                }
            } catch (err) {
                message(panel, err.message, true);
            }
        },
        { signal }
    );
    pane.addEventListener(
        'change',
        async (e) => {
            const input = e.target;
            if (input.matches('[data-tpl-filter],[data-tpl="target"]')) {
                filterRows(input.closest('[data-template-card]'));
                return;
            }
            if (!input.matches('[data-tpl-file]')) return;
            const file = input.files?.[0],
                panel = input.closest('[data-template-card]');
            if (!file || !panel) return;
            input.value = '';
            try {
                if (file.size > 262144) throw Error('模板文件超过 256 KB');
                const t = parseTemplate(JSON.parse(await file.text()));
                if (signal.aborted || !pane.contains(input) || cardKey(context()) !== panel.dataset.templateCard)
                    return;
                if (panel.dataset.dirty && !confirm('替换尚未保存的编辑内容？')) return;
                panel.innerHTML = controls(context(), t);
                filterRows(panel);
                panel.dataset.dirty = 'yes';
                message(panel, '已导入，保存后生效');
            } catch (err) {
                message(panel, err instanceof SyntaxError ? '文件不是有效的 JSON' : err.message, true);
            }
        },
        { signal }
    );
}
