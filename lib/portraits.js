import {avatarUrl} from './avatar-url.js';

export function avatarCache(post){
    const rows=new Map();
    const key=(scope,name)=>JSON.stringify([scope,name]);
    let version=0,loading;
    const edits=new Set();
    return {
        get revision(){return version;},
        get:(scope,name)=>rows.get(key(scope,name)),
        async load(scopes){
            const request=loading=++version;
            edits.clear();
            rows.clear();
            const {avatars}=await post({action:'list',scopes:scopes.filter(Boolean)});
            if(request!==loading)return false;
            for(const row of avatars){
                const id=key(row.scope,row.name);
                if(!edits.has(id))rows.set(id,row.url);
            }
            loading=null;
            edits.clear();
            version++;
            return true;
        },
        async save(scope,name,url){
            if(!scope||!name)throw Error('请先打开角色卡和聊天');
            await post({action:url?'set':'delete',scope,name,url});
            version++;
            if(loading)edits.add(key(scope,name));
            if(url)rows.set(key(scope,name),url);
            else rows.delete(key(scope,name));
        }
    };
}
export const avatarIdentity=({scope,cardKey,name,player})=>player?[scope,'__player__']:[cardKey,name];
const customAvatar=ctx=>ctx.avatars?.get(...avatarIdentity(ctx));

const forCard=ctx=>ctx.spec?.version===2?!!ctx.spec.status?.relationship:/四时长卷|斗罗纪元/u.test(ctx.card);
// Two consecutive chat entries (the player's message and the reply) form a turn.
// Counting raw floor indices would show the same portrait on every even floor.
const offset=(floor,length)=>Math.max(0,Math.trunc(Number(floor)||0))%length;

const bubbleApi=host=>host.__douluoMessageBubblesInst?.avatars??host.DouluoMessageBubbles;
function repaint(api,host){
    const mounted=host.__douluoMessageBubblesInst;
    if(mounted?.avatars===api&&mounted?.invalidateAvatars)mounted.invalidateAvatars();
    else if(api?.refresh)api.refresh();
    else if(host.CustomEvent)host.dispatchEvent?.(new host.CustomEvent('douluo:identity-map-changed'));
}

function combined(person,original,era,pack,host,includeFallback=false){
    if(!person||person.avatarCleared||person.avatar||person.avatars?.length)return original;
    const zone=String(era||'').split('·')[0];
    const name=(person._mappedTarget||person.name||'').replace(/\(女\)$/u,'（女）');
    const lookup=key=>pack?.[era]?.[key]??pack?.[zone]?.[key];
    let local=lookup(name);
    if(local?.gbKey&&host.DouluoEraSwitch?.getGenderbend?.()?.[local.gbKey]){
        const variant=lookup(name+'（女）');
        if(!variant)return original;
        local=variant;
    }
    // A reviewed pool replaces all bundled defaults, including image-error fallbacks.
    if(local?.reviewed)return [...new Set([local.avatar,local.gal].filter(Boolean))];
    // A different canonical variant may already have been chosen by the card.
    if(local?.source&&original.length&&!original.includes(local.source))return original;
    const list=[local?.avatar,local?.gal].filter(Boolean);
    if(!list.length){
        const matcher=host.DouluoGalEngine?.matcher;
        if(!matcher)return original;
        try{
            const match=matcher.matchSprite({character:name,era:zone,allowNpcFallback:false});
            if(!match?.matched||(match.canonicalName??match.character)!==name||match.era&&match.era!==zone)return original;
            const gal=match.urls?.find(url=>!/^https:\/\/(?:kwer615\.github\.io\/douluo|raw\.githubusercontent\.com\/kwer615\/douluo\/main)\/sp\/v6-/.test(url));
            if(!gal)return original;
            list.push(...original,gal);
        }catch{return original;}
    }else if(!local.avatar)list.unshift(...original);
    return [...new Set(includeFallback?[...list,...original]:list)];
}

// The card HUD asks these same two functions for dialogue portraits. Keep the
// original functions for custom pools, other cards, players and extension teardown.
export function connectBubbles(api,params,getPack,host=globalThis){
    if(!api?.avatarPool||!api?.avatarSource)return ()=>{};
    const pool=api.avatarPool,pick=api.avatarSource;
    function merged(person,player=false){
        const base=pool.call(api,person,player);
        const ctx=params();
        const override=customAvatar({...ctx,player,name:person?.name});
        const list=player||!forCard(ctx)?base:combined(person,base,ctx.era,getPack(),host,true);
        return override?[...new Set([override,...list])]:list;
    }
    function choose(person,player=false,floor=0){
        const ctx=params();
        const override=customAvatar({...ctx,player,name:person?.name});
        if(override)return override;
        if(player||!forCard(ctx))return pick.call(api,person,player,floor);
        const base=pool.call(api,person,player);
        const candidates=combined(person,base,ctx.era,getPack(),host);
        if(candidates===base)return pick.call(api,person,player,floor);
        if(!candidates.length)return '';
        if(person?.avatarRotation===false)return candidates[0];
        return candidates[offset(floor/2,candidates.length)];
    }
    api.avatarPool=merged;
    api.avatarSource=choose;
    repaint(api,host);
    return ()=>{
        if(api.avatarPool===merged)api.avatarPool=pool;
        if(api.avatarSource===choose)api.avatarSource=pick;
        if(api===bubbleApi(host))repaint(api,host);
    };
}

