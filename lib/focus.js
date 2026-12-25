const HABITS = new Set(['日常与习惯', '日常与行事', '日常与习性']);
const UPBRINGING = new Set(['出身', '成长背景', '家庭背景', '成长经历', '教养', '家教', '师承', '教育经历']);
const WORD_CHAR = /[\p{L}\p{N}]/u;

function cleanName(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function lower(value) {
    return String(value || '').trim().toLowerCase();
}

function insideLongerName(text, index, name, longerNames) {
    const end = index + name.length;
    for (const longer of longerNames) {
        let from = 0;
        while (from < text.length) {
            const at = text.indexOf(longer, from);
            if (at < 0) break;
            if (at <= index && end <= at + longer.length) return true;
            from = at + longer.length;
        }
    }
    return false;
}

function explicitAt(text, at, name) {
    const beforeChar = at > 0 ? text[at - 1] : '';
    const afterChar = text[at + name.length] || '';
    return (!beforeChar || !WORD_CHAR.test(beforeChar))
        && (!afterChar || !WORD_CHAR.test(afterChar));
}

function explicitMention(text, name, longerNames) {
    let from = 0;
    while (from <= text.length - name.length) {
        const at = text.indexOf(name, from);
        if (at < 0) break;
        if (!insideLongerName(text, at, name, longerNames) && explicitAt(text, at, name)) return true;
        from = at + name.length;
    }
    return false;
}

export function nameMentioned(query, name, knownNames = []) {
    const text = lower(query);
    const target = lower(name);
    if (!target || !text.includes(target)) return false;

    const longerNames = [...new Set(knownNames.map(lower))]
        .filter(other => other.length > target.length && other.includes(target));
    if (Array.from(target).length > 1) {
        let from = 0;
        while (from <= text.length - target.length) {
            const at = text.indexOf(target, from);
            if (at < 0) return false;
            if (!insideLongerName(text, at, target, longerNames)) return true;
            from = at + target.length;
        }
        return false;
    }
    if (explicitMention(text, target, longerNames)) return true;

    const Segmenter = globalThis.Intl?.Segmenter;
    if (typeof Segmenter === 'function') {
        try {
            for (const segment of new Segmenter('zh', {granularity: 'word'}).segment(text)) {
                if (segment.isWordLike && segment.segment.toLowerCase() === target
                    && !insideLongerName(text, segment.index, target, longerNames)) {
                    return true;
                }
            }
        } catch {
            // Explicit delimiters and quotes still work without Intl.Segmenter.
        }
    }
    return false;
}

// Worldbook keys also include places, factions and equipment. Only a key
// shaped like a personal name or address can identify an absent person.
function addresses(name, key) {
    if (typeof key !== 'string' || key.length < 2 || key === name) return false;
    if (name.endsWith(key)) return true;
    const title = key.match(/^(.+?)(?:老师|主任|院长|教授|师傅|师父|师兄|师姐|学长|学姐|先生|女士|教官|队长|长老)$/u);
    return !!title && (name.startsWith(title[1]) || name.endsWith(title[1]));
}

const addressFields = new Set(['别名','别称','昵称','外号','绰号','称号','化名','代号','曾用名','俗称','简称']);
const splitNames = value => String(value ?? '').split(/[,，、;；|｜/]/u).map(cleanName)
    .filter(s => s.length >= 2 && s.length <= 32 && !/[。！？：:\n]/u.test(s) && !/^(?:暂无|未知|不详|未提及|没有|待定)$/u.test(s));

// An address is a property of one card and edition, never a global substitution.
// Never turn a faction, equipment or a shared worldbook trigger into an alias.
export function memoryNames(world = [], state = [], names = []) {
    const owners = new Map(), known = new Set();
    function register(name, key) {
        if (!key || name === key) return;
        if (!owners.has(key)) owners.set(key, name);
        else if (owners.get(key) !== name) owners.set(key, null);
    }
    for (const row of state) {
        if (row?.type !== '人物' || !row.name) continue;
        known.add(row.name);
        if (addressFields.has(row.field)) for (const key of splitNames(row.value)) register(row.name, key);
    }
    for (const row of world || []) {
        if (!row || row.foreign || row.plot || row.control) continue;
        const body = String(row.body || '');
        const literal = body.match(/^\s*(?:姓名|本名|名称)\s*[:：]\s*([^\n，,。；;]{2,32})\s*$/mu)?.[1]?.trim();
        const title = cleanName(row.title).replace(/[（(]女[）)]$/u,'');
        const hasAlias = /^[ \t#*-]*(?:别名|别称|昵称|外号|绰号|化名|代号|曾用名|俗称|简称)\**[ \t]*[:：]/mu.test(body);
        const name = personName(row) || literal ||
            (row.category === '人物' || (hasAlias && /^[\p{L}\p{N}· -]{2,32}$/u.test(title)) ? title : '');
        if (!name) continue;
        known.add(name);
        for (const key of row.matches || []) if (addresses(name, key)) register(name, key);
        for (const m of body.matchAll(/^[ \t#*-]*([\p{L}]{2,5})\**[ \t]*[:：][ \t]*\**([^\r\n]+)/gmu)) {
            if (addressFields.has(m[1])) for (const key of splitNames(m[2])) register(name, key);
        }
    }
    // An event can mention a nickname verbatim. Only a named profile can
    // overrule an explicitly declared alias.
    for (const name of names) if (name && !owners.has(name)) known.add(name);
    const terms = [...new Set([...known, ...owners.keys()])];
    const aliases = [...owners].filter(([key,name]) => name && !known.has(key));
    function expand(text) {
        const matches = aliases.filter(([key]) => nameMentioned(text, key, terms));
        if (!matches.length) return {text, matches};
        const additional = [...new Set(matches.map(([,name]) => name))].filter(name => !text.includes(name));
        return {text:[...additional,text].join(' '), matches};
    }
    function mentioned(text) {
        const result = new Set();
        for (const key of terms) {
            const name = known.has(key) ? key : owners.get(key);
            if (name && nameMentioned(text, key, terms)) result.add(name);
        }
        return result;
    }
    return {expand, mentioned, resolve:name => known.has(name) ? name : owners.get(name) || name};
}

export function mentionedPeople(world, query, names = []) {
    return memoryNames(world, [], names).mentioned(query);
}

export function focusState(state, query, world = []) {
    const rows = Array.isArray(state) ? state : [];
    const names = [];
    const seenNames = new Set();
    const presence = new Map();

    for (const row of rows) {
        if (row?.type !== '人物') continue;
        const name = cleanName(row.name);
        if (!name) continue;
        if (!seenNames.has(name)) {
            seenNames.add(name);
            names.push(name);
        }
        if (row.field === '在场') presence.set(name, cleanName(row.value));
    }

    const mentioned = memoryNames(world, rows, names).mentioned(query);
    return rows.filter(row => {
        if (!row || typeof row !== 'object') return false;
        if (row.type !== '人物') return true;
        const name = cleanName(row.name);
        return !!name && (presence.get(name) === '是' || mentioned.has(name));
    });
}

function personName(row) {
    const label = typeof row?.label === 'string' ? row.label
        : typeof row?.comment === 'string' ? row.comment : '';
    return label.match(/(?:^|[|｜])人物[·・]\s*([^\s|｜（(]+)/u)?.[1]?.trim() || '';
}

function unreliablePhrase(text) {
    if (/^[“”"'「『‘《]/u.test(text)) return true;
    if (/^(?:(?:说话|语气|语音|对白|台词)?示例(?:台词|对白)?|对白|台词|口头禅)(?:\s*[:：]|$)/u.test(text)) return true;
    return /(?:未来关系|后续关系|未来感情|感情走向|关系走向|可能关系|推定|推测|猜测|臆测|推断)/u.test(text);
}

function profileSection(title) {
    if (title === '声线与原声') return 'voice';
    if (title.split('与').includes('性格') || HABITS.has(title)) return 'traits';
    if (UPBRINGING.has(title)) return 'upbringing';
    if (title === '身份') return 'identity';
    return '';
}

function profilePhrases(body) {
    const parts = {voice: [], traits: [], upbringing: [], identity: []};
    let section = '';
    for (const raw of String(body || '').split(/\r\n?|\n/u)) {
        const line = raw.trim().replace(/\*\*|__/gu, '');
        if (!line) continue;
        const bullet = line.match(/^[-*•·－]\s*(.+)$/u);
        const heading = !bullet && line.match(/^(?:#{1,6}\s*)?([^:：]{1,24})[:：]\s*(.*)$/u);
        if (!bullet) section = heading ? profileSection(heading[1].trim()) : '';
        if (!section) continue;
        let phrase = (bullet ? bullet[1] : heading[2]).trim();
        if (!phrase || unreliablePhrase(phrase)) continue;
        if (section === 'identity') {
            // Only the opening description. Later sentences often recount plot turns.
            phrase = phrase.replace(/^[男女]，(?:人类，)?/u, '').split(/(?<=。)/u, 1)[0];
        }
        if (phrase) parts[section].push(phrase);
    }
    return parts;
}

const HINT_LIMIT = 140;
const social = text => /待人|说话|开口|称呼|礼数|礼貌|教养|分寸|脾气|性子|话不多/u.test(text);

function makeHint(name, phrases, injected) {
    const prefix = name + '：';
    if (prefix.length >= HINT_LIMIT) return '';

    const compactInjected = injected.replace(/\s+/gu, ' ');
    const alreadyInjected = phrase => injected.includes(phrase)
        || compactInjected.includes(phrase.replace(/\s+/gu, ' ').trim());
    // Preserve complete observations. Clipping mid-sentence can drop a negation or qualification.
    let hint = prefix;
    for (const phrase of phrases) {
        if (alreadyInjected(phrase) || hint.includes(phrase)) continue;
        const join = hint === prefix || /[。！？]$/u.test(hint) ? '' : '；';
        if (hint.length + join.length + phrase.length <= HINT_LIMIT) hint += join + phrase;
    }
    if (hint === prefix) return '';
    return injected.includes(hint) ? '' : hint;
}

export function dialogueProfiles(world, query, state, injected = '') {
    const worldRows = Array.isArray(world) ? world : [];
    const stateRows = Array.isArray(state) ? state : [];
    const injectedText = typeof injected === 'string' ? injected : String(injected ?? '');
    const presence = new Map();
    const stateNames = [];

    for (const row of stateRows) {
        if (row?.type !== '人物') continue;
        const name = cleanName(row.name);
        if (!name) continue;
        stateNames.push(name);
        if (row.field === '在场') presence.set(name, cleanName(row.value));
    }

    const people = [];
    for (const row of worldRows) {
        if (!row || row.foreign || row.plot) continue;
        const name = personName(row);
        if (name) people.push({row, name});
    }
    const voices = [], backgrounds = [];
    if (!people.length) return {voices, backgrounds};

    const named = mentionedPeople(worldRows, query, stateNames);
    const ordered = [
        ...people.filter(person => named.has(person.name)),
        ...people.filter(person => !named.has(person.name) && presence.get(person.name) === '是')
    ];

    const emitted = new Set();
    for (const {name, row} of ordered) {
        if (emitted.size >= 4) break;
        if (emitted.has(name)) continue;
        const {voice, traits, upbringing, identity} = profilePhrases(row.body ?? row.content);
        // Preserve the original order when the observations fit. Otherwise favor social traits.
        if ([name, ...voice, ...traits].join('；').length > HINT_LIMIT)
            traits.sort((a,b) => Number(social(b)) - Number(social(a)));
        const tone = makeHint(name, [...voice, ...traits], injectedText);
        const hasRole = stateRows.some(r => r.type === '人物' && r.name === name && r.field === '身份' && r.value);
        const background = makeHint(name, hasRole ? upbringing : [...upbringing, ...identity], injectedText + '\n' + tone);
        if (!tone && !background) continue;
        emitted.add(name);
        if (tone) voices.push(tone);
        if (background) backgrounds.push(background);
    }
    return {voices, backgrounds};
}

// The offstage planner gets habits and voice only, never a retrospective biography.
export function profileHints(world, query, state, injected = '') {
    return dialogueProfiles(world, query, state, injected).voices;
}
