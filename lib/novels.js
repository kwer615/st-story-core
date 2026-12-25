import {escapeHtml as h} from './html.js';
import {plotCues,rank} from './recall.js';
import {contextWindow} from './context-window.js';
import {digest} from './ledger.js';
import {sceneIndex} from './scene-index.js';

const volumes={D1:'斗罗大陆',D2:'绝世唐门','D2·神界':'神界传说',D3:'龙王传说',D4:'终极斗罗'};
export function decodeBook(buffer){
    const u=new Uint8Array(buffer);
    if(u.length>64*1024*1024)throw Error('请选择 64 MB 以内的 TXT');
    if(u[0]===255&&u[1]===254)return new TextDecoder('utf-16le').decode(u);
    if(u[0]===254&&u[1]===255)return new TextDecoder('utf-16be').decode(u);
    try{return new TextDecoder('utf-8',{fatal:true}).decode(u);}
    catch{return new TextDecoder('gb18030',{fatal:true}).decode(u);}
}

export function novelPanel(region,engine,library,era){
    const key=engine.library.key();
    if(!key)return;
    let books=library?.books||[],busy=false;
    const ids=Object.keys(volumes);
    const selected=ids.includes(era)?era:'D1';
    region.innerHTML='<details class="novel-shelf"><summary>原著库 <small></small></summary>'+
        '<p>导入分章 TXT，同卡存档共用。原文保存在酒馆。候选片段会发给已启用的向量和重排服务。匹配的原文直接供正文参考。</p>'+
        '<div data-books></div><p role="status"></p><input type="file" hidden accept=".txt,text/plain"></details>';
    const list=region.querySelector('[data-books]'),msg=region.querySelector('[role=status]'),picker=region.querySelector('input');
    const redraw=()=>{
        region.querySelector('small').textContent='已导入 '+books.length+' / '+ids.length;
        list.innerHTML=ids.map(id=>{
            const book=books.find(b=>b.era===id);
            return '<div class="novel-volume"><span>'+h(volumes[id])+(id===selected?' <small>当前</small>':'')+'</span>'+
                '<small>'+(book?book.chapters+' 章':'')+'</small><button type="button" class="action" data-import="'+id+'">'+(book?'替换':'导入')+'</button>'+
                (book?'<button type="button" class="link" aria-label="移除'+volumes[id]+'" data-drop="'+id+'">×</button>':'')+'</div>';
        }).join('');
    };
    redraw();
    async function save(id,file){
        if(busy)return;
        busy=true;
        const old=books.find(b=>b.era===id);
        try{
            if(old&&!globalThis.confirm((file?'替换':'移除')+'《'+volumes[id]+'》的原文？此卡的所有存档共用这本书。'))return;
            if(file){
                const guessed=ids.slice(1).find(k=>file.name.includes(volumes[k]));
                if(guessed&&guessed!==id)throw Error('文件名与所选书目不符，请检查导入位置');
            }
            list.inert=true;
            msg.textContent=file?'正在分章并保存…':'正在移除…';
            if(file&&file.size>64*1024*1024)throw Error('请选择 64 MB 以内的 TXT');
            const text=file?decodeBook(await file.arrayBuffer()):undefined;
            if(!region.isConnected||engine.library.key()!==key)return;
            const data=await engine.novels({action:file?'import':'delete',era:id,rev:old?.rev||'',text},key);
            books=data.books;redraw();
            msg.textContent=file?'已导入《'+volumes[id]+'》，下一轮生效。':'已移除原文，保留剧情时间线。';
        }catch(e){msg.textContent=e.message;}
        finally{list.inert=false;busy=false;}
    }
    list.addEventListener('click',e=>{
        const btn=e.target.closest('button');
        if(!btn||busy)return;
        if(btn.dataset.drop)void save(btn.dataset.drop);
        if(btn.dataset.import){
            picker.value='';picker.onchange=()=>{if(picker.files[0])void save(btn.dataset.import,picker.files[0]);};picker.click();
        }
    });
}

