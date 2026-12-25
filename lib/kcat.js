import {
    fieldGuide,
    summaryGuide,
    fieldDescriptions,
    effectGuide,
    playerSkillQuote,
    itemGuide,
    moduleGuide,
} from './field-guide.js';
import { admissionGuide } from './inventory.js';
import { playerAudit } from './player.js';
import { commonFields, commonGuide } from './card-template.js';
import { visualDescriptions, appearanceQuote } from './appearance.js';

import { presetFrame, replyName } from './preset-channel.js';

// K 猫协议。两次 context 都是本地组好的历史消息，没有可执行的查询或写入接口。
const text = { type: 'string' },
    number = { type: 'integer' },
    bool = { type: 'boolean' };
const array = (items) => ({ type: 'array', items });
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const rows = (fields, required) => array(obj(fields, required));
const strings = (keys) => Object.fromEntries(keys.map((key) => [key, text]));
const indexed = (description) => ({
    type: 'string',
    description: description + '，序列化为 JSON 字符串，未变省略。',
});
const described = (description) => ({ ...text, description });
const evidence = described('从本轮正文逐字摘取可核对的连续原句，保留关键对象和变化，2至100字。');
const ownerName = described('主角统一填主角，人物用档案规范全名，分人记录，不将旁观者的变化转给他人。');
const visuals = Object.fromEntries(Object.entries(visualDescriptions).map(([key, desc]) => [key, described(desc)]));
const ringFields = {
    spirit: described('单个所属武魂的准确名称，详细特性写入 changes 的武魂说明。'),
    ring: { ...number, description: '所属武魂的魂环序号，从一开始。' },
    color: described('按所属武魂和环号写实际颜色、光泽和释放时已见的色彩变化'),
    years: described('写明该环实际年限和单位，进化后填最新数值，不由颜色推算'),
    quote: described('本轮正文的连续原句，新增招式应含招名。'),
};
const playerRing = {
    ...ringFields,
    spirit: described('主角所属武魂名，特性另写 changes 的武魂说明。' + fieldDescriptions.武魂说明),
};
const ring = { name: described('具名人物全名，不含主角'), ...ringFields };
const schemas = {
    recall: obj({ picks: rows({ id: text, original: bool, focus: text, node: number }, ['id']), search: text }, [
        'picks',
    ]),
    memory: obj(
        {
            events: rows(
                {
                    ...strings(['title', 'kind', 'place', 'quote']),
                    priorId: described('回忆或转述直接来自哪条旧原话，取本轮提供的编号。'),
                    priorQuote: described('仅当 priorId 指向 P 开头的原文时，逐字摘录其中直接相关的一句。'),
                    follows: described('本轮接着办理哪件旧事，填它的编号。'),
                    refutes: described('本轮明确澄清的传闻或正式取消的旧约编号。'),
                    summary: described(summaryGuide),
                    people: array(text),
                    knownBy: array(text),
                    outcomeFor: array(text),
                    views: rows(strings(['name', 'belief', 'quote']), ['name', 'belief', 'quote']),
                    part: number,
                },
                ['title', 'summary', 'quote']
            ),
            corrections: rows({ id: text, quote: text, wrong: text, right: text }, ['id', 'quote', 'wrong', 'right']),
            playerNotes: rows(
                { kind: described('玩家原话的性质'), quote: text, heardBy: array(text), cues: array(text) },
                ['kind', 'quote']
            ),
            signals: rows(
                {
                    part: number,
                    quote: evidence,
                    cues: array(described('日后可能让人想起这句原文的具体动作、感觉或说法。只用于检索。')),
                },
                ['part', 'quote', 'cues']
            ),
            lookback: rows(
                { part: number, quote: evidence, search: described('用来查旧原话的检索词，不作为事实。') },
                ['part', 'quote', 'search']
            ),
        },
        ['events']
    ),
    modules: obj(
        {
            modules: rows(
                {
                    extend: described('仅扩展已存在的体系时填目录原编号'),
                    name: described('用能辨明长期管理对象和用途的名称'),
                    group: described('按所属事务和层级分组，区分同时推进的项目'),
                    stage: described('根据已发生的进展选择现有阶段，暂停与已结束的项目保留原状'),
                    rule: described('写明持续管理的对象、各字段如何联动、推进或结束的条件与依据'),
                    quote: evidence,
                    cells: rows(
                        {
                            id: described('独立字段编号，以英文字母开头，计算时按此编号引用'),
                            name: described('写明追踪对象、指标与必要单位'),
                            group: described('按关联对象和用途组织字段层级'),
                            left: described('计算式左侧引用的同模块数值字段编号'),
                            op: described('仅用 + - * / 之一体现已确认的计算关系'),
                            right: described('计算式右侧引用的同模块数值字段编号'),
                            kind: described('按用途区分数值、进度、文本、列表、表格、对象与计算，沿用已有字段类型'),
                            value: described(moduleGuide),
                            max: { type: 'number', description: '进度字段的真实目标总量，应与当前进度使用相同单位' },
                        },
                        ['id', 'name', 'kind']
                    ),
                },
                ['quote']
            ),
        },
        ['modules']
    ),
    delta: obj(
        {
            sceneChanged: {
                ...bool,
                description: '以最后落脚点核实是否实际换场，途经、计划与同一地点的补充描述不算换场',
            },
            changes: rows(
                {
                    type: described('主角、人物或场景。主角真名也归主角'),
                    name: ownerName,
                    field: described(
                        playerAudit +
                            '姓名不作变更项。魂环和招式分别填 playerRings 和 playerSkills。新人物有据时补性别、当前身份、好感总分和武魂说明。按 profileReview 核对缺项。'
                    ),
                    value: described(fieldGuide),
                    quote: evidence,
                    remove: { ...bool, description: '仅明确脱下某件穿戴时使用，值为该件名，其他层次保持' },
                },
                ['type', 'field', 'value', 'quote']
            ),
            cast: rows(
                {
                    name: described('本轮具名互动人物的准确姓名，排除主角和仅被提及者'),
                    presence: described('按最后实际互动地点填是、附近、否、远程或不明。离场写否，提及不算到场。'),
                    quote: evidence,
                },
                ['name', 'presence', 'quote']
            ),
            appearance: rows(
                {
                    name: described('主角填主角。正文提及外貌、衣着、鞋袜必须分栏记录。人物填姓名。'),
                    ...visuals,
                    quote: described(appearanceQuote),
                    remove: { ...bool, description: '只知脱下某件时单列该件，明确换装则另记换后的全貌' },
                },
                ['name', 'quote']
            ),
            playerRings: rows(playerRing, ['spirit', 'ring', 'quote']),
            playerSkills: rows(
                {
                    ...playerRing,
                    skill: described('主角本轮明确的纯招名，第几魂技单独填 ring。'),
                    effect: described(effectGuide),
                    quote: described(playerSkillQuote),
                },
                ['spirit', 'skill', 'quote']
            ),
            soulRings: rows(ring, ['name', 'spirit', 'ring', 'quote']),
            soulSkills: rows(
                {
                    ...ring,
                    replaces: described('本轮确已演化替换的旧招名，普通使用不填'),
                    cause: described('复制本楼证明能力来源改变和招式演化的原句'),
                    intervention: described('逐字摘录促成变化的玩家实际输入'),
                    skill: described('该武魂确有依据的招名'),
                    effect: described(effectGuide),
                },
                ['name', 'spirit', 'skill', 'effect', 'quote']
            ),
            inventory: rows(
                {
                    owner: ownerName,
                    remove: array({ ...number, description: '整件交出、用尽或归还时填该持有人的原编号' }),
                    consume: indexed('编号对应消耗数量'),
                    add: rows(
                        {
                            name: described(
                                admissionGuide + '物品确切名称，容器保留内含清单，来历与用途写 description'
                            ),
                            quantity: { ...number, description: '结尾仍持有的新增数量，物品单位写入简介' },
                            kind: described('按用途填常备、消耗、临时、杂物、食物、干粮或药剂；关系任务的信物标常备'),
                            description: described(itemGuide),
                            everyDays: { ...number, description: '明确每隔几天用一份才填写' },
                            expiresDays: { ...number, description: '仅按已知保质期填几天后失效' },
                        },
                        ['name']
                    ),
                    quote: evidence,
                },
                ['owner', 'quote']
            ),
            itemScope: indexed('持有人、原编号对应的物品类别或周期'),
            itemNotes: indexed('glossary 序号对应简介。' + itemGuide),
            closed: rows(
                {
                    name: ownerName,
                    floor: { ...number, description: '照录承诺所在的原楼号' },
                    quote: evidence,
                    result: described('仅明确兑现或取消时填已履行或取消，不能因过期推断'),
                },
                ['name', 'floor', 'result', 'quote']
            ),
            extras: rows(
                {
                    id: described('已有模块的原编号'),
                    cell: described('该模块中的字段编号'),
                    name: described('用能指明对象和追踪内容的属性名'),
                    group: described('该属性所属事务或分类'),
                    quote: evidence,
                    value: described(moduleGuide),
                    change: { type: 'number', description: '仅在原字段为数值且本轮明确增减量时填带符号差值' },
                },
                ['quote']
            ),
        },
        ['changes']
    ),
    world: obj(
        {
            people: rows(
                strings(['name', 'basis', 'goal', 'activity', 'opportunity', 'stage', 'condition', 'resultId']),
                ['basis', 'activity']
            ),
            plot: obj(
                {
                    ...strings(['basis', 'subject', 'progress', 'condition', 'signal', 'stage', 'changedBy']),
                    step: number,
                    omit: array(text),
                    actors: array(text),
                    adjust: rows({ id: text, when: text, omit: array(text), cancel: bool }, ['id']),
                },
                ['basis', 'step', 'stage', 'progress']
            ),
            developments: rows(strings(['basis', 'subject', 'progress', 'condition', 'signal']), [
                'basis',
                'subject',
                'progress',
            ]),
        },
        ['people', 'developments']
    ),
};
export const channelModes = { required: 'K 猫（强制工具）', auto: 'K 猫（自动）', json: '纯 JSON（兼容）' };
export function channelMode(mode) {
    return Object.hasOwn(channelModes, mode) ? mode : 'required';
}
const generic = {
    delta: structuredClone(schemas.delta),
    world: structuredClone(schemas.world),
    recall: structuredClone(schemas.recall),
};
delete generic.world.properties.plot;
delete generic.recall.properties.picks.items.properties.node;
const genericSchema = generic.delta;
for (const name of ['playerRings', 'playerSkills', 'soulRings', 'soulSkills']) delete genericSchema.properties[name];
Object.assign(genericSchema.properties.changes.items.properties, {
    field: described(commonFields),
    value: described(commonGuide),
});
function schemaFor(role, template) {
    const base = template?.base === 'generic' && Object.hasOwn(generic, role) ? generic[role] : schemas[role];
    if (role === 'delta' && template?.fields?.some((f) => f.target && f.target !== 'world')) {
        const facets = rows({ ...strings(['target', 'owner', 'item', 'group', 'name', 'value']), quote: evidence }, [
            'target',
            'group',
            'name',
            'value',
            'quote',
        ]);
        return obj({ ...base.properties, facets }, base.required);
    }
    if (role === 'world' && template?.fields?.some((f) => f.target === 'world')) {
        const details = rows(strings(['group', 'name', 'value']), ['group', 'name', 'value']);
        const entry = base.properties.developments.items;
        return obj(
            {
                ...base.properties,
                developments: rows({ ...entry.properties, details }, entry.required),
                ...(base.properties.plot
                    ? { plot: obj({ ...base.properties.plot.properties, details }, base.properties.plot.required) }
                    : {}),
            },
            base.required
        );
    }
    return base;
}
export function channelFrame(role, mode, instructions, data, config = {}) {
    const review = role === 'delta' && data.reviewStructure === true;
    if (role === 'recall')
        instructions +=
            '\n只返回 JSON {"picks":[{"id":"目录编号","original":true,"focus":"要找的细节"' +
            (config.template?.base === 'generic' ? '' : ',"node":1') +
            '}]}。必要时可附加 search 字符串，picks 为空也能追查。';
    if (review)
        instructions +=
            '基本更新完成后，仅当本轮实际开始了需要持续管理、多个变量联动的事务，或已有模块要新增字段、改变阶段时，在 changes 同级加 design:true。日常活动、临时帮忙、单件制作和已有字段数值变化省略。这里只作判断，不设计模块。';
    if (mode === 'json')
        return {
            messages: [
                { role: 'system', content: instructions },
                { role: 'user', content: JSON.stringify(data) },
            ],
        };
    const base = schemaFor(role, config.template);
    const schema = review ? obj({ ...base.properties, design: bool }, base.required) : base;
    if (!schema) throw Error('未知副模型任务');
    if (role === 'delta')
        instructions +=
            '其中 consume、itemScope、itemNotes 这三个按编号索引的对象单独编码成 JSON 字符串，其余按字段结构填写。';
    return presetFrame(role, mode, instructions, data, schema, config);
}
function object(value) {
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
        } catch {
            throw Error('模型未返回有效 JSON');
        }
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('模型未返回有效对象');
    return value;
}
function unpackMap(row, key) {
    if (typeof row?.[key] === 'string') row[key] = row[key].trim() ? object(row[key]) : {};
}
export function channelResult(role, mode, message, template) {
    const calls = message?.tool_calls;
    if ((calls != null && !Array.isArray(calls)) || calls?.length > 1 || (calls?.length && message.function_call))
        throw Error('K 猫返回多个或无效结果，未写入');
    const call = calls?.[0]?.function || message?.function_call;
    if (
        (calls?.length && !call) ||
        (call && (mode === 'json' || ![replyName, 'reply'].includes(String(call.name || '').toLowerCase())))
    )
        throw Error('副模型未提交本轮结果，未写入');
    if (!call && mode === 'required') throw Error('强制工具通道没有收到 kmiao_reply，未写入');
    const payload = object(call ? call.arguments : message?.content);
    const wrapped = Object.hasOwn(payload, 'game_content');
    if (!wrapped && (call || 'think_nya' in payload || 'query' in payload))
        throw Error('K 猫缺少 game_content，未写入');
    const raw = wrapped ? object(payload.game_content) : payload;
    const { properties, required } = schemaFor(role, template);
    for (const key of required) if (!Array.isArray(raw[key])) throw Error('未收到本轮的 ' + key + ' 清单，未写入');
    const result = Object.fromEntries(
        Object.keys(properties)
            .filter((k) => Object.hasOwn(raw, k))
            .map((k) => [k, raw[k]])
    );
    if (role === 'delta') {
        if (raw.design === true) result.design = true;
        unpackMap(result, 'itemScope');
        unpackMap(result, 'itemNotes');
        if (Array.isArray(result.inventory)) for (const edit of result.inventory) unpackMap(edit, 'consume');
    }
    return result;
}
