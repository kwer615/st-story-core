// A lost HTTP response does not tell us whether SQLite committed. Re-read
// this exact branch before sending a second write. Never re-run a model here.
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function writeReceipt(db,packet,check,notice=()=>{},sleep=wait){
    const lane=packet.memory?'memory':'delta';
    let retry=false;
    for(const delay of [0,1000,3000,8000,20000]){
        if(delay)await sleep(delay);
        await check();
        try{
            if(retry){
                const rows=await db('read',{scope:packet.scope});
                await check();
                const saved=rows.find(r=>r.id===packet.id);
                if(saved?.[lane]&&JSON.stringify(saved[lane])===JSON.stringify(packet[lane]))return saved;
                if((saved?.version??0)!==packet.version)
                    throw Error('记录已变化，请刷新后核对');
            }
            return await db('write',packet);
        }catch(e){
            if(e.name!=='TimeoutError'&&!(e instanceof TypeError)&&![502,503,504].includes(e.status))throw e;
            retry=true;
            notice();
        }
    }
    throw Error('服务仍未恢复，请在连接恢复后补齐本楼');
}

