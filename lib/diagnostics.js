import {backupErrors} from './archive-format.js';
import {safeLogText} from './run-log.js';

export const clientVersion='1.0.2';
const lanes={recall:'召回',memory:'记忆',delta:'状态',world:'世界',vector:'向量',rerank:'重排'};

function assignments(cfg) {
    const direct=[],relay=[],off=[];
    for(const [role,label] of Object.entries(lanes)){
        const id=cfg.assignments?.[role];
        const item=id&&cfg.schemes?.find(s=>s.id===id);
        const enabled=!!item||!!cfg.profiles?.[role]?.model||!!cfg.retrieval?.[role];
        if(!enabled)off.push(label);
        else if(item?.connection==='tavern'&&role!=='vector'&&role!=='rerank')relay.push(label);
        else direct.push(label);
    }
    return [['默认',direct],['酒馆转发',relay],['未启用',off]].filter(([,items])=>items.length)
        .map(([title,items])=>title+' '+items.join('、')).join(' · ');
}

// Construct the report from a fixed list. No request, URL, identity, database
// path, model name, user-supplied string or server exception is serialized.
export function diagnosticText(engine,env=globalThis) {
    const {config:cfg,log,backups}=engine;
    const capabilities={Worker:!!env.Worker,Wasm:!!env.WebAssembly,IndexedDB:!!env.indexedDB,
        OPFS:!!env.navigator?.storage?.getDirectory,WebLocks:!!env.navigator?.locks};
    const missing=Object.entries(capabilities).filter(([,ok])=>!ok).map(([k])=>k);
    const store=engine.storageDriver;
    const local=store==='opfs'?'本机 SQLite / OPFS':store==='images'?'本机 SQLite / IndexedDB':'本机 SQLite';
    const mode=store==='server'?'酒馆服务端':cfg.storageMode==='local'?local:cfg.storageMode==='server'?'酒馆服务端':'尚未确定';
    const status=backups.stale?'已恢复，待刷新':engine.data.connected?'已连接':'未连接';
    const latest=log.list().slice(0,8);
    const errors=log.list('异常').filter(row=>!latest.includes(row)).slice(0,3);
    const text=[
        '书页之间 '+clientVersion+' · '+(cfg.masterEnabled===false?'已关闭':engine.enabled()?'已启用':'未启用本聊天'),
        mode+' · '+status+' · 自动备份'+(cfg.autoBackup===false?'关':'开'),
        missing.length?'未检测到 '+missing.join('、'):'浏览器存储接口齐全',
        assignments(cfg),
    ];
    if(Object.hasOwn(backupErrors,backups.error))text.push(backupErrors[backups.error]);
    if(latest.length)text.push('最近任务',safeLogText(latest));
    if(errors.length)text.push('其他异常',safeLogText(errors));
    return text.join('\n');
}

export async function copyReport(button,text) {
    const label=button.textContent;
    try {
        await navigator.clipboard.writeText(text);
        button.textContent='已复制';
    } catch {
        // Plain HTTP and some mobile webviews do not expose Clipboard.
        const area=document.createElement('textarea');
        area.className='log-copy';
        area.readOnly=true;
        area.setAttribute('aria-label','可手动复制的排错信息');
        area.value=text;
        const bar=button.closest('.log-actions');
        if(!bar)return;
        bar.parentElement.querySelector('.log-copy')?.remove();
        bar.after(area);
        area.focus();
        area.select();
        let copied=false;
        try{copied=document.execCommand('copy');}catch{}
        if(copied){area.remove();button.textContent='已复制';}
        else button.textContent='请手动复制';
    }
    setTimeout(()=>{if(button.isConnected)button.textContent=label;},1800);
}
