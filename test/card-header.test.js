import test from 'node:test';
import assert from 'node:assert/strict';
import {
    friendlyChatName,
    getCardIdentity,
    normalizeAvatarFile,
    renderCardIdentity,
    resolveAvatarUrl
} from '../lib/card-header.js';
import {navHtml} from '../lib/layout.js';
import {mountFrame} from '../lib/frame.js';

const origin = {href:'https://st.local/'};
const pages = [
    ['概览','M3 11 12 3'],
    ['记忆','M3 4h7'],
    ['状态','M3 12h4'],
    ['存档分支','M6 4v16'],
    ['本轮请求','M3 5h18'],
    ['后台任务','M5 5h14'],
    ['模型与设置','M4 6h16']
];

test('单卡身份显示真实卡名、短聊天名，并把完整聊天名留在悬停信息里', () => {
    const rawChat = '真正的角色卡 - 2040-04-06@12h34m56s';
    const calls = [];
    const ctx = {
        characterId: 1,
        characters: [{name:'别的人'}, {name:'真正的角色卡', avatar:'hero.png'}],
        chatId: rawChat,
        getThumbnailUrl(type, file) {
            calls.push([type, file]);
            return '/thumbnail?type=avatar&file=hero.png';
        }
    };
    const identity = getCardIdentity(ctx, origin);
    assert.equal(identity.kind, 'single');
    assert.equal(identity.label, '正在玩的卡');
    assert.equal(identity.name, '真正的角色卡');
    assert.equal(identity.avatarFile, 'hero.png');
    assert.equal(identity.avatarUrl, '/thumbnail?type=avatar&file=hero.png');
    assert.equal(identity.chatDisplay, '04月06日 12:34');
    assert.equal(identity.chatId, rawChat);
    assert.match(identity.tooltip, /2040-04-06@12h34m56s/);
    assert.deepEqual(calls, [['avatar', 'hero.png']]);
});

test('自定义聊天名去掉重复卡名和时间戳，保留可读部分', () => {
    assert.equal(friendlyChatName('角色卡 - 主线重开 2040-04-06@12h34m56s', '角色卡'), '主线重开');
    assert.equal(friendlyChatName('角色卡 - 角色卡 - 主线重开', '角色卡'), '主线重开');
    assert.equal(friendlyChatName('角色卡 - 主线重开.jsonl', '角色卡'), '主线重开');
    assert.equal(friendlyChatName('角色卡', '角色卡'), '当前聊天');
    assert.equal(friendlyChatName('2040-04-06@12h34m56s', '角色卡'), '当前聊天');
    assert.equal(friendlyChatName('', '角色卡'), '尚无聊天');
});

test('群聊按群聊身份显示，找不到群资料时不冒充单卡', () => {
    const ctx = {
        groupId: 7,
        groups: [{id:7, name:'斗罗冒险群', avatar:'party.png'}],
        characterId: 0,
        characters: [{name:'不应出现的单卡', avatar:'single.png'}],
        chatId:'斗罗冒险群 - 2040-04-06@08h00m00s',
        getThumbnailUrl:()=>'/thumbnail?type=avatar&file=party.png'
    };
    const identity = getCardIdentity(ctx, origin);
    assert.equal(identity.kind, 'group');
    assert.equal(identity.label, '正在玩的群聊');
    assert.equal(identity.name, '斗罗冒险群');
    assert.equal(identity.chatDisplay, '04月06日 08:00');

    const loading = getCardIdentity({...ctx, groups:[]}, origin);
    assert.equal(loading.kind, 'group');
    assert.equal(loading.name, '群聊加载中');
    assert.equal(loading.avatarUrl, '');
    assert.doesNotMatch(renderCardIdentity(loading, {location:origin}), /不应出现的单卡/);
});

test('无卡或目标尚未加载时返回中性身份，不残留旧卡内容', () => {
    const base = {
        characters: [{name:'旧卡', avatar:'old.png'}],
        chatId:'旧卡 - 旧聊天',
        getThumbnailUrl:()=>'/old.png'
    };
    for (const ctx of [
        base,
        {...base, characterId: 3},
        null
    ]) {
        const identity = getCardIdentity(ctx, origin);
        assert.equal(identity.kind, 'none');
        assert.equal(identity.name, '未选择角色卡');
        assert.equal(identity.avatarUrl, '');
        assert.equal(identity.chatId, '');
        assert.doesNotMatch(renderCardIdentity(identity, {location:origin}), /旧卡|old\.png/);
    }
});

