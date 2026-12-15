// A completed guide ends a cycle. Questions, interruptions and retries stay in it.
export function cycleProgress(progress,saved){
 if(progress?.status==='complete'&&progress.stage==='complete'||
    !progress&&saved?.guide&&!saved.questions?.length&&!saved.pendingAnswers&&!saved.pendingResearch?.length){
  return {totalActiveMs:0,activeStartedAt:null,timeApproximate:false};
 }
 return progress;
}
export function preparationTime(progress,saved,usage=[],now=Date.now()){
 if(Number.isFinite(progress?.totalActiveMs))return {activeMs:progress.totalActiveMs+(progress.status==='running'&&progress.activeStartedAt?Math.max(0,now-progress.activeStartedAt):0),approximate:!!progress.timeApproximate};
 if(saved?.preparationTime)return saved.preparationTime;
 const activeMs=usage.reduce((n,r)=>n+(Number.isFinite(r.elapsedMs)?Math.max(0,r.elapsedMs):0),0);
 return {activeMs,approximate:activeMs>0};
}
export function trackPreparation(previous={},change,seed={activeMs:0,approximate:false},now=Date.now()){
 const next={...previous,...change};let total=previous.totalActiveMs??seed.activeMs,start=previous.activeStartedAt;
 if(previous.status==='running'&&start&&(next.status!=='running'||change.startedAt&&change.startedAt!==previous.startedAt)){total+=Math.max(0,now-start);start=null;}
 if(next.status==='running'&&!start)start=change.startedAt||now;
 return {...next,totalActiveMs:total,activeStartedAt:next.status==='running'?start:null,timeApproximate:previous.timeApproximate??seed.approximate,lastClockAt:now};
}
