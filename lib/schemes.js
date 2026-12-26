import {randomId} from './id.js';
export const roles={recall:'发送前召回',memory:'本轮总结（记忆）',delta:'状态更新',world:'世界演化',vector:'向量',rerank:'重排'};
const endpointFor=role=>['vector','rerank'].includes(role)?role:'chat';
export const schemeTimeout={min:5,max:900,default:90};
export const validTimeout=seconds=>Number.isInteger(seconds)&&seconds>=schemeTimeout.min&&seconds<=schemeTimeout.max;
export const defaults={
    vector:{url:'https://cofi.date/v1/embeddings',model:'Qwen3-Embedding-8B',timeout:10},
    rerank:{url:'https://cofi.date/v1/rerank',model:'Qwen3-Reranker-8B',timeout:7}
};
const paths={models:'models',chat:'chat/completions',vector:'embeddings',rerank:'rerank'};
export function endpointUrl(rawUrl,kind){
    const invalid=()=>new TypeError('请填写 HTTPS 或本机 HTTP 地址，不能带账号、查询参数或片段');
    if(!Object.hasOwn(paths,kind)||typeof rawUrl!=='string'||/[?#\\\r\n]/.test(rawUrl)||!/^https?:\/\/[^/]+/i.test(rawUrl.trim()))throw invalid();
    let url;
    try{url=new URL(rawUrl);}catch{throw invalid();}
    if(url.username||url.password||url.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw invalid();
    // A scheme can be shared. Only replace recognized API routes, never a custom proxy path.
    const path=url.pathname.replace(/\/+$/,'')||'/v1';
    const root=path.replace(/\/(?:chat\/completions|embeddings|rerank|models)$/i,'');
    url.pathname=root!==path||kind==='models'||/\/v1$/i.test(path)?root+'/'+paths[kind]:path;
    return url.href;
}
function assigned(config,role){
    const id=config.assignments?.[role];
    return id&&config.schemes?.find(s=>s.id===id);
}
export function resolveRoleConfig(config,keys,role){
    const s=assigned(config,role);
    if(!s)return {...config.profiles?.[role],key:keys?.[role]};
    return {...s,url:endpointUrl(s.url,endpointFor(role)),key:keys?.['scheme:'+s.id]||''};
}
export function resolveRetrievalConfig(config,keys){
    const result={...config.retrieval,key:keys?.retrieval||''};
    for(const role of ['vector','rerank']){
        const s=assigned(config,role);
        if(!s)continue;
        result[role]=true;
        result[role+'Url']=endpointUrl(s.url,role);
        result[role+'Model']=s.model;
        result[role+'Key']=keys?.['scheme:'+s.id]||'';
        result[role+'Retries']=s.retries;
        result[role+'Timeout']=s.timeout;
    }
    return result;
}
// Only these fields may be written to extension settings.
function fields(s){
    return {url:s.url?.trim()||'',model:s.model?.trim()||'',
        retries:Number(s.retries??0),timeout:Number(s.timeout??schemeTimeout.default),
        toolMode:s.toolMode||'required',effort:s.effort||'',
        ...(s.connection==='tavern'?{connection:'tavern'}:{})};
}
export function makeScheme(input,id=randomId()){
    const name=input.name?.trim(),data=fields(input);
    if(!name||!data.model)throw Error('请填写方案名称和模型名称');
    endpointUrl(data.url,'models');
    if(!Number.isSafeInteger(data.retries)||data.retries<0||!validTimeout(data.timeout))
        throw Error('请检查重试次数和超时秒数');
    return {id,name,...data};
}
export function putScheme(config,scheme){
    const i=config.schemes.findIndex(s=>s.id===scheme.id);
    if(i<0)config.schemes.push(scheme);
    else config.schemes[i]=scheme;
}
export function removeScheme(config,id){
    config.schemes=config.schemes.filter(s=>s.id!==id);
    for(const role of Object.keys(roles))if(config.assignments[role]===id)config.assignments[role]='';
}
export function migrateLegacyProfiles(config,keys={}){
    config.schemes??=[];
    config.assignments??={};
    for(const role of Object.keys(roles))config.assignments[role]??='';
    if(config.schemes.length){
        let changed=false;
        for(const scheme of config.schemes)if(Object.hasOwn(scheme,'kind')){
            delete scheme.kind;
            changed=true;
        }
        return changed;
    }
    const seen=new Map();
    function add(role,data,key,enabled=true){
        const values=fields(data);
        let url;
        try{url=endpointUrl(values.url,endpointFor(role));}catch{return false;}
        const fingerprint=JSON.stringify([{...values,url},key||'']);
        if(!seen.has(fingerprint)){
            const id=randomId();
            seen.set(fingerprint,id);
            config.schemes.push({id,name:roles[role]+' · '+(values.model||'未命名'),...values});
            if(key)keys['scheme:'+id]=key;
        }
        if(enabled)config.assignments[role]=seen.get(fingerprint);
        return true;
    }
    // Retire migrated records so clearing a selection cannot re-enable a legacy task.
    for(const role of ['recall','memory','delta','world']){
        const old=config.profiles?.[role];
        if(old?.url&&add(role,old,keys[role]))delete config.profiles[role];
    }
    const r=config.retrieval;
    if(r)for(const role of ['vector','rerank']){
        if(!r[role]&&!r[role+'Url']&&!r[role+'Model']&&!r[role+'Retries'])continue;
        const base=defaults[role];
        if(add(role,{url:r[role+'Url']||base.url,model:r[role+'Model']||base.model,
            retries:r[role+'Retries'],timeout:r[role+'Timeout']||base.timeout},keys.retrieval,!!r[role])){
            for(const suffix of ['','Url','Model','Retries','Timeout'])delete r[role+suffix];
        }
    }
    return config.schemes.length>0;
}
