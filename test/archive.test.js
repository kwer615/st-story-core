import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../server/store.mjs';
import {openNovels} from '../server/novels.mjs';
import {archiveTask} from '../server/archive.mjs';
import {archiveService,autoInterval} from '../lib/archive-service.js';
import {unpackArchive,recordBuilder,packArchive} from '../lib/archive-format.js';

const scope='a'.repeat(64), id='b'.repeat(64);
function sample(t) {
    const dir=mkdtempSync(join(tmpdir(),'interleaf-archive-'));
    const store=openStore(join(dir,'story.sqlite')), books=openNovels(join(dir,'novels.sqlite'));
    t.after(()=>{store.close();books.close();rmSync(dir,{recursive:true,force:true});});
    const first={scope,id,parent:'',version:0,floor:0};
    store.write({...first,memory:{events:[{label:'未消失的青铜钟'}]},delta:{changes:[]}});
    store.write({...first,parent:id,id:'e'.repeat(64),floor:2,delta:{changes:[{name:'甲'}]}});
    store.write({...first,parent:id,id:'f'.repeat(64),floor:2,delta:{changes:[{name:'乙'}]}});
    store.library({scope,rev:0,items:[{name:'测试资料'}]});
    store.modules({scope,id,version:1,rev:0,items:[{id:'equipment'}]});
    store.setAvatar('card','钟','/images/bell.png');
    store.setSecret('old','never-export-token');
    books.run({scope,action:'import',era:'D3',text:'第1章 钟声\n第一段\n第2章 船\n第二段'});
    return {dir,store,books,run:data=>archiveTask(dir,data)};
}
async function preview(run,file) {
    const {expected,meta}=await run({action:'inspect',file});
    return {expected,incoming:meta.hash,action:'restore',file};
}
test('账户备份跨目录还原分支、状态、资料、人物图和分章正文，不触碰密钥',async t=>{
    const {dir,run,store,books}=sample(t);
    const file=new Blob([await run({action:'export'})]);
    const {rows}=await unpackArchive(file);
    assert.doesNotMatch(JSON.stringify(rows),/never-export-token/);
    const other=sample(t);
    other.store.setSecret('old','changed-token');
    other.store.deleteAvatar('card','钟');
    other.books.run({action:'delete',era:'D3',scope,rev:other.books.books(scope)[0].rev});
    const restoring=await preview(other.run,file);
    assert.equal((await other.run(restoring)).restored,true);
    assert.deepEqual(other.store.read(scope),store.read(scope));
    assert.deepEqual(other.store.getAvatars(['card']),store.getAvatars(['card']));
    assert.deepEqual(other.store.getSecrets(),{old:'changed-token'});
    assert.deepEqual(other.books.books(scope),books.books(scope));
    const {records}=await other.run({action:'list'});
    assert.equal(records[0].kind,'before');
    const prior=await other.run({action:'inspect',id:records[0].id});
    await other.run({action:'restore',id:records[0].id,expected:prior.expected,incoming:prior.meta.hash});
    assert.equal(other.books.books(scope).length,0);
    assert.equal(other.store.getAvatars(['card']).length,0);
    assert.deepEqual(readdirSync(join(dir,'backups')),[]);
});
test('拒绝损坏、目录穿越和过期预览，SQL 冲突时整次回滚',async t=>{
    const {run,store,books}=sample(t);
    const file=new Blob([await run({action:'export'})]);
    const restoring=await preview(run,file);
    store.library({scope,rev:1,items:[{name:'新写入'}]});
    await assert.rejects(run(restoring),{backupCode:'changed'});
    await assert.rejects(run({action:'inspect',id:'../story.sqlite'}),{backupCode:'missing'});
    await assert.rejects(run({action:'inspect',file:file.slice(0,-1)}),{backupCode:'invalid'});
    const {rows}=await unpackArchive(file);
    const state=store.read(scope),library=store.library({scope}),original=books.books(scope);
    rows[5].push(rows[5][0]);
    const builder=recordBuilder();
    rows.forEach((list,index)=>list.forEach(row=>builder.row(index,row)));
    const invalid=(await packArchive(builder.finish())).file;
    await assert.rejects(run(await preview(run,invalid)),{backupCode:'invalid'});
    assert.deepEqual(store.read(scope),state);
    assert.deepEqual(store.library({scope}),library);
    assert.deepEqual(books.books(scope),original);
});
test('自动轮换只保留三个不同时间点，写入失败时保护原存档',async t=>{
    const {store,dir}=sample(t);
    const map=new Map();
    let now=Date.now(),noSpace=false;
    const vault={list:()=>[...map.values()].map(v=>v.record),get:id=>map.get(id)?.file,
        put:(record,file)=>{if(noSpace)throw Object.assign(Error(),{code:'ENOSPC'});map.set(record.id,{record,file});},
        remove:id=>map.delete(id)};
    const run=archiveService((write,job)=>{
        const db=new DatabaseSync(join(dir,'story.sqlite'));
        db.prepare('ATTACH DATABASE ? AS shelf').run(join(dir,'novels.sqlite'));
        try{return job(db);}finally{db.close();}
    },vault,()=>now);
    for(let i=1;i<=5;i++) {
        store.library({scope,rev:i,items:[{n:i}]});
        assert.ok((await run({action:'auto'})).saved);
        assert.equal((await run({action:'auto'})).due,now+autoInterval);
        now+=autoInterval;
    }
    assert.equal((await run({action:'auto'})).unchanged,true);
    assert.equal(map.size,3);
    const file=[...map.values()][0].file;
    const data=await preview(run,file);
    noSpace=true;
    await assert.rejects(run(data),{backupCode:'space'});
    assert.equal(map.size,3);
    assert.equal(store.library({scope}).items[0].n,5);
});
