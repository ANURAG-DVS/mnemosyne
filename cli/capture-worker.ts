import {parentPort,workerData} from "node:worker_threads";
import {adapt,enqueue} from "./core.ts";

const {root,config,agent,raw}=workerData;
try{
 const event=await adapt(root,config,agent,raw);
 if(event)await enqueue(root,event,100);
 parentPort!.postMessage(event?{files:event.files}:null);
}catch{parentPort!.postMessage(null);}
