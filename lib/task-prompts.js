import { personalFields } from './people.js';
import { playerChanges, playerGuide } from './player.js';
import { appearanceGuide, visualFields } from './appearance.js';
import { instruction as memoryPrompt } from './memory-prompts.js';
import { fieldGuide, itemGuide, moduleGuide } from './field-guide.js';
import { inventoryGuide } from './inventory.js';
import { worldInstruction, evidenceGuide } from './evolution.js';
import { designInstruction } from './design.js';
import { commonFields, commonGuide, instructionsFor } from './card-template.js';
const deltaExample = {
    sceneChanged: false,
    playerRings: [],
    playerSkills: [],
    soulRings: [],
    soulSkills: [],
    appearance: [
        {
            name: '姓名',
            ...Object.fromEntries(Object.keys(visualFields).map((k) => [k, '本栏完整细节'])),
            quote: '原句',
        },
    ],
    inventory: [
        {
            owner: '主角或姓名',
            remove: [],
            consume: {},
            add: [
                {
                    name: '物名',
                    quantity: 1,
                    kind: '常备|消耗|临时|杂物|食物|干粮|药剂',
                    description: '来历、外观材质、用途与现状',
                },
            ],
            quote: '原句',
        },
    ],
    cast: [{ name: '姓名', presence: '是', quote: '原句' }],
    changes: [{ type: '人物', name: '姓名', field: '状态', value: '保留有效细节并写清变化后的现状', quote: '原句' }],
};
const { playerRings, playerSkills, soulRings, soulSkills, ...basicExample } = deltaExample;

const genericStatus = [
    '按本楼 parts 最后实际发生的一幕更新快照。只返回 JSON ' + JSON.stringify(basicExample),
    'setting 是卡片背景和世界书参考，不能当作本楼发生的事。根据本轮正文、上次状态和世界观更新场景，区分实际到达、回忆、提及和计划，时间只精确到有依据的程度。换场填 sceneChanged=true。changes 每项和各专用栏 quote 必须在本楼同一段连续出现，2至100字。未变化用空数组。保留同一栏仍有效的细节。',
    '主角统一填 type 和 name 为主角，排除在 cast 之外。其他具名参与者按最后实际位置填 cast，presence 为是、附近、否、远程或不明。只提及和路人不建档。检查条件、承诺、地点、持有者、健康、关系等的变化，避免带入已结束的情况。',
    commonFields,
    commonGuide,
    appearanceGuide,
    inventoryGuide,
    '已有 attributes 按 id 和 cell 更新 extras。',
    moduleGuide,
].join('\n');
const worldWithoutPlot = [
    evidenceGuide,
    '根据本局已经发生的事、当前场景和卡片背景，推演离场人物和周围环境会出现的新变化。setting 是背景，只有本局记录能证明一件事已经发生。',
    '每个候选人只知道自己的 evidence，听闻和约定不算亲历或完成。根据 plan、trail 和离场时间选择本人会采取的行动。受阻就写清条件。没有变化的事不用重复。只有本楼有结果证据才写已落实或已中止。旁人看得到的迹象放在 opportunity，不擅自替玩家行动。',
    '只返回 JSON {"people":[{"name":"候选人姓名","basis":"本人的 evidence 编号，含前缀","goal":"目标","activity":"新行动","stage":"推进中|等待|待印证|已落实|已中止","condition":"下一步条件","resultId":"本楼结果的证据编号","opportunity":"可见迹象"}],"developments":[{"basis":"facts 编号","subject":"地点、组织或事件，沿用已有名称","progress":"新变化","condition":"后续条件","signal":"当地能观察到的影响"}]}。没有进展时相应数组留空。',
].join('\n');
const douluoStatus = [
    '按本楼最后实际发生的一幕更新快照，返回 JSON ' + JSON.stringify(deltaExample),
    '每项 quote 从本轮 parts 内单段复制连续2至100字。只交有依据的变化，未变化的清单填 []，不提交占位行。',
    '换场填 sceneChanged=true。header 是开场，已有的时间、地点、天气、阶段会自动保留，只填结尾确实发生的变化。跳时写新日期，只有相对时间就照写“几个月后”等。地点与主角位置写实际落脚点，排除途经地和打算去的地方。',
    'cast 单独核对每位直接参与互动的具名人物，排除主角及其真名，在场只填一次，changes 不再重复。按结尾位置填在场：是、附近、否、远程、不明。离开的填否，仅被提到的人不算参与。路人不建档。',
    'changes 记录人物、主角和场景的变化。约定、关系与好感按互动对象归入对方档案。对照 profileReview 核对本轮出场人物缺项，按本轮原句补齐有依据的内容。',
    '人物字段：' +
        personalFields.filter((k) => !Object.hasOwn(visualFields, k)).join('、') +
        '。主角：' +
        playerChanges.join('、') +
        '。场景：时间、地点、天气、阶段、下一步。',
    fieldGuide,
    playerGuide,
    appearanceGuide,
    inventoryGuide,
    '额外的长期单项属性可写 extras（name、group、value、quote）。更新已有属性用 attributes 里的 id 和字段 cell 编号，填最终 value 或数值增量 change，附 quote。已有基本字段不重复。',
    moduleGuide,
].join('\n');
function basePrompt(role, generic) {
    switch (role) {
        case 'memory':
        case 'recall':
            return memoryPrompt(role, !generic);
        case 'world':
            return generic ? worldWithoutPlot : worldInstruction;
        case 'modules':
            return designInstruction;
        case 'delta':
            return generic ? genericStatus : douluoStatus;
        default:
            throw Error('未知任务 ' + role);
    }
}

export function taskPrompt(role, template, data = {}) {
    const prompt = instructionsFor(template, role, basePrompt(role, template?.base === 'generic'));
    if (data.setting && (role === 'memory' || role === 'recall'))
        return (
            prompt + '\nsetting 里的卡片和世界书只用来辨认人物、称呼和背景。记叙本局经历要能在实际对话里找到依据。'
        );
    if (role !== 'delta') return prompt;
    const noteTask = data.glossary
        ? '另为 glossary 中的旧物品补全简介，返回同一 JSON 的 itemNotes 对象，键是 glossary 序号，只供物品页展示。' +
          itemGuide
        : '';
    const checkTask = data.promises?.length
        ? '逐件检查 promises。本人已经履行或明确得知取消时才写 closed，照抄 name、原 floor，有 eventId 也要照抄。result 填已履行或取消，quote 摘自本轮或该人 later 中能证明结果的原话。准备、过期、旁人的猜测都不能结案。只把新约写进 changes。'
        : '';
    return [prompt, noteTask, checkTask].filter(Boolean).join('\n');
}
