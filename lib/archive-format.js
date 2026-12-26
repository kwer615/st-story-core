import sha256 from '../vendor/sha256/sha256.js';
import { avatarUrl } from './avatar-url.js';

const encode = new TextEncoder();
const tag = 'Interleaf/1';
const headSize = 1024;
export const archiveLimit = 512 * 1024 * 1024;
export const backupErrors = {
    invalid: '备份已损坏或格式不符，未更改存档',
    newer: '备份来自更新的版本，请先更新书页之间',
    large: '备份展开后超过 512 MB，未更改存档',
    empty: '还没有可备份的数据',
    changed: '刚才有新数据写入，请重新预览再恢复',
    missing: '这份备份已不存在，请刷新列表',
    busy: '正在处理存档，请稍后再试',
    space: '备份空间不足，请先腾出空间',
    io: '无法读写备份，请检查存储权限和剩余空间',
    old: '请更新书页之间服务端到 1.0.2 或更高版本，重启酒馆后再试',
    pending: '后台任务仍在写入，请完成后再恢复',
    refresh: '存档已恢复，请刷新酒馆后继续使用',
};
export function fault(code) {
    const name = Object.hasOwn(backupErrors, code) ? code : 'io';
    return Object.assign(Error(backupErrors[name]), {backupCode:name});
}
export function safeFault(error) {
    return fault(error?.name === 'QuotaExceededError' || error?.code === 'ENOSPC' ? 'space' : error?.backupCode);
}
const check = ok => { if (!ok) throw fault('invalid'); };
const key = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const num = n => Number.isSafeInteger(n) && n >= 0;
const text = (s,max) => typeof s === 'string' && s.length <= max && !!s.trim() && !/[\r\n\0]/.test(s);
function json(s,length) {
    check(typeof s === 'string' && s.length <= length);
    const obj = JSON.parse(s, (name,value) => {
        check(name !== '__proto__' && name !== 'prototype' && name !== 'constructor');
        return value;
    });
    return obj;
}

// Only data columns in this fixed order cross the file boundary. Never accept
// SQL, tables, credentials, configuration or executable code from the file.
export const tables = [
    {
        name:'turns', fields:'scope,id,parent,floor,version,updated,memory,delta',
        valid([scope,id,parent,floor,version,updated,memory,delta]) {
            if(memory==='null')memory=null;
            if(delta==='null')delta=null;
            if (!key(scope)||!key(id)||!(parent===''||key(parent))||parent===id||
                !num(floor)||!num(version)||version<1||!num(updated)||(!memory&&!delta)) return false;
            if (memory!==null) {
                const events=json(memory,180000)?.events;
                if(!Array.isArray(events)||events.length>64)return false;
            }
            if (delta!==null) {
                const changes=json(delta,180000)?.changes;
                if(!Array.isArray(changes)||changes.length>200)return false;
            }
            return true;
        },
    },
    {
        name:'sheets', fields:'seq,scope,id,content',
        valid([seq,scope,id,content]) {
            const items=json(content,160000);
            return num(seq)&&seq>0&&key(scope)&&key(id)&&Array.isArray(items)&&items.length<=128&&
                items.every(x=>x&&typeof x.id==='string'&&x.id.length<=80);
        },
    },
    {
        name:'libraries', fields:'scope,rev,content',
        valid:([scope,rev,content])=>key(scope)&&num(rev)&&rev>0&&Array.isArray(json(content,8*1024*1024)),
    },
    {
        name:'avatars', fields:'scope,name,url',
        valid:([scope,name,url])=>text(scope,4096)&&text(name,512)&&!!avatarUrl(url,true),
    },
    {
        name:'shelf.novels', fields:'scope,era,rev,chapters,parts',
        valid:([scope,era,rev,chapters,parts])=>key(scope)&&typeof era==='string'&&/^[\p{L}\p{N}_.·-]{1,64}$/u.test(era)&&
            text(rev,128)&&num(chapters)&&chapters>0&&num(parts)&&parts>=chapters,
    },
    {
        name:'shelf.passages', fields:'rev,seq,chapter,title,body',
        valid:([rev,seq,chapter,title,body])=>text(rev,128)&&num(seq)&&num(chapter)&&chapter<=100000&&
            text(title,100)&&typeof body==='string'&&body.length>0&&body.length<=601&&!body.includes('\0'),
    },
];
const widths=tables.map(t=>t.fields.split(',').length);
const counts = () => tables.map(()=>0);
export function recordBuilder(keep=true) {
    const hash=sha256.create(), totals=counts(), chunks=[];
    let lines='', length=0;
    function flush() {
        if (!lines) return;
        const bytes=encode.encode(lines);
        length+=bytes.length;
        if(length>archiveLimit)throw fault('large');
        hash.update(bytes);
        if(keep)chunks.push(bytes);
        lines='';
    }
    return {
        row(index,values) {
            if(keep)check(tables[index].valid(values));
            totals[index]++;
            lines+=JSON.stringify([index,...values])+'\n';
            if(lines.length>=128*1024)flush();
        },
        finish() {
            flush();
            return {totals,length,hash:hash.hex(),body:keep?new Blob(chunks):null};
        },
    };
}

