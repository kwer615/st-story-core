// The score belongs to the active branch. Stage and behavior always come from the same scale.
const stages=[
    [-100,'死敌','拒绝近身合作，言语冰冷带刺'],
    [-59,'敌视','排斥提防，语气生硬'],
    [-19,'疏离','保持距离，简短客套'],
    [0,'初识','礼貌观察，保持分寸'],
    [20,'友善','遇事主动相助，语气自然亲近'],
    [45,'信赖','彼此托付，默契护短，言语关切'],
    [70,'倾心','牵挂安危，偏袒与亲近符合已有关系'],
    [90,'生死相随','危难时不离不弃，愿共同承担后果']
];
export const favorGuide='首次实际互动、好感缺分或态度改变时，按本局已有交情给出当前总分（-100 到 100 的整数）和本次态度依据，如“32 · 肯把船借给你”。初次相识无前情从 0 起，日常小幅变化，不能把增减量当总分。阶段由程序计算：'+
    stages.map(([min,name],i)=>name+min+'～'+((stages[i+1]?.[0]??101)-1)).join('、');
const stageLabel=new RegExp('^(?:[（(]?('+stages.map(x=>x[1]).join('|')+')[）)]?)(?=$|[ ·，,：:。；;])','u');
const trim=s=>s.replace(/^[\s·，,：:；;。]+/u,'').trim();
function parse(value){
    const text=String(value??'').trim();
    const match=text.match(/^(?:好感(?:度)?\s*[:：]?\s*)?([+-]?\d{1,3})(?:\s*\/\s*100|分|点)?(?=$|[\s（(·，,：:；;。])/u);
    if(!match)return {note:text};
    const score=Math.min(100,Math.max(-100,Number(match[1])));
    return {score,note:trim(trim(text.slice(match[0].length)).replace(stageLabel,''))};
}
export const favorScore=value=>parse(value).score;
export const hasFavorScore=value=>favorScore(value)!==undefined;
export function favorText(value,previous,context){
    const {score=parse(previous).score,note}=parse(value);
    if(score===undefined)return note;
    const [,name,cue]=stages.findLast(([min])=>score>=min);
    const parts=[score+'（'+name+'）',note];
    if(context){
        const {relation='',personality=''}=context;
        let hint=cue;
        if(score>=20&&/师长|老师|教师|师父|师傅/u.test(relation))
            hint=(score>=45?'认可判断，遇险护短':'严格示范，主动指点')+'，关切藏在提醒里，保持师徒分寸';
        else if(score>=45&&/母亲|妈妈|生母|养母|干妈|娘亲|母子|母女/u.test(relation))hint='慈母护短，挂念起居与安危，语气温柔';
        else if(score>=45&&/父亲|父子|父女|兄妹|姐弟|姐妹|兄弟|亲属|亲人|祖父|祖母/u.test(relation))hint='以家人身份关照和维护对方，保持亲情分寸';
        else if(/清冷|内敛|寡言|外冷|孤高/u.test(personality))hint+='，说话仍然克制';
        parts.push(hint);
    }
    return parts.filter(Boolean).join(' · ');
}
