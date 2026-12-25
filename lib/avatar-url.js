export function avatarUrl(raw,allowData=false){
    if(typeof raw!=='string')return '';
    const value=raw.trim();
    if(allowData&&value.length<=1600000&&/^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value))return value;
    if(!value||value.length>4096||/^[\\/]{2}|[\\\r\n\t]/.test(value))return '';
    try{
        const url=new URL(value,'https://local.invalid/');
        if(url.username||url.password||url.protocol!=='https:')return '';
        if(/^https:\/\//i.test(value))return url.href;
        if(url.origin==='https://local.invalid'&&!/^[a-z][\w+.-]*:/i.test(value))return url.pathname+url.search+url.hash;
    }catch{}
    return '';
}
