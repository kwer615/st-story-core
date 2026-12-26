function localDriver(account) {
    const key = 'interleaf:sqlite:' + account;
    const saved = localStorage.getItem(key);
    if (saved === 'opfs' || saved === 'images') return saved;
    return '';
}

export function localClient(account) {
    let driver = localDriver(account);
    const worker = new Worker(new URL('./local-worker.js', import.meta.url), {type:'module',name:'Interleaf SQLite'});
    const pending = new Map();
    let serial = 0, closed;
    function close(error = new DOMException('扩展已关闭','AbortError')) {
        closed = error;
        worker.terminate();
        for (const task of pending.values()) task.reject(error);
    }
    worker.onerror = () => close(Error('内置 SQLite 加载失败，请检查扩展文件是否完整、浏览器是否支持 WebAssembly'));
    worker.onmessageerror = () => close(Error('本机存档数据传输失败'));
    worker.onmessage = ({data:{id,error,result,backend}}) => {
        if (backend) {
            driver = backend;
            localStorage.setItem('interleaf:sqlite:' + account, driver);
            return;
        }
        const task = pending.get(id);
        if (!task) return;
        if (error) task.reject(Object.assign(Error(error.message), {status:error.status,backupCode:error.backupCode}));
        else task.resolve(result);
    };
    function request(action, data, signal) {
        signal.throwIfAborted();
        if (closed) throw closed;
        const id = ++serial;
        return new Promise((resolve, reject) => {
            function abort() {
                worker.postMessage({id,cancel:true});
                finish(reject,signal.reason);
            }
            function finish(callback, value) {
                pending.delete(id);
                signal.removeEventListener('abort',abort);
                callback(value);
            }
            pending.set(id, {resolve:v=>finish(resolve,v),reject:e=>finish(reject,e)});
            signal.addEventListener('abort',abort,{once:true});
            try {
                worker.postMessage({id,account,driver,action,data});
            } catch (error) {
                finish(reject,error);
            }
        });
    }
    return {request,close,get driver(){return driver;}};
}
