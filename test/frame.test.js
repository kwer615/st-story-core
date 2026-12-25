import test from 'node:test';
import assert from 'node:assert/strict';
import {
    isCompactFrame, mountFrame, moveFrame, normalizeFrameState, resizeFrame
} from '../lib/frame.js';

const desktop = { width: 1280, height: 800 };

test('desktop defaults to a centered floating window and mobile defaults to full page', () => {
    const floating = normalizeFrameState(undefined, desktop, false);
    assert.deepEqual(floating, { mode: 'float', x: 155, y: 45, width: 970, height: 710 });

    const full = normalizeFrameState(undefined, { width: 390, height: 844 }, true);
    assert.deepEqual(full, { mode: 'full', x: 4, y: 67, width: 382, height: 710 });
});

test('saved mode is preserved and invalid sizes and positions are clamped on screen', () => {
    const state = normalizeFrameState(
        { mode: 'full', x: -999, y: 999, width: 9999, height: 1 },
        { width: 320, height: 240 },
        false
    );
    assert.deepEqual(state, { mode: 'full', x: 4, y: 4, width: 312, height: 232 });

    const shrunk = normalizeFrameState(
        { mode: 'float', x: 900, y: 700, width: 970, height: 710 },
        { width: 800, height: 600 },
        false
    );
    assert.deepEqual(shrunk, { mode: 'float', x: 12, y: 12, width: 776, height: 576 });
});

test('moving keeps the whole floating window inside every screen edge', () => {
    const frame = { mode: 'float', x: 100, y: 80, width: 400, height: 300 };
    assert.deepEqual(moveFrame(frame, -500, -500, { width: 1000, height: 800 }),
        { mode: 'float', x: 12, y: 12, width: 400, height: 300 });
    assert.deepEqual(moveFrame(frame, 5000, 5000, { width: 1000, height: 800 }),
        { mode: 'float', x: 588, y: 488, width: 400, height: 300 });
});

test('resizing respects minimum size and the viewport right and bottom edges', () => {
    const frame = { mode: 'float', x: 200, y: 150, width: 400, height: 300 };
    assert.deepEqual(resizeFrame(frame, -999, -999, { width: 1000, height: 800 }),
        { mode: 'float', x: 200, y: 150, width: 360, height: 260 });
    assert.deepEqual(resizeFrame(frame, 9999, 9999, { width: 1000, height: 800 }),
        { mode: 'float', x: 200, y: 150, width: 788, height: 638 });
});

test('compact layout follows the dialog width', () => {
    assert.equal(isCompactFrame(690), true);
    assert.equal(isCompactFrame(691), false);
    assert.equal(isCompactFrame(0), false);
});

class FakeTarget {
    constructor() {
        this.listeners = new Map();
    }

    addEventListener(type, listener, options = {}) {
        if (options.signal?.aborted) return;
        const list = this.listeners.get(type) || [];
        list.push(listener);
        this.listeners.set(type, list);
        options.signal?.addEventListener('abort', () => {
            this.listeners.set(type, (this.listeners.get(type) || []).filter(item => item !== listener));
        }, { once: true });
    }

    removeEventListener(type, listener) {
        this.listeners.set(type, (this.listeners.get(type) || []).filter(item => item !== listener));
    }

    emit(type, event = {}) {
        for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
    }
}

class FakeElement extends FakeTarget {
    constructor() {
        super();
        this.dataset = {};
        this.attributes = {};
        this.hidden = false;
        this.focused = false;
        this.style = {
            values: {},
            setProperty(name, value) { this.values[name] = value; }
        };
        this.classes = new Set();
        this.classList = {
            add: (...names) => names.forEach(name => this.classes.add(name)),
            remove: (...names) => names.forEach(name => this.classes.delete(name))
        };
    }

    setAttribute(name, value) {
        this.attributes[name] = value;
    }

    focus() {
        this.focused = true;
    }
}

class FakeDialog extends FakeElement {
    constructor() {
        super();
        this.open = false;
        this.calls = [];
    }

    show() {
        this.open = true;
        this.calls.push('show');
    }

    showModal() {
        this.open = true;
        this.calls.push('showModal');
    }

    close() {
        this.open = false;
        this.calls.push('close');
        this.emit('close');
    }
}

function fixture(viewportSize, mobile) {
    const dialog = new FakeDialog();
    const header = new FakeElement();
    const toggle = new FakeElement();
    const resizeHandle = new FakeElement();
    const config = {};
    let saves = 0;
    const controller = mountFrame({
        dialog,
        header,
        toggle,
        resizeHandle,
        config,
        viewport: () => viewportSize,
        mobile,
        save: () => { saves += 1; }
    });
    return { controller, dialog, toggle, resizeHandle, config, saves: () => saves };
}

test('controller opens floating non-modally and switches to native modal full page', () => {
    const ctx = fixture(desktop, false);
    assert.equal(ctx.config.frame.mode, 'float');
    assert.equal(ctx.dialog.dataset.mode, 'float');
    assert.equal(ctx.dialog.dataset.layout, 'wide');

    assert.equal(ctx.controller.open(), true);
    assert.deepEqual(ctx.dialog.calls, ['show']);

    ctx.toggle.emit('click');
    assert.equal(ctx.dialog.open, true);
    assert.equal(ctx.dialog.dataset.mode, 'full');
    assert.equal(ctx.config.frame.mode, 'full');
    assert.deepEqual(ctx.dialog.calls, ['show', 'close', 'showModal']);
    assert.equal(ctx.toggle.attributes['aria-label'], '切换为悬浮窗');
    assert.equal(ctx.resizeHandle.hidden, true);
    assert.equal(ctx.saves(), 1);

    ctx.toggle.emit('click');
    assert.equal(ctx.dialog.dataset.mode, 'float');
    assert.deepEqual(ctx.dialog.calls, ['show', 'close', 'showModal', 'close', 'show']);
    assert.equal(ctx.toggle.attributes['aria-label'], '全屏显示');
    assert.equal(ctx.resizeHandle.hidden, false);
    assert.equal(ctx.controller.getMode(), 'float');
    assert.equal(ctx.dialog.dataset.layout, 'wide');

    ctx.controller.close();
    assert.equal(ctx.dialog.open, false);
    ctx.controller.destroy();
    const saves = ctx.saves();
    ctx.toggle.emit('click');
    assert.equal(ctx.saves(), saves);
});

test('controller defaults to native modal full page on mobile', () => {
    const ctx = fixture({ width: 390, height: 844 }, () => true);
    assert.equal(ctx.config.frame.mode, 'full');
    assert.equal(ctx.dialog.dataset.mode, 'full');
    assert.equal(ctx.dialog.dataset.layout, 'compact');
    ctx.controller.open();
    assert.deepEqual(ctx.dialog.calls, ['showModal']);
    ctx.controller.destroy();
});
