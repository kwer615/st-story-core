import {endpointUrl} from './schemes.js';
export async function listModels(store,{url,key,schemeId},signal){
    const target=endpointUrl(url,'models');
    const saved=schemeId&&!key?store.getSecrets():{};
    const token=key||(Object.hasOwn(saved,schemeId)?saved[schemeId]:'');
    const response=await fetch(target,{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
        signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
        headers:token?{Authorization:'Bearer '+token}:{}});
    if(!response.ok)throw Object.assign(Error(),{upstream:response.status});
    return modelNames(await response.json());
}
export function modelNames(body){
    const rows=Array.isArray(body)?body:body?.data??body?.models;
    if(!Array.isArray(rows))throw new SyntaxError();
    const names=rows.map(row=>typeof row==='string'?row:row?.id??row?.name??row?.model)
        .filter(name=>typeof name==='string'&&name.trim()).map(name=>name.trim());
    return {models:[...new Set(names)].sort()};
}
export function preferences(store,op,{action,id,value,scope,scopes,name,url}){
    if(op==='secrets'){
        if(action==='list')return {secrets:store.getSecrets()};
        if(action==='set')store.setSecret(id,value);
        else if(action==='delete')store.deleteSecret(id);
        else throw new TypeError();
    }else{
        if(action==='list')return {avatars:store.getAvatars(scopes)};
        if(action==='set')store.setAvatar(scope,name,url);
        else if(action==='delete')store.deleteAvatar(scope,name);
        else throw new TypeError();
    }
    return {ok:true};
}
