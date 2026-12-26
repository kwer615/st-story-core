// Decoder for pre-template saves. The 3.2 card also ships this adapter via
// its registered runtime. Ordinary templates do not opt into these channels.
import {personalFields} from './people.js';
import {playerChanges,playerAudit,playerGuide} from './player.js';
import {fieldDescriptions,fieldGuide,effectGuide,playerSkillQuote,moduleGuide} from './field-guide.js';
import {appearanceGuide,visualFields} from './appearance.js';
import {inventoryGuide} from './inventory.js';
import {readSkills,readRings,readPlayerPowers} from './soul-skills.js';
const text = { type: 'string' },
    number = { type: 'integer' },
    bool = { type: 'boolean' };
const array = (items) => ({ type: 'array', items });
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const rows = (fields, required) => array(obj(fields, required));
const described = (description) => ({ ...text, description });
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
const records={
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
};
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

export const statusAdapter={
    prompt:douluoStatus,
    records,
    guide:fieldGuide,
    fields:playerAudit+'姓名不作变更项。魂环和招式分别填 playerRings 和 playerSkills。新人物有据时补性别、当前身份、好感总分和武魂说明。按 profileReview 核对缺项。',
    decode({raw,lead,verified,user,parts,npc,powers}){
        const player=readPlayerPowers(raw,lead,verified,user?[...parts,{text:user}]:parts);
        const rings=readRings(npc(raw.soulRings),verified);
        const skills=readSkills(npc(raw.soulSkills),powers,verified,rings);
        return {...player,...(rings.length?{soulRings:rings}:{}),...(skills.length?{soulSkills:skills}:{})};
    }
};
export function statusOf(template){
    if(template?.status)return template.status;
    if(template?.version===2||template?.base==='generic')return;
    return statusAdapter;
}
