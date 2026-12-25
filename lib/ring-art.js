// 四时长卷 v3.1 · profiles/status.js, profiles/colors.js and hud.js ring artwork.
import {parseRingYearsV3} from './soul-rings.js';

const RING_COLOR_SCANNER_V3 = [
    // 1) 复合专名（整段命中优先，精确记录原色与双色配比）
    { re: /神赐灿金|神赐金|百万年|灿金|曜金|圣金|日冕金/g, hex: '#f59e0b', inner: '#fde047', star: '#fef9c3', glow: '#f59e0b', label: '神赐灿金' },
    { re: /凶兽橙金|橙金|凶兽/g, hex: '#f97316', inner: '#facc15', star: '#fef08a', glow: '#f97316', duo: true, label: '凶兽橙金' },
    { re: /玫瑰金|粉金|瑞兽/g, hex: '#f472b6', inner: '#fbbf24', star: '#fde68a', glow: '#f472b6', duo: true, label: '玫瑰金' },
    { re: /暗赤金|修罗血金/g, hex: '#991b1b', inner: '#f5b800', star: '#fde047', glow: '#dc2626', duo: true, label: '暗赤金' },
    { re: /赤金|烈金|炽金|熔金|血金/g, hex: '#dc2626', inner: '#f5b800', star: '#fde047', glow: '#ef4444', duo: true, label: '赤金' },
    { re: /暗金|乌金|鎏金/g, hex: '#b45309', inner: '#facc15', star: '#fef08a', glow: '#d97706', duo: true, label: '暗金' },
    { re: /淡金|气血金/g, hex: '#eab308', inner: '#fef08a', star: '#fef9c3', glow: '#eab308', label: '淡金' },
    { re: /白金|铂金/g, hex: '#eef2f7', inner: '#f5b800', star: '#fde047', glow: '#f5b800', duo: true, isWhite: true, label: '白金' },
    { re: /蓝银/g, hex: '#2563eb', inner: '#e2e8f0', star: '#f8fafc', glow: '#3b82f6', duo: true, label: '蓝银' },
    { re: /银白|月华银|圣银|星银|白银/g, hex: '#cbd5e1', inner: '#f8fafc', star: '#ffffff', glow: '#94a3b8', isWhite: true, label: '银白' },
    { re: /冰蓝|霜蓝|极冰蓝|冰碧/g, hex: '#38bdf8', inner: '#bae6fd', star: '#e0f2fe', glow: '#38bdf8', label: '冰蓝' },
    { re: /星海蓝|星蓝|深蓝|幽蓝|苍蓝|靛蓝|海蓝|蔚蓝|碧蓝/g, hex: '#2563eb', inner: '#93c5fd', star: '#dbeafe', glow: '#3b82f6', label: '星海蓝' },
    { re: /翡翠绿|翡翠|琉璃翠|碧玉|碧绿|翠绿|森绿|生机/g, hex: '#10b981', inner: '#6ee7b7', star: '#a7f3d0', glow: '#10b981', label: '翠绿' },
    { re: /幽冥青|鬼火绿|幽绿|毒绿/g, hex: '#14b8a6', inner: '#5eead4', star: '#99f6e4', glow: '#14b8a6', label: '幽冥青' },
    { re: /极光青|薄荷青|青碧|青翠/g, hex: '#06b6d4', inner: '#a5f3fc', star: '#cffafe', glow: '#06b6d4', label: '青碧' },
    { re: /血红|猩红|绯红|赤红|朱红|丹霞|暗红/g, hex: '#dc2626', inner: '#f87171', star: '#fecaca', glow: '#dc2626', label: '血红' },
    { re: /霓虹粉|赛博粉|电光粉|玫红/g, hex: '#ec4899', inner: '#f9a8d4', star: '#fce7f3', glow: '#ec4899', label: '玫粉' },
    { re: /樱花粉|樱粉|桃粉|浅粉|粉红/g, hex: '#f472b6', inner: '#fbcfe8', star: '#fce7f3', glow: '#f472b6', label: '樱花粉' },
    { re: /虚空紫|混沌紫|暗紫|幽紫|邪紫|魔紫/g, hex: '#6d28d9', inner: '#c4b5fd', star: '#ede9fe', glow: '#7c3aed', label: '暗紫' },
    { re: /苍紫|幽兰|星紫|薰衣草/g, hex: '#8b5cf6', inner: '#ddd6fe', star: '#ede9fe', glow: '#8b5cf6', label: '苍紫' },
    { re: /琥珀橙|落日橙|赤橙/g, hex: '#f97316', inner: '#fed7aa', star: '#ffedd5', glow: '#f97316', label: '琥珀橙' },
    { re: /亡灵灰|苍灰|烟灰|灰白/g, hex: '#94a3b8', inner: '#e2e8f0', star: '#f1f5f9', glow: '#94a3b8', label: '亡灵灰' },
    // 2) 斗罗原著标准年限色（绝不漏判！）
    { re: /十万年/g, hex: '#dc2626', inner: '#f87171', star: '#fecaca', glow: '#dc2626', label: '十万年红' },
    { re: /万年/g, hex: '#14141c', inner: '#3f3f52', star: '#232330', glow: '#14141c', isBlack: true, label: '万年黑' },
    { re: /千年/g, hex: '#9333ea', inner: '#c084fc', star: '#e9d5ff', glow: '#9333ea', label: '千年紫' },
    { re: /百年/g, hex: '#eab308', inner: '#fde047', star: '#fef08a', glow: '#eab308', label: '百年黄' },
    { re: /十年/g, hex: '#eef2f7', inner: '#cbd5e1', star: '#ffffff', glow: '#94a3b8', isWhite: true, label: '十年白' },
    // 3) 原子色词（按原文左→右顺序任意组合双色/三色，如 黑红/红黑/黑金/紫金/蓝金/绿金/冰蓝金纹/白紫/黑白/青紫）
    { re: /黑|玄|墨|暗影|深渊/g, hex: '#14141c', inner: '#3f3f52', star: '#232330', glow: '#14141c', isBlack: true, label: '玄黑' },
    { re: /红|赤|血|绯|朱/g, hex: '#dc2626', inner: '#f87171', star: '#fecaca', glow: '#dc2626', label: '赤红' },
    { re: /金|鎏/g, hex: '#f5b800', inner: '#fde047', star: '#fef9c3', glow: '#f5b800', label: '金' },
    { re: /黄|琥珀/g, hex: '#eab308', inner: '#fde047', star: '#fef08a', glow: '#eab308', label: '明黄' },
    { re: /紫|靛/g, hex: '#9333ea', inner: '#c084fc', star: '#e9d5ff', glow: '#9333ea', label: '紫色' },
    { re: /蓝|蔚|湛/g, hex: '#2563eb', inner: '#93c5fd', star: '#dbeafe', glow: '#3b82f6', label: '湛蓝' },
    { re: /青|碧/g, hex: '#06b6d4', inner: '#a5f3fc', star: '#cffafe', glow: '#06b6d4', label: '青碧' },
    { re: /绿|翠/g, hex: '#10b981', inner: '#6ee7b7', star: '#a7f3d0', glow: '#10b981', label: '翠绿' },
    { re: /橙|橘/g, hex: '#f97316', inner: '#fed7aa', star: '#ffedd5', glow: '#f97316', label: '炽橙' },
    { re: /粉|桃|樱|玫/g, hex: '#f472b6', inner: '#fbcfe8', star: '#fce7f3', glow: '#f472b6', label: '绯粉' },
    { re: /银/g, hex: '#cbd5e1', inner: '#f8fafc', star: '#ffffff', glow: '#94a3b8', isWhite: true, label: '星银' },
    { re: /白|雪|圣/g, hex: '#eef2f7', inner: '#cbd5e1', star: '#ffffff', glow: '#94a3b8', isWhite: true, label: '莹白' },
    { re: /灰/g, hex: '#94a3b8', inner: '#e2e8f0', star: '#f1f5f9', glow: '#94a3b8', label: '灰雾' },
];

