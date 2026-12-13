import { createWorker, OEM, type LoggerMessage, type Worker } from 'tesseract.js';
import { acquireOcrResources } from './resources';

/** Shared local engine: neither images nor OCR results are sent to an API. */
export async function createTicketWorker(logger:(message:LoggerMessage)=>void):Promise<Worker> {
 const resources=await acquireOcrResources();
 try {
  const worker=await createWorker(resources.languages,OEM.LSTM_ONLY,{
   ...resources.options,cacheMethod:'none',workerBlobURL:false,logger,
  });
  const terminate=worker.terminate.bind(worker);let released=false;
  worker.terminate=async()=>{try{return await terminate();}finally{if(!released){released=true;resources.release();}}};
  return worker;
 }catch(error){resources.release();throw error;}
}