// Titles and scene summaries locate the passages. The writer receives only
// the selected book text; no second version of the same scene.
function anchors(sources,query){
    const plan=new Map();
    for(const {chapter:ch,node,current,role,isolated,blocked=[],omit=[],focus,cues,confirmed,phrases=[],ranges=[],rare=[]} of sources){
        if(!ch?.plot||!node?.text)continue;
        const key=ch.plot+'#'+node.node;
        if(plan.has(key))continue;
        const adjacent=isolated?'':[node.where,...ch.nodes.filter(n=>Math.abs(n.node-node.node)===1).map(n=>n.text)].join(' ').slice(0,4000);
        const anchor=node.text.slice(0,4000);
        const scenes=ch.nodes.map(n=>n.node===node.node?node:n);
        const prompt=confirmed?[phrases.join(' '),focus,query].join('\n'):query;
        plan.set(key,{node,current,role,isolated,blocked,omit,scenes,confirmed,phrases,ranges,rare,focus:focus??query,cues,request:{plot:ch.plot,title:ch.title,anchor,
            query:current||role==='另处资料'?prompt.slice(0,4000):'',adjacent,...(confirmed?{scene:true}:{})}});
    }
    return [...plan.values()];
}

// Use the per-scene alignment only as a prior for an unchanged outline.
// The actual passages always come from the selected local book. Edited
// scenes, explicit lookups and differently numbered books still work.
async function chapterSpan(target){
    if(!target.current||target.omit.length||!globalThis.crypto?.subtle)return;
    const entry=sceneIndex[target.request.plot];
    if(!entry)return;
    const [version,scenes]=entry;
    const steps=scenes[target.node.node];
    if(!steps?.length||version!==await digest(JSON.stringify(target.scenes.map(n=>[n.node,n.text]))))return;
    return {first:steps[0],last:steps.at(-1)};
}

// A database chunk can straddle a scene cut. A strong match in one
// paragraph must not claim the unrelated paragraphs alongside it.
function sceneFit(labels,id,text){
    let target=0,other=0,retired=0,proof=0;
    for(const {row,score,pairs} of rank(labels,text)){
        const match=score/Math.sqrt(row.label.length||1);
        if(row.blocked)retired=Math.max(retired,match);
        else if(row.node===id)target=match;
        else if(match>other){other=match;proof=pairs;}
    }
    return {target,other,retired,proof};
}
function sceneParagraphs(body,labels,id,phrases,focus){
    if(!body.includes('\n'))return body;
    const runs=[];
    let run=[];
    for(const line of body.split('\n')){
        const {target,other,retired,proof}=sceneFit(labels,id,line);
        const onTopic=phrases.some(w=>line.includes(w))||
            run.length&&plotCues(line,run.at(-1)).some(w=>focus.includes(w));
        if(retired>0&&retired>=target||proof>=3&&other>target*1.5&&!onTopic){
            if(run.length)runs.push(run.join('\n'));
            run=[];
        }else run.push(line);
    }
    if(run.length)runs.push(run.join('\n'));
    const focused=runs.filter(part=>phrases.some(w=>part.includes(w)));
    if(focused.length)return focused.join('\n……\n').trim();
    return runs.filter(part=>{
        const {target,other}=sceneFit(labels,id,part);
        return target>0&&target>=other;
    }).join('\n……\n').trim();
}

// Branch edits apply both when choosing an anchor and when reading its
// chapter. The relevance filter below is only for choosing the anchor.
function branchFilter({omit,blocked},chapter=false){
    const edits=omit.map(label=>({label}));
    const removed=chapter?blocked.map(n=>({label:n.text})).filter(r=>r.label):[];
    if(!edits.length&&!removed.length)return body=>body;
    return body=>body.split(/(?<=[。！？\n])/u).filter(line=>{
        if(!line.trim())return true;
        if(omit.some(s=>line.includes(s)))return false;
        if(edits.length){
            const [match]=rank(edits,line);
            if(match.pairs>=3&&match.pairs*2>=match.row.label.length-1)return false;
        }
        if(removed.length){
            const [hit]=rank(removed,line);
            if(line.includes(hit.row.label)||hit.pairs>=3&&hit.pairs*2>=Math.min(line.trim().length,hit.row.label.length)-1)return false;
        }
        return true;
    }).join('').trim();
}