function isDarkHexV3(hex) {
    const m = String(hex || '').match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (!m) return false;
    const lum = 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16);
    return lum < 58;
}

function isLightHexV3(hex) {
    const m = String(hex || '').match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (!m) return false;
    const lum = 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16);
    return lum > 215;
}

// Keep the stored name independent of the default tier. Only paint with validated hex.
function mixRingLightV3(base, tint, weight) {
    return '#' + [1,3,5].map(i => {
        const a=parseInt(base.slice(i,i+2),16), b=parseInt(tint.slice(i,i+2),16);
        return Math.round(a+(b-a)*weight).toString(16).padStart(2,'0');
    }).join('');
}
function namedRingPaintV3(raw, pigment) {
    const accent = /砂|沙|沙漏|流时|暮光|晨曦|暖/.test(raw) ? '#e7bd79'
        : /雪|冰|霜|凛|寒|冷|月|雾凇/.test(raw) ? '#a5e5ff'
        : /火|炎|焰|熔|日落/.test(raw) ? '#fa6744'
        : /海|潮|雨|水/.test(raw) ? '#2699cd'
        : /夜|星|暮|梦|幻/.test(raw) ? '#967eee'
        : /森|竹|苔|松/.test(raw) ? '#4aa681' : '';
    const depth = /深|暗|沉|浓/.test(raw) ? -0.34 : /浅|淡|柔|雾|薄/.test(raw) ? 0.32 : 0;
    if (pigment && !accent && !depth) return null;
    let ink=pigment?.hex || accent;
    if (!ink) {
        // An invented name without a known pigment gets a stable, editable swatch.
        let seed=0;
        for (const c of raw) seed=(Math.imul(seed,31)+c.codePointAt(0))>>>0;
        ink=['#9476ef','#d6508a','#34b4bc','#449ddb','#ba6060','#9975be','#55af7a','#df854a'][seed%8];
    }
    if(depth) ink=mixRingLightV3(ink,depth<0?'#101326':'#ffffff',Math.abs(depth));
    const inner=mixRingLightV3(ink,accent||'#ffffff',accent&&pigment ? 0.70 : 0.4);
    return {label:raw,kind:'duo',ink,inner,star:mixRingLightV3(inner,'#ffffff',0.78),
        glow:mixRingLightV3(ink,'#576387',0.26),stops:null};
}