export function mountBubbles(params,signal){
    let api,pack={},undo,loading,identity,mounted,snapshot;
    const refresh=()=>{
        if(signal.aborted)return;
        // Host repaint calls the avatar helpers once per bubble. Resolve card state once.
        const ctx=snapshot=params();
        const next=forCard(ctx)||ctx.avatars?bubbleApi(globalThis):null;
        if(!next?.avatarPool||!next?.avatarSource){
            undo?.();undo=api=mounted=null;
            return;
        }
        if(forCard(ctx))loading??=localArt().then(data=>{
            if(signal.aborted)return;
            pack=data;
            if(!Object.keys(data).length)loading=null;
            if(api)repaint(api,globalThis);
        });
        const key=JSON.stringify([ctx.era,ctx.scope,ctx.cardKey,ctx.revision]);
        const changed=mounted!==globalThis.__douluoMessageBubblesInst||identity!==key;
        mounted=globalThis.__douluoMessageBubblesInst;identity=key;
        if(api===next){
            if(changed)repaint(api,globalThis);
            return;
        }
        undo?.();
        api=next;
        undo=connectBubbles(api,()=>snapshot,()=>pack);
    };
    globalThis.addEventListener?.('douluo:bubbles-ready',refresh,{signal});
    signal.addEventListener('abort',()=>undo?.(),{once:true});
    refresh();
    return refresh;
}

export function avatarSources(params,host=globalThis,pack={},snapshot){
    const {name,player=false,floor=0,era,card}=params;
    const override=customAvatar(params);
    if(override)return [override];
    if(!name||!forCard(params))return [];
    const state=snapshot??host.DouluoRuntime?.getState?.()??{};
    const bubbles=bubbleApi(host);
    const resolve=()=>{
        const speaker=!player&&bubbles?.resolveSpeaker?.(name,state);
        const person=player?state.player:(!speaker?.isUser&&speaker?.person)||state.relationships?.find(p=>p.name===name)||{name};
        if(bubbles?.avatarSource){
            return [bubbles.avatarSource(person,player,floor),...(bubbles.avatarPool?.(person,player)||[])].filter(Boolean);
        }
        const custom=person?.avatars?.length?person.avatars:person?.avatar?[person.avatar]:[];
        const list=player?custom:combined(person,custom,era||state.era,pack,host);
        return list.length?[list[offset(list===custom?floor:floor/2,list.length)],...list]:[];
    };
    return bubbles?.withAvatarFrameV3?bubbles.withAvatarFrameV3(state,resolve):resolve();
}



let catalog;
// A published sprite may use a content hash or its original filename.
const spriteUrls=new Set();
async function localArt(){
    catalog??=fetch(new URL('../assets/portraits.json',import.meta.url)).then(async r=>{
        if(!r.ok)throw Error('头像包不可用');
        const data=await r.json();
        for(const group of Object.values(data))for(const row of Object.values(group)){
            for(const key of ['avatar','gal'])if(row[key])row[key]=source(row[key]);
            if(row.gal)spriteUrls.add(row.gal);
        }
        return data;
    }).catch(()=>{catalog=null;return {};});
    return catalog;
}
function source(value){
    if(typeof value!=='string'||!value)return '';
    if(/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i.test(value))return value;
    try{
        const u=new URL(value,value.startsWith('./')?new URL('../assets/',import.meta.url):location.href);
        if((u.protocol==='https:'||(['blob:','http:'].includes(u.protocol)&&u.origin===location.origin))&&!u.username&&!u.password)return u.href;
    }catch{}
    return '';
}

export async function loadProfiles(pane,params){
    const profiles=[...pane.querySelectorAll('[data-profile]')];
    if(!profiles.length)return;
    let state;
    if(forCard(params))try{state=globalThis.DouluoRuntime?.getState?.();}catch{}
    const pack=!forCard(params)||profiles.every(p=>p.hasAttribute('data-player'))?{}:await localArt();
    for(const profile of profiles){
        if(!profile.isConnected)return;
        const options={...params,name:profile.dataset.profile,player:profile.hasAttribute('data-player')};
        let candidates;
        try{candidates=avatarSources(options,globalThis,pack,state||{});}
        catch{candidates=avatarSources(options,{},pack,{});}
        bindAvatar(profile,candidates,options.name);
    }
}

