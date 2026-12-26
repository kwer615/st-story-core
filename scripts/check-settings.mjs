// Run the packaged UI with isolated browser profiles, no user account or external traffic.
import {createRequire} from 'node:module';
import {resolve,sep,join} from 'node:path';
import {existsSync,statSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const root=resolve(process.argv[2]||fileURLToPath(new URL('../',import.meta.url)));
const browser=await chromium.launch({channel:'chrome',headless:true});
const issues=[],requests=[];
let exported;
async function openProfile(width,source){
    const ctx=await browser.newContext({viewport:{width,height:width>500?850:740},acceptDownloads:true});
    const page=await ctx.newPage();
    page.setDefaultTimeout(5500);
    page.on('pageerror',e=>issues.push(e.message));
    await ctx.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),path=url.pathname;
        if(url.hostname!=='localhost'){issues.push('External request');return route.abort();}
        if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="chat"></div><div id="extensionsMenu"></div><textarea id="send_textarea"></textarea></html>'});
        if(path==='/api/backends/chat-completions/status'){
            const body=req.postDataJSON();
            requests.push([body.custom_url,JSON.parse(body.custom_include_headers).Authorization]);
            return route.fulfill({json:{data:[{id:'fixture-model'}]}});
        }
        if(path.startsWith('/api/'))return route.fulfill({status:404,json:{error:'Unsupported endpoint: '+path}});
        if(path==='/openai.js')return route.fulfill({contentType:'text/javascript',body:'export const promptManager=null;'});
        const file=resolve(root,'.'+path);
        if(!file.startsWith(root+sep)||!existsSync(file)||!statSync(file).isFile())return route.fulfill({status:404});
        return route.fulfill({path:file});
    });
    await page.goto('http://localhost/');
    await page.evaluate(async({width,source})=>{
        const listeners=new Map();
        const ctx=window.ctx={chatId:'private-chat',name1:'private-user',name2:'private-card',
            characterId:0,characters:[{name:'private-card',avatar:'fixture.png',data:{}}],
            chatMetadata:{},chat:[],getCurrentChatId(){return this.chatId;},getRequestHeaders:()=>({}),
            getWorldInfoNames:()=>[],setExtensionPrompt(){},
            eventTypes:new Proxy({},{get:(o,k)=>k}),
            eventSource:{on(t,f){if(!listeners.has(t))listeners.set(t,new Set());listeners.get(t).add(f);},
                removeListener(t,f){listeners.get(t)?.delete(f);}},
            saveSettingsDebounced(){localStorage.cfg=JSON.stringify(ctx.extensionSettings);},
            extensionSettings:{st_story_core:{theme:width<500?'dark':'light',profiles:{},autoBackup:true}},
        };
        window.SillyTavern={getContext:()=>ctx};
        const {createStorage}=await import('/lib/storage.js');
        const cfg=ctx.extensionSettings.st_story_core;
        const db=window.fixture=createStorage(()=>ctx,cfg);
        window.scope='c'.repeat(64);
        if(!source){
            cfg.localDatabaseId='2'.repeat(32);
            localStorage.setItem('interleaf:sqlite:'+cfg.localDatabaseId,'images');
        }
        await db.db('library',{scope,rev:0,items:[{id:'test',name:source?'春雨':'秋霜'}]});
        if(source)await db.db('write',{scope,id:'d'.repeat(64),parent:'',floor:2,version:0,memory:{events:[]}});
        await db.db('backup',{action:'auto'});
        const pages=window.pages=await import('/index.js');
        pages.activate();
        navigator.clipboard.writeText=async text=>{window.copied=text;};
    },{width,source});
    const screenshot=label=>process.argv[3]?page.screenshot({path:join(process.argv[3],label+'-'+width+'.png')}):null;
    const nav=tab=>page.locator('[data-page="'+tab+'"]').first().evaluate(b=>b.click());
    const settings=async name=>{await nav(6);await page.locator('[data-sub="'+name+'"]').click();};
    const noOverflow=async()=>assert.ok(await page.locator('#st-story-core main').evaluate(p=>p.scrollWidth<=p.clientWidth+1));
    try{
        await page.locator('#pet').click();
        await settings('模型方案');
        const form=page.locator('#scheme-editor');
        await form.locator('[name="name"]').fill('private-scheme');
        await form.locator('[name="url"]').fill('https://local.example/v1');
        await form.locator('[name="secret"]').fill('private-secret');
        await form.locator('[name="connection"]').selectOption('tavern');
        await form.locator('[data-relay-note]').waitFor();
        await form.locator('[data-scheme="fetch"]').click();
        await form.locator('select[name="choices"]').selectOption('fixture-model');
        await form.locator('[type="submit"]').click();
        await form.getByText('方案已保存').waitFor();
        assert.equal(await form.locator('[name="secret"]').inputValue(),'');
        assert.equal(await form.locator('[name="connection"]').inputValue(),'tavern');
        await form.locator('[data-scheme="fetch"]').click();
        await form.locator('select[name="choices"]').waitFor();
        await screenshot('models');
        await noOverflow();
        await form.locator('[name="url"]').fill('https://another.example/v1');
        await form.locator('[data-scheme="fetch"]').click();
        await form.getByText(/接口地址已换站/).waitFor();
        await settings('备份与恢复');
        const panel=page.locator('[data-backups]');
        const btn=op=>panel.locator('[data-backup="'+op+'"]').first();
        await panel.locator('[data-record]').first().waitFor();
        await panel.locator('[data-backup-auto]').uncheck();
        assert.equal(await page.evaluate(()=>ctx.extensionSettings.st_story_core.autoBackup),false);
        await panel.locator('[data-backup-auto]').check();
        await noOverflow();
        await screenshot('backups');
        await btn('preview').click();
        await panel.getByText(/两份数据相同/).waitFor();
        await btn('dismiss').click();
        if(source){
            const download=page.waitForEvent('download');
            await btn('download').click();
            const saved=await download;
            exported=readFileSync(await saved.path());
            assert.ok(exported.length>1024);
        }
        await nav(8);
        await page.locator('[data-act="copy-diagnostic"]').click();
        const copied=await page.evaluate(()=>window.copied);
        assert.match(copied,/浏览器|SQLite/);
        assert.doesNotMatch(copied,/private|local\.example|fixture|[a-f0-9]{64}/);
        await noOverflow();
        await screenshot('diagnostics');
        if(!source){
            await settings('备份与恢复');
            await panel.locator('[data-record]').first().waitFor();
            const upload=buffer=>panel.locator('[data-backup-file]').setInputFiles({name:'test.interleaf',mimeType:'application/octet-stream',buffer});
            await upload(exported.subarray(0,30));
            await panel.getByText(/损坏/).waitFor();
            await upload(exported);
            await btn('restore').waitFor();
            await screenshot('inspect');
            const library=()=>page.evaluate(async()=>(await fixture.db('library',{scope})).items[0].name);
            page.once('dialog',d=>d.dismiss());
            await btn('restore').click();
            assert.equal(await library(),'秋霜');
            page.once('dialog',d=>d.accept());
            await btn('restore').click();
            await btn('reload').waitFor();
            assert.equal(await library(),'春雨');
            assert.equal(await page.evaluate(async()=>(await fixture.db('read',{scope})).length),1);
            const keys=await page.evaluate(async()=>Object.values((await fixture.db('secrets',{action:'list'})).secrets));
            assert.deepEqual(keys,['private-secret']);
            assert.equal(await page.evaluate(async()=>(await fixture.db('backup',{action:'list'})).records[0].kind),'before');
        }
        console.log('PASS',width,source?'OPFS export':'IndexedDB import, cancel, restore','relay, diagnostics');
    }catch(e){
        await screenshot('error');
        console.log('browser errors',issues);
        throw e;
    }finally{await ctx.close();}
}
try{
    await openProfile(1100,true);
    await openProfile(360,false);
    assert.equal(requests.length,4);
    assert.ok(requests.every(([host,key])=>host==='https://local.example/v1'&&key==='Bearer private-secret'));
    assert.deepEqual(issues,[]);
}finally{await browser.close();}
