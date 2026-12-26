import {requireInput,parseNovel,novelQuery} from './novel-query.js';

export function initNovels(db, attached=false){
    const prefix=attached?'shelf.':'';
    db.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;'+
        'CREATE TABLE IF NOT EXISTS '+prefix+'novels (scope TEXT,era TEXT,rev TEXT UNIQUE,chapters INTEGER,parts INTEGER,PRIMARY KEY(scope,era));'+
        'CREATE TABLE IF NOT EXISTS '+prefix+'passages (rev TEXT REFERENCES novels(rev) ON DELETE CASCADE,seq INTEGER,chapter INTEGER,title TEXT,body TEXT,PRIMARY KEY(rev,seq));'+
        'CREATE INDEX IF NOT EXISTS '+prefix+'passages_chapter ON passages(rev,chapter)');
}

export function novelStore(db,randomUUID,legacy){
    initNovels(db);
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
        if(action==='expand'||action==='read'){
            const query=novelQuery({action,requests,alternatives},available,legacy);
            let step=query.next();
            while(!step.done){
                const {rev,lo,hi,start,end}=step.value;
                step=query.next(start==null?scan.all(rev,lo,hi):window.all(rev,lo,start,end));
            }
            return step.value;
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
