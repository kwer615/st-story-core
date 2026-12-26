// Run against a packaged extension, with no server plugin, external APIs or private data.
import {createRequire} from 'node:module';
import {resolve,sep} from 'node:path';
import {existsSync,statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const current = resolve(process.argv[2] || fileURLToPath(new URL('../',import.meta.url)));
const prior = process.argv[3] && resolve(process.argv[3]);
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
    for (const mode of ['default','images']) {
        let root=prior||current;
        const ctx = await browser.newContext();
        const calls = [], network = [], errors = [];
        await ctx.route('**/*', route => {
            const r = route.request(), u = new URL(r.url()), path = u.pathname;
            if (u.hostname !== 'localhost') throw Error('unexpected external request');
            if (path === '/') return route.fulfill({contentType:'text/html', body:'<!doctype html><title>Test</title>'});
            if (path.startsWith('/api/')) {
                calls.push([path, r.postData()]);
                return route.fulfill({status: mode==='default'?404:400,json:{error:'Unsupported endpoint: '+path}});
            }
            if (path.startsWith('/v1/')) {
                const data = r.postDataJSON();
                network.push([path,r.headers().authorization,data?.input?.length]);
                if (path.endsWith('/models')) return route.fulfill({json:{data:[{id:'local-model'}]}});
                if (path.endsWith('/embeddings')) return route.fulfill({json:{data:data.input.map((_,index)=>({index,embedding:[1,2]}))}});
                if (path.endsWith('/rerank')) return route.fulfill({json:{results:data.documents.map((_,index)=>({index,relevance_score:index}))}});
                throw Error('unexpected model');
            }
            const file=resolve(root,'.'+path);
            if (!file.startsWith(root+sep) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({status:404});
            return route.fulfill({path:file});
        });
        const page = await ctx.newPage();
        page.on('pageerror',e=>errors.push(e.message));
        page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))console.error(m.text().slice(0,200));});
        const attach = p=>p.evaluate(async mode=>{
            const {createStorage} = await import('/lib/storage.js');
            const cfg=JSON.parse(localStorage.cfg || '{}');
            if (mode === 'images') {
                cfg.localDatabaseId='2'.repeat(32);
                localStorage.setItem('interleaf:sqlite:'+cfg.localDatabaseId,'images');
            }
            const context=()=>({getRequestHeaders:()=>({}),saveSettingsDebounced:()=>localStorage.cfg=JSON.stringify(cfg)});
            window.conn=createStorage(context,cfg);
            window.query=conn.db;
            window.scope='a'.repeat(64);
            window.base={scope,id:'b'.repeat(64),parent:'',floor:3,version:0};
        },mode);
        await page.goto('http://localhost/');
        await attach(page);
        const result = await page.evaluate(async()=>{
            const [first,other]=await Promise.all([query('read',{scope}),query('avatars',{action:'list',scopes:[scope]})]);
            const cfg=JSON.parse(localStorage.cfg);
            const driver=localStorage.getItem('interleaf:sqlite:'+cfg.localDatabaseId);
            const row=await query('write',{...base,memory:{events:[{text:'钟声'}]}});
            const done=await query('write',{...base,version:row.version,delta:{changes:[{name:'时钟'}]}});
            const sheet=await query('modules',{...base,version:done.version,rev:0,items:[{id:'items'}]});
            const rebuilt=await query('rebuild',{...base,version:done.version,delta:{changes:[]},revision:sheet.rev,sheets:[{id:'replaced'}]});
            await query('library',{scope,rev:0,items:[{id:'bells'}]});
            await query('avatars',{scope,name:'钟',action:'set',url:'https://example.invalid/image.png'});
            await query('secrets',{action:'set',id:'scheme',value:'dummy-token'});
            const list=await query('models',{schemeId:'scheme',url:'http://localhost/v1'});
            const book=await query('novels',{scope,action:'import',era:'D3',text:'第一章 城门\n林夏找到了青铜铸钟。\n第二章 河边\n别处的河水。'});
            const data=window.rank={scope,query:'钟声',vector:true,rerank:true,vectorUrl:'http://localhost/v1',rerankUrl:'http://localhost/v1',
                documents:[{id:'E1-0',text:'青铜铸钟'},{id:'E2-0',text:'码头'}]};
            localStorage.search=JSON.stringify(data);
            const ranking=await query('retrieve',data);
            return {driver,mode:cfg.storageMode,first,other,version:rebuilt.version,sheet:rebuilt.sheet.items[0].id,
                original:rebuilt.memory.events[0].text,models:list.models,chapters:book.books[0].chapters,
                selected:ranking.selected,indexed:ranking.stats.indexed};
        });
        console.log(mode, result);
        assert.deepEqual(result,{driver:mode==='default'?'opfs':'images',mode:'local',first:[],other:{avatars:[]},
            version:3,sheet:'replaced',original:'钟声',models:['local-model'],chapters:2,selected:['E2-0','E1-0'],indexed:2});
        if(prior){
            // Replace only the packaged JS. Same origin, browser profile and
            // SQLite files, as when a player updates through the extensions menu.
            await page.evaluate(()=>conn.close());
            root=current;
            await page.reload();
            await attach(page);
            const kept=await page.evaluate(async()=>{
                const rows=await query('read',{scope});
                const library=await query('library',{scope});
                const {secrets}=await query('secrets',{action:'list'});
                return [rows[0]?.version,rows[0]?.memory?.events[0].text,library?.books[0]?.chapters,!!secrets.scheme];
            });
            assert.deepEqual(kept,[3,'钟声',2,true]);
            console.log('PASS',mode,'in-place package upgrade kept original storage');
        }
        const preview=await page.evaluate(async()=>{
            const save=data=>query('backup',data);
            const file=await save({action:'export'});
            const {saved}=await save({action:'auto'});
            const {unchanged,due}=await save({action:'auto'});
            const {books}=await query('library',{scope});
            await query('novels',{scope,action:'delete',era:'D3',rev:books[0].rev});
            await query('library',{scope,rev:1,items:[]});
            const inspection=await save({action:'inspect',file});
            const changed=await save({action:'restore',file,expected:inspection.expected,incoming:inspection.meta.hash});
            const {records}=await save({action:'list'});
            const copy=await save({action:'inspect',id:saved.id});
            return [file.size>1024,!!due&&!unchanged,changed.restored,inspection.meta.totals,inspection.totals,records.length,copy.same];
        });
        assert.deepEqual(preview,[true,true,true,[1,1,1,1,1,2],[1,1,1,1,0,0],2,true]);
        await page.reload();
        await attach(page);
        const next=await page.evaluate(async()=>{
            const rows=await query('read',{scope});
            const other=await query('read',{scope:'f'.repeat(64)});
            const library=await query('library',{scope});
            const {avatars}=await query('avatars',{action:'list',scopes:[scope]});
            await query('models',{schemeId:'scheme',url:'http://localhost/v1'});
            const rev=library.books[0].rev;
            const req={plot:'D3·001',title:'城门',bounds:[1,1]};
            const {results}=await query('novels',{scope,action:'read',requests:[{...req,anchor:'青铜铸钟'}]});
            const book=await query('novels',{scope,action:'expand',requests:[{...req,rev,seq:0,chapter:1,radius:2}]});
            const ranking=await query('retrieve',JSON.parse(localStorage.search));
            await query('secrets',{action:'delete',id:'scheme'});
            await query('avatars',{action:'delete',name:'钟',scope});
            await query('novels',{scope,action:'delete',era:'D3',rev});
            const secrets=await query('secrets',{action:'list'});
            const cleared=await query('library',{scope});
            return [rows.length,other.length,rows[0].version,library.items[0].id,avatars[0].name,
                results[0].passages[0].body,book.results[0].passages.length,ranking.stats.indexed,cleared.books.length,secrets.secrets,
                localStorage.cfg.includes('dummy-token')];
        });
        assert.deepEqual(next,[1,0,3,'bells','钟','林夏找到了青铜铸钟。',1,2,0,{},false]);
        const tab=await ctx.newPage();
        await tab.goto('http://localhost/');
        await attach(tab);
        const compete=p=>p.evaluate(async()=>{
            try {return (await query('write',{...base,version:3,correct:true,memory:{events:[]}})).version;}
            catch(e){return e.status;}
        });
        assert.deepEqual((await Promise.all([compete(page),compete(tab)])).sort(),[4,409]);
        await tab.close();
        await checkContinuity(page, attach);
        assert.deepEqual(calls,[['/api/plugins/st-story-core/read',JSON.stringify({scope:'0'.repeat(64)})]]);
        assert.deepEqual(network.filter(x=>x[0].endsWith('models')).map(x=>x[1]),['Bearer dummy-token','Bearer dummy-token']);
        assert.deepEqual(network.filter(x=>x[0].endsWith('embeddings')).map(x=>x[2]),[3,1]);
        assert.deepEqual(errors,[]);
        console.log('PASS',mode,'backup, restore, reload, secret isolation, cache reuse, concurrent tabs');
        await ctx.close();
    }
} finally {await browser.close();}

