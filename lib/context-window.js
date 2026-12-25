// These preferences affect the writer's request, never the ledger or saved chat.
export function contextWindow(config={}){
    const turns=Number(config.historyTurns??6);
    // Zero selects the full chapter of the current scene. Positive values
    // keep the user's existing passage mode, including the 8-block option.
    const radius=Number(config.novelRadius??0);
    return {
        historyTurns:Number.isSafeInteger(turns)&&turns>=0?turns:6,
        novelRadius:[0,1,4,8].includes(radius)?radius:0,
    };
}

// A round starts at the first consecutive user message and ends after
// all replies. The unfinished turn is kept in addition to the window.
export function historyBoundary(outgoing,turns,continuing=false){
    if(!turns||!Array.isArray(outgoing)||!outgoing.length)return 0;
    const starts=[];
    let start=-1,answered=false;
    for(const [i,m] of outgoing.entries()){
        if(!m||m.is_system||m.is_hidden||m.is_injection)continue;
        if(m.is_user){
            if(answered)starts.push(start);
            if(start<0||answered)start=i;
            answered=false;
        }else if(start>=0)answered=true;
    }
    if(answered&&!continuing)starts.push(start);
    return starts[starts.length-turns]??0;
}

const keep=m=>m?.is_injection||m?.is_system&&!m.extra?.tool_invocations;
export function limitHistory(outgoing,chat,turns,continuing=false){
    if(outgoing===chat)return;
    const cut=historyBoundary(outgoing,turns,continuing);
    if(!cut)return;
    const prefix=outgoing.slice(0,cut);
    const injected=prefix.filter(keep);
    const removed=cut-injected.length;
    if(!removed)return;
    // The preset's optional tool channel reads original message indices.
    // Resolve the retained user in the live array without changing any row.
    let remaining=outgoing.slice(cut).filter(m=>m?.is_user&&!m.is_injection&&!m.is_system&&!m.is_hidden).length;
    const floor=chat.findLastIndex(m=>m?.is_user&&!m.is_system&&!m.is_hidden&&!m.is_injection&&--remaining===0);
    outgoing.splice(0,cut,...injected);
    return {floor:Math.max(0,floor),note:'聊天保留最近 '+turns+' 轮 · 本次省略 '+removed+' 条消息'};
}
