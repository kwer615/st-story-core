import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../server/store.mjs';
import {init,exit} from '../server/index.mjs';

function temporary(t){
    const root=mkdtempSync(fileURLToPath(new URL('./.fixture-',import.meta.url)));
    t.after(()=>{exit();rmSync(root,{recursive:true,force:true});});
    return root;
}
test('An existing SQLite database gains local secrets and scoped avatars, retained on reopen and isolated from turns',t=>{
    const path=temporary(t)+'/upgrade.sqlite';
    const old=new DatabaseSync(path);
    old.exec('CREATE TABLE existing (value TEXT)');
    old.close();
    let db=openStore(path);
    try{
        db.setSecret('demo','first');db.setSecret('demo','private');
        db.setAvatar('chat','__player__','/one.png');
        db.setAvatar('card','宁','https://image.example/two.webp');
        db.setAvatar('chat','__player__','data:image/webp;base64,YQ==');
        db.close();
        db=openStore(path);
        assert.deepEqual(db.getSecrets(),{demo:'private'});
        assert.deepEqual(db.getAvatars(['chat']),[{scope:'chat',name:'__player__',url:'data:image/webp;base64,YQ=='}]);
        assert.equal(db.getAvatars(['chat','card']).length,2);
        assert.deepEqual(db.read('a'.repeat(64)),[]);
        assert.throws(()=>db.setAvatar('card','宁','javascript:alert(1)'),TypeError);
        db.deleteSecret('demo');db.deleteAvatar('chat','__player__');
        assert.deepEqual(db.getSecrets(),{});
        assert.deepEqual(db.getAvatars(['chat']),[]);
        assert.equal(db.getAvatars(['card']).length,1);
    }finally{db.close();}
});
test('Plugin routes require a user, isolate accounts, list models using stored or supplied authorization and redact errors',async t=>{
    const routes={},root=temporary(t);
    init({post(path,handler){routes[path]=handler;}});
    async function post(path,body,handle='first'){
        const res={code:200,once(){},set(key,val){assert.equal(val,'no-store');return this;},
            status(code){this.code=code;return this;},sendStatus(code){this.code=code;},json(data){this.body=data;}};
        await routes[path]({user:{profile:{handle},directories:{root:root+'/'+handle}},body},res);
        return res;
    }
    for(const path of ['/avatars','/secrets','/models'])assert.equal((await post(path,{},'')).code,401);
    const id='plan',value='private-token';
    await post('/secrets',{action:'set',id,value});
    assert.deepEqual((await post('/secrets',{action:'list'})).body.secrets,{plan:value});
    assert.deepEqual((await post('/secrets',{action:'list'},'second')).body.secrets,{});
    await post('/avatars',{action:'set',scope:'s',name:'林',url:'/img.png'});
    const list=()=>post('/avatars',{action:'list',scopes:['s']});
    assert.equal((await list()).body.avatars.length,1);
    await post('/avatars',{action:'delete',scope:'s',name:'林'});
    assert.equal((await list()).body.avatars.length,0);
    let upstream,auth,calls=0;
    t.mock.method(globalThis,'fetch',async(url,opts)=>{
        calls++;
        assert.equal(opts.method,'GET');
        assert.equal(opts.redirect,'error');
        assert.ok(opts.signal instanceof AbortSignal);
        assert.equal(url,'https://example.com/v1/models');
        auth=opts.headers.Authorization;
        if(upstream instanceof Error)throw upstream;
        return Response.json(upstream);
    });
    const models=(extra={})=>post('/models',{url:'https://example.com/v1/chat/completions',schemeId:id,...extra});
    for(upstream of [[{id:'b'},'a','a'],{data:[{id:'b'},{id:'a'}]},{models:['a',{name:'b'}]}]){
        assert.deepEqual((await models()).body,{models:['a','b']});
        assert.equal(auth,'Bearer '+value);
    }
    await models({key:'other'});
    assert.equal(auth,'Bearer other');
    const bad=await models({url:'http://remote.invalid/?key='+value});
    assert.equal(bad.code,400);assert.equal(calls,4);
    upstream=Error(value);
    const failure=await models();
    assert.equal(failure.code,502);
    assert.ok(!JSON.stringify([bad.body,failure.body]).includes(value));
    await post('/secrets',{action:'delete',id});
    assert.deepEqual((await post('/secrets',{action:'list'})).body.secrets,{});
});
