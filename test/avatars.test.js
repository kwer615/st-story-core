import test from 'node:test';
import assert from 'node:assert/strict';
import {avatarCache,avatarIdentity,avatarSources,connectBubbles,bubbleTarget,uploadAvatar} from '../lib/portraits.js';
import {avatarUrl} from '../lib/avatar-url.js';
import {stateHtml} from '../lib/layout.js';
import {personSheet} from '../lib/person-dialog.js';

test('Player and person initial badges remain actionable without pictures',()=>{
    for(const html of [stateHtml([],'主角','我'),personSheet({name:'沈',items:[]})]){
        assert.match(html,/<button [^>]*data-picture="avatar"[^>]*title="点击查看或更换头像"[^>]*>[我沈]<\/button>/);
        assert.doesNotMatch(html,/data-picture="avatar"[^>]*disabled/);
    }
    assert.deepEqual(bubbleTarget({dataset:{dlSpeaker:'甲',dlTarget:'player',dlFloor:'4'}}),{name:'甲',player:true,floor:4});
    assert.equal(bubbleTarget({dataset:{dlSpeaker:'乙',dlTarget:'char'}}).player,false);
});
test('Avatar overrides reach both bubble APIs including the player, follow scope or card, and restore the original pools',async()=>{
    const store=[];
    const avatars=avatarCache(async d=>{store.push(d);return {};});
    const params={scope:'chat1',cardKey:'one.png',card:'四时长卷',avatars,name:'甲',era:'D1'};
    const api={avatarPool:()=>['original'],avatarSource:()=>'original'};
    const undo=connectBubbles(api,()=>params,()=>({}),{});
    const player={...params,player:true};
    await avatars.save(...avatarIdentity(player),'/player.webp');
    await avatars.save(...avatarIdentity(params),'/person.webp');
    assert.equal(avatarSources(player)[0],'/player.webp');
    assert.equal(avatarSources(params)[0],'/person.webp');
    assert.equal(api.avatarSource(undefined,true),'/player.webp');
    assert.deepEqual(api.avatarPool({},true),['/player.webp','original']);
    assert.equal(api.avatarSource({name:'甲',avatar:'built-in'}),'/person.webp');
    params.scope='chat2';
    assert.equal(api.avatarSource({},true),'original');
    assert.equal(api.avatarSource({name:'甲'}),'/person.webp');
    params.cardKey='two.png';
    assert.equal(api.avatarSource({name:'甲'}),'original');
    params.scope='chat1';
    await avatars.save(...avatarIdentity(player),'');
    assert.equal(api.avatarSource({},true),'original');
    assert.equal(store.at(-1).action,'delete');
    assert.equal(store.at(-1).name,'__player__');
    undo();
});
test('An older chat cannot replace the newly loaded avatar cache',async()=>{
    const first=Promise.withResolvers();
    const cache=avatarCache(async d=>d.scopes.includes('a')?first.promise:{avatars:[{scope:'b',name:'甲',url:'/b'}]});
    const a=cache.load(['a']);
    await cache.load(['b']);
    first.resolve({avatars:[{scope:'a',name:'甲',url:'/a'}]});
    assert.equal(await a,false);
    assert.equal(cache.get('b','甲'),'/b');
    assert.equal(cache.get('a','甲'),undefined);
});
test('Saving during a pending list keeps the edit and imports other portraits',async()=>{
    const list=Promise.withResolvers();
    const cache=avatarCache(async d=>d.action==='list'?list.promise:{});
    const loading=cache.load(['a']);
    await cache.save('a','甲','/new');
    list.resolve({avatars:[{scope:'a',name:'甲',url:'/old'},{scope:'a',name:'乙',url:'/other'}]});
    assert.equal(await loading,true);
    assert.equal(cache.get('a','甲'),'/new');
    assert.equal(cache.get('a','乙'),'/other');
});
test('Avatar links and uploads use safe paths, cropped WebP, native upload and SQLite fallback',async t=>{
    for(const bad of ['http://outside.com','//host/path','javascript:alert(1)','data:text/plain,test','/\\outside.com'])assert.equal(avatarUrl(bad),'');
    assert.equal(avatarUrl('images/test.jpg'),'/images/test.jpg');
    assert.equal(avatarUrl('https://img.example/test.jpg'),'https://img.example/test.jpg');
    const data='data:image/webp;base64,YQ==';
    const canvas={getContext:()=>({drawImage(img,...args){assert.deepEqual(args,[200,0,600,600,0,0,512,512]);}}),toDataURL:()=>data};
    globalThis.createImageBitmap=async()=>({width:1000,height:600,close(){}});
    globalThis.document={createElement:()=>canvas};
    t.after(()=>{delete globalThis.document;delete globalThis.createImageBitmap;});
    let ok=true,request;
    t.mock.method(globalThis,'fetch',async(url,o)=>{
        request={url,...JSON.parse(o.body)};
        return Response.json({path:'user/images/StoryCore-Avatars/test.webp'},{status:ok?200:500});
    });
    const file={type:'image/png'};
    assert.equal(await uploadAvatar(file,{}),'/user/images/StoryCore-Avatars/test.webp');
    assert.deepEqual(request,{url:'/api/images/upload',ch_name:'StoryCore-Avatars',format:'webp',image:'YQ=='});
    ok=false;
    assert.equal(await uploadAvatar(file,{}),data);
});
