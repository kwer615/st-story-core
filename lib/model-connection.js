import {issue} from './channel-issues.js';
import {endpointUrl} from './schemes.js';
import {modelNames} from './provider-service.js';

const prefix='/api/backends/chat-completions/';
const bearer=key=>key?'Bearer '+key:'';

// Use the host's Custom route only for an explicit scheme selection. Keep
// the account's active chat profile, secrets and prompt hooks out of this path.
function hostRequest(context,target,authorization,payload) {
    const chat=payload!==undefined;
    const suffix=chat?'/chat/completions':'/models';
    if(!target.endsWith(suffix))throw issue('relayPath');
    if(!context?.()?.getRequestHeaders)throw issue('relay');
    const headers=new Headers(context().getRequestHeaders());
    headers.set('Content-Type','application/json');
    const body={
        chat_completion_source:'custom',
        secret_id:'interleaf-explicit-scheme',
        custom_url:target.slice(0,-suffix.length),
        custom_include_headers:JSON.stringify({Authorization:authorization}),
    };
    if(chat){
        const {model,messages,stream,tools,tool_choice,...extra}=payload;
        // Pass provider-specific fields through the host's body extension.
        // In particular, do not drop toolConfig or the reasoning settings.
        Object.assign(body,{model,messages,stream,tools,tool_choice,custom_include_body:JSON.stringify(extra)});
    }
    return {
        url:prefix+(chat?'generate':'status'),
        options:{method:'POST',headers,body:JSON.stringify(body),credentials:'same-origin',redirect:'error',cache:'no-store'},
    };
}

export function chatRequest(context,config,key,body) {
    const url=new URL(endpointUrl(config.url,'chat'));
    if(config.connection==='tavern')return hostRequest(context,url.href,bearer(key),body);
    const headers={'Content-Type':'application/json'};
    if(key)headers.Authorization=bearer(key);
    return {url,options:{
        method:'POST',headers,body:JSON.stringify(body),credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
    }};
}
export function networkError(connection) {
    return issue(connection==='tavern'?'relayNetwork':'network');
}

export async function modelList(context,db,keys,data,signal) {
    const {url,key,schemeId,connection}=data;
    if(connection!=='tavern')return db('models',{url,key,schemeId},signal);
    const token=key||(schemeId&&keys['scheme:'+schemeId])||'';
    const req=hostRequest(context,endpointUrl(url,'models'),bearer(token));
    let response;
    try{
        response=await fetch(req.url,{...req.options,signal});
    }catch{
        signal.throwIfAborted();
        throw networkError(connection);
    }
    if(!response.ok)throw issue('relay',response.status);
    const result=await response.json().catch(()=>null);
    signal.throwIfAborted();
    if(result?.error||!result)throw issue('relayList');
    try{return modelNames(result);}catch{throw issue('relayList');}
}
