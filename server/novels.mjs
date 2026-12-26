import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {Worker} from 'node:worker_threads';

// Existing installations may still contain an index for pre-template cards.
const legacy=new URL('./chapter-ranges.json',import.meta.url);
const ranges=existsSync(legacy)?JSON.parse(readFileSync(legacy,'utf8')):{};
const sources=new Set(Object.keys(ranges).map(key=>key.split(/·\d+·/u)[0]));
// Plot headings are not chapter boundaries. Index both sides of uncovered
// chapters, without ever crossing into a different volume. The same bounds
// are used for looking up candidates and for expanding the selected text.
const sceneRanges=new Map();
for(const volume of sources){
    const list=Object.entries(ranges).filter(([key])=>key.split(/·\d+·/u)[0]===volume)
        .sort((a,b)=>a[1][0]-b[1][0]);
    for(const [i,[key,[lo,hi]]] of list.entries()){
        const prev=list[i-1]?.[1],next=list[i+1]?.[1];
        sceneRanges.set(key,[prev?Math.min(lo,prev[1]+1):lo,next?Math.max(hi,next[0]-1):hi]);
    }
}
function requireInput(ok,message='原著参数无效'){
    if(!ok)throw new TypeError(message);
}
function chapterBounds(bounds,plot,title,scene){
    if(bounds===undefined)return scene===true?sceneRanges.get(plot+'·'+title):ranges[plot+'·'+title];
    requireInput(Array.isArray(bounds)&&bounds.length===2&&bounds.every(Number.isSafeInteger));
    const [lo,hi]=bounds;
    requireInput(lo>=0&&hi>=lo&&hi<=100000&&hi-lo<=512,'章节范围无效');
    return bounds;
}
function chapterNumber(text){
    if(/^\d+$/.test(text))return Number(text);
    const digits='零一二三四五六七八九';
    let total=0,digit=0;
    for(const c of text.replaceAll('两','二').replaceAll('〇','零')){
        if(digits.includes(c))digit=digit*10+digits.indexOf(c);
        else {total+=(digit||1)*({十:10,百:100,千:1000,万:10000}[c]);digit=0;}
    }
    return total+digit;
}
// Some editions split one numbered chapter into （一）（二）… . Keep their
// source order, and keep the prologue separate from the first chapter.
export function parseNovel(input){
    requireInput(typeof input==='string'&&input.length>0&&Buffer.byteLength(input)<=64*1024*1024&&!input.includes('\0'),'请选择 64 MB 以内的 TXT 正文');
    let current=null,groups=[],found=false;
    for(const raw of input.replace(/\r\n?/g,'\n').split('\n')){
        const line=raw.trim();
        if(!line)continue;
        const heading=line.length<=100&&line.normalize('NFKC').match(/^(?:正文\s*|第[零一二三四五六七八九十百千\d]+[集卷]\s*)?第\s*([零〇一二两三四五六七八九十百千万\d]+)\s*[章节回](?:[\s:、.（(·-].*|[^\s，。！？]{1,22})?$/u);
        if(heading||/^(引子|序章|楔子)(?:$|[\s：:·].{0,40}$)/u.test(line)){
            const chapter=heading?chapterNumber(heading[1]):0;
            if(!Number.isSafeInteger(chapter)||chapter<0||chapter>100000)continue;
            current={chapter,title:line,lines:[]};
            groups.push(current);
            if(heading)found=true;
        }else if(current&&!/^={4,}|^第[一二三四五六七八九十百千\d]+[卷集]\s/.test(line)){
            current.lines.push(line);
        }
    }
    requireInput(found,'没有识别到章节，请使用含“第一章”或“第001章”等章名的 TXT');
    const chunks=[],seen=new Set(),chapters=new Set();
    for(const group of groups){
        let part='';
        function emit(){
            if(!part)return;
            const key=group.chapter+'\0'+part;
            if(!seen.has(key)){
                seen.add(key);chapters.add(group.chapter);
                chunks.push({chapter:group.chapter,title:group.title,text:part});
            }
            part='';
        }
        for(const line of group.lines){
            if(/^[*＊—…·-]{3,}$/u.test(line)){emit();continue;}
            // Split very long unbroken paragraphs at sentence ends for search.
            for(const sentence of line.length>550?line.match(/[^。！？]+[。！？]*[”」』]?|[。！？]+/gu)||[line]:[line]){
                for(let i=0;i<sentence.length;i+=600){
                    const text=sentence.slice(i,i+600);
                    if(part.length>=280||part.length+text.length>600)emit();
                    part+=(part?'\n':'')+text;
                }
            }
        }
        emit();
    }
    chapters.delete(0);
    requireInput(chapters.size>0,'没有找到章名下的正文，已保留原书');
    return {chunks,count:chapters.size};
}
const grams=s=>s.match(/[\p{L}\p{N}]+/gu)?.flatMap(t=>{
    const out=[];
    for(let i=0;i+1<t.length;i++){
        out.push(t.slice(i,i+2));
        if(i+3<t.length)out.push(t.slice(i,i+4));
    }
    return out;
})||[];
function rank(chunks,anchor,query,scene=false){
    const wanted=new Set(grams(anchor)),focus=new Set(grams(query));
    const weights=new Map();
    for(const row of chunks){
        row.terms=[...new Set(grams(row.body))].filter(t=>wanted.has(t)||focus.has(t));
        for(const term of row.terms)weights.set(term,(weights.get(term)||0)+1);
    }
    const candidates=[];
    for(const [index,row] of chunks.entries()){
        let score=0,overlap=0;
        for(const term of row.terms){
            const size=term.length===4?4:1;
            const value=size*Math.log(1+chunks.length/weights.get(term));
            if(wanted.has(term)){score+=value;overlap+=size;}
            if(focus.has(term))score+=value*1.8;
        }
        row.score=score;
        if(overlap>=4||scene&&overlap>=3&&anchor.length<=32)candidates.push({score,index});
    }
    candidates.sort((a,b)=>b.score-a.score);
    return candidates;
}
function localPassage(chunks,best){
    const near=chunks[best.index];
    const selected=[near];
    // Follow a continuous passage, not an arbitrary number of chapters.
    for(const dir of [-1,1]){
        let i=best.index+dir;
        while(chunks[i]&&chunks[i].seq===chunks[i-dir].seq+dir){
            const row=chunks[i];
            const distance=Math.abs(i-best.index);
            const strong=row.score>=best.score*(0.25+0.1*distance)&&row.terms.length>=3;
            if(!strong&&(row.chapter!==near.chapter||Math.abs(i-best.index)>1))break;
            selected.push(row);
            if(!strong)break;
            i+=dir;
        }
    }
    return selected.sort((a,b)=>a.seq-b.seq).map(({seq,title,body,chapter})=>({seq,title,body,chapter,center:seq===near.seq}));
}

export function openNovels(filename){
    const db=new DatabaseSync(filename);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;'+
        'CREATE TABLE IF NOT EXISTS novels (scope TEXT,era TEXT,rev TEXT UNIQUE,chapters INTEGER,parts INTEGER,PRIMARY KEY(scope,era));'+
        'CREATE TABLE IF NOT EXISTS passages (rev TEXT REFERENCES novels(rev) ON DELETE CASCADE,seq INTEGER,chapter INTEGER,title TEXT,body TEXT,PRIMARY KEY(rev,seq));'+
        'CREATE INDEX IF NOT EXISTS passages_chapter ON passages(rev,chapter)');
    const list=db.prepare('SELECT era,rev,chapters,parts FROM novels WHERE scope=?');
    const scan=db.prepare('SELECT seq,title,chapter,body FROM passages WHERE rev=? AND chapter BETWEEN ? AND ? ORDER BY seq');
    const window=db.prepare('SELECT seq,title,chapter,body FROM passages WHERE rev=? AND chapter=? AND seq BETWEEN ? AND ? ORDER BY seq');
    const insert=db.prepare('INSERT INTO passages VALUES(?,?,?,?,?)');
    function books(scope){
        requireInput(typeof scope==='string'&&/^[a-f0-9]{64}$/.test(scope));
        return list.all(scope);
    }
    function run({scope,action,era,rev='',text,requests,alternatives=false}){
        const available=books(scope);
        if(action==='list')return {books:available};
        if(action==='expand'){
            requireInput(Array.isArray(requests)&&requests.length<=15);
            const results=[];
            for(const {plot,title,rev,seq,chapter,radius,scene,bounds} of requests){
                requireInput(typeof plot==='string'&&typeof title==='string'&&[seq,chapter,radius].every(Number.isSafeInteger)&&radius>=0&&radius<=32);
                const range=chapterBounds(bounds,plot,title,scene);
                const era=plot.slice(0,plot.lastIndexOf('·'));
                const book=available.find(b=>b.era===era);
                if(!book||book.rev!==rev)throw Error('conflict');
                requireInput(range&&chapter>=range[0]&&chapter<=range[1]);
                const rows=window.all(rev,chapter,seq-radius,seq+radius);
                requireInput(rows.some(r=>r.seq===seq));
                results.push({plot,era,passages:rows.map(r=>({...r,center:r.seq===seq}))});
            }
            return {results};
        }
        if(action==='read'){
            requireInput(Array.isArray(requests)&&requests.length<=15);
            const results=[];
            for(const {plot,title,anchor,query='',adjacent='',scene,bounds} of requests){
                requireInput([plot,title,anchor,query,adjacent].every(s=>typeof s==='string'&&s.length<=4000));
                const range=chapterBounds(bounds,plot,title,scene);
                const volume=plot.slice(0,plot.lastIndexOf('·'));
                const book=available.find(b=>b.era===volume);
                if(!range||!book)continue;
                const rows=scan.all(book.rev,...range);
                let hits=rank(rows,anchor,query,scene===true&&alternatives);
                // A bridge like “the four spent the night there” may have no
                // corresponding line. In that case locate the surrounding scene.
                if(!hits.length&&adjacent)hits=rank(rows,anchor+' '+adjacent,query);
                if(!hits.length)continue;
                // Only the ranked candidates leave the worker. Fetch surrounding prose
                // once the caller has selected an anchor using the configured services.
                if(alternatives){
                    const candidates=hits.slice(0,24).map(({index})=>{
                        const {seq,chapter,body}=rows[index];
                        return {seq,chapter,body};
                    });
                    results.push({plot,era:volume,rev:book.rev,candidates});
                }else results.push({plot,era:volume,passages:localPassage(rows,hits[0])});
            }
            return {results};
        }
        requireInput(typeof era==='string'&&/^[\p{L}\p{N}_.·-]{1,64}$/u.test(era)&&['import','delete'].includes(action));
        const parsed=action==='import'?parseNovel(text):null;
        db.exec('BEGIN IMMEDIATE');
        try{
            if((books(scope).find(b=>b.era===era)?.rev||'')!==rev)throw Error('conflict');
            db.prepare('DELETE FROM novels WHERE scope=? AND era=?').run(scope,era);
            if(parsed){
                const id=randomUUID();
                db.prepare('INSERT INTO novels VALUES(?,?,?,?,?)').run(scope,era,id,parsed.count,parsed.chunks.length);
                parsed.chunks.forEach(({title,chapter,text},i)=>insert.run(id,i,chapter,title,text));
            }
            db.exec('COMMIT');
        }catch(e){db.exec('ROLLBACK');throw e;}
        return {books:books(scope)};
    }
    return {books,run,close:()=>db.close()};
}