// A new database connection must rebuild both kinds of source citations
// and the chain of custody from the same branch, without event summaries.
async function checkContinuity(page, attach) {
    const chat = [
        { mes: '序幕。' },
        { is_user: true, mes: '我心想，程音保管的信筒外面有一个蓝点。' },
        { mes: '程音收下信筒，其中有两张黄纸。我带着钥匙和怀表出门。' },
        { is_user: true, mes: '去前台。' },
        { mes: '寄存行李后，我只留下了钥匙。' },
        { is_user: true, mes: '领一把新的。' },
        { mes: '我交出旧钥匙，换了一把新钥匙。' },
        { is_user: true, mes: '回到座位。' },
        { mes: '程音在我对面坐下。' },
    ];
    await page.evaluate(async chat => {
        const { lineage, project, segments, stateResult } = await import('/lib/ledger.js');
        const { inventoryOf, inventoryBasis } = await import('/lib/inventory.js');
        const flow = await lineage({ chat, chatId: 'continuity', name2: '湖畔' });
        const rows = [];
        for (const t of flow.turns.slice(1)) {
            const data = project(rows, flow.path);
            const lists = inventoryOf(data.state, '');
            const basis = inventoryBasis(data, lists);
            const quote = chat[t.floor].mes;
            const change = t.floor === 4 ? [{ type: '主角', name: '主角', field: '状态', value: '寄存完毕', quote }] : [];
            const inventory = {
                2: [{ owner: '主角', add: ['钥匙', '怀表'], quote }],
                4: [],
                6: [{ owner: '主角', remove: [1], add: ['钥匙'], quote }],
                8: [{ owner: '主角', remove: [2], basisFloor: 4, quote: chat[4].mes }],
            }[t.floor];
            const delta = stateResult({ changes: change, inventory }, segments(quote), lists, [], { ...data, inventoryBasis: basis });
            const row = { ...t, version: 0, delta, memory: { events: [] } };
            await query('write', row);
            rows.push(row);
        }
        await conn.close();
    }, chat);
    await page.reload();
    await attach(page);
    const restored = await page.evaluate(async chat => {
        const { lineage, project } = await import('/lib/ledger.js');
        const { inventoryOf, inventoryBasis } = await import('/lib/inventory.js');
        const { passageMemory } = await import('/lib/passage-memory.js');
        const { cues } = await import('/lib/association.js');
        const { materialize } = await import('/lib/recall.js');
        const flow = await lineage({ chat, chatId: 'continuity', name2: '湖畔' });
        const data = { ...flow, ...project(await query('read', { scope: flow.scope }), flow.path) };
        const lists = inventoryOf(data.state, '');
        const archive = passageMemory();
        await archive.sync(data, chat);
        const ask = '我问她信筒里装了什么？';
        const rows = archive.prior(data, chat, cues, ask);
        const text = materialize({ picks: rows.map(r => ({ id: r.id })) },
            { byId: new Map(rows.map(r => [r.id, r])), events: [] }, chat, ask).join('\n');
        return [data.active.length, data.events.length, lists.主角, inventoryBasis(data, lists).map(r => r.floor),
            text.includes('两张黄纸'), text.includes('仅玩家知晓'), text.includes('蓝点')];
    }, chat);
    assert.deepEqual(restored, [4, 0, { 1: '钥匙' }, [6], true, true, true]);
}
