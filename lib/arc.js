// The plot position is a hypothesis owned by the planner. It is never an
// event, a person's knowledge, or the current date.
const clip=(s,n=140)=>typeof s==='string'?s.trim().slice(0,n):'';
export function arcContext(anchor,canon,prior,through=prior.length-1){
    const source=anchor&&canon.find(x=>x.id===anchor);
    if(!source)return;
    const steps=source.text.split(/(?<=[。！？])/u).map(v=>v.trim()).filter(Boolean)
        .map((text,i)=>({step:i+1,text}));
    if(!steps.length)return;
    let last,previous;
    for(let i=through;i>=0;i--){
        const w=prior[i];
        if(!w.anchor&&!w.waitingFor?.length&&!w.side)continue;
        if(w.anchor!==anchor)break;
        const entry=w.developments?.find(d=>d.basis===anchor);
        if(!entry)continue;
        if(entry.step){
            if(steps[entry.step-1]?.text===entry.source){
                const {step,stage,progress,condition}=entry;
                last={step,stage,progress,condition,time:w.time};
            }
            break;
        }
        previous??={progress:entry.progress,condition:entry.condition,time:w.time};
    }
    return {anchor,steps,...(last?{last}:previous?{previous}:{})};
}
export function arcUpdate(plot,input){
    const {arc,anchor,proximity}=input;
    if(!arc||plot?.basis!==anchor||!Number.isInteger(plot.step))return;
    const step=arc.steps[plot.step-1],stage=plot.stage;
    if(!step||!['推进','等待','改道','结束'].includes(stage)||!clip(plot.progress))return;
    const last=arc.last;
    if(last&&stage!=='改道'&&(step.step<last.step||last.stage==='结束'))return;
    if(last?.step===step.step&&stage===last.stage&&clip(plot.progress)===last.progress)return;
    if(stage==='结束'&&step.step!==arc.steps.length)return;
    const signal=['相关地点','同一地点'].includes(proximity)?clip(plot.signal):'';
    return {step:step.step,stage,basis:anchor,source:step.text,subject:clip(plot.subject,40)||'原著动向',
        progress:clip(plot.progress),condition:clip(plot.condition,100),...(signal?{signal}:{})};
}

