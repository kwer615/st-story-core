import {escapeHtml as h} from './html.js';
import {backupErrors, safeFault} from './archive-format.js';

const action = (name,label,primary=false) => '<button type="button" class="action'+(primary?' primary':'')+
    '" data-backup="'+name+'">'+label+'</button>';
const when = time => new Date(time).toLocaleString('zh-CN',{hour12:false});
const count = totals => ['条记录','个模块版本','份资料','张头像','本书'].flatMap((label,i)=>
    Number.isSafeInteger(totals?.[i])&&totals[i]>0?[totals[i]+' '+label]:[]).join(' · ')||'空库';
const size = bytes => bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.ceil(bytes/1024)+' KB';
const refreshed = '<p>已恢复，刷新后即可继续。</p>'+action('reload','刷新酒馆',true);

export function backupHtml(config) {
    return '<section class="settings-group backups" data-backups aria-label="备份与恢复">'+
        '<div class="backup-line"><h3>全部角色卡</h3><span data-backend></span></div>'+
        '<p>包括记忆、状态、资料库和头像。聊天、模型设置和密钥需单独保管。</p>'+
        '<div class="actions">'+action('download','导出备份',true)+action('choose','从文件恢复')+
        '<input hidden type="file" data-backup-file accept=".interleaf,application/octet-stream"></div>'+
        '<label class="check"><input type="checkbox" data-backup-auto'+(config.autoBackup===false?'':' checked')+
        '>自动备份</label><p>有改动时每小时最多保存一次，保留最近 3 份。恢复前另存 1 份。</p>'+
        '<output role="status"></output><div data-inspection></div>'+
        '<div class="backup-line"><h3>恢复点</h3>'+action('refresh','刷新')+'</div>'+
        '<div data-snapshots></div></section>';
}
function entries(records) {
    return records.map(r=>'<div class="backup-line backup-entry" data-record="'+h(r.id)+'"><div><strong>'+
        (r.kind==='before'?'恢复前':'自动')+' · '+h(when(r.time))+'</strong>'+
        '<p>'+h(count(r.totals))+' · '+size(r.size)+'</p></div><div class="line">'+
        action('download','下载')+action('preview','查看')+'</div></div>').join('')||'<p>暂无恢复点</p>';
}
export function previewHtml({meta,totals,same}) {
    return '<section class="backup-preview"><h3>'+h(when(meta.time))+' · '+size(meta.size)+'</h3>'+
        '<dl><dt>当前</dt><dd>'+h(count(totals))+'</dd><dt>备份</dt><dd>'+h(count(meta.totals))+'</dd></dl>'+
        '<p>'+(same?'两份数据相同，无需恢复。':'恢复会替换这里全部角色卡的扩展存档。酒馆聊天保持原样。')+'</p>'+
        '<div class="actions">'+(same?'':action('restore','恢复这份备份',true))+action('dismiss',same?'关闭':'取消')+'</div></section>';
}
function download(file) {
    const url=URL.createObjectURL(file);
    const a=document.createElement('a');
    a.href=url;
    a.download='书页之间-'+new Date().toISOString().replace(/[:.]/g,'-')+'.interleaf';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
}

// The file and the preview hashes live only as long as this view.
// Getting a file or browsing a restore point can never start a write.
export function bindBackups(pane,engine,signal) {
    const {backups}=engine;
    const open=()=>{
        const panel=pane.querySelector('[data-backups]');
        if(!panel||panel.hidden||panel.dataset.bound)return;
        panel.dataset.bound='true';
        const get=s=>panel.querySelector(s);
        const file=get('[data-backup-file]'),preview=get('[data-inspection]'),status=get('output');
        const auto=get('[data-backup-auto]');
        let pending;
        const closePreview=()=>{
            pending=undefined;
            file.value='';
            preview.replaceChildren();
        };
        async function perform(op,source={}) {
            if(panel.getAttribute('aria-busy')==='true'||signal.aborted)return;
            if(backups.stale){panel.innerHTML=refreshed;return;}
            if(op==='restore'&&(!pending||!confirm('确认用这份备份替换当前全部角色卡的扩展存档？')))return;
            if(op!=='restore')closePreview();
            panel.setAttribute('aria-busy','true');
            for(const el of panel.querySelectorAll('button,input'))el.disabled=true;
            status.textContent=op==='restore'?'正在恢复，请勿关闭页面…':op==='inspect'?'正在核对备份…':op==='export'?'正在导出…':'正在读取…';
            try{
                const result=await backups.request(op==='restore'?pending:{action:op,...source});
                if(signal.aborted||!panel.isConnected)return;
                status.textContent='';
                if(op==='list'){
                    get('[data-snapshots]').innerHTML=entries(result.records);
                }else if(op==='export'){
                    download(result);
                    status.textContent='备份已生成，请查看下载列表。';
                }else if(op==='inspect'){
                    if(!result.same)pending={action:'restore',...source,expected:result.expected,incoming:result.meta.hash};
                    preview.innerHTML=previewHtml(result);
                    preview.scrollIntoView({block:'nearest'});
                }else if(result.restored)panel.innerHTML=refreshed;
                else {closePreview();status.textContent='数据相同，未替换。';}
            }catch(e){
                if(op==='restore')closePreview();
                status.textContent=backupErrors[safeFault(e).backupCode];
            }finally{
                const mode=get('[data-backend]');
                if(mode)mode.textContent=engine.config.storageMode==='server'?'酒馆账号':
                    engine.config.storageMode==='local'?'当前浏览器':'未连接';
                panel.removeAttribute('aria-busy');
                for(const el of panel.querySelectorAll('button,input'))el.disabled=false;
            }
        }
        // Listeners are owned by the disposable panel, not the extension root.
        auto.addEventListener('change',()=>backups.setAuto(auto.checked));
        file.addEventListener('change',()=>{
            const selected=file.files[0];
            if(selected)void perform('inspect',{file:selected});
        });
        panel.addEventListener('click',event=>{
            const button=event.target.closest('[data-backup]');
            if(!button||button.disabled)return;
            const id=button.closest('[data-record]')?.dataset.record;
            switch(button.dataset.backup){
                case 'choose': file.click();break;
                case 'download':void perform('export',id?{id}:{});break;
                case 'refresh':void perform('list');break;
                case 'preview':void perform('inspect',{id});break;
                case 'restore':void perform('restore');break;
                case 'dismiss':closePreview();break;
                case 'reload':location.reload();break;
            }
        });
        void perform('list');
    };
    return open;
}