test('头像只接受本机同源有效 avatar 文件并拒绝路径、脚本和远程地址', () => {
    assert.equal(normalizeAvatarFile('角色 卡.png'), '角色 卡.png');
    for (const bad of ['', '../evil.png', 'dir/evil.png', 'javascript:alert(1).png', 'a.png?x=1', 'https://evil.test/a.png', '<x>.png']) {
        assert.equal(normalizeAvatarFile(bad), '', bad);
    }
    let calls = 0;
    const ctx = {
        characterId: 0,
        characters: [{name:'恶意卡', avatar:'https://evil.test/evil.png'}],
        chatId:'恶意卡',
        getThumbnailUrl() {
            calls++;
            return '/evil.png';
        }
    };
    assert.equal(getCardIdentity(ctx, origin).avatarUrl, '');
    assert.equal(calls, 0);

    const good = {getThumbnailUrl:(type,file)=>'https://st.local/thumb?file='+encodeURIComponent(file)};
    assert.equal(resolveAvatarUrl(good, 'hero.png', origin), 'https://st.local/thumb?file=hero.png');
    assert.equal(resolveAvatarUrl({getThumbnailUrl:()=> 'https://evil.test/hero.png'}, 'hero.png', origin), '');
    assert.equal(resolveAvatarUrl({getThumbnailUrl:()=> 'javascript:alert(1)'}, 'hero.png', origin), '');
    assert.equal(resolveAvatarUrl({getThumbnailUrl:()=> '//evil.test/hero.png'}, 'hero.png', origin), '');
});

test('卡名和聊天名进入 HTML 时会被转义，图片只使用已校验地址', () => {
    const model = getCardIdentity({
        characterId: 0,
        characters: [{name:'<img src=x onerror=alert(1)>', avatar:'safe.png'}],
        chatId:'<b>聊天</b>',
        getThumbnailUrl:()=>'https://evil.test/safe.png'
    }, origin);
    const html = renderCardIdentity(model, {location:origin});
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(html, /&lt;b&gt;聊天&lt;\/b&gt;/);
    assert.doesNotMatch(html, /<img[^>]+evil\.test/);
    assert.doesNotMatch(html, /data-has-avatar="true"/);
});

test('导航布局包含唯一七个 data-page，不含旧更多入口，整本书页目录收入抽屉', () => {
    const html = navHtml(pages);
    const ids = [...html.matchAll(/data-page="(\d+)"/g)].map(match => Number(match[1]));
    assert.deepEqual(ids, [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(new Set(ids).size, 7);
    assert.doesNotMatch(html, /data-more-toggle|nav-more-pages|>更多</);
    assert.match(html, /id="nav-drawer"/);
    assert.match(html, /data-nav-close/);
    assert.match(html, /data-nav-scrim/);
    assert.match(html, /id="drawer-card"/);
    assert.match(html, /id="drawer-connection"/);
    assert.match(html, /模型与设置/);
    assert.doesNotMatch(html, /nav-primary|nav-secondary/);
    const drawer=html.slice(html.indexOf('id="nav-drawer"'));
    assert.match(drawer,/书页目录/);
    assert.deepEqual([...drawer.matchAll(/data-page="(\d+)"/g)].map(m=>Number(m[1])),ids);
});

function fakeTarget(extra = {}) {
    const listeners = new Map();
    return {
        ...extra,
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        removeEventListener() {},
        setAttribute() {},
        removeAttribute() {},
        fire(type, event) {
            for (const fn of listeners.get(type) || []) fn(event);
        }
    };
}

test('管理窗的 Escape 先交给抽屉处理，处理成功后不关闭浮窗', () => {
    const style = {setProperty() {}};
    const classes = {add() {}, remove() {}};
    const dialog = fakeTarget({
        open: false,
        dataset: {},
        style,
        classList: classes,
        show() { this.open = true; },
        showModal() { this.open = true; },
        close() { this.open = false; },
        contains() { return true; }
    });
    const header = fakeTarget();
    const toggle = fakeTarget();
    const resize = fakeTarget({hidden: false});
    const win = fakeTarget();
    const previousWindow = globalThis.window;
    globalThis.window = win;
    let handled = true;
    let layouts = 0;
    try {
        const frame = mountFrame({
            dialog, header, toggle, resizeHandle: resize,
            config: {}, viewport: {width: 1000, height: 700}, mobile: false,
            onLayout() { layouts++; },
            onEscape() { return handled; }
        });
        frame.open();
        assert.equal(dialog.open, true);
        assert.ok(layouts > 0);

        const keyEvent = key => ({
            key,
            isComposing: false,
            composedPath: () => [dialog],
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() {},
            stopImmediatePropagation() { this.stopped = true; }
        });
        const down = keyEvent('Escape');
        win.fire('keydown', down);
        assert.equal(down.defaultPrevented, true);
        assert.equal(down.stopped, true);
        assert.equal(dialog.open, true);
        win.fire('keyup', keyEvent('Escape'));

        handled = false;
        win.fire('keydown', keyEvent('Escape'));
        assert.equal(dialog.open, false);
        frame.destroy();
    } finally {
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
    }
});

test('晚间自动生成的聊天名保留可区分的月日和时分',()=>{
    const ctx={characterId:0,characters:[{name:'书页'}],chatId:'书页 - 2040-04-05@22h20m01s123ms'};
    assert.equal(friendlyChatName(ctx.chatId,'书页'),'当前聊天');
    assert.equal(getCardIdentity(ctx).chatDisplay,'04月05日 22:20');
    assert.equal(friendlyChatName('书页 - 城北 2040-04-05@23h20m01s123ms','书页'),'城北');
});
