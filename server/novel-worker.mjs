import {parentPort,workerData} from 'node:worker_threads';
import {openNovels} from './novels.mjs';
const novels=openNovels(workerData);
parentPort.on('message',({id,data})=>{
    try{parentPort.postMessage({id,result:novels.run(data)});}
    catch(e){parentPort.postMessage({id,error:e instanceof TypeError||e.message==='conflict'?e.message:'原著数据库读写失败',invalid:e instanceof TypeError});}
});
