// Only bounded diagnostic fields: never credentials, process arguments, text or audio.
export function voiceInstallFailure(error,stage){
  const code=error?.code??error?.cause?.code;
  const number=Number(code),unsigned=Number.isFinite(number)?number>>>0:null;
  let message=stage==='activation'?'Voice activation failed. Try again.':stage==='runtime'?'Speech software installation failed. Try again.':'Voice download failed. Try again.';
  if([577,1260,0xc0000428].includes(unsigned))message='Windows blocked the speech software. Check Protection history in Windows Security.';
  else if(['EACCES','EPERM'].includes(code))message='Speech software access was denied. Check Windows Security and folder permissions.';
  else if(code==='ENOSPC')message='Not enough disk space to install the voice.';
  else if(error?.killed || ['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','ABORT_ERR'].includes(code) || error?.name==='TimeoutError')message='Voice installation timed out. Check your connection and try again.';
  const safe=value=>typeof value==='number'?value:typeof value==='string'&&/^[\w.:-]{1,100}$/.test(value)?value:undefined;
  const detail={stage,step:safe(error?.voiceStep)||stage,code:safe(code),errno:safe(error?.errno),signal:safe(error?.signal),httpStatus:safe(error?.httpStatus),workerError:safe(error?.workerError),timedOut:!!error?.killed};
  return {message,detail};
}
export async function voiceInstallStep(step,work){
  try{return await work();}catch(error){error.voiceStep??=step;throw error;}
}
