export const FRAME_MODES = Object.freeze(['float', 'full']);
export const COMPACT_WIDTH = 690;
export const FLOAT_MARGIN = 12;
export const FLOAT_MIN_WIDTH = 360;
export const FLOAT_MIN_HEIGHT = 260;

const DEFAULT_WIDTH = 970;
const DEFAULT_HEIGHT = 710;

const finite = value => typeof value === 'number' && Number.isFinite(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

export function clampFrame(value, min, max) {
    return max < min ? min : Math.max(min, Math.min(max, value));
}

function viewportSize(viewport) {
    const source = object(viewport);
    return {
        width: finite(source.width) && source.width > 0 ? source.width : 1,
        height: finite(source.height) && source.height > 0 ? source.height : 1,
        left: finite(source.left) ? source.left : finite(source.offsetLeft) ? source.offsetLeft : 0,
        top: finite(source.top) ? source.top : finite(source.offsetTop) ? source.offsetTop : 0
    };
}

export function floatMargin(width, height) {
    const edge = width <= 480 || height <= 360 ? 4 : FLOAT_MARGIN;
    return Math.max(0, Math.min(edge, Math.floor((Math.min(width, height) - 1) / 2)));
}

function normalizeRect(source, viewport) {
    const { width: viewportWidth, height: viewportHeight } = viewportSize(viewport);
    const margin = floatMargin(viewportWidth, viewportHeight);
    const maxWidth = Math.max(1, Math.floor(viewportWidth - margin * 2));
    const maxHeight = Math.max(1, Math.floor(viewportHeight - margin * 2));
    const minWidth = Math.min(FLOAT_MIN_WIDTH, maxWidth);
    const minHeight = Math.min(FLOAT_MIN_HEIGHT, maxHeight);
    const wantedWidth = finite(source.width) ? source.width : Math.min(DEFAULT_WIDTH, maxWidth);
    const wantedHeight = finite(source.height) ? source.height : Math.min(DEFAULT_HEIGHT, maxHeight);
    const width = Math.round(clampFrame(wantedWidth, minWidth, maxWidth));
    const height = Math.round(clampFrame(wantedHeight, minHeight, maxHeight));
    const wantedX = finite(source.x) ? source.x : (viewportWidth - width) / 2;
    const wantedY = finite(source.y) ? source.y : (viewportHeight - height) / 2;
    const maxX = Math.max(margin, Math.floor(viewportWidth - margin - width));
    const maxY = Math.max(margin, Math.floor(viewportHeight - margin - height));
    return {
        x: Math.round(clampFrame(wantedX, margin, maxX)),
        y: Math.round(clampFrame(wantedY, margin, maxY)),
        width,
        height
    };
}

function copyFrame(frame) {
    return {
        mode: frame.mode,
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height
    };
}

export function isCompactFrame(width) {
    return finite(width) && width > 0 && width <= COMPACT_WIDTH;
}

export function normalizeFrameState(raw, viewport, mobile = false) {
    const source = object(raw);
    const mode = FRAME_MODES.includes(source.mode) ? source.mode : mobile ? 'full' : 'float';
    return { mode, ...normalizeRect(source, viewport) };
}

export function moveFrame(frame, dx, dy, viewport) {
    const source = object(frame);
    const size = viewportSize(viewport);
    const base = normalizeRect(source, size);
    const margin = floatMargin(size.width, size.height);
    const maxX = Math.max(margin, Math.floor(size.width - margin - base.width));
    const maxY = Math.max(margin, Math.floor(size.height - margin - base.height));
    const startX = finite(source.x) ? source.x : base.x;
    const startY = finite(source.y) ? source.y : base.y;
    const stepX = finite(dx) ? dx : 0;
    const stepY = finite(dy) ? dy : 0;
    return {
        ...source,
        ...base,
        mode: FRAME_MODES.includes(source.mode) ? source.mode : 'float',
        x: Math.round(clampFrame(startX + stepX, margin, maxX)),
        y: Math.round(clampFrame(startY + stepY, margin, maxY))
    };
}

export function resizeFrame(frame, dx, dy, viewport) {
    const source = object(frame);
    const size = viewportSize(viewport);
    const margin = floatMargin(size.width, size.height);
    const maxStartX = Math.max(margin, Math.floor(size.width - margin - 1));
    const maxStartY = Math.max(margin, Math.floor(size.height - margin - 1));
    const startX = finite(source.x) ? source.x : margin;
    const startY = finite(source.y) ? source.y : margin;
    const x = Math.round(clampFrame(startX, margin, maxStartX));
    const y = Math.round(clampFrame(startY, margin, maxStartY));
    const availableWidth = Math.max(1, Math.floor(size.width - margin - x));
    const availableHeight = Math.max(1, Math.floor(size.height - margin - y));
    const minWidth = Math.min(FLOAT_MIN_WIDTH, availableWidth);
    const minHeight = Math.min(FLOAT_MIN_HEIGHT, availableHeight);
    const baseWidth = finite(source.width) ? source.width : Math.min(DEFAULT_WIDTH, availableWidth);
    const baseHeight = finite(source.height) ? source.height : Math.min(DEFAULT_HEIGHT, availableHeight);
    const stepX = finite(dx) ? dx : 0;
    const stepY = finite(dy) ? dy : 0;
    return {
        ...source,
        mode: FRAME_MODES.includes(source.mode) ? source.mode : 'float',
        x,
        y,
        width: Math.round(clampFrame(baseWidth + stepX, minWidth, availableWidth)),
        height: Math.round(clampFrame(baseHeight + stepY, minHeight, availableHeight))
    };
}

function readViewport() {
    const view = globalThis.visualViewport;
    return {
        width: Number(view?.width) || Number(globalThis.innerWidth) || 1,
        height: Number(view?.height) || Number(globalThis.innerHeight) || 1,
        left: Number(view?.offsetLeft) || 0,
        top: Number(view?.offsetTop) || 0
    };
}

function mobileDevice() {
    const win = globalThis.window;
    if (win?.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches) return true;
    const touch = Number(globalThis.navigator?.maxTouchPoints) || 0;
    const width = Number(globalThis.innerWidth) || Infinity;
    const height = Number(globalThis.innerHeight) || Infinity;
    return touch > 0 && Math.min(width, height) <= 690;
}

export function mountFrame({
    dialog, header, toggle, resizeHandle, config,
    save, signal, viewport = readViewport, mobile = mobileDevice,
    onEscape, onLayout
} = {}) {
    if (!dialog) {
        return { open() {}, close() {}, toggle() {}, setMode() {}, destroy() {} };
    }

    const store = object(config);
    const life = new AbortController();
    const listen = (target, type, fn, options = {}) => {
        target?.addEventListener?.(type, fn, { ...options, signal: life.signal });
    };
    let detachParent = null;
    if (signal) {
        if (signal.aborted) life.abort();
        else {
            const abort = () => life.abort();
            signal.addEventListener('abort', abort, { once: true });
            detachParent = () => signal.removeEventListener('abort', abort);
        }
    }

    const viewportNow = () => viewportSize(typeof viewport === 'function' ? viewport() : viewport);
    const mobileNow = typeof mobile === 'function' ? !!mobile() : !!mobile;
    let state = normalizeFrameState(store.frame, viewportNow(), mobileNow);
    store.frame = copyFrame(state);
    let gesture = null;

    let escapeHeld = false;
    let escapePrevented = false;

    function apply() {
        const size = viewportNow();
        const full = state.mode === 'full';
        const contentWidth = full ? size.width : state.width;
        const contentHeight = full ? size.height : state.height;
        const compact = isCompactFrame(contentWidth);
        dialog.dataset.mode = state.mode;
        dialog.dataset.layout = compact ? 'compact' : 'wide';
        dialog.dataset.narrow = String(compact && contentWidth < 410);
        dialog.dataset.short = String(contentHeight < 470);
        dialog.dataset.height = contentHeight < 660 ? 'short' : contentHeight >= 830 ? 'tall' : 'regular';
        dialog.style.setProperty('--frame-x', state.x + 'px');
        dialog.style.setProperty('--frame-y', state.y + 'px');
        dialog.style.setProperty('--frame-w', state.width + 'px');
        dialog.style.setProperty('--frame-h', state.height + 'px');
        dialog.style.setProperty('--frame-left', (state.x + size.left) + 'px');
        dialog.style.setProperty('--frame-top', (state.y + size.top) + 'px');
        dialog.style.setProperty('--frame-vx', size.left + 'px');
        dialog.style.setProperty('--frame-vy', size.top + 'px');
        dialog.style.setProperty('--frame-vw', size.width + 'px');
        dialog.style.setProperty('--frame-vh', size.height + 'px');
        if (toggle) {
            const label = full ? '切换为悬浮窗' : '全屏显示';
            toggle.setAttribute('aria-label', label);
            toggle.setAttribute('title', label);
            toggle.setAttribute('aria-pressed', String(full));
        }
        if (resizeHandle) resizeHandle.hidden = full;
        onLayout?.({
            mode: state.mode,
            layout: compact ? 'compact' : 'wide',
            narrow: compact && contentWidth < 410,
            short: dialog.dataset.short === 'true',
            width: contentWidth,
            height: contentHeight
        });
    }


    // A temporary keyboard, zoom or rotation must never become the saved window size.
    function reflow() {
        if (life.signal.aborted) return;
        if (!gesture) state = normalizeFrameState(store.frame, viewportNow(), mobileNow);
        apply();
    }

    function open() {
        if (dialog.open) return false;
        reflow();
        apply();
        if (state.mode === 'full') dialog.showModal();
        else dialog.show();
        return true;
    }

    function close() {
        finishGesture(true);
        if (dialog.open) dialog.close();
    }

    function setMode(mode) {
        if (!FRAME_MODES.includes(mode) || mode === state.mode) return;
        finishGesture(false);
        const wasOpen = !!dialog.open;
        if (wasOpen) dialog.close();
        store.frame = { ...store.frame, mode };
        reflow();
        save?.();
        if (wasOpen) {
            if (mode === 'full') dialog.showModal();
            else dialog.show();
            try { toggle?.focus?.({ preventScroll: true }); } catch { /* Older focus APIs ignore options. */ }
        }
    }

    function finishGesture(persist = true) {
        const current = gesture;
        if (!current) return;
        gesture = null;
        try { current.target?.releasePointerCapture?.(current.pointerId); } catch { /* Capture may already be released. */ }
        dialog.classList?.remove('is-dragging', 'is-resizing');
        if (persist && current.moved) {store.frame = copyFrame(state);save?.();}
    }

    function beginGesture(kind, event, target) {
        if (state.mode !== 'float' || !dialog.open || (event.button ?? 0) !== 0 || event.isPrimary === false) return;
        if (kind === 'move' && event.target?.closest?.('button,a,input,select,textarea,label')) return;
        finishGesture(false);
        reflow();
        gesture = {
            kind,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            frame: copyFrame(state),
            target,
            moved: false
        };
        try { target?.setPointerCapture?.(event.pointerId); } catch { /* Window listeners still track the gesture. */ }
        dialog.classList?.add(kind === 'move' ? 'is-dragging' : 'is-resizing');
        event.preventDefault?.();
    }

    function moveGesture(event) {
        if (!gesture || event.pointerId !== gesture.pointerId) return;
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        if (!dx && !dy && !gesture.moved) return;
        gesture.moved = true;
        const next = gesture.kind === 'move'
            ? moveFrame(gesture.frame, dx, dy, viewportNow())
            : resizeFrame(gesture.frame, dx, dy, viewportNow());
        state = { ...state, x: next.x, y: next.y, width: next.width, height: next.height };
        apply();
        event.preventDefault?.();
    }

    function endGesture(event) {
        if (!gesture || (event && event.pointerId !== gesture.pointerId)) return;
        finishGesture(true);
    }

    function ownsEscape(event) {
        const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
        return path.includes(dialog) || !!dialog.contains?.(event.target);
    }

    function onKeyDown(event) {
        if (event.key !== 'Escape' || event.isComposing) return;
        if (!dialog.open || !ownsEscape(event)) return;
        const intercepted = typeof onEscape === 'function' && onEscape(event) === true;
        escapeHeld = true;
        escapePrevented = intercepted || state.mode === 'float';
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        if (intercepted) {
            event.preventDefault?.();
        } else if (state.mode === 'float') {
            event.preventDefault?.();
            close();
        }
    }

    function onKeyUp(event) {
        if (event.key !== 'Escape' || !escapeHeld) return;
        const prevent = escapePrevented;
        escapeHeld = false;
        escapePrevented = false;
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        if (dialog.open && prevent && ownsEscape(event)) event.preventDefault?.();
    }

    const win = globalThis.window;
    if (!life.signal.aborted) {
        listen(toggle, 'click', () => setMode(state.mode === 'full' ? 'float' : 'full'));
        listen(header, 'pointerdown', event => beginGesture('move', event, header));
        listen(resizeHandle, 'pointerdown', event => beginGesture('resize', event, resizeHandle));
        listen(header, 'lostpointercapture', event => endGesture(event));
        listen(resizeHandle, 'lostpointercapture', event => endGesture(event));
        listen(win, 'pointermove', moveGesture, { passive: false });
        listen(win, 'pointerup', endGesture);
        listen(win, 'pointercancel', endGesture);
        listen(win, 'blur', () => finishGesture(true));
        listen(win, 'resize', reflow);
        listen(globalThis.visualViewport, 'resize', reflow);
        listen(globalThis.visualViewport, 'scroll', reflow, { passive: true });
        listen(win, 'keydown', onKeyDown, { capture: true });
        listen(win, 'keyup', onKeyUp, { capture: true });
        listen(dialog, 'cancel', event => {
            event.stopPropagation?.();
            if (escapeHeld && escapePrevented) {
                event.preventDefault?.();
                return;
            }
            if (typeof onEscape === 'function' && onEscape(event) === true) {
                event.preventDefault?.();
                return;
            }
            if (state.mode === 'float') {
                event.preventDefault?.();
                close();
            }
        });
        listen(dialog, 'close', () => finishGesture(false));
    }

    apply();

    return {
        open,
        close,
        setMode,
        toggle: () => setMode(state.mode === 'full' ? 'float' : 'full'),
        getMode: () => state.mode,
        destroy() {
            finishGesture(false);

            detachParent?.();
            detachParent = null;
            life.abort();
            if (dialog.open) dialog.close();
        }
    };
}