const inside=(span,p)=>span&&p.chapter>=span.first&&p.chapter<=span.last;
function locatePassages(result,plan,center){
    // For very short outlines a name in one paragraph and a generic verb
    // in another are weak evidence. Prefer a distinctive word alongside
    // a recurring subject in the very same paragraph.
    if(!center&&plan.rare.length){
        const common=plotCues(plan.node.text,plan.node.text).filter(w=>!plan.rare.includes(w));
        const lines=result.candidates.flatMap(p=>p.body.split('\n'));
        plan.phrases=plan.rare.filter(w=>{
            const separate=common.filter(other=>plan.node.text.split(w).some(part=>part.includes(other)));
            return lines.some(l=>l.includes(w)&&l.split(w).some(part=>separate.some(other=>part.includes(other))));
        });
    }
    const {node,scenes,blocked,omit,cues,focus,confirmed,phrases}=plan;
    const {candidates,era}=result;
    const span=!center&&plan.span;
    const indexed=p=>inside(span,p);
    // For very short connective lines SQLite also tries adjacent prose.
    // A single shared word several chapters away cannot place that bridge.
    const bridge=span&&plan.whole&&node.text.length<=32&&
        candidates.every(p=>plotCues(node.text,p.body).length<2);
    const labels=scenes.filter(n=>!blocked.includes(n)).map(n=>({node:n.node,label:[n.where,n.text].filter(Boolean).join(' ')}));
    for(const n of blocked)labels.push({blocked:true,label:[n.where,n.text].filter(Boolean).join(' ')});
    const keep=branchFilter(plan);
    result.candidates=candidates.filter((p,position)=>{
        // Whole-chapter requests can land on a short transition sharing
        // its passage with the previous scene. Keep the book's top match
        // when the timeline independently locates it in that chapter.
        const aligned=plan.whole&&indexed(p)&&!blocked.length&&!omit.length&&
            (bridge||position===0||node.text.length<=32&&plotCues(node.text,p.body).length>=2);
        // Remove changed details even if an overlapping chapter retrieved
        // the same prose. A shared name alone doesn't identify a consequence.
        if(omit.length){
            p.body=keep(p.body);
            if(!p.body)return false;
        }
        // A search hit needs direct evidence. Context can carry on the
        // exchange without repeating the player's exact action. It still
        // has to belong to this scene, in this chapter, with no gaps.
        if(center&&p.chapter!==center.chapter)return false;
        if(!aligned&&(confirmed||blocked.length)){
            p.body=sceneParagraphs(p.body,labels,node.node,phrases,focus);
            if(!p.body)return false;
        }
        if(!confirmed&&cues?.length&&!cues.some(w=>p.body.includes(w))&&plotCues(focus,p.body).length<2){
            if(!center||p.center||plotCues(center.body,p.body).length<2)return false;
        }
        p.id='N'+Object.keys(volumes).indexOf(era)+'-'+p.seq;
        p.fit=0;
        const {target,other,retired}=sceneFit(labels,node.node,p.body);
        // Two plot ranges can cover the same physical chapter. Do not bring
        // an excluded scene back through a neighbouring range or rerank.
        if(retired>0&&retired>=target)return false;
        // Names shared by many events carry little weight. Discount a hit
        // in proportion to how much better it describes another event.
        p.specific=phrases.some(w=>p.body.includes(w));
        p.owns=aligned&&bridge||target>0&&(target>=other||p.specific||aligned);
        if((confirmed||cues?.length)&&!p.owns)return false;
        if(target&&labels.length>1)p.fit=target*target/(target+other);
        return true;
    }).sort((a,b)=>b.fit-a.fit);
    if(span){
        const local=result.candidates.filter(indexed);
        if(local.length)result.candidates=local;
    }
    // Establish the action before reranking. Reuse the same decision
    // during expansion, even when only one result came back from SQLite.
    if(!center)plan.specific=result.candidates.some(p=>p.specific);
    if(plan.specific){
        const core=result.candidates.filter(p=>p.specific);
        if(!center)result.candidates=core;
        else{
            // Preserve the full exchange and its explanation, including
            // adjacent paragraphs with the same topic but different words.
            const text=core.map(p=>p.body).join('\n');
            const repeated=plotCues(text,node.text).filter(w=>!scenes.some(s=>s.node!==node.node&&s.text.includes(w)));
            result.candidates=result.candidates.filter(p=>p.specific||repeated.some(w=>p.body.includes(w)));
        }
    }
}

