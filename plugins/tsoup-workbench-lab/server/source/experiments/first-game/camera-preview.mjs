// Ephemeral LAN preview. Frames never enter the photo store or AI history.
export function cameraPreview({now=Date.now,current,slots,online,wake,busy}){
  let viewer=null,version=0;
  const fail=message=>Object.assign(Error(message),{status:409});
  function expire(){if(viewer&&(now()-viewer.seen>6000||viewer.session!==current().matchId||!online())){viewer=null;wake();}}
  function command(){expire();return viewer?{id:viewer.id,cameraId:viewer.cameraId,version:viewer.version}:null;}
  function check(d){expire();if(!viewer||viewer.id!==d.id||viewer.session!==d.session)throw fail('Preview ended. Choose a camera to start again.');}
  function select(cameraId){if(!slots().some(s=>s.id===cameraId))throw fail('Choose an enabled camera.');}
  return {
    command,
    start(d){
      if(!d||!/^[a-f0-9]{32}$/.test(d.id)||d.session!==current().matchId)throw fail('STALE');
      if(!online())throw fail('Enable cameras on the computer first.');select(d.cameraId);
      viewer={id:d.id,session:d.session,cameraId:d.cameraId,version:++version,seen:now(),sequence:0,frame:null,error:''};wake();return command();
    },
    read(d){
      check(d);viewer.seen=now();const fresh=viewer.frame&&now()-viewer.frame.at<1800;
      return {...command(),sequence:viewer.sequence,status:busy()?'paused':viewer.error?'error':fresh?'live':viewer.frame?'stalled':'opening',error:viewer.error,
        image:!busy()&&fresh&&d.after!==viewer.sequence?viewer.frame.base64:null};
    },
    publish(d){
      expire();if(!viewer||d.id!==viewer.id||d.version!==viewer.version||d.cameraId!==viewer.cameraId)return {ok:false};
      if(d.error){viewer.error='Camera preview stopped. Reconnect the camera and try again.';viewer.frame=null;return {ok:false};}
      if(busy())return {ok:false};
      const at=Date.parse(d.capturedAt);
      if(!Number.isFinite(at)||Math.abs(now()-at)>3000||typeof d.base64!=='string'||d.base64.length>350000)throw fail('Invalid preview frame.');
      const bytes=Buffer.from(d.base64,'base64');if(bytes.length<100||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw fail('Invalid preview frame.');
      viewer.frame={base64:d.base64,at};viewer.error='';viewer.sequence++;return {ok:true};
    },
    switch(cameraId){expire();if(viewer){select(cameraId);viewer.cameraId=cameraId;viewer.version=++version;viewer.frame=null;viewer.error='';wake();}return command();},
    stop(d){if(!d||viewer?.id===d.id){viewer=null;wake();}return {ok:true};}
  };
}
