const AVATAR_FILE = /^[^/\\?#%:\u0000-\u001f\u007f"'<>]+\.(?:png|jpe?g|webp|gif|avif)$/iu;
const SEPARATORS = /^[\s\-–—|｜:：/·•_]+|[\s\-–—|｜:：/·•_]+$/gu;
const TIMESTAMP = /(?:19|20)\d{2}[-_.年/]\d{1,2}(?:[-_.月/]\d{1,2}日?)?(?:[@T\s_-]*(?:2[0-3]|[01]?\d)(?:[h时:：-]\d{1,2}(?:[m分:：-]\d{1,2}(?:s(?:\d{1,3}ms)?|秒)?)?)?)?/giu;
const COMPACT_TIMESTAMP = /\b(?:19|20)\d{6}(?:[-_T]?\d{4,6})?\b/gu;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => (
    {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]
));

function text(value) {
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
}

function locationBase(locationLike) {
    const candidate = typeof locationLike === 'string'
        ? locationLike
        : locationLike?.href || locationLike?.origin || '';
    if (!candidate) return null;
    try {
        return new URL(candidate);
    } catch {
        return null;
    }
}

export function normalizeAvatarFile(value) {
    const file = text(value);
    if (!file || file.length > 240 || file.includes('..') || file.startsWith('.')) return '';
    return AVATAR_FILE.test(file) ? file : '';
}

