// Same field meanings and order as v3.1's profile, with shoes split from legwear.
export const visualFields={
    面容:'face',身材:'physique',衣着:'outfit',鞋子:'shoes',袜履:'legwear',胸乳:'chest',蜜穴:'privates'
};
// Use one vocabulary for opening labels, appearance records and changes.
const labelsByField={
    面容:['脸庞','面部','容貌','相貌'],身材:['体态','身形','体型','身段'],
    衣着:['服装','服饰','衣服','穿着','着装','穿戴'],鞋子:['鞋靴','鞋履','鞋'],
    袜履:['袜子','袜饰','腿饰'],胸乳:['胸部'],蜜穴:['私处']
};
const visualNames=new Map(Object.entries(visualFields).flatMap(([field,key])=>
    [field,key,...labelsByField[field]].map(name=>[name,field])));
export const visualField=name=>visualNames.get(name)||name;
// Legacy structured labels remain readable for old saves; new records use natural prose.
const bodyParts={
    胸乳:['胸部','乳晕','乳头'],
    蜜穴:['阴丘与毛发','阴唇','阴蒂','穴口与穴道']
};
const sectionFields=new Map(Object.entries(bodyParts).map(([field,parts])=>[parts[0],field]));
const labelledFeature=new RegExp('(?:^|[，,、；;。\\n])\\s*('+[...new Set([...visualNames.keys(),...sectionFields.keys()])].join('|')+')\\s*[：:]\\s*','gu');
export function bodyRecord(field,value){
    if(!Object.hasOwn(bodyParts,field)||typeof value!=='string')return false;
    const text=value.trim();
    let pos=0;
    for(const label of bodyParts[field]){
        const marker=(pos?'；':'')+label+'：';
        const index=text.indexOf(marker,pos);
        if(pos===0?index!==0:index<=pos)return false;
        pos=index+marker.length;
    }
    return pos<text.length;
}
export function bodyFingerprint(value){
    return String(value??'').replace(/[\s，,。、；;：:！!？?“”"'（）()《》·…—\-]+/gu,'').trim();
}
function bodyDescription(field){
    if(field==='胸乳'){
        return '胸乳是女性档案的常驻身体栏，用一两句自然连贯、细腻直白的小说笔法写出，把胸型尺寸与饱满弧度、肤色与软弹触感，以及乳晕乳头的色泽、大小、形态与当下状态自然融为一体。严禁拆成“胸部：…；乳晕：…；乳头：…”这类清单分栏，不写冰冷医学解剖腔，也不写衣料贴合等穿戴细节（衣料归衣着，整体身段归身材）。必须贴合本人年龄、体格、肤色与气质写出鲜明个人差异，严禁与其他女性雷同或套用公版模板。不用“饱满”“正常”“未露”“被遮住”等泛词或占位词。男性留空。';
    }
    return '蜜穴是女性档案的常驻身体栏，用一两句自然连贯、细腻直白的小说笔法写出，把肤色与毛发形态、柔软饱满的色泽轮廓、敏感细节，以及紧致温润和当下状态自然融为一体。严禁拆成“阴丘与毛发：…；阴唇：…；阴蒂：…；穴口与穴道：…”这类清单分栏，不写生硬医学解剖词或恶俗套话。必须贴合本人年龄、体格、肤色、气质与经历写出鲜明个人差异，严禁与其他女性雷同或套用公版模板。不用“饱满”“正常”“未露”“被遮住”等泛词或占位词。男性留空。';
}
export const bodyGuide='女性角色首次建档或胸乳、蜜穴任一栏为空时，结合本人人设、年龄、体型、肤色、气质与当前阶段，用自然连贯的一两句话填实空栏，禁止写成“胸部：…；乳晕：…”或“阴丘与毛发：…；阴唇：…”等机械分栏。做到一女一态、各具特点，补写前先对照 current、existingBodyStyles 与本轮其他女性记录，刻意拉开尺寸、色泽、毛发、质感与句式差异，严禁多位女性写得雷同或套用公版模板。后续正文有展露、触碰或状态变化时，自然融入变化并保留其余有效细节，整栏提交。其他外貌与穿戴栏严格据正文如实记录，不编造。';
export const appearanceQuote='quote 摘录本轮正文连续原句。首次建档或补齐胸乳、蜜穴空栏时，摘该角色本轮出场或描写原句即可核验。';
export const visualDescriptions={
    面容:'写清发色、发型、瞳色与眼神质感，发质和长短、扎法、刘海与碎发、发带或发簪，眉眼鼻唇与脸型轮廓、肤色气色和痣、疤、妆容等辨识特征。',
    身材:'写清身高与体格感、肩颈和锁骨线条、腰臀比例与曲线、腿部长度与匀称度、整体体态及肌肉或柔润质感。',
    衣着:'由内到外或由上到下写全各层款式和主副配色，细写领口、袖口、下摆的剪裁、面料材质与纹理、图案刺绣和腰带、吊坠、披风等配饰。换装后保留仍穿着的层次。',
    鞋子:'写清鞋靴款式、鞋头形状、鞋口高度与收束、鞋跟高度和形状、材质光泽、配色、系带或扣饰及磨损处。',
    袜履:'写清袜长（短袜、中筒、及膝、过膝或连裤袜）、面料厚薄与透肤或哑光质感、配色纹样、袜口贴合情况和腿环、绑带等腿饰。',
    胸乳:bodyDescription('胸乳'),
    蜜穴:bodyDescription('蜜穴')
};
export const appearanceGuide=[
    '每轮都核对主角和人物。首次建档或正文明确性别时在 changes 补录性别，profileGenders 供核对，已存性别优先。性别只凭明确依据提交，不凭称呼猜测。',
    'appearance 存主角和人物的外貌与穿戴，主角填 name=主角。按人核对 missingAppearance 空栏和 refineAppearance 待细化项。资料充分时写全形态、色彩、材质、触感与动态细节，不把整段压成“深蓝短发”“灰外套”“短靴”等短词。初见、补出细节、换装都算变化。每人每栏提交一份完整终态，同类穿戴逐层合写，鞋袜分栏。不同栏依据不同就分行，保留同栏仍有效的特征。只知脱下什么则写该件名称并加 remove:true。',
    '同一句同时写到衣物和身体部位时，共用原句作 quote，按部位分别填栏。下装贴合臀腿曲线、袜口勒出腿肉，分别填身材与相应的衣着、袜履。不能只填衣着，漏掉原句明确写出的身体细节。',
    bodyGuide,appearanceQuote,
    '原文给出的全部细节要如实写清，不回避、不缩水。不填未知、未显露、隐约可见等占位词。动作和表情变化归 changes 的状态栏。',
    ...Object.entries(visualDescriptions).map(([key,text])=>'【'+key+'】'+text)
].join('');
const placeholder=/^(?:未知|未记录|未露|未见|未显露|未公开|暂无|无|待补充|待定|待记录|不明|正常|普通|一般|隐约可见|被(?:衣物|衣服|衣料)?遮住|—)[。.!！]?$/u;
export const validVisual=v=>typeof v==='string'&&!!v.trim()&&!placeholder.test(v.trim());
const generic=v=>/^(?:饱满|丰满|漂亮|好看)[。.！!]?$/u.test(String(v??'').trim());
// Short observations remain usable when they are all we know. Only a
// substantial loss against an existing description needs change evidence.
const brief=(v,prior='')=>generic(v)||prior.length>=10&&
    v.replace(/[\s。.!！]/gu,'').length<=Math.min(16,Math.max(6,prior.length/4));
const changingFields=new Set(['状态','体魄','近身状态','身份','好感']);
const descriptive=new Set(['关系','性格','成长','经历','当前阶段','出身','备注','目标','约定',
    '外貌','武魂说明','能力','领域','斗铠','魂骨','器物','装备','魂灵','魂核','魂技效果','物品简介']);
const changed=/(?:换上|换成|换穿|换了|改穿|穿上|脱下|脱掉|披上|换装|剪短|剪成|染成|变成|变为|改为|转为|恢复|痊愈|受伤|昏迷|昏倒|醒来|清醒|失去|解除|破碎|进化|卸下|戴上|摘下|脱去|取下|赤脚|赤足|光脚)/u;
export function losesVisualDetail(key,value,previous,quote=''){
    // A current condition or role may need only two words. Preserve real changes regardless of length.
    if(changingFields.has(key)){
        if(key==='近身状态'&&/^(?:无|已无|已解除)$/u.test(value))return false;
        if((key==='体魄'||key==='好感')&&Number.isFinite(value))return false;
        return !validVisual(value);
    }
    const visual=Object.hasOwn(visualFields,key);
    if(!(visual||descriptive.has(key))||!validVisual(previous))return false;
    if(visual&&!validVisual(value))return true;
    if(typeof value!=='string'||!value||generic(value))return !generic(previous);
    if(!brief(value,previous))return false;
    if(!visual&&/^(无|暂无|已无|已解除|已失去)$/u.test(value))return false;
    if(changed.test(value)||changed.test(quote)&&String(quote).includes(value)&&!previous.includes(value))return false;
    // A new, directly quoted action can be short even after a detailed scene.
    if(['目标','约定','备注'].includes(key)&&String(quote).includes(value)&&!previous.includes(value)&&!placeholder.test(value))return false;
    return true;
}
export function genderOf(...values){
    for(const value of values){
        const v=String(value??'').trim();
        if(/^(?:男(?:性)?|雄性|male)$/i.test(v))return '男';
        if(/^(?:女(?:性)?|雌性|female)$/i.test(v))return '女';
    }
    return '';
}
export function bookGender(content){
    const label=key=>String(content||'').match(new RegExp('^[ \\t]*'+key+'[ \\t]*[:：][ \\t]*([^，,、。；;\\s]+)','mi'))?.[1];
    return genderOf(label('性别'),label('身份'));
}
export const femaleField=key=>key==='胸乳'||key==='蜜穴';
export function visualChanges(records){
    return records.flatMap(record=>{
        if(!record?.name)return [];
        return Object.entries(visualFields).flatMap(([field,key])=>{
            const value=[field,key,...labelsByField[field]].map(k=>record[k]).find(validVisual);
            return typeof value==='string'&&value.trim()?[{type:'人物',name:record.name,field,value,
                quote:record.quote,remove:record.remove===true}]:[];
        });
    });
}
// Sheet, first encounter and replay resolve the same edition and saved override.
export function appearanceContext(focused=[],book=new Map(),mentioned=[],allState=focused){
    const known=new Map([['主角',new Map()]]);
    for(const r of focused){
        if(r.type!=='人物'&&r.type!=='主角')continue;
        const name=r.type==='主角'?'主角':r.name;
        if(!known.has(name))known.set(name,new Map());
        if(r.value)known.get(name).set(r.field,r.value);
    }
    const lead=known.get('主角').get('姓名');
    for(const name of mentioned)if(name!==lead&&book.has(name)&&!known.has(name))known.set(name,new Map());
    const gaps=Object.create(null),refine=Object.create(null),genders=Object.create(null);
    let needsBody=false;
    for(const [name,fields] of known){
        const gender=genderOf(fields.get('性别'),name==='主角'?'':book.get(name)?.gender);
        if(gender)genders[name]=gender;
        const missing=Object.keys(visualFields).filter(key=>{
            if(femaleField(key)&&(gender==='男'||!gender&&name!=='主角'))return false;
            const value=fields.get(key);
            if(!validVisual(value)||brief(value))return true;
            if(value.length<=6)(refine[name]??=[]).push(key);
            return false;
        });
        if(missing.some(femaleField))needsBody=true;
        if(missing.length)gaps[name]=missing;
    }
    let existingBodyStyles;
    if(needsBody&&Array.isArray(allState)){
        const refs=Object.create(null);
        for(const r of allState){
            if((r?.type!=='人物'&&r?.type!=='主角')||!femaleField(r.field)||!validVisual(r.value))continue;
            const who=r.type==='主角'?'主角':r.name;
            if(!who)continue;
            if(!refs[who]&&Object.keys(refs).length>=8)continue;
            (refs[who]??=Object.create(null))[r.field]=r.value.slice(0,90);
        }
        if(Object.keys(refs).length)existingBodyStyles=refs;
    }
    return {missingAppearance:Object.keys(gaps).length?gaps:undefined,
        refineAppearance:Object.keys(refine).length?refine:undefined,
        profileGenders:Object.keys(genders).length?genders:undefined,
        ...(existingBodyStyles?{existingBodyStyles}:{})};
}
export const missingAppearance=(focused,book)=>appearanceContext(focused,book).missingAppearance;
export const wear=new Set(['衣着','鞋子','袜履']);
const parts=/[，,、；;。\n]+/u;
const action=/^(?:他|她|我|你)?(?:正在|正要|准备|打算|刚要|想要|伸手|抬手|转身|走向|低下头|抬起头|眨了|笑了|看向|望向|点了点头|抬眼|垂眼|眨眼|闭眼|直起|扭动|弯下|挺起|揉了|拨开|整理|拍了|耸了)/u;
const garment=/外套|马甲|披风|夹克|校服|制服|长袍|斗篷|手套|帽子|围裙|围巾|袖套|木屐|[\u4e00-\u9fff]?[衣裙裤衫袍靴鞋袜]/gu;
function wearField(field,text){
    const shoes=/鞋|靴|木屐/.test(text),socks=/袜/.test(text);
    if(shoes===socks||/衣|袍|裙|裤|外套|披风|上装|校服|盔甲/.test(text))return field;
    return shoes?'鞋子':'袜履';
}
// Old deltas can contain a narrated change in place of the resulting outfit.
// Preserve each original quote. A removed layer is never a positive observation.
function splitObservation(row){
    if(!row.value.trim())return [];
    // Keep natural or legacy intimate prose intact without splitting clauses or dropping descriptive verbs.
    if(femaleField(row.field))return validVisual(row.value)?[{...row,value:row.value.trim()}]:[];
    const byField=new Map();
    const pieces=row.value.split(parts),kept=[];
    for(let text of pieces){
        text=text.trim();
        if(!validVisual(text)||action.test(text))continue;
        let field=row.field,remove=false;
        if(wear.has(field)){
            const off=/^(?:脱下|脱掉|脱去|摘下|取下|换下|解下|褪去)(?:了)?/u;
            remove=row.remove===true||off.test(text);
            text=text.replace(off,'').replace(/^(?:身上|身|脚上|脚|外头|外面|头上)?(?:穿上|穿着|套上|套着|换上|披上|披着|戴着|戴上|踩着|踩|穿)(?:了)?/u,'');
            field=wearField(field,text);
        }
        if(!validVisual(text))continue;
        const entry=byField.get(field);
        if(!entry||entry.remove!==remove)byField.set(field,{remove,values:[]});
        byField.get(field).values.push(text);
        kept.push(text);
    }
    // Preserve punctuation and newlines when no legacy action or mixed column was cleaned.
    if(byField.size===1&&byField.has(row.field)&&kept.join('')===pieces.map(p=>p.trim()).join(''))return [row];
    return Array.from(byField,([field,{remove,values}])=>({
        ...row,field,value:values.join('，'),...(remove?{remove:true}:{})
    }));
}
export function normalizeProfiles(rows){
    const explicit=new Set(rows.filter(r=>r&&wear.has(r.field)&&validVisual(r.value)).map(r=>r.name+'\0'+r.field));
    return rows.flatMap(row=>{
        if(!['人物','主角'].includes(row?.type)||!Object.hasOwn(visualFields,row.field)||typeof row.value!=='string')return [row];
        return splitObservation(row).filter(r=>r.field===row.field||!explicit.has(row.name+'\0'+r.field));
    });
}
export function afterRemoval(previous,removed){
    const kinds=new Set(removed.match(garment)||[]);
    return (previous||'').split(parts).filter(piece=>!piece.includes(removed)&&
        !(piece.match(garment)||[]).some(key=>kinds.has(key))).join('，');
}
// A card can be read before the in-card store mounts. Only split labelled
// fields or concrete features, leaving the complete original in 外貌.
// A worn object takes precedence over the body part that locates it.
const features=[
    ['鞋子',/鞋|靴|木屐/u],
    ['袜履',/袜|腿环|腿饰/u],
    ['衣着',/外套|披风|斗篷|夹克|校服|制服|手套|衣|衫|袍|裙|裤|盔甲|皮带|腰带|腰封|吊坠|项链|耳饰|耳坠|手镯|护腕|围巾|腰佩|(?:腰间|颈间|胸前|腕上|肩上|腰侧|脖子上)(?:常|还)?(?:系|挂|戴|佩|别|缀|挎)着?/u],
    ['面容',/发色|发型|发丝|发梢|头发|刘海|[长短黑金白红银蓝棕紫灰卷碎直鬈]发(?!现|出|动|生)|马尾|辫|瞳|眸|眉|眼|鼻梁|五官|脸型|面容|肤色|额角|唇色/u],
    ['身材',/身高|身材|身形|身量|体型|体态|体格|肩宽|肩背|肩颈|腰身|腰线|高挑|修长|魁梧|瘦削|清瘦|挺拔|匀称|娇小/u]
];
function textAppearance(value){
    if(typeof value!=='string')return {};
    const result={};
    const labels=[...value.matchAll(labelledFeature)];
    const append=(field,text)=>{
        if(field&&validVisual(text))result[field]=[result[field],text].filter(Boolean).join('，');
    };
    for(const chunk of value.slice(0,labels[0]?.index).split(parts)){
        for(const piece of chunk.split(/(?:和|与|及)(?=[^和与及]{0,10}(?:鞋|靴|袜))/u)){
            const t=piece.trim();
            if(action.test(t)||/(?:脱下|取下|解下|摘下|掏出|拿起|看了|望向|走进|走出|弯腰|转过身)/u.test(t))continue;
            append(features.find(([,pattern])=>pattern.test(t))?.[0],t);
        }
    }
    for(const [i,m] of labels.entries()){
        const end=labels[i+1]?.index,field=sectionFields.get(m[1]);
        const record=field&&value.slice(m.index+m[0].indexOf(m[1]),end).trim();
        if(bodyRecord(field,record))append(field,record);
        else append(visualField(m[1]),value.slice(m.index+m[0].length,end).trim().replace(/[。；;]$/u,''));
    }
    return result;
}
export function cardAppearance(person){
    if(!person||!Object.keys(person).length)return {};
    const nested=person.appearance,local=textAppearance(nested);
    // The card groups shoes and socks and may attribute an entire sentence
    // to legwear. Use only one text parser for the three wearable columns.
    const splitWear=[...wear].some(key=>local[key]);
    let parsed;
    try{parsed=globalThis.DouluoStateStore?.getAppearanceDetails?.(person);}catch{}
    return Object.fromEntries(Object.entries(visualFields).flatMap(([field,key])=>{
        const fallback=splitWear&&wear.has(field)?undefined:parsed?.[key];
        const text=[person[key],person[field],person.appearanceDetails?.[key],person.appearanceDetails?.[field],
            nested?.[key],nested?.[field],local[field],fallback].find(validVisual);
        return text?[[field,text.trim()]]:[];
    }));
}