function bindAvatar(profile,candidates,name){
    const button=profile.querySelector('[data-picture=avatar]');
    const queue=[...new Set(candidates.map(source).filter(Boolean))];
    if(!button||!queue.length)return;
    const img=new Image();
    const tile=button.tagName!=='BUTTON';
    img.alt=tile?'':name+'的头像';
    img.referrerPolicy='no-referrer';
    img.decoding='async';
    img.loading='lazy';
    img.onerror=()=>{
        if(!profile.isConnected)return;
        if(queue.length)img.src=queue.shift();
        else button.textContent=Array.from(name)[0];
    };
    img.onload=()=>{
        if(spriteUrls.has(img.src))img.classList.add('gal-head');
        if(tile)return;
        button.setAttribute('aria-label','点击查看或更换'+img.alt);
    };
    img.src=queue.shift();
    button.replaceChildren(img);
}

export function bubbleTarget(button){
    const {dlTarget,dlSpeaker,dlFloor}=button.dataset;
    if(!dlSpeaker)return;
    return {name:dlSpeaker,player:dlTarget==='player',floor:Number(dlFloor)||0};
}
export async function uploadAvatar(file,headers){
    if(!file?.type.startsWith('image/'))throw Error('请选择图片文件');
    const bitmap=await createImageBitmap(file);
    const canvas=document.createElement('canvas');
    try{
        const side=Math.min(bitmap.width,bitmap.height);
        canvas.width=canvas.height=Math.min(512,side);
        canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,canvas.width,canvas.height);
    }finally{bitmap.close();}
    let data=canvas.toDataURL('image/webp',0.86);
    if(!data.startsWith('data:image/webp;'))data=canvas.toDataURL('image/jpeg',0.86);
    const format=data.startsWith('data:image/webp;')?'webp':'jpeg';
    try{
        const res=await fetch('/api/images/upload',{method:'POST',headers,signal:AbortSignal.timeout(15000),
            body:JSON.stringify({ch_name:'StoryCore-Avatars',image:data.split(',')[1],format})});
        if(res.ok)return avatarUrl((await res.json()).path)||data;
    }catch{}
    return data;
}
export function openAvatarModal(root,params,initial,headers,refresh){
    const box=document.createElement('dialog');
    box.className='avatar-modal';
    box.setAttribute('aria-label','查看或更换头像');
    box.innerHTML='<strong></strong><div class="avatar-preview"></div>'+
        '<input type="file" accept="image/*" hidden><button class="action" data-upload>上传本地图片</button>'+
        '<div class="inline-field"><label class="field">图片链接<input type="text" placeholder="https:// 或站内路径"></label>'+
        '<button class="action" data-apply>应用链接</button></div><output role="status"></output>'+
        '<div class="actions"><button class="action" data-reset>恢复默认</button><button class="action primary" data-close>关闭</button></div>';
    const find=q=>box.querySelector(q),file=find('[type=file]'),link=find('[type=text]'),status=find('output');
    const [scope,name]=avatarIdentity(params);
    find('strong').textContent=params.name;
    let revision=0;
    async function preview(src){
        const request=++revision;
        const area=find('.avatar-preview');
        area.textContent=Array.from(params.name)[0]||'?';
        if(!src){
            const pack=forCard(params)&&!params.player?await localArt():{};
            try{src=source(avatarSources(params,globalThis,pack)[0]);}catch{}
        }
        if(!src||!box.open||request!==revision)return;
        const image=new Image();
        image.alt=params.name+'的头像';
        image.referrerPolicy='no-referrer';
        image.onerror=()=>{if(area.contains(image))area.textContent=Array.from(params.name)[0]||'?';};
        image.src=src;
        area.replaceChildren(image);
    }
    async function save(resolve){
        const controls=box.querySelectorAll('button:not([data-close])');
        for(const b of controls)b.disabled=true;
        status.textContent='保存中…';
        try{
            const url=await resolve();
            if(!box.open)return;
            await params.avatars.save(scope,name,url);
            refresh();
            link.value='';
            status.textContent=url?'头像已保存':'已恢复默认头像';
            await preview(url);
        }catch(err){status.textContent=err.message||'头像保存失败';}
        finally{for(const b of controls)b.disabled=false;}
    }
    find('[data-upload]').onclick=()=>file.click();
    file.onchange=()=>{
        const picked=file.files[0];
        file.value='';
        if(picked)void save(()=>uploadAvatar(picked,headers()));
    };
    find('[data-apply]').onclick=()=>save(()=>{
        const url=avatarUrl(link.value);
        if(!url)throw Error('请填写 HTTPS 链接或同源相对路径');
        return url;
    });
    find('[data-reset]').onclick=()=>save(()=>'');
    find('[data-close]').onclick=()=>box.close();
    box.onclose=()=>box.remove();
    root.append(box);
    box.showModal();
    void preview(customAvatar(params)||initial);
}