export async function packArchive(snapshot, time=Date.now()) {
    const {body,hash,totals,length}=snapshot;
    if(!length)throw fault('empty');
    const gzip=typeof CompressionStream==='function';
    const payload=gzip ? await new Response(body.stream().pipeThrough(new CompressionStream('gzip'))).blob() : body;
    const meta={tag,time,hash,totals,length,gzip,size:payload.size+headSize};
    if(meta.size>archiveLimit)throw fault('large');
    const header=JSON.stringify(meta).padEnd(headSize-1,' ')+'\n';
    return {meta,file:new Blob([header,payload],{type:'application/octet-stream'})};
}
export async function peekArchive(file) {
    try {
        check(file instanceof Blob && file.size>headSize);
        if(file.size>archiveLimit)throw fault('large');
        const {tag:version,time,hash,totals,length,gzip,size}=JSON.parse(await file.slice(0,headSize).text());
        if(version!==tag&&/^Interleaf\/\d+$/.test(version))throw fault('newer');
        check(version===tag&&num(time)&&time>0&&time<8640000000000000&&key(hash)&&
            Array.isArray(totals)&&totals.length===tables.length&&totals.every(num)&&totals.some(Boolean)&&
            num(length)&&length>0&&length<=archiveLimit&&size===file.size&&typeof gzip==='boolean');
        return {tag,time,hash,totals,length,gzip,size};
    } catch(e) { throw e.backupCode?e:fault('invalid'); }
}

// Decode incrementally. The declared size never authorizes unbounded expansion.
export async function unpackArchive(file) {
    const meta=await peekArchive(file);
    const hash=sha256.create(),rows=tables.map(()=>[]),decoder=new TextDecoder('utf-8',{fatal:true});
    let buffer='', length=0, previous=0;
    const consume=line=>{
        const record=JSON.parse(line);
        check(Array.isArray(record));
        const [i,...values]=record;
        check(num(i)&&i>=previous&&i<tables.length&&values.length===widths[i]&&tables[i].valid(values));
        check(rows[i].length<meta.totals[i]);
        rows[i].push(values);
        previous=i;
    };
    try {
        const input=file.slice(headSize).stream();
        const reader=(meta.gzip?input.pipeThrough(new DecompressionStream('gzip')):input).getReader();
        try {
            while(true) {
                const {done,value}=await reader.read();
                if(done)break;
                length+=value.length;
                check(length<=meta.length);
                hash.update(value);
                const lines=(buffer+decoder.decode(value,{stream:true})).split('\n');
                buffer=lines.pop();
                check(buffer.length<=20*1024*1024);
                for(const line of lines)consume(line);
            }
        } finally { await reader.cancel().catch(()=>{}); }
        check(!buffer&&!decoder.decode()&&length===meta.length&&hash.hex()===meta.hash&&
            rows.every((list,i)=>list.length===meta.totals[i]));
        return {meta,rows};
    } catch(e) { throw e.backupCode?e:fault('invalid'); }
}
