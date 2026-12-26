import { issueCode, problemText } from './channel-issues.js';
import { escapeHtml as h } from './html.js';

// Bounded session history. Only enumerated codes and counts can be serialized.
// The key of a chat is its existing opaque SQLite scope, never its file name.
const key = 'st-story-core:diagnostics:1';
const capacity = 200;
const titles = {
    recall:'首次召回', followup:'二次核对', retrieval:'记忆检索', novels:'资料检索',
    memory:'记忆写入', delta:'状态更新', world:'世界演化', modules:'模块设计',
    backup:'存档备份', models:'拉取模型', author:'模板草稿', assembly:'请求组装', recallPlan:'召回结果',
};
const stages = {
    start:'开始', retry:'等待重试', returned:'已返回', failed:'失败', stopped:'已停止',
    fallback:'改用本地检索', selected:'已选', saved:'已保存', storage:'复核存档',
    assembled:'已注入', absent:'无注入', missing:'注入不完整', partial:'部分完成',
};
const reading = new Set(['recall','followup','retrieval','novels','assembly','recallPlan']);
const failed = new Set(['failed','partial','fallback','missing','storage']);
const numbers = ['time','job','ms','http','retries','limit','wait','count','items','indexed','reranked','embeddingsRetries','rerankRetries'];
const retried = e => e.kind==='retry' || e.kind==='storage' || !!(e.embeddingsRetries || e.rerankRetries);
function clean(input) {
    if (!input || !Object.hasOwn(titles,input.role) || !Object.hasOwn(stages,input.kind)) return;
    const out = { role:String(input.role),kind:String(input.kind) };
    for (const k of numbers) if (Number.isSafeInteger(input[k]) && input[k]>=0) out[k] = input[k];
    if (!out.time || out.time>8640000000000000) return;
    if (input.issue) out.issue=issueCode(input.issue);
    for(const k of ['vectorError','rerankError']){
        const value=input[k];
        if(typeof value==='string'&&/^(?:HTTP [1-5]\d{2}|超时|服务或返回格式异常)$/.test(value))out[k]=value;
    }
    if (['K 猫','JSON'].includes(input.channel)) out.channel=input.channel;
    if (typeof input.scope==='string' && /^[0-9a-f]{64}$/.test(input.scope)) out.scope=input.scope;
    return out;
}
export function createRunLog() {
    let scope='', entries=[], serial=0;
    try {
        const data = JSON.parse(globalThis.sessionStorage?.getItem(key) || '[]');
        if (Array.isArray(data)) entries = data.slice(0,capacity).map(clean).filter(e=>e?.scope);
    } catch { /* A blocked store must not block sending. */ }
    for(const e of entries) serial=Math.max(serial,e.job||0);
    function flush() {
        try {
            const saved=entries.filter(e=>e.scope);
            if (saved.length) globalThis.sessionStorage?.setItem(key,JSON.stringify(saved));
            else globalThis.sessionStorage?.removeItem(key);
        } catch { /* in-memory views still work */ }
    }
    function add(role,kind,data={},owner=scope) {
        const item=clean({...data,scope:owner,role,kind,time:Date.now()});
        if(!item)return;
        entries.unshift(item);
        if(entries.length>capacity)entries.length=capacity;
        flush();
    }
    function begin(role,info) {
        const owner=scope, job=++serial, start=performance.now();
        const record=(kind,data)=>add(role,kind,{...data,job,ms:Math.round(performance.now()-start)},owner);
        record('start',info);
        return record;
    }
    function list(section) {
        return entries.filter(e=>(e.scope||'')===scope && (
            section==='召回' ? reading.has(e.role) :
            section==='重试' ? retried(e) :
            section==='异常' ? failed.has(e.kind) : true
        ));
    }
    return {
        open(value=''){scope=value;}, begin, add, list,
        clear(){entries=entries.filter(e=>(e.scope||'')!==scope);flush();},
    };
}
const seconds = ms => Number((ms/1000).toFixed(2))+' 秒';
const clock = t => new Date(t).toTimeString().slice(0,8);
function detail(e) {
    const v=[];
    if(e.issue)v.push(problemText(e));
    else if(e.http)v.push('HTTP '+e.http);
    if(e.channel)v.push(e.channel);
    if(e.kind==='retry')v.push(seconds(e.wait)+'后重试 '+e.retries+'/'+e.limit);
    if(e.kind==='storage')v.push('保存结果待确认，不重发模型请求');
    if(e.indexed!=null)v.push('向量 '+e.indexed+' 条');
    if(e.reranked!=null)v.push('重排 '+e.reranked+' 条');
    if(e.vectorError)v.push('向量 '+e.vectorError);
    if(e.rerankError)v.push('重排 '+e.rerankError);
    if(e.embeddingsRetries)v.push('向量重试 '+e.embeddingsRetries+' 次');
    if(e.rerankRetries)v.push('重排重试 '+e.rerankRetries+' 次');
    if(e.items!=null)v.push(e.role==='models'?'模型 '+e.items+' 个':'目录 '+e.items+' 项');
    if(e.count!=null){
        if(e.kind==='saved') {if(e.count)v.push('过滤 '+e.count+' 项');}
        else v.push((e.role==='assembly'?'已找到旧记忆 ':e.role==='recallPlan'?'有效选择 ':'返回选择 ')+e.count+' 条');
    }
    if(e.ms!=null && e.kind!=='start')v.push(seconds(e.ms));
    return v.join(' · ');
}
function summary(e) {
    return titles[e.role]+(e.job?' #'+e.job:'')+' · '+stages[e.kind];
}
export const logText = rows => rows.map(e=>[clock(e.time),summary(e),detail(e)].filter(Boolean).join('  ')).join('\n');
export const safeLogText = rows => logText(rows.map(clean).filter(Boolean));
export function logPage(rows) {
    const bar='<div class="toolbar log-actions"><small>当前聊天 · '+rows.length+' 条</small><div class="line">'+
        '<button class="link" data-act="copy-diagnostic" title="只复制运行状态和最近任务，不含正文、地址和密钥">复制诊断</button>'+
        '<button class="link" data-act="copy-log" '+(!rows.length?'disabled':'')+'>复制列表</button>'+
        '<button class="link" data-act="clear-log">清空日志</button></div></div>';
    if(!rows.length)return bar+'<p class="empty-inline">暂无记录</p>';
    return bar+'<ol class="run-log">'+rows.map(e=>{
        const tone=failed.has(e.kind)?'error':retried(e)?'retry':e.kind==='start'||e.kind==='stopped'?'quiet':'ok';
        const text=detail(e);
        return '<li data-tone="'+tone+'"><time>'+clock(e.time)+'</time><div><b>'+h(summary(e))+'</b>'+
            (text?'<p>'+h(text)+'</p>':'')+'</div></li>';
    }).join('')+'</ol>';
}
