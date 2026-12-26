import {storageAvatar} from './card-storage.js';
export const eras=['D1','D2','D2·神界','D3','D4'];
const calendars={'斗魂历':'D1','魂导历':'D2','神界历':'D2·神界','联邦历':'D3','星海历':'D4'};
export const isCalendarLabel=name=>Object.hasOwn(calendars,name);
export const calendarLabels=Object.freeze(Object.keys(calendars));
const titles={'神界':'D2·神界','绝世唐门':'D2','龙王传说':'D3','终极斗罗':'D4','斗罗大陆':'D1'};
export const character=ctx=>ctx.groupId==null?ctx.characters?.[ctx.characterId]:undefined;
export function cardKey(ctx){
    const char=character(ctx);
    return ctx.groupId!=null?'group:'+ctx.groupId:storageAvatar(ctx)||char?.name||ctx.name2||'';
}
const stem=name=>name.trim().replace(/^v?\d+(?:\.\d+)+[\s·_-]*/i,'').replace(/[\s·_-]*v?\d+(?:\.\d+)+$/i,'').trim();
export function cardSource(ctx,config){
    const char=character(ctx),embedded=char?.data?.character_book;
    const selection=config.cardBooks?.[cardKey(ctx)];
    if(selection==='__none__')return {name:''};
    if(selection)return {name:selection};
    // Chat bindings follow a save or branch. Only card-level evidence identifies the source book.
    const names=Array.from(ctx.getWorldInfoNames?.()||[]).filter(n=>typeof n==='string'&&n);
    const binding=char?.data?.extensions?.world;
    const title=char?.name||char?.data?.name||ctx.name2||'';
    const exact=[binding,embedded?.name,title].find(n=>n&&names.includes(n));
    if(exact)return {name:exact,embedded};
    if(!ctx.getWorldInfoNames&&binding)return {name:binding,embedded};
    if(embedded?.entries)return {name:embedded.name||binding||title||'内嵌世界书',embedded,inline:true};
    const base=stem(title);
    const family=base&&names.filter(n=>stem(n)===base&&n!==ctx.chatMetadata?.world_info)
        .sort((a,b)=>b.localeCompare(a,'zh',{numeric:true}))[0];
    if(family)return {name:family};
    if(!ctx.getWorldInfoNames&&config.book&&config.book!==ctx.chatMetadata?.world_info)return {name:config.book};
    return {name:''};
}
export const resolveCardBook=(ctx,config)=>cardSource(ctx,config).name;

export function calendarEra(value){
    const text=typeof value==='string'?value:'';
    for(const [label,era] of Object.entries(calendars))if(text.includes(label))return era;
    return '';
}
export function detectCardEra(ctx){
    const vars=ctx.chatMetadata?.variables;
    const savedState=vars?.douluo_state;
    const stateEra=savedState&&!savedState.uninitialized?savedState.era:undefined;
    for(const value of [stateEra,vars?.douluo_era])if(eras.includes(value))return value;
    try{
        const rtState=/四时长卷/.test(character(ctx)?.name||ctx.name2||'')&&globalThis.DouluoRuntime?.getState?.();
        const value=rtState&&!rtState.uninitialized?rtState.era:undefined;
        if(eras.includes(value))return value;
    }catch{}
    const chat=ctx.chat||[];
    let opening;
    for(let i=chat.length-1;i>=0;i--){
        const msg=chat[i],text=msg?.mes;
        if(typeof text!=='string'||msg.is_hidden)continue;
        if(text.includes('<douluo_scene')){
            const last=[...text.matchAll(/<douluo_scene\b[^>]*?\btime\s*=\s*["'][^"']*?(斗魂历|魂导历|神界历|联邦历|星海历)/gu)].at(-1);
            if(last)return calendars[last[1]];
        }
        if(!opening&&msg.is_user!==false){
            const label=text.match(/【进入纪元\s*·\s*([^】]+)】/u)?.[1];
            if(label)opening=Object.keys(titles).find(title=>label.includes(title));
        }
    }
    return titles[opening];
}
// A frontend event can arrive before the card commits its variables.
export function cardClock(context,current){
    let hint;
    function era(){
        const detected=detectCardEra(context());
        if(hint&&(hint.scope!==current()||detected!==hint.previous))hint=null;
        return hint?.value||detected||'';
    }
    function sync(value){
        if(eras.includes(value))hint={scope:current(),previous:detectCardEra(context()),value};
        return era();
    }
    return {era,sync};
}