export function validateThumbnailUrl(raw, locationLike = globalThis.location) {
    if (typeof raw !== 'string') return '';
    const value = raw.trim();
    if (!value || value.length > 2048 || /[\u0000-\u001f\u007f"'<>]/u.test(value) || value.includes('\\') || value.startsWith('//')) return '';
    if (/^(?:javascript|data|vbscript|blob):/iu.test(value)) return '';

    const base = locationBase(locationLike);
    if (!base) {
        if (/^[a-z][a-z0-9+.-]*:/iu.test(value) || value.startsWith('../')) return '';
        return value;
    }
    if (!/^https?:$/iu.test(base.protocol)) return '';
    try {
        const resolved = new URL(value, base);
        if (!/^https?:$/iu.test(resolved.protocol)) return '';
        if (resolved.origin !== base.origin || resolved.username || resolved.password) return '';
        return value;
    } catch {
        return '';
    }
}

export function resolveAvatarUrl(ctx, file, locationLike = globalThis.location) {
    const avatarFile = normalizeAvatarFile(file);
    if (!avatarFile || typeof ctx?.getThumbnailUrl !== 'function') return '';
    let raw = '';
    try {
        raw = ctx.getThumbnailUrl('avatar', avatarFile);
    } catch {
        return '';
    }
    return validateThumbnailUrl(raw, locationLike);
}

export function friendlyChatName(chatId, identityName = '') {
    const raw = text(chatId);
    if (!raw) return '尚无聊天';

    let value = raw.replace(/\.jsonl$/iu, '').trim();
    const name = text(identityName);
    if (name) {
        const lowerValue = value.toLocaleLowerCase();
        const lowerName = name.toLocaleLowerCase();
        if (lowerValue === lowerName) return '当前聊天';
        const separator = /^\s*(?:[-–—|｜:：/·•_]\s*)+/u;
        let guard = 0;
        while (value.toLocaleLowerCase().startsWith(lowerName) && guard++ < 3) {
            const rest = value.slice(name.length);
            if (!separator.test(rest)) break;
            value = rest.replace(separator, '').trim();
            if (value.toLocaleLowerCase() === lowerName) return '当前聊天';
        }
    }

    value = value.replace(COMPACT_TIMESTAMP, ' ').replace(TIMESTAMP, ' ');
    value = value.replace(/\s+/gu, ' ').replace(SEPARATORS, '');
    if (!value || /^[\d\s@._:/–—|｜·•_-]+$/u.test(value)) return '当前聊天';
    if (name && value.toLocaleLowerCase() === name.toLocaleLowerCase()) return '当前聊天';
    return value;
}

export const shortChatName = friendlyChatName;

function findGroup(ctx, groupId) {
    const groups = ctx?.groups;
    if (Array.isArray(groups)) {
        return groups.find(group => group && String(group.id ?? group.groupId ?? '') === String(groupId)) || null;
    }
    if (groups && typeof groups === 'object') {
        if (typeof groups.get === 'function') {
            try {
                return groups.get(groupId) ?? groups.get(String(groupId)) ?? null;
            } catch {
                return null;
            }
        }
        return groups[groupId] ?? groups[String(groupId)] ?? null;
    }
    return null;
}

function findCharacter(ctx) {
    const id = ctx?.characterId;
    if (id === null || id === undefined || id === '') return null;
    const index = Number(id);
    if (!Number.isInteger(index) || index < 0) return null;
    const characters = ctx?.characters;
    if (!characters || typeof characters !== 'object') return null;
    const character = characters[id] ?? characters[index];
    return character && typeof character === 'object' ? character : null;
}

function noneIdentity() {
    const name = '未选择角色卡';
    return {
        kind: 'none',
        label: '当前角色',
        name,
        avatarFile: '',
        avatarUrl: '',
        chatId: '',
        chatDisplay: '',
        chatFull: '',
        tooltip: '未选择角色卡或群聊',
        ariaLabel: name
    };
}

export function getCardIdentity(ctx, locationLike = globalThis.location) {
    const source = ctx && typeof ctx === 'object' ? ctx : null;
    if (!source) return noneIdentity();

    const rawChat = text(source.chatId);
    const hasGroup = source.groupId !== null && source.groupId !== undefined && String(source.groupId).trim() !== '';
    let kind = 'single';
    let label = '正在玩的卡';
    let name = '';
    let avatarFile = '';

    if (hasGroup) {
        kind = 'group';
        label = '正在玩的群聊';
        const group = findGroup(source, source.groupId);
        name = text(group?.name) || text(group?.groupName) || text(group?.title) || '群聊加载中';
        avatarFile = normalizeAvatarFile(group?.avatar ?? group?.avatarFile);
    } else {
        const character = findCharacter(source);
        name = text(character?.name);
        if (!name) return noneIdentity();
        avatarFile = normalizeAvatarFile(character.avatar);
    }

    const avatarUrl = avatarFile ? resolveAvatarUrl(source, avatarFile, locationLike) : '';
    const short = friendlyChatName(rawChat, name);
    const stamp = rawChat.match(/\d{4}-(\d\d)-(\d\d)@(\d{1,2})h(\d\d)m/);
    const chatDisplay = short === '当前聊天' && stamp
        ? stamp[1] + '月' + stamp[2] + '日 ' + stamp[3].padStart(2, '0') + ':' + stamp[4] : short;
    const chatFull = rawChat || '尚无聊天';
    const tooltip = label + '：' + name + '\n聊天：' + chatFull;
    return {
        kind,
        label,
        name,
        avatarFile,
        avatarUrl,
        chatId: rawChat,
        chatDisplay,
        chatFull,
        tooltip,
        ariaLabel: label + '：' + name + '；聊天：' + chatFull
    };
}

export const cardIdentity = getCardIdentity;

const FALLBACK_ICON = '<svg class="card-identity-fallback" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M5 4.5h9.5A2.5 2.5 0 0 1 17 7v12.5H7.5A2.5 2.5 0 0 1 5 17Z"/>' +
    '<path d="M5 17a2.5 2.5 0 0 1 2.5-2.5H17M9 8.5h4.5M9 12h4.5"/></svg>';

export function renderCardIdentity(identity, {detail = false, location = globalThis.location} = {}) {
    const source = identity && typeof identity === 'object' ? identity : noneIdentity();
    const kind = ['single', 'group', 'none'].includes(source.kind) ? source.kind : 'none';
    const avatarUrl = validateThumbnailUrl(source.avatarUrl, location);
    const image = avatarUrl
        ? '<img src="' + escapeHtml(avatarUrl) + '" alt="" loading="eager" decoding="async" referrerpolicy="same-origin" draggable="false">'
        : '';
    return '<span class="card-identity-avatar" data-has-avatar="' + String(!!avatarUrl) + '">' + FALLBACK_ICON + image + '</span>' +
        '<span class="card-identity-copy">' +
            '<span class="card-identity-label">' + escapeHtml(source.label || (kind === 'group' ? '正在玩的群聊' : '正在玩的卡')) + '</span>' +
            '<span class="card-identity-name">' + escapeHtml(source.name || '未选择角色卡') + '</span>' +
            '<span class="card-identity-chat">' + escapeHtml(source.chatDisplay || '') + '</span>' +
        '</span>';
}

export const cardIdentityHtml = renderCardIdentity;

function fillIdentityElement(element, identity, detail) {
    if (!element) return;
    element.dataset.kind = identity.kind;
    element.classList.toggle('card-identity-detail', detail);
    element.title = identity.tooltip;
    element.setAttribute('aria-label', identity.ariaLabel);
    element.innerHTML = renderCardIdentity(identity, {detail});
}

export function updateCardIdentity(headerElement, drawerElement, identity) {
    const source = identity && typeof identity === 'object' ? identity : noneIdentity();
    fillIdentityElement(headerElement, source, false);
    fillIdentityElement(drawerElement, source, true);
}