// First disambiguate the book's timeline. Inside that run, select the
// actual action, not one excerpt per chapter. Coverage can cross a chapter
// boundary when the player mentions several different details.
function sceneCenters(options,target,weight){
    if(!options.length)return [];
    if(!target.current)return [options[0]];
    const byChapter=new Map();
    for(const p of options)if(p.owns&&!byChapter.has(p.chapter))byChapter.set(p.chapter,p);
    if(!byChapter.size)return [options[0]];
    const runs=[];
    for(const p of [...byChapter.values()].sort((a,b)=>a.chapter-b.chapter)){
        if(runs.at(-1)?.at(-1).chapter!==p.chapter-1)runs.push([]);
        runs.at(-1).push(p);
    }
    const strength=run=>run.reduce((sum,p)=>sum+weight(p),0);
    const run=target.scenes.length===1?runs.find(items=>items.includes(options[0])):
        runs.sort((a,b)=>strength(b)-strength(a))[0];
    if(!run)return [options[0]];
    const chapters=new Set(run.map(p=>p.chapter));
    const pool=options.filter(p=>chapters.has(p.chapter)&&p.owns);
    const matches=rank(pool.map(p=>({label:p.body,p})),target.focus);
    const best=matches[0];
    if(!best?.pairs)return [pool[0]];
    const seen=new Set(),selected=[];
    for(const {row,hits,score} of matches){
        if(score*2<best.score)break;
        // One incidental new word in an otherwise repeated passage is
        // not a reason to open a second window around it.
        if(hits.filter(h=>!seen.has(h)).length*2<best.pairs)continue;
        selected.push(row.p);
        for(const h of hits)seen.add(h);
    }
    return selected;
}

// Round robin prevents a single long chapter from filling the rerank batch.
function shortlist(results){
    const rows=new Map();
    for(let rank=0;rank<24&&rows.size<24;rank++){
        let found=false;
        for(const r of results){
            const p=r.candidates?.[rank];
            if(!p)continue;
            found=true;
            rows.set(p.id,{row:{id:p.id,label:p.body}});
            if(rows.size===24)break;
        }
        if(!found)break;
    }
    return [...rows.values()];
}

// The existing SQLite endpoint limits each expansion to 32 blocks per
// side. Continue from a verified edge only; all pages share one revision,
// volume and chapter. This reads the original rows, not ranked excerpts.
async function readChapter(db,scope,check,request,target,report){
    const radius=32,rows=new Map();
    let pending=[request.seq];
    while(pending.length){
        const requests=pending.map(seq=>({...request,seq,radius}));
        const {results}=await db('novels',{scope,action:'expand',requests});
        check();
        const next=[];
        for(const seq of pending){
            const page=results.find(r=>r.plot===request.plot&&r.passages.some(p=>p.center&&p.seq===seq));
            if(!page||page.era!==request.plot.slice(0,request.plot.lastIndexOf('·')))throw Error('章节读取不完整');
            const parts=page.passages.filter(p=>p.chapter===request.chapter);
            if(!parts.some(p=>p.seq===seq))throw Error('章节定位已改变');
            for(const p of parts){
                if(rows.has(p.seq))continue;
                rows.set(p.seq,p.body);
                if(Math.abs(seq-p.seq)===radius&&p.seq>0)next.push(p.seq);
            }
        }
        pending=next;
    }
    const ordered=[...rows].sort(([a],[b])=>a-b);
    const keep=branchFilter(target,true);
    const original=ordered.map(([,body])=>body).join('\n');
    const text=keep(original);
    if(!text)return {readings:[],report:'本章内容已被本局改写'};
    const {node,role}=target;
    const reading={id:target.request.plot+'#'+node.node,era:request.plot.slice(0,request.plot.lastIndexOf('·')),
        role,current:true,where:node.where,chapter:request.chapter,chapters:[request.chapter],
        whole:true,edited:text!==original,text};
    return {readings:[reading],report};
}

