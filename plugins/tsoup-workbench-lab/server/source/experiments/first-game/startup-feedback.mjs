// Short-lived, loopback-only launch receipts. No account, match or phone data.
export function startupFeedback(now=Date.now){
  const launches=new Map();
  return (action,id)=>{
    for(const [key,value] of launches)if(now()-value.at>60000)launches.delete(key);
    if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('INVALID_STARTUP_ID');
    if(action==='register'){
      if(launches.size>=8&&!launches.has(id))throw Error('STARTUP_BUSY');
      launches.set(id,{at:now(),ready:false});
    }
    const entry=launches.get(id);
    if(!entry)throw Error('STARTUP_EXPIRED');
    if(action==='ready')entry.ready=true;
    if(action==='release'){if(!entry.ready)throw Error('PAGE_NOT_READY');entry.released=true;}
    if(action==='handoff'||action==='release')return {released:!!entry.released};
    return {ready:entry.ready};
  };
}
