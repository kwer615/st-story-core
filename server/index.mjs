import {handleArchive,finishArchives} from './archive.mjs';
import {listModels,preferences} from '../lib/provider-service.js';
export {listModels};
import path from 'node:path';
import fs from 'node:fs';
import { openStore } from './store.mjs';
import {novelService} from './novels.mjs';

import { retrieve } from './retrieval.mjs';

export const info={id:'st-story-core',name:'k喵 · 书页之间',description:'按酒馆账号分开保存剧情和记忆'};
const stores=new Map(),novels=new Map();
export function init(router){
    for(const operation of ['read','write','modules','retrieve','library','secrets','avatars','models','novels','rebuild','backup']){
        router.post('/'+operation,async(req,res)=>{
            const root=req.user?.directories?.root;
            if(!root||!req.user?.profile?.handle)return res.sendStatus(401);
            try{
                const dir=path.join(root,'story-core');
                if(!stores.has(dir)){
                    fs.mkdirSync(dir,{recursive:true,mode:0o700});
                    stores.set(dir,openStore(path.join(dir,'story.sqlite')));
                }
                const store=stores.get(dir);
                if(operation==='backup')return handleArchive(dir,req,res);
                if(operation==='novels'||operation==='library'&&req.body?.items===undefined&&fs.existsSync(path.join(dir,'novels.sqlite'))){
                    if(!novels.has(dir))novels.set(dir,novelService(path.join(dir,'novels.sqlite')));
                    const service=novels.get(dir);
                    const data=operation==='novels'?await service.run(req.body||{}):
                        {...store.library(req.body||{}),books:service.books(req.body?.scope)};
                    return res.set('Cache-Control','no-store').json(data);
                }
                if(operation==='avatars'||operation==='secrets'){
                    return res.set('Cache-Control','no-store').json(preferences(store,operation,req.body||{}));
                }
                if(operation==='retrieve'||operation==='models'){
                    const ctl=new AbortController();
                    res.once('close',()=>{if(!res.writableEnded)ctl.abort();});
                    const run=operation==='models'?listModels:retrieve;
                    const result=await run(store,req.body||{},ctl.signal);
                    if(!ctl.signal.aborted)res.set('Cache-Control','no-store').json(result);
                    return;
                }
                const data=operation==='rebuild'?store.write(req.body||{},true):
                    operation==='read'?store.read(req.body?.scope):store[operation](req.body||{});
                res.set('Cache-Control','no-store').json(data);
            }catch(err){
                if(operation==='models'){
                    const error=err.upstream?'模型接口返回 HTTP '+err.upstream:
                        err.name==='TimeoutError'?'拉取超时，请检查地址和网络':
                        err instanceof SyntaxError?'接口未返回模型列表':'拉取失败，请检查地址、密钥和网络';
                    return res.status(err instanceof TypeError?400:502).json({error});
                }
                const status=err.message==='conflict'?409:err instanceof TypeError?400:500;
                if(operation==='novels')return res.status(status).json({error:status===409?'原著已在其他窗口变更，请重新打开剧情页':status===400?err.message:'原著数据库读写失败'});
                res.status(status).json({error:status===409?'存档已被另一窗口更新，请重新读取':'数据库读写失败'});
            }
        });
    }
}
export function exit(){
    for(const s of stores.values())s.close();
    stores.clear();
    const stopped=[...novels.values()].map(s=>s.close());
    novels.clear();
    return Promise.all([...stopped,finishArchives()]);
}