// The installed SQLite reader identifies a result by plot, not by node,
// and may omit unmatched requests. Keep plot ids unique in a local batch.
// All batches share one remote vector/rerank pass.
async function passages({db,scope,plan,query,check,rerank,novelRadius,whole}){
    const batches=[],matches=new Map();
    for(const target of plan){
        const plot=target.request.plot;
        let group=batches.find(batch=>batch.size<15&&!batch.has(plot));
        if(!group){group=new Map();batches.push(group);}
        group.set(plot,target);
    }
    for(const group of batches){
        const requests=[...group.values()].map(s=>s.request);
        const {results}=await db('novels',{scope,action:'read',requests,alternatives:true});
        check();
        for(const result of results){
            const target=group.get(result.plot);
            if(!target)continue;
            if(result.candidates)locatePassages(result,target);
            matches.set(target,{...result,target});
        }
    }
    for(const target of plan){
        if(!target.ranges.length||target.isolated)continue;
        const existing=matches.get(target)?.candidates;
        // A chapter split may leave the correct starting scene in the
        // previous group. A weak local match used to prevent that lookup.
        if(existing?.length&&(!target.span||existing.some(p=>inside(target.span,p))))continue;
        const requests=target.ranges.map(range=>({...target.request,...range,adjacent:''}));
        const reply=await db('novels',{scope,action:'read',requests,alternatives:true});
        check();
        const choices=[];
        for(const result of reply.results){
            const range=target.ranges.find(r=>r.plot===result.plot);
            if(!range||!result.candidates)continue;
            const alt={...target,range};
            locatePassages(result,alt);
            result.candidates=result.candidates.filter(p=>inside(target.span,p)||
                !existing?.length&&(p.specific||plotCues(target.node.text,p.body).length>=6));
            if(result.candidates.length)choices.push({...result,target:alt});
        }
        const best=choices.sort((a,b)=>b.candidates[0].fit-a.candidates[0].fit)[0];
        if(best)matches.set(target,best);
    }
    const results=plan.flatMap(t=>matches.get(t)||[]);
    if(!results.length)return {results};
    if(!results[0].candidates)return {results,report:'重启酒馆后原著可参与向量和重排'};
    // Rerank only against the question that was actually asked. The next
    // scene has its own local evidence and never competes for these slots.
    const batch=shortlist(results.filter(r=>!r.target.confirmed||r.target.current));
    const focus=results[0].target;
    const text=[focus.phrases.join(' '),query.slice(0,1400),focus.node.where,focus.request.anchor.slice(0,560)].filter(Boolean).join('\n');
    let ranked={};
    if(rerank&&batch.length){
        try{ranked=await rerank(text,batch);}
        catch(e){if(e.name==='AbortError')throw e;ranked={report:'使用本地定位'};}
        check();
    }
    const order=new Map((ranked.selected||[]).map((id,i)=>[id,i]));
    const report=ranked.report?'原著检索 '+ranked.report:'原著本地定位';
    const chosen=[];
    for(const r of results){
        const {target}=r;
        // Rank within the scene. A global rerank for the player's action
        // alone must not promote a different event just for a shared name.
        const boost=p=>(target.current||!target.confirmed)&&order.has(p.id)?1+(order.size-order.get(p.id))/order.size:1;
        const weight=p=>(target.scenes.length===1?1:p.fit)*boost(p);
        const options=r.candidates.slice().sort((a,b)=>weight(b)-weight(a)||boost(b)-boost(a));
        const radius=target.current||target.confirmed?novelRadius:1;
        for(const center of sceneCenters(options,target,weight)){
            const request={plot:r.plot,title:target.range?.title??target.request.title,rev:r.rev,
                seq:center.seq,chapter:center.chapter,radius,...(target.confirmed?{scene:true}:{})};
            if(whole)return readChapter(db,scope,check,request,target,report);
            const same=chosen.find(b=>b.request.plot===r.plot&&b.request.seq===center.seq);
            if(same){same.targets.push({target,edge:[]});continue;}
            // SQLite expands within a chapter. Reuse already verified hits
            // across its boundary only if they continue the same action.
            // The contiguous sequence check below still applies to them.
            const edge=target.current&&target.cues?.length?options.filter(p=>
                p.owns&&Math.abs(p.chapter-center.chapter)===1&&Math.abs(p.seq-center.seq)<=radius&&
                target.cues.some(word=>p.body.includes(word))):[];
            chosen.push({targets:[{target,edge}],request});
        }
    }
    if(!chosen.length)return {results:[],report:'没有匹配本轮行动的原著段落'};
    const expanded=[];
    for(let i=0;i<chosen.length;i+=15){
        const batch=chosen.slice(i,i+15);
        const reply=await db('novels',{scope,action:'expand',requests:batch.map(b=>b.request)});
        check();
        for(const result of reply.results){
            const mid=result.passages.find(p=>p.center);
            const match=batch.find(b=>b.request.plot===result.plot&&b.request.seq===mid?.seq);
            if(match)for(const {target,edge} of match.targets)
                expanded.push({...result,passages:result.passages.map(p=>({...p})),plot:target.request.plot,target,edge});
        }
    }
    return {results:expanded,report};
}

