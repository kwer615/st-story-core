import {cardSource,resolveCardBook,cardKey} from './card-sync.js';
import {digest} from './ledger.js';
import {calendarStamp} from './story-days.js';

const kinds=/^(D[1-4](?:·神界)?)\|(剧情|人物|地点|组织|基础设定|个人)(?:·|\|)(.+)$/u;
const volumes={'D1':'斗一','D2':'斗二','D2·神界':'神界','D3':'斗三','D4':'斗四'};
export const volumeName=code=>volumes[code]||'';
const aliases={D1:/斗(?:罗)?[一1]|斗罗大陆第一部|\bD1\b/iu,D2:/斗(?:罗)?[二2]|绝世唐门|\bD2\b/iu,
    'D2·神界':/神界传说|神界篇|D2·神界/iu,D3:/斗(?:罗)?[三3]|龙王传说|\bD3\b/iu,D4:/斗(?:罗)?[四4]|终极斗罗|\bD4\b/iu};
export function sourceMarks(query){
    return Object.entries(aliases).flatMap(([code,pattern])=>
        Array.from(query.matchAll(new RegExp(pattern,'giu')),m=>({code,start:m.index,end:m.index+m[0].length})))
        .sort((a,b)=>a.start-b.start||b.end-a.end)
        .filter((m,i,all)=>!i||m.start>=all[i-1].end);
}
export function searchWords(query,hasSources){
    let text=query.trim();
    if(hasSources)for(const {code,start,end} of sourceMarks(text).reverse()){
        text=text.slice(0,start)+' '+volumeName(code)+' '+text.slice(end).replace(/^\s*的/u,'');
    }
    return text.toLowerCase().split(/\s+/u).filter(Boolean);
}
export function sourceHints(query){
    const marks=sourceMarks(query);
    const cached=new Map();
    return word=>{
        if(!word||!marks.length)return [];
        if(cached.has(word))return cached.get(word);
        const result=new Set();
        for(let pos=query.indexOf(word);pos>=0;pos=query.indexOf(word,pos+word.length)){
            let end=pos;
            for(let i=marks.length-1;i>=0;i--){
                const m=marks[i];
                if(m.end>pos){
                    if(m.start>=pos+word.length&&/^\s*[(（]\s*$/u.test(query.slice(pos+word.length,m.start)))result.add(m.code);
                    continue;
                }
                if(!/^[\s、与和及或的中里时期篇版]*$/u.test(query.slice(m.end,end)))break;
                result.add(m.code);
                end=m.start;
            }
        }
        const codes=[...result];
        cached.set(word,codes);
        return codes;
    };
}
export function entryInfo(entry){
    const raw=entry?.key??entry?.keys;
    const keys=(Array.isArray(raw)?raw:typeof raw==='string'?[raw]:[]).filter(k=>typeof k==='string'&&k.trim());
    const name=[entry?.comment,entry?.name,keys[0]].find(v=>typeof v==='string'&&v.trim())?.trim()||'';
    const match=name.match(kinds);
    const [,era,kind,label]=match||['',name.match(/^(D[1-4](?:·神界)?)\|/u)?.[1]||'','条目',name];
    const title=(kind==='剧情'?label.replace(/^\d+\|/,''):label)||entry?.content?.trim().slice(0,32)||'未命名条目';
    return {name,keys,era,kind,title};
}
export function customEntry(id){
    const info=entryInfo({comment:id});
    if(id.startsWith('补充|'))return {id,kind:'个人',era:'',title:id.slice(3),content:''};
    if(id.startsWith('条目|'))return {id,kind:'条目',era:'',title:decodeURIComponent(id.split('|')[2]),content:''};
    return {...info,id,content:''};
}
const pattern=/^([ \t]*)(\d+)\.[ \t]*\(([^)\r\n]+)\)[ \t]*([^\r\n]+)$/gm;
export function plotLines(text){
    return [...text.matchAll(pattern)].map(m=>({node:Number(m[2]),where:m[3],text:m[4].trim(),label:m[3]+' '+m[4].trim()}));
}
// Some books number a section title as a separate paragraph. Preserve its
// source ID in the editor, but only expose playable events to the timeline.
export function plotEvents(text){
    const rows=plotLines(text);
    const result=[];
    let section='';
    for(const row of rows){
        const heading=row.text.match(/^(?:\*\*([^*\r\n]+)\*\*|【([^】\r\n]+)】)$/u);
        if(heading){section=heading[1]||heading[2];continue;}
        result.push(section?{...row,label:section+' '+row.label}:row);
        section='';
    }
    return result;
}
export function editNode(text,no,where,body){
    const parts=where.split('·');
    if(parts.length<2||!calendarStamp(parts[0])||!parts[1].trim()||/[()\r\n]/.test(where))throw Error('请填写日期和地点');
    if(!body.trim()||/[\r\n]/.test(body))throw Error('一个节点请写成一段');
    let hits=0;
    const next=text.replace(pattern,(all,indent,n)=>{
        if(Number(n)!==no)return all;
        hits++;
        return indent+n+'. ('+where.trim()+') '+body.trim();
    });
    if(hits!==1)throw Error('请检查节点编号');
    return next;
}
export function entriesOf(book,editionAware=true){
    const entries=new Map();
    for(const [key,e] of Object.entries(book?.entries||{})){
        if(typeof e?.content!=='string')continue;
        const info=entryInfo(e);
        const {name,keys,era,kind,title}=editionAware?info:{...info,era:'',kind:'条目',title:info.name||info.title};
        // Existing named editions keep their IDs. Tavern entries may share or omit a title.
        const identity='条目|'+encodeURIComponent(e.uid??e.id??key)+'|'+encodeURIComponent(title);
        const id=kind!=='条目'&&!entries.has(name)?name:entries.has(identity)?identity+'|'+encodeURIComponent(key):identity;
        entries.set(id,{key,id,era,kind,title,content:e.content,keywords:keys.join(' ')});
    }
    return entries;
}
export const activeText=item=>item.versions.find(v=>v.name===item.active)?.text;
function check(ok){if(!ok)throw Error('资料格式不完整或名称重复');}
export function validateItems(items){
    check(Array.isArray(items));
    const ids=new Set();
    const valid=s=>typeof s==='string'&&s.trim()&&!s.includes('\0');
    return items.map(item=>{
        const {id,base,active,versions}=item||{};
        const kind=typeof id==='string'&&(id.match(kinds)?.[2]||
            (/^补充\|[^|]+$/u.test(id)?'个人':/^条目\|[^|]+\|[^|]+(?:\|[^|]+)?$/u.test(id)?'条目':''));
        check(kind&&!ids.has(id)&&!/[<>\r\n]/u.test(id)&&typeof base==='string'&&Array.isArray(versions));
        check(kind==='个人'?base==='':kind==='条目'||valid(base));
        if(kind==='条目')check(valid(customEntry(id).title));
        ids.add(id);
        const names=new Set();
        const values=versions.map(v=>{
            check(valid(v?.name)&&valid(v.text)&&!names.has(v.name));
            names.add(v.name);
            if(kind==='剧情'){
                const nodes=plotLines(v.text);
                const original=plotLines(base);
                check(nodes.length>0&&nodes.length===original.length&&nodes.every((n,i)=>
                    n.node===original[i].node&&n.where.includes('·')&&calendarStamp(n.where)&&n.text));
            }
            return {name:v.name,text:v.text};
        });
        check(names.has(active));
        return {id,base,active,versions:values};
    });
}
export function projectBook(book,items,editionAware=true){
    if(!items.length)return book;
    const existing=entriesOf(book,editionAware);
    const entries={...book.entries};
    for(const item of items){
        const entry=existing.get(item.id),content=activeText(item);
        if(entry){
            entries[entry.key]={...entries[entry.key],content,storyPersonal:true};
        }else if(customEntry(item.id).kind==='个人'){
            const {title,era}=customEntry(item.id);
            entries['note-'+item.id]={comment:era?item.id:title,content,key:[title]};
        }
    }
    return {...book,entries};
}
export function mergeLibrary(record,data){
    if(data?.format!=='st-story-library/1'||data.scope!==record.scope)throw Error('请使用当前角色卡和世界书的资料文件');
    const items=validateItems(data.items),map=new Map(record.items.map(i=>[i.id,i]));
    for(const item of items){
        if(map.has(item.id)&&JSON.stringify(map.get(item.id))!==JSON.stringify(item))throw Error('已有不同版本，请先核对 '+item.id);
        map.set(item.id,item);
    }
    return [...map.values()];
}
export function editionKey(ctx,book){
    const card=ctx.groupId!=null?['group',ctx.groupId]:['card',cardKey(ctx)];
    // Only a coordinated local rename of a same-name book and its parent
    // card retains the edition's private edits. Other selected books stay separate.
    const same=card[0]==='card'&&ctx.characters?.[ctx.characterId]?.avatar===book+'.png';
    const stored=same&&card[1]?.endsWith('.png')?card[1].slice(0,-4):book;
    return card[1]&&book?JSON.stringify(['library',...card,stored]):'';
}
// A re-imported card can coexist with a cached copy of the previous book.
// Replace only a proven previous edition in the read view, never on disk.
// Explicit book choices and the user's own text always take precedence.
async function currentEdition(book,embedded,name){
    if(!embedded?.entries||embedded.name!==name)return book;
    const updated=new Map(Object.values(embedded.entries)
        .filter(e=>e?.extensions?.previous_content_sha256&&e.comment)
        .map(e=>[e.comment,e]));
    if(!updated.size)return book;
    const entries=Array.isArray(book.entries)?[...book.entries]:{...book.entries};
    const revisions=Object.entries(entries).filter(([,e])=>updated.has(e?.comment));
    let changed=false;
    await Promise.all(revisions.map(async ([id,e])=>{
        const next=updated.get(e?.comment);
        if(!next||next.content===e.content||typeof e.content!=='string'||typeof next.content!=='string')return;
        if(await digest(e.content)!==next.extensions.previous_content_sha256)return;
        entries[id]={...e,content:next.content,[e.key?'key':'keys']:[...new Set([...entryInfo(e).keys,...entryInfo(next).keys])]};
        changed=true;
    }));
    return changed?{...book,entries}:book;
}
export function libraryService(context,config,db,invalidate,editionAware=()=>true){
    const key=()=>editionKey(context(),resolveCardBook(context(),config));
    async function read(){
        const ctx=context(),identity=key(),{name,embedded,inline}=cardSource(ctx,config);
        if(!identity)throw Error('请先选择角色卡和资料世界书');
        const scope=await digest(identity);
        async function source(){
            if(inline)return embedded;
            try{
                const book=await ctx.loadWorldInfo(name);
                if(book?.entries&&Object.keys(book.entries).length)return currentEdition(book,embedded,name);
                if(!embedded?.entries)return book;
            }catch(error){if(!embedded?.entries)throw error;}
            return embedded;
        }
        const [book,data]=await Promise.all([source(),db('library',{scope})]);
        if(key()!==identity)throw Error('已切换角色卡或世界书');
        if(!book?.entries)throw Error('未能读取世界书');
        return {book,name,scope,rev:data.rev,items:validateItems(data.items),...(data.books?.length?{books:data.books}:{})};
    }
    async function save(record,changes){
        const items=validateItems(changes);
        const {scope,rev}=record;
        const identity=key();
        if(!identity||scope!==await digest(identity)||identity!==key())throw Error('已切换角色卡或世界书');
        const saved=await db('library',{scope,rev,items});
        if(key()===identity)invalidate();
        return {...record,rev:saved.rev,items};
    }
    return {key,read,save,async load(){
        const {book,items,books,scope}=await read();
        const projected=projectBook(book,items,editionAware());
        return books?{...projected,novelLibrary:{books,scope}}:projected;
    }};
}
