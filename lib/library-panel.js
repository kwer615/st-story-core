import {escapeHtml as h} from './layout.js';
import {activeText,entriesOf,mergeLibrary,plotLines,editNode,volumeName,customEntry,searchWords} from './library.js';

const button=(op,text,primary=false)=>'<button type="button" class="action'+(primary?' primary':'')+'" data-lib="'+op+'">'+text+'</button>';
const options=(values,selected)=>values.map(v=>'<option'+(v===selected?' selected':'')+'>'+h(v)+'</option>').join('');
const sourceView=(title,value)=>'<details><summary>'+h(title)+'</summary><pre>'+h(value)+'</pre></details>';
const label=(name,field)=>'<label class="field">'+name+field+'</label>';
const caption=row=>[volumeName(row.era),row.kind==='个人'?'我的补充':row.kind==='条目'?'':row.kind].filter(Boolean).join(' · ');
export function libraryRows(originals,items,search='',filter='',current=''){
    const all=new Map(originals),changes=new Map(items.map(i=>[i.id,i]));
    for(const item of items)if(!all.has(item.id))all.set(item.id,customEntry(item.id));
    const terms=searchWords(search,[...all.values()].some(row=>row.era));
    const matches=[];
    for(const row of all.values()){
        const item=changes.get(row.id),content=item?activeText(item):row.content;
        const updated=item&&row.kind!=='个人'&&item.base!==row.content;
        if(filter==='我的修改'?(!item||row.kind==='个人'):filter==='原书有更新'?!updated:
            filter&&filter!=='全部条目'&&filter!==(row.kind==='个人'?'我的补充':row.kind))continue;
        const name=row.title.toLowerCase();
        let score=0;
        if(terms.length){
            const labels=[row.id,caption(row),row.keywords].join(' ').toLowerCase();
            let body;
            for(const term of terms){
                if(name===term)score+=100;
                else if(name.includes(term))score+=40;
                else if(labels.includes(term))score+=12;
                else if((body??=content.toLowerCase()).includes(term))score++;
                else{score=-1;break;}
            }
            if(score<0)continue;
            if(current&&row.era===current)score+=2;
        }
        matches.push({...row,content,score,exact:terms.includes(name),updated,modified:!!item});
    }
    return terms.length?matches.sort((a,b)=>Number(b.exact)-Number(a.exact)||b.score-a.score):matches;
}
function readingText(row,text){
    if(row.kind!=='人物')return h(text);
    const lines=text.trim().split(/\r?\n/u);
    if(lines[0].trim()==='<'+row.title+'>'&&lines.at(-1).trim()==='</'+row.title+'>'){
        lines.shift();lines.pop();
    }
    return lines.map(line=>{
        const value=line.trim();
        if(!value)return '';
        const field=value.match(/^([^：:，。；、<>]{1,12})[：:]\s*(.*)$/u);
        if(field)return '<p><b>'+h(field[1])+'</b>'+h(field[2])+'</p>';
        return '<p>'+h(value.replace(/^-\s+/u,'• '))+'</p>';
    }).join('');
}
function diff(old,current){
    const a=old.split(/\r?\n/),b=current.split(/\r?\n/);
    const rows=(lines,other,tag)=>lines.filter(t=>t&&!other.has(t)).map(t=>'<'+tag+'>'+h(t)+'</'+tag+'>').join('');
    return '<details class="edition-diff"><summary>原书有更新</summary>'+rows(a,new Set(b),'del')+rows(b,new Set(a),'ins')+'</details>';
}
export function libraryPanel(pane,engine){
    const api=engine.library;
    let dirty=false;
    function leave(){return !dirty||confirm('放弃这次还没保存的编辑？');}
    async function open(){
        dirty=false;
        pane.innerHTML='<h2>知识库</h2><div class="library"><div role="status">读取中…</div></div>';
        const root=pane.querySelector('.library'),find=q=>root.querySelector(q);
        let data;
        try{data=await api.read();}
        catch(e){root.textContent=e.message;return;}
        if(!root.isConnected)return;
        const originals=entriesOf(data.book,engine.editionAware?.()??true);
        let selection='',limit=36,rows=[],record,version,text,node,locked=false;
        const kinds=new Set([...originals.values()].map(r=>r.kind).filter(k=>k!=='个人'));
        const filters=['全部条目',...(kinds.size>1?[...kinds]:[]),'我的补充','我的修改','原书有更新'];
        root.innerHTML='<div class="lib-tools"><strong>'+h(data.name)+'</strong>'+button('new','＋ 添加资料',true)+
            '<details class="lib-more"><summary>更多</summary><div>'+button('import','导入个人资料')+button('export','导出个人资料')+'</div></details>'+
            '<input type="file" accept=".json" hidden></div><div role="status" aria-live="polite"></div>'+
            '<div class="lib-grid"><div class="lib-index"><input aria-label="搜索资料" type="search" placeholder="搜名称、关键词或正文">'+
            '<select aria-label="分类">'+options(filters)+'</select>'+
            '<div class="lib-list"></div></div><div class="lib-detail"></div></div>';
        const list=find('.lib-list'),detail=find('.lib-detail'),kind=find('.lib-index select');
        const status=message=>{find('[role=status]').textContent=message;};
        function drawList(){
            rows=libraryRows(originals,data.items,find('[type=search]').value,kind.value,engine.era());
            const exact=rows.filter(r=>r.exact).length;
            list.innerHTML='<small>'+(exact?'同名条目 '+exact:rows.length+' 条')+'</small>'+rows.slice(0,limit).map((r,i)=>{
                const heading=exact&&i===exact?'<small>其他匹配 '+(rows.length-exact)+'</small>':'';
                return heading+'<button type="button" data-entry="'+i+'" aria-pressed="'+(selection===r.id)+'"><span>'+h(r.title)+'</span><small>'+
                    h([caption(r),r.updated?'有更新':r.modified&&r.kind!=='个人'?'已修改':''].filter(Boolean).join(' · '))+'</small></button>';
            }).join('')+(rows.length>limit?button('more','加载更多'):'')+(rows.length?'':'<p class="empty-inline">没有匹配的资料</p>');
        }
        function show(id,notice='',refresh=true){
            selection=id;dirty=false;status(notice);
            const item=data.items.find(x=>x.id===id),base=originals.get(id),row=base||customEntry(id);
            root.dataset.editing='true';
            detail.innerHTML='<div class="lib-tools">'+button('back','返回列表')+'<b>'+h(row.title)+'</b>'+button('edit','编辑')+'</div>'+
                '<small>'+h([caption(row),item&&item.active].filter(Boolean).join(' · '))+'</small>'+
                (item&&row.kind!=='个人'&&!base?'<strong>原条目已移除，这份修改暂不参与召回</strong>':'')+
                '<article class="lib-reader">'+readingText(row,item?activeText(item):row.content)+'</article>'+
                (item&&base?sourceView('对照原书',base.content):'');
            if(refresh)drawList();
            else for(const b of list.querySelectorAll('[data-entry]'))b.setAttribute('aria-pressed',String(rows[Number(b.dataset.entry)].id===id));
        }
        function edit(id,notice=''){
            status(notice);selection=id;dirty=false;
            const base=originals.get(id),item=data.items.find(x=>x.id===id);
            record=item||{id,base:base?.content||'',versions:[]};
            version=item?.active||'个人版';
            text=item?activeText(item):record.base;
            const row=id?(base||customEntry(id)):null;
            const nodes=row?.kind==='剧情'?plotLines(text):[];
            node=nodes[0];
            const person=row?.kind==='人物';
            root.dataset.editing='true';
            detail.innerHTML='<div class="lib-tools">'+button('cancel','取消')+'<b>'+h(row?[caption(row),row.title].filter(Boolean).join(' · '):'添加资料')+'</b></div>'+
                (!id?label('名称','<input id="lib-name" maxlength="80">'):'')+
                (base&&item&&item.base!==base.content?diff(item.base,base.content):'')+
                (item&&item.base&&!base?'<strong>原条目已移除，个人版暂不参与召回</strong>':'')+
                (person?'<details><summary>管理版本</summary><div class="lib-fields">'+label('当前版本','<select id="lib-stage">'+options(item?item.versions.map(v=>v.name):[version],version)+'</select>')+
                    label('另存为','<input id="lib-variant" placeholder="新版本名称" maxlength="48">')+'</div></details>':'')+
                (node?label('剧情节点','<select id="lib-node">'+nodes.map(n=>'<option value="'+n.node+'">'+h(n.node+' · '+n.where)+'</option>').join('')+'</select>')+
                    '<div class="lib-fields">'+label('日期','<input id="lib-day">')+label('地点','<input id="lib-site">')+'</div>':'')+
                label(node?'经过与因果':'内容','<textarea id="lib-body" rows="11"></textarea>')+
                (base?sourceView('对照原书',base.content):'')+
                '<div class="lib-tools lib-save">'+button('save','保存到当前卡',true)+
                (item?button('restore',row.kind==='个人'?'删除补充':'恢复原书'):'')+'</div>';
            fill();drawList();
            if(!id)find('#lib-name').focus();
        }
        function fill(){
            if(node){
                const [day,...site]=node.where.split('·');
                find('#lib-day').value=day;find('#lib-site').value=site.join('·');
            }
            find('#lib-body').value=node?.text??text;
        }
        function draft(){
            const value=find('#lib-body').value;
            return node?editNode(text,node.node,find('#lib-day').value+'·'+find('#lib-site').value,value):value;
        }
        async function commit(items,id,message){
            locked=true;root.inert=true;
            try{
                data=await api.save(data,items);
                if(!root.isConnected)return;
                dirty=false;
                if(id)show(id,message);
                else {selection='';detail.replaceChildren();root.dataset.editing='false';drawList();status(message);}
            }finally{locked=false;root.inert=false;}
        }
        function save(){
            let id=selection;
            if(!id){
                const title=find('#lib-name').value.trim();
                if(!title||/[|<>\n\r]/u.test(title))throw Error('请填写有效的资料名称');
                id='补充|'+title;
                if(originals.has(id)||data.items.some(i=>i.id===id))throw Error('已有同名资料');
            }
            const name=find('#lib-variant')?.value.trim()||version;
            if(name!==version&&record.versions.some(v=>v.name===name))throw Error('版本名已存在');
            const versions=record.versions.filter(v=>v.name!==name).concat({name,text:draft()});
            const base=originals.get(id)?.content??record.base;
            const item={id,base,versions,active:name};
            return commit([...data.items.filter(i=>i.id!==id),item],id,'已保存');
        }
        function download(){
            const body=JSON.stringify({format:'st-story-library/1',scope:data.scope,items:data.items},null,2);
            const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type:'application/json'}));
            a.download='书页之间-个人资料.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
        }
        root.addEventListener('input',e=>{
            if(detail.contains(e.target)){
                if(!['lib-node','lib-stage'].includes(e.target.id))dirty=true;
            }else if(e.target.closest('.lib-index')){
                limit=36;drawList();list.scrollTop=0;
                if(root.clientWidth>680&&!find('#lib-body')){
                    if(rows.length)show(rows[0].id,'',false);
                    else{selection='';detail.replaceChildren();}
                }
            }
        });
        root.addEventListener('change',async e=>{
            const el=e.target;
            try{
                if(el.id==='lib-stage'){
                    if(!leave()){el.value=version;return;}
                    version=el.value;text=record.versions.find(v=>v.name===version)?.text??record.base;
                    find('#lib-variant').value='';dirty=version!==record.active;fill();
                }
                if(el.id==='lib-node'){
                    text=draft();
                    node=plotLines(text).find(n=>n.node===Number(el.value));fill();
                }
                if(el.type==='file'&&el.files[0]){
                    const file=el.files[0];el.value='';
                    if(file.size>8*1024*1024)throw Error('文件超过 8 MB');
                    const next=mergeLibrary(data,JSON.parse(await file.text()));
                    if(root.isConnected&&confirm('导入 '+(next.length-data.items.length)+' 条个人资料？'))
                        await commit(next,'','已导入');
                }
            }catch(error){if(el.id==='lib-node')el.value=String(node.node);status(error.message);}
        });
        root.addEventListener('click',async e=>{
            const b=e.target.closest('button');
            if(!b||locked)return;
            find('.lib-more').open=false;
            const op=b.dataset.lib;
            try{
                if(op==='more'){limit+=36;drawList();return;}
                if(op==='save'){await save();return;}
                if(op==='export'){download();return;}
                if(op==='restore'){
                    if(confirm(customEntry(selection).kind==='个人'?'删除这条补充？':'移除此条的个人修改并恢复原书？'))
                        await commit(data.items.filter(i=>i.id!==selection),originals.has(selection)?selection:'','已恢复');
                    return;
                }
                if(!leave())return;
                if(b.dataset.entry!==undefined)show(rows[Number(b.dataset.entry)].id);
                if(op==='new')edit('');
                if(op==='edit')edit(selection);
                if(op==='cancel'&&selection)show(selection);
                if(op==='back'||op==='cancel'&&!selection){root.dataset.editing='false';dirty=false;selection='';detail.replaceChildren();drawList();find('[type=search]').focus();}
                if(op==='import')find('[type=file]').click();
            }catch(error){status(error.message);}
        });
        drawList();
        if(rows.length&&root.clientWidth>680)show(rows[0].id);
    }
    return {open,leave,get dirty(){return dirty;}};
}