function resolveRingColorV3(colorInput, yearsInput) {
    const raw = String(colorInput || '').trim().slice(0,160);
    // 1) 自定义 Hex（支持单色 #ff4d6d 或双色/多色 #18181b/#e11d48）
    const hexRaw = raw.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g);
    if (hexRaw && hexRaw.length >= 1) {
        const hexes = hexRaw.map((h) => h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h);
        const c0 = hexes[0];
        const c1 = hexes[1] || '';
        const c2 = hexes[2] || '';
        const dark0 = isDarkHexV3(c0);
        const light0 = isLightHexV3(c0);
        if (c1) {
            return {
                kind: dark0 ? 'dark-duo' : (light0 ? 'white-duo' : 'duo'),
                ink: c0,
                inner: c1,
                star: c2 || c1,
                glow: dark0 ? c1 : c0,
                stops: hexes.length >= 3 && !/^[^#]+\s+#/.test(raw) ? hexes.slice(0, 5) : null,
                label: raw.replace(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})/g, '').replace(/[\/|,，\s]+/g, '').trim() || '自定义魂环',
            };
        }
        return {
            kind: dark0 ? 'black' : (light0 ? 'white' : 'solid'),
            ink: c0,
            inner: dark0 ? '#525263' : (light0 ? '#cbd5e1' : c0),
            star: dark0 ? '#272736' : c0,
            glow: light0 ? '#94a3b8' : c0,
            stops: null,
            label: raw.replace(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})/g, '').trim() || '自定义魂环',
        };
    }

    // 2) 真正的多彩光谱（严格区分九彩/极光与神赐灿金，绝不把神赐灿金误画成粉色！）
    if (raw) {
        if (/幻彩|极光|虹彩|棱彩|棱镜|aurora|iridescent|prism/i.test(raw)) {
            return {
                kind: 'aurora',
                ink: '#38bdf8',
                inner: '#f472b6',
                star: '#fde047',
                glow: '#818cf8',
                stops: ['#ff6ec4', '#7873f5', '#38bdf8', '#4ade80', '#facc15', '#ff6ec4'],
                label: raw,
            };
        }
        if (/九彩|七彩|彩环|彩虹|rainbow|colorful/i.test(raw)) {
            return {
                kind: 'rainbow',
                ink: '#ff4d6d',
                inner: '#facc15',
                star: '#38bdf8',
                glow: '#c084fc',
                stops: ['#ff4d6d', '#ff9f1c', '#ffe66d', '#2ec4b6', '#3a86ff', '#8338ec', '#ff4d6d'],
                label: raw,
            };
        }

        // 3) 按字符串位置从左到右扫描所有非重叠色词（确保“黑红”=黑外红内、“红黑”=红外黑内、“冰蓝金纹”=冰蓝外金内）
        const occupied = new Array(raw.length).fill(false);
        const found = [];
        for (const tok of RING_COLOR_SCANNER_V3) {
            tok.re.lastIndex = 0;
            let m;
            while ((m = tok.re.exec(raw)) !== null) {
                const start = m.index;
                const end = start + m[0].length;
                let overlap = false;
                for (let i = start; i < end; i++) {
                    if (occupied[i]) { overlap = true; break; }
                }
                if (overlap) continue;
                for (let i = start; i < end; i++) occupied[i] = true;
                found.push({ pos: start, length:m[0].length, tok });
            }
        }
        found.sort((a, b) => a.pos - b.pos);
        const ordered = [];
        for (const item of found) {
            if (!ordered.length || ordered[ordered.length - 1].hex !== item.tok.hex) {
                ordered.push(item.tok);
            }
        }

        if (ordered.length >= 2) {
            const p = ordered[0];
            const s = ordered[1];
            const t = ordered[2] || null;
            return {
                kind: p.isBlack ? 'dark-duo' : (p.isWhite ? 'white-duo' : 'duo'),
                ink: p.hex,
                inner: s.hex,
                star: t ? t.hex : s.hex,
                glow: p.isBlack ? s.hex : (p.isWhite ? s.hex : p.hex),
                stops: null,
                label: raw,
            };
        }
        if (ordered.length === 1) {
            const only = ordered[0];
            const mixed = namedRingPaintV3(raw,only);
            if (mixed && found[0].length !== raw.length) return mixed;
            return {
                kind: only.duo ? (only.isWhite ? 'white-duo' : 'duo') : (only.isBlack ? 'black' : (only.isWhite ? 'white' : 'solid')),
                ink: only.hex,
                inner: only.inner,
                star: only.star || only.inner,
                glow: only.glow || only.hex,
                stops: null,
                label: raw || only.label,
            };
        }
    }

    if(raw && !/^(?:未知|无|暂无|待定|默认|自动|[\d.]+(?:万|千|百)?年?)$/.test(raw)) return namedRingPaintV3(raw);
    // Only an absent color or a year expression falls back to the ring's age.
    const y = parseRingYearsV3(yearsInput);
    if (Number.isFinite(y)) {
        if (y >= 1000000) return { kind: 'solid', ink: '#f59e0b', inner: '#fde047', star: '#fef9c3', glow: '#f59e0b', stops: null, label: '百万年灿金' };
        if (y >= 200000) return { kind: 'duo', ink: '#f97316', inner: '#facc15', star: '#fef08a', glow: '#f97316', stops: null, label: '凶兽橙金' };
        if (y >= 100000) return { kind: 'solid', ink: '#dc2626', inner: '#f87171', star: '#fecaca', glow: '#dc2626', stops: null, label: '十万年红' };
        if (y >= 10000) return { kind: 'black', ink: '#14141c', inner: '#3f3f52', star: '#232330', glow: '#14141c', stops: null, label: '万年黑' };
        if (y >= 1000) return { kind: 'solid', ink: '#9333ea', inner: '#c084fc', star: '#e9d5ff', glow: '#9333ea', stops: null, label: '千年紫' };
        if (y >= 100) return { kind: 'solid', ink: '#eab308', inner: '#fde047', star: '#fef08a', glow: '#eab308', stops: null, label: '百年黄' };
    }
    return { kind: 'white', ink: '#eef2f7', inner: '#cbd5e1', star: '#ffffff', glow: '#94a3b8', stops: null, label: '十年白' };
}
function ringTotem(v) {
    const stops = Array.isArray(v.stops) && v.stops.length >= 2
        ? v.stops
        : (v.kind === 'aurora'
            ? ['#ff6ec4', '#7873f5', '#38bdf8', '#4ade80', '#facc15']
            : v.kind === 'rainbow'
                ? ['#ff4d6d', '#ff9f1c', '#ffe66d', '#2ec4b6', '#3a86ff', '#8338ec']
                : null);
    const palette = Array.isArray(stops) ? stops.filter((c, i, arr) => i === 0 || c !== arr[i - 1]) : [];
    if (palette.length > 1 && palette[0] === palette[palette.length - 1]) palette.pop();
    if (palette.length >= 3) {
        const n = palette.length;
        const c21 = 2 * Math.PI * 21;
        const c26 = 2 * Math.PI * 26;
        const c23 = 2 * Math.PI * 23;
        const c14 = 2 * Math.PI * 14;
        const seg21 = c21 / n;
        const seg26 = c26 / n;
        const seg23 = c23 / n;
        const seg14 = c14 / n;
        const haloArcs = palette.map((c, i) =>
            `<circle class="dl-ring-halo" cx="32" cy="32" r="23" stroke="${c}" stroke-width="4.4" opacity="0.26" stroke-dasharray="${(seg23 + 0.8).toFixed(2)} ${(c23 - seg23).toFixed(2)}" stroke-dashoffset="${(-i * seg23).toFixed(2)}"/>`
        ).join('');
        const outerArcs = palette.map((c, i) =>
            `<circle cx="32" cy="32" r="21" stroke="${c}" stroke-width="3" stroke-dasharray="${(seg21 + 0.8).toFixed(2)} ${(c21 - seg21).toFixed(2)}" stroke-dashoffset="${(-i * seg21).toFixed(2)}"/>`
            + `<circle cx="32" cy="32" r="26" stroke="${c}" stroke-width="1.35" stroke-dasharray="2.4 9.2" stroke-dashoffset="${(-i * seg26).toFixed(2)}"/>`
        ).join('');
        const tickPaths = [
            ['M32 3v6', palette[0]],
            ['M55 32h6', palette[Math.floor(n / 4)] || palette[1]],
            ['M32 55v6', palette[Math.floor(n / 2)] || palette[2]],
            ['M3 32h6', palette[Math.floor((3 * n) / 4)] || palette[n - 1]],
        ].map(([d, c]) => `<path d="${d}" stroke="${c}" stroke-width="1.9" stroke-linecap="round"/>`).join('');
        const innerArcs = palette.map((c, i) =>
            `<circle cx="32" cy="32" r="14" stroke="${c}" stroke-width="1.5" stroke-dasharray="${(seg14 + 0.6).toFixed(2)} ${(c14 - seg14).toFixed(2)}" stroke-dashoffset="${(-i * seg14).toFixed(2)}"/>`
        ).join('');
        return `<span class="dl-ring-totem" data-ring-kind="${v.kind}" style="--ring-ink:${palette[0]};--ring-inner:${palette[Math.floor(n / 2)]};--ring-glow:${v.glow || palette[Math.floor(n / 2)]}" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none">${haloArcs}<g class="dl-ring-orbit">${outerArcs}${tickPaths}</g><g class="dl-ring-orbit dl-ring-orbit-inner"><ellipse cx="32" cy="32" rx="15.5" ry="19.5" stroke="${palette[Math.floor(n / 3)]}" stroke-width="1.25" opacity="0.85"/>${innerArcs}</g><path class="dl-ring-star" fill="${v.star || palette[2] || '#fde047'}" stroke="${palette[0]}" stroke-width="0.65" d="m32 23 2.1 6.9 6.9 2.1-6.9 2.1L32 41l-2.1-6.9L23 32l6.9-2.1Z"/></svg></span>`;
    }
    const haloStroke = v.glow || v.ink;
    const outerStroke = v.ink;
    const innerStroke = v.inner;
    const starFill = v.star || v.inner;
    const starStroke = v.kind === 'black' ? '#71718a' : (v.kind === 'white' ? '#94a3b8' : 'none');
    return `<span class="dl-ring-totem" data-ring-kind="${v.kind}" style="--ring-ink:${v.ink};--ring-inner:${v.inner};--ring-glow:${v.glow || v.ink}" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none"><circle class="dl-ring-halo" cx="32" cy="32" r="23" stroke="${haloStroke}" stroke-width="4.4" opacity="0.24"/><g class="dl-ring-orbit" stroke="${outerStroke}"><circle cx="32" cy="32" r="26" stroke-width="1.2" stroke-dasharray="2.4 11.2"/><circle cx="32" cy="32" r="21" stroke-width="2.8" stroke-dasharray="72 9 22 29"/><path d="M32 3v6M55 32h6M32 55v6M3 32h6" stroke-width="1.8" stroke-linecap="round"/></g><g class="dl-ring-orbit dl-ring-orbit-inner" stroke="${innerStroke}"><ellipse cx="32" cy="32" rx="15.5" ry="19.5" stroke-width="1.35"/><circle cx="32" cy="32" r="13.5" stroke-width="1.2" stroke-dasharray="30 5 9 6"/></g><path class="dl-ring-star" fill="${starFill}" stroke="${starStroke}" stroke-width="0.7" d="m32 23 2.1 6.9 6.9 2.1-6.9 2.1L32 41l-2.1-6.9L23 32l6.9-2.1Z"/></svg></span>`;
}
// All pigments come from the card renderer. Do not interpolate text from a save into SVG.
export function ringArt(color,years){
    const v=resolveRingColorV3(color,years);
    if(!v||![v.ink,v.inner,v.star,v.glow,...(v.stops||[])].every(x=>!x||/^#[a-f0-9]{6}$/i.test(x)))return '';
    return ringTotem(v);
}