// Keep parsing, indexing and full-text matching off the tavern's HTTP thread.
export function novelService(filename){
    const reader=openNovels(filename);
    let serial=0,worker;
    const pending=new Map();
    function start(){
        const w=new Worker(new URL('./novel-worker.mjs',import.meta.url),{workerData:filename});
        w.on('message',({id,result,error,invalid})=>{
            const job=pending.get(id);
            if(!job)return;
            pending.delete(id);
            if(error)job.reject(invalid?new TypeError(error):Error(error));
            else job.resolve(result);
            if(!pending.size)w.unref();
        });
        const stop=()=>{
            if(w!==worker)return;
            worker=null;
            for(const job of pending.values())job.reject(Error('原著服务已停止'));
            pending.clear();
        };
        w.on('error',stop);w.on('exit',stop);
        return w;
    }
    function run(data){
        if(data.action==='list')return {books:reader.books(data.scope)};
        if(data.action==='import')requireInput(typeof data.text==='string'&&Buffer.byteLength(data.text)<=64*1024*1024,'请选择 64 MB 以内的 TXT 正文');
        worker??=start();
        return new Promise((resolve,reject)=>{
            const id=++serial;
            worker.ref();pending.set(id,{resolve,reject});worker.postMessage({id,data});
        });
    }
    return {books:reader.books,run,close(){reader.close();return worker?.terminate();}};
}
