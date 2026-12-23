import {Worker} from 'node:worker_threads'

// pcEngine already serializes requests, including prewarm jobs.
export function localWorker(workerData,url){
  let worker,pending,idle
  function stop(error=Error('Voice worker stopped')){
    clearTimeout(idle)
    const old=worker
    worker=undefined
    old?.terminate().catch(()=>{})
    pending?.reject(error)
    pending=undefined
  }
  function start(){
    const instance=new Worker(url,{workerData,stdout:true,stderr:true,execArgv:[]})
    instance.stdout.resume()
    instance.stderr.resume()
    worker=instance
    instance.on('error',e=>{if(worker===instance)stop(e)})
    instance.on('exit',code=>{if(worker===instance)stop(Error('Worker exit '+code))})
    instance.on('message',({error,wav})=>{
      if(worker!==instance||!pending)return
      const job=pending
      pending=undefined
      clearTimeout(idle)
      if(error){stop();job.reject(Error(error));return}
      job.resolve(wav?Buffer.from(wav):null)
      idle=setTimeout(stop,300000).unref()
    })
  }
  function run(job){
    if(pending)throw Error('Concurrent requests')
    if(!worker)start()
    clearTimeout(idle)
    idle=setTimeout(()=>stop(Error('Voice timeout')),240000).unref()
    return new Promise((resolve,reject)=>{
      pending={resolve,reject}
      worker.postMessage(job)
    }).catch(e=>{
      console.error('Local TTS:',e.message.slice(0,125))
      throw e
    })
  }
  return {run,stop}
}