export async function readPassages({scope,db,sources,query,size,check,rerank,novelRadius=4}){
    const current=novelRadius===0&&sources.find(s=>s.current);
    const plan=anchors(current?[current]:sources,query);
    if(!plan.length)return {readings:[],report:''};
    for(const target of plan){
        target.span=await chapterSpan(target);
        target.whole=!!current;
    }
    const capacity=Number(size)>0?Number(size):8192;
    const radius=contextWindow({novelRadius}).novelRadius||4;
    const found=await passages({db,scope,plan,query,check,rerank,novelRadius:radius,whole:!!current});
    if(found.readings)return found;
    const {results,report}=found;
    const groups=[];
    for(const r of results){
        const {target}=r;
        const surrounding=radius===8&&target.current&&target.confirmed&&!target.omit.length&&!target.blocked.length?
            r.passages.map(p=>({...p})):[];
        if(target.confirmed||target.blocked.length||target.omit.length||r.passages.length>1){
            const checkRows={era:r.era,candidates:r.passages};
            locatePassages(checkRows,target,r.passages.find(p=>p.center));
            r.passages=checkRows.candidates.filter(p=>p.center||p.owns);
        }
        const mid=r.passages.find(p=>p.center);
        if(!mid)continue;
        const parts=r.passages.concat(r.edge||[]).sort((a,b)=>Math.abs(a.seq-mid.seq)-Math.abs(b.seq-mid.seq));
        groups.push({r,mid,parts,kept:[],surrounding});
    }
    // A single SQLite chunk may contain the end of one scene and the
    // beginning of the next. Only the shared paragraphs are duplicates.
    const used=new Map(),readings=[];
    let room=Math.floor(capacity*.22);
    const width=Math.max(0,...groups.map(g=>g.parts.length));
    for(let i=0;i<width;i++)for(const {r,parts,kept} of groups){
        const p=parts[i];
        if(!p)continue;
        const key=r.era+'#'+p.seq;
        const seen=used.get(key)||new Set();
        const lines=p.body.split('\n').filter(line=>!seen.has(line));
        const body=lines.join('\n').trim();
        if(!body||body==='……'||room<body.length)continue;
        if(!p.center&&!kept.some(k=>Math.abs(k.seq-p.seq)===1))continue;
        for(const line of lines)seen.add(line);
        used.set(key,seen);
        room-=body.length;
        kept.push({...p,body});
    }
    const scenes=new Map();
    for(const {r,mid,kept} of groups){
        if(!kept.length)continue;
        const {node,role,current}=r.target;
        const id=r.plot+'#'+node.node;
        if(!scenes.has(id))scenes.set(id,{id,era:r.era,role,current:!!current,where:node.where,chapter:mid.chapter,parts:[]});
        scenes.get(id).parts.push(...kept);
    }
    // Detail mode reserves the actual scene first. Keep the requested
    // surrounding paragraphs separately, without presenting them as now.
    for(const {r,mid,kept,surrounding} of groups){
        if(!kept.length||!surrounding.length)continue;
        const scene=scenes.get(r.plot+'#'+r.target.node.node);
        for(const p of surrounding.sort((a,b)=>Math.abs(a.seq-mid.seq)-Math.abs(b.seq-mid.seq))){
            if(p.chapter!==mid.chapter)continue;
            const key=r.era+'#'+p.seq,seen=used.get(key)||new Set();
            const lines=p.body.split('\n').filter(line=>line.trim()&&!seen.has(line));
            const body=lines.join('\n');
            if(!body||room<body.length)continue;
            for(const line of lines)seen.add(line);
            used.set(key,seen);
            room-=body.length;
            const prior=p.seq<mid.seq||p.seq===mid.seq&&p.body.indexOf(lines[0])<p.body.indexOf(mid.body.split('\n')[0]);
            (scene[prior?'before':'after']??=[]).push({seq:p.seq,body});
        }
    }
    for(const {parts,before,after,...scene} of scenes.values()){
        parts.sort((a,b)=>a.seq-b.seq);
        const chapters=[...new Set(parts.map(p=>p.chapter))];
        const text=parts.map((p,i)=>(i&&parts[i-1].seq+1!==p.seq?'……\n':'')+p.body).join('\n');
        const join=list=>list.sort((a,b)=>a.seq-b.seq).map(p=>p.body).join('\n');
        readings.push({...scene,chapters,text:[text,before?.length?'【同章上文，仅作背景】\n'+join(before):'',
            after?.length?'【同章下文，尚未发生】\n'+join(after):''].filter(Boolean).join('\n')});
    }
    return {readings,report:report||'本段未匹配原文'};
}
