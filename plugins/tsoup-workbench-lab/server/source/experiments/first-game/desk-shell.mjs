import {matchAccountHint} from '/tsoup/match-account-hint.js';
import {appVersion} from '/tsoup/app-version.js';
import {rulesModelLabel} from '/tsoup/rules-model-label.js';
import {t,currentLocale,voiceLabel} from '/i18n/client.mjs';
import {deleteButton,deletableRow} from '/tsoup/delete-button.js';
const $=id=>document.getElementById(id);
const roots={home:'table',new:'table',match:'table','match-menu':'table',usage:'table',saved:'table','saved-detail':'table',library:'lib',game:'lib',add:'lib'};
const matchSteps=['account','new','opponent','phone','cameras','microphone','resume-ready'],resumeSteps=['account','phone','cameras','microphone','resume-ready'],librarySteps=['account','add','game'];
export function desktopShell({selectLibrary,playLibrary,resumeRecent,completeResume,openTable,openSaved,deleteSaved,deleteGame,onRoute,beforeLeave,beginMatch,abandonMatch,withoutCameras,selectController,cameraBusy=()=>false,cameraSelection=()=>({count:0,ready:false})}={}){
  const version=document.createElement('span');version.id='desktopVersion';version.textContent='v. '+appVersion;version.dir='ltr';$('interface').append(version);
  const views=new Map([...document.querySelectorAll('[data-view]')].map(el=>[el.dataset.view,el]));
  let route='home',trail=[],state,librarySignature='',wizard=null,starting=false,leaving=false,authorizing=false,abandonedDraft=false;
  const requiredHint=document.createElement('p');requiredHint.id='requiredSetupHint';requiredHint.className='required-setup-hint';requiredHint.setAttribute('role','status');
  const advance=document.createElement('div');advance.id='flowAdvance';$('backRoute').after(advance);$('interface').append($('backRoute'));
  function markRequiredFields(){
    for(const id of ['humanName','gameName','gameSelect']){
      const field=$(id);if(!field)continue;
      field.setAttribute('aria-required','true');
      const missing=!field.value.trim(),label=field.closest('label')||field.parentElement;
      label.classList.add('required-field');label.classList.toggle('needs-value',missing);
      let hint=$(id+'RequiredHint');if(!hint){hint=document.createElement('span');hint.id=id+'RequiredHint';hint.className='required-field-hint';field.after(hint);field.setAttribute('aria-describedby',[field.getAttribute('aria-describedby'),hint.id].filter(Boolean).join(' '));}
      hint.textContent=t('Required to continue');hint.hidden=!missing;
    }
  }
  document.addEventListener('input',e=>{if(['humanName','gameName','gameSelect'].includes(e.target.id))markRequiredFields();});
  const computerPlay=document.createElement('button');computerPlay.id='computerPlay';computerPlay.type='button';computerPlay.className='text-button computer-play-secondary';$('phoneWizardActions').after(computerPlay);
  const opponentNext=document.createElement('button');opponentNext.id='opponentNext';opponentNext.type='button';opponentNext.className='button primary';advance.append(opponentNext);
  const advanceRoutes={accountNext:'account',chooseGameNext:'new',phoneNext:'phone',cameraNext:'cameras',cameraSkip:'cameras',microphoneNext:'microphone',newGame:'resume-ready',opponentNext:'opponent',resumeGame:'resume-ready',voiceWizardDone:'voices'};
  for(const id of Object.keys(advanceRoutes))advance.append($(id));
  $('cancelWizard').className='button setup-cancel';advance.append($('cancelWizard'));
  const returnButton=document.createElement('button');returnButton.id='returnToMatch';returnButton.type='button';returnButton.className='text-button';returnButton.hidden=true;$('headerTools').prepend(returnButton);
  returnButton.onclick=()=>{if(state?.resumePending){resumeRecent?.();return;}if(state?.activeMatch){wizard=null;trail=[];navigate('match',{replace:true});}};
  try{const saved=JSON.parse(sessionStorage.getItem('tsoup-desktop-route')||'null');if(views.has(saved?.route)){route=saved.route;trail=(saved.trail||[]).filter(x=>views.has(x.route));if(['match','library','resume'].includes(saved.wizard?.mode))wizard=saved.wizard;}}catch{}
  const authReturn=Number(sessionStorage.getItem('tsoup-setup-auth-return')||0)>Date.now();sessionStorage.removeItem('tsoup-setup-auth-return');
  if((wizard?.mode==='match'||wizard?.returnToMatch)&&!authReturn){route='home';trail=[];wizard=null;abandonedDraft=true;}
  // Older versions saved these routes without a setup flow.
  if(route==='saved-detail'&&!sessionStorage.getItem('tsoup-saved-selection'))route='saved';
  if(!wizard&&route==='new')route='home';
  if(!wizard&&route==='add'){wizard={mode:'library',step:1};route='account';trail=[];}
  const creating=()=>wizard?.mode==='match'||wizard?.returnToMatch;
  const deviceFlow=()=>['match','resume'].includes(wizard?.mode);
  const steps=()=> (wizard?.mode==='match'?matchSteps:wizard?.mode==='resume'?resumeSteps:librarySteps).filter(r=>(r!=='microphone'||!wizard?.microphoneSkipped)&&(r!=='resume-ready'||state?.controlSurface!=='computer'));
  const mainStep=()=>wizard?steps()[wizard.step-1]:null;
  // Recover the actual setup page, even when the list of steps has changed.
  if(wizard){const anchor=[...trail.map(x=>x.route),route].reverse().find(r=>steps().includes(r));if(anchor)wizard.step=steps().indexOf(anchor)+1;}
  const micReady=()=>state?.desktopDictation?.source==='computer'?!!state.desktopDictation.available:!!state?.phoneMicrophoneReady;
  const phoneReady=()=>!!state?.phoneUrl&&(!!state?.paired||!!state?.phoneVerified);
  const localControl=()=>state?.controlSurface==='computer';
  const controllerReady=()=>localControl()||phoneReady();
  const devicesReady=()=>!state?.busy&&(wizard?.cameraChoice==='phone'?cameraSelection().count===0:cameraSelection().ready);
  const deviceProof=()=>JSON.stringify([state?.matchId,state?.phoneUrl,state?.controlSurface]);
  function complete(){sessionStorage.setItem('tsoup-device-proof',deviceProof());wizard=null;trail=[];navigate('match',{replace:true});}
  function save(){sessionStorage.setItem('tsoup-desktop-route',JSON.stringify({route,trail,wizard}));}
  const gPlaceholder=()=>state?.games?.some(g=>g.id===wizard?.gameId&&g.ready);
  function controls(){
    markRequiredFields();
    const inFlow=!!wizard,matching=wizard?.mode==='match',devices=deviceFlow();
    $('mainNav').hidden=false;$('wizardSteps').hidden=!inFlow;$('cancelWizard').hidden=!inFlow;
    returnButton.textContent=t('Return to current match');returnButton.hidden=!state?.activeMatch||route==='match'||inFlow;
    const rootScreen=['home','library','settings'].includes(route);$('backRoute').hidden=rootScreen;$('routeBar').hidden=rootScreen||!inFlow;
    $('backRoute').setAttribute('aria-label',t('Back'));$('backRoute').title=t('Back');
    const heading=views.get(route)?.querySelector('.page-heading');if(heading&&heading.nextElementSibling!==$('routeBar'))heading.after($('routeBar'));
    $('accountWizardActions').hidden=!inFlow;$('phoneWizardActions').hidden=!devices;$('opponentWizardActions').hidden=!matching;
    $('cameraWizardActions').hidden=$('cameraStepHint').hidden=$('microphoneWizardActions').hidden=$('microphoneStepHint').hidden=!devices;
    $('voiceWizardDone').hidden=!matching;
    for(const [id,page]of Object.entries(advanceRoutes))$(id).hidden=!inFlow||route!==page||(id==='newGame'&&!matching)||(id==='resumeGame'&&wizard?.mode!=='resume')||(id==='voiceWizardDone'&&!matching);
    $('voiceWizardDone').hidden=true;
    advance.hidden=!inFlow;if(advance.nextElementSibling!==requiredHint)advance.after(requiredHint);requiredHint.hidden=!inFlow||!['add','opponent','resume-ready'].includes(route);requiredHint.textContent=t(route==='add'?'Required: game name. Links and expansions are optional.':route==='new'?(!gPlaceholder()?'Required: choose a prepared game and enter your name.':state?.players?.humanName?.trim()?'Ready to continue.':'Required: enter your name to continue.'):'Choose a character, voice and an available AI model for each opponent.');
    $('accountNext').disabled=!state?.signedIn || !!state?.busy;
    $('accountNext').textContent=t(matching?'Next: choose game':wizard?.mode==='resume'?'Next: connect phone':wizard?.existingGameId?'Next: materials':'Next: game name');
    const g=state?.games.find(g=>g.id===wizard?.gameId);
    $('chooseGameNext').textContent=t('Next: opponent');opponentNext.textContent=t('Next: connect phone');opponentNext.disabled=starting||!!state?.busy||!state?.signedIn;
    $('chooseGameNext').disabled=!state?.signedIn || !g?.ready || !!state?.busy || !state?.players?.humanName?.trim() || $('humanName')?.dataset.dirty==='1';
    const total=(state?.players?.count||1)+1,counts=g?.playerCounts||[],mismatch=counts.length&&!counts.includes(total);
    $('gameChoiceHint').textContent=mismatch?t('Player count does not match the rules.')+' '+t('Selected players:')+' '+total+'. '+t('Supported players:')+' '+counts.join(', ')+(g.playerCountNote?' · '+g.playerCountNote:''):t(g?.ready?'Ready to play':'Choose a prepared game, or add a new one.');
    if(mismatch)$('gameChoiceHint').dataset.connection='disconnected';else delete $('gameChoiceHint').dataset.connection;
    $('gameChoiceDetails').textContent=[g?.expansions?.length?t('Includes expansions:')+' '+g.expansions.map(e=>e.name).join(' · '):'',g?.playerNotes||'',rulesModelLabel(g)].filter(Boolean).join('\n');
    const paired=!!state?.paired;
    $('phoneNext').disabled=!phoneReady() || !state?.signedIn || !!state?.busy;
    $('phoneNext').textContent=t('Next: cameras');
    computerPlay.hidden=route!=='phone'||!devices&&!state?.activeMatch;computerPlay.disabled=starting||!!state?.busy||!state?.signedIn;computerPlay.textContent=t('Play on this computer — no other device');
    $('phoneStepHint').textContent=t(paired?'Phone connection verified. You can continue.':state?.phoneConnection==='paused'?'Smartphone / tablet paused. Wake its screen and return to tsoup!; no new pairing is needed.':'Open the link on your smartphone / tablet, or play on this computer.');
    $('phoneStepHint').dataset.connection=paired?'connected':state?.phoneConnection==='paused'?'waiting':'disconnected';
    const selection=cameraSelection();
    $('cameraNext').hidden=!devices||route!=='cameras'||selection.count===0;
    $('cameraSkip').hidden=!devices||route!=='cameras'||selection.count>0;
    $('cameraNext').disabled=!selection.ready||cameraBusy()||!!state?.busy;
    $('cameraSkip').disabled=cameraBusy()||starting||!!state?.busy;
    $('cameraSkip').textContent=t(localControl()?'Continue without webcams':'Use smartphone / tablet photos instead of webcams');$('cameraSkip').classList.remove('primary');$('cameraSkip').classList.add('secondary-camera-choice');
    $('cameraNext').textContent=t(micReady()?(matching?'Open table':'Next: resume match'):'Next: microphone');
    $('cameraStepHint').textContent=t(selection.count&&!selection.ready?'Select the cameras, then press Enable cameras. Next becomes available when they are ready.':'Choose cameras and press Enable cameras, or use photos from your smartphone / tablet instead.');
    $('microphoneNext').disabled=starting||!!state?.desktopDictation?.busy||!!state?.busy;
    $('microphoneNext').textContent=t(matching?'Open table':localControl()?'Continue match':'Next: resume match');
    $('microphoneStepHint').textContent=t(localControl()?'Choose and test your webcam microphone, or continue with typing.':'Already set up dictation on this device and browser? If it works, choose Continue without repeating setup. Otherwise, open the controller and test the microphone. Typing is always available.');
    views.get('resume-ready').querySelector('h1').textContent=t(matching?'Ready to play':'Ready to resume');$('resumePositionHint').hidden=matching;
    $('resumeTitle').textContent=matching?g?.name||'':state?.title||'';
    $('resumeSetupSummary').textContent=t(!state?.signedIn?(matchAccountHint(state)||'Connect your AI account to continue.'):!controllerReady()?'Choose this computer or connect your smartphone / tablet.':!devicesReady()?'Return to the camera step to check the connection.':localControl()?'This computer is selected. No other device is needed.':'Phone connection verified. You can continue.');
    $('resumeGame').textContent=t('Continue match');$('resumeGame').disabled=starting||!state?.signedIn||!controllerReady()||!devicesReady();
    const startBlock=startBlockedReason();
    $('newGame').disabled=!canStart();$('newGame').title=startBlock?t(startBlock):'';$('newGame').setAttribute('aria-describedby','requiredSetupHint');$('wizardSignin').hidden=!matching||!!state?.signedIn;
    if(matching&&route==='resume-ready')requiredHint.textContent=t(startBlock||'Open the table to discuss the setup and playing order together. Press Start playing there when you are ready.');
    $('newGame').textContent=t('Open table');
    $('homeAction').querySelector('.row-title').textContent=t('Create match');
    $('homeAction').disabled=starting||leaving||!!state?.busy;
    $('startHint').textContent=!matching?'':t('Choose a character, voice and an available AI model for each opponent.');
    $('opponentHeading').textContent=t(matching?'Choose your opponent':'Opponent');
    $('opponentApplyHint').textContent=t('Defaults for new matches. Each opponent can use different settings in the match.');
    if(inFlow){
      const labels=steps().map(r=>({account:'Connect AI',new:'Board game',phone:'Play device',cameras:'Cameras',microphone:'Microphone',opponent:'Opponent','resume-ready':matching?'Open table':'Resume match',add:'Game name',game:'Materials'})[r]);
      const sig=JSON.stringify([labels,wizard.step,currentLocale()]);
      if($('wizardSteps').dataset.signature!==sig){$('wizardSteps').dataset.signature=sig;$('wizardSteps').dataset.count=String(labels.length);$('wizardSteps').replaceChildren(...labels.map((label,i)=>{const li=document.createElement('li');li.textContent=(i+1)+'. '+t(label);li.className=i+1<wizard.step?'done':'';if(i+1===wizard.step)li.setAttribute('aria-current','step');return li;}));}
    }
  }
  function show(focus=true){
    for(const [name,el]of views)el.hidden=name!==route;
    const root=wizard?(deviceFlow()?'table':'lib'):roots[route]||'settings';
    for(const id of ['table','lib','settings']){const b=$(id+'Tab');b.toggleAttribute('aria-current',id===root);if(id===root)b.setAttribute('aria-current','page');}
    $('panel').dataset.route=route;$('interface').classList.toggle('in-wizard',!!wizard);controls();
    $('content').classList.remove('reveal');void $('content').offsetWidth;$('content').classList.add('reveal');
    if(focus && window.chairMotion?.state.entered){const title=views.get(route).querySelector('h1');title?.setAttribute('tabindex','-1');title?.focus({preventScroll:true});}
    window.chairMotion?.space();save();onRoute?.(route);
  }
  function navigate(next,{replace=false,back=false,leaveChecked=false}={}){
    if(!views.has(next))return;
    if(!leaveChecked&&next!==route&&beforeLeave?.(route,next)===false)return;
    // Polls and clicks in the current panel must not replay the entrance or steal focus.
    if(next===route){controls();save();return;}
    if(!back && !replace)trail.push({route,scroll:$('panel').scrollTop});route=next;$('panel').scrollTop=0;
    $('notice').textContent='';$('settingsNotice').textContent='';show();
  }
  async function start(mode,extra={},leaveChecked=false){
    if(starting)return;
    if(!leaveChecked&&beforeLeave?.(route,'account')===false)return;
    if(mode==='match'&&beginMatch){starting=true;try{if(await beginMatch()===false)return;}finally{starting=false;}}
    wizard={mode,step:1,gameId:$('gameSelect').value,...extra};trail=[];navigate('account',{replace:true,leaveChecked:true});controls();save();
  }
  async function discard(){
    if(!creating())return true;if(leaving)return false;
    if(!confirm(t('Leave new match setup? The settings for this new match will be discarded. Saved games and camera presets will be kept.')))return false;
    leaving=true;try{await abandonMatch?.();wizard=null;trail=[];return true;}catch(e){$('notice').textContent=t(e.message);return false;}finally{leaving=false;}
  }
  async function go(next,opts){
    if(next!==route&&beforeLeave?.(route,next)===false)return;
    opts={...opts,leaveChecked:true};
    if(['home','library','settings'].includes(next)&&!await discard())return;
    if(next==='new'){await start('match',{},true);return;}
    if(next==='add'){
      const fromMatch=wizard?.mode==='match' && wizard.step===2 && state?.signedIn;
      await start('library',{returnToMatch:fromMatch},true);if(fromMatch){wizard.step=2;navigate('add',{replace:true,leaveChecked:true});}return;
    }
    if(['home','library','settings'].includes(next)){wizard=null;trail=[];navigate(next,{replace:true,leaveChecked:true});return;}
    if(next==='account'&&wizard)wizard.step=1;
    if(deviceFlow()&&steps().includes(next)){step(steps().indexOf(next)+1);return;}
    navigate(next,opts);
  }
  function step(n){wizard.step=n;navigate(mainStep(),{replace:true});controls();save();}
  function back(){
    if(wizard){
      if(route!==mainStep()){navigate(mainStep(),{replace:true});return;}
      if(wizard.step===1){go(deviceFlow()?'home':'library');return;}
      if(wizard.mode==='library' && wizard.step===3){go('library');return;}
      step(wizard.step-1);return;
    }
    const parent=roots[route]==='lib'?'library':roots[route]==='table'?'home':'settings',next=trail.at(-1)?.route||parent;if(beforeLeave?.(route,next)===false)return;
    const prev=trail.pop();navigate(next,{back:true,leaveChecked:true});if(prev)$('panel').scrollTop=prev.scroll||0;
  }
  function startBlockedReason(){
    if(!state?.signedIn)return matchAccountHint(state)||'Connect your AI account to continue.';
    if(!state?.players?.humanName?.trim())return 'Required: enter your name to continue.';
    if(!gPlaceholder())return 'Choose a prepared game, or add a new one.';
    if(!controllerReady())return state?.phoneConnection==='paused'?'Smartphone / tablet paused. Wake its screen and return to tsoup!; no new pairing is needed.':'Choose this computer or connect your smartphone / tablet.';
    if(!devicesReady())return 'Return to the camera step to check the connection.';
    return '';
  }
  function canStart(){return wizard?.mode==='match' && (mainStep()==='resume-ready'||localControl()&&mainStep()===steps().at(-1)) && !startBlockedReason();}
  $('backRoute').onclick=back;$('cancelWizard').onclick=()=>go(wizard?.mode==='library'?'library':'home');
  $('accountNext').onclick=()=>{if(!state?.signedIn||!wizard)return;if(wizard.existingGameId){selectLibrary?.(wizard.existingGameId);step(3);}else step(2);};
  $('chooseGameNext').onclick=()=>{if(!$('chooseGameNext').disabled)step(3);};
  opponentNext.onclick=()=>{if(!opponentNext.disabled)step(steps().indexOf('phone')+1);};
  async function controllerChoice(surface){if(starting)return;starting=true;controls();try{await selectController?.(surface);if(deviceFlow())step(steps().indexOf('cameras')+1);else navigate('match',{replace:true});}catch(e){$('notice').textContent=t(e.message);}finally{starting=false;controls();}}
  $('phoneNext').onclick=()=>{if(!$('phoneNext').disabled)void controllerChoice('device');};
  computerPlay.onclick=()=>{if(!computerPlay.disabled)void controllerChoice('computer');};
  async function finishDevices(){
    if(!localControl()){step(steps().indexOf('resume-ready')+1);return;}
    const reason=wizard?.mode==='match'?startBlockedReason():!state?.signedIn?(matchAccountHint(state)||'Connect your AI account to continue.'):!devicesReady()?'Return to the camera step to check the connection.':'';
    if(reason){$('notice').textContent=t(reason);return;}
    if(wizard?.mode==='match')await openTable?.();
    else {await completeResume?.();complete();}
  }
  async function afterCameras(choice){wizard.cameraChoice=choice;wizard.microphoneSkipped=micReady();if(wizard.microphoneSkipped)await finishDevices();else step(steps().indexOf('microphone')+1);}
  async function advanceDevices(action){starting=true;controls();try{await action();}catch(e){$('notice').textContent=t(e.message);}finally{starting=false;controls();}}
  $('cameraNext').onclick=()=>{if(!$('cameraNext').disabled)void advanceDevices(()=>afterCameras('cameras'));};
  $('cameraSkip').onclick=()=>{if(!$('cameraSkip').disabled)void advanceDevices(async()=>{await withoutCameras?.();await afterCameras('phone');});};
  $('microphoneNext').onclick=()=>{if(!$('microphoneNext').disabled)void advanceDevices(finishDevices);};
  $('voiceWizardDone').onclick=back;
  $('resumeGame').onclick=async()=>{if($('resumeGame').disabled)return;starting=true;controls();try{await completeResume?.();complete();}catch(e){$('notice').textContent=t(e.message);}finally{starting=false;controls();}};
  document.addEventListener('click',e=>{const button=e.target.closest('button[data-route],a[data-route]');if(button)go(button.dataset.route);});
  document.addEventListener('camera-settings-change',()=>controls());
  window.addEventListener('beforeunload',e=>{if(creating()&&!authorizing){e.preventDefault();e.returnValue='';}});
  document.addEventListener('toggle',e=>{
    if(!e.target.matches('details'))return;
    if(e.target.open){const opponent=e.target.closest('[data-view=opponent]');const others=opponent?opponent.querySelectorAll('details'):e.target.parentElement.children;
      for(const sibling of others)if(sibling!==e.target&&sibling.tagName==='DETAILS'&&!sibling.contains(e.target)&&!e.target.contains(sibling))sibling.open=false;}
    window.chairMotion?.space();
  },true);
  $('homeAction').onclick=()=>go('new');$('homeRecent').onclick=()=>resumeRecent?.();
  $('playLibrary').onclick=()=>playLibrary?.();
  $('gameSearch').oninput=()=>{librarySignature='';if(state)update(state);};
  window.chairApp={goHome:()=>go('home'),go,get state(){return{route,wizard};}};
  function update(s){
    if(abandonedDraft){abandonedDraft=false;if(s.phase==='preparing'){
      starting=true;void Promise.resolve(abandonMatch?.()).catch(e=>{$('notice').textContent=t(e.message);}).finally(()=>{starting=false;controls();});
    }}
    state=s;
    const locale=currentLocale(),lang=new Intl.DisplayNames([locale],{type:'language'}).of(locale);
    $('languageName').textContent=locale.startsWith('el')?'GR':locale.split('-')[0].toUpperCase();$('languageSummary').textContent=lang;
    const c=s.language.characters.find(c=>c.id===s.language.character),v=s.language.voices.find(v=>v.key===s.language.key);
    $('matchOpponent').textContent=c?.name||'';$('characterSummary').textContent=s.signedIn?(s.providers?.find(p=>p.id===s.aiProvider)?.models||[]).find(m=>m.id===s.thinkingAI?.model)?.label||s.aiModelLabel||'':t('Not connected');
    for(const id of ['voiceSummary','opponentVoice'])$(id).textContent=voiceLabel(v);
    $('homeRecent').querySelector('.row-title').textContent=t(s.activeMatch?'Return to current match':'Most recent match');
    $('homeTitle').textContent=s.activeMatch?s.title:s.recentMatch?s.recentMatch.title+' · '+s.recentMatch.moves+' '+t('saved moves'):t('No recent match');
    $('homeRecent').disabled=!s.activeMatch&&(!s.recentMatch||s.busy);
    $('saveMatch').disabled=!s.resumable || s.busy || s.interrupted;
    const savedSignature=JSON.stringify([s.savedMatches,locale]);
    if($('savedMatchList').dataset.signature!==savedSignature){
      $('savedMatchList').dataset.signature=savedSignature;$('savedMatchList').replaceChildren();
      for(const item of s.savedMatches||[]){const button=document.createElement('button');button.className='row';button.type='button';button.dataset.saveId=item.id;
        const copy=document.createElement('span');copy.className='row-copy';const title=document.createElement('span');title.className='row-title';title.textContent=item.label;
        const detail=document.createElement('span');detail.className='row-description';detail.textContent=new Date(item.savedAt).toLocaleString(locale)+' · '+item.moves+' '+t('saved moves');copy.append(title,detail);button.append(copy);button.onclick=()=>openSaved?.(item.id);$('savedMatchList').append(deletableRow(button,deleteButton('Delete saved match',()=>deleteSaved?.(item.id))));}
      if(!$('savedMatchList').children.length){const p=document.createElement('p');p.textContent=t('No saved matches yet. Use Save match while playing.');$('savedMatchList').append(p);}
    }
    $('matchPhone').textContent=t(s.paired?'Phone connected.':s.phoneConnection==='paused'?'Smartphone / tablet paused. Wake its screen and return to tsoup!; no new pairing is needed.':localControl()?'Playing on this computer':'Scan the code with your phone on your home Wi-Fi.');
    $('matchPhone').dataset.connection=controllerReady()?'connected':'disconnected';
    const activity=s.language.installing?t('Downloading voice files…'):s.games.some(g=>g.progress)?t('Preparing the game…'):'';
    $('activity').textContent=activity;$('activity').hidden=!activity;$('activity').onclick=()=>{if(s.language.installing)go('voices');else{const g=s.games.find(g=>g.progress);if(g){selectLibrary?.(g.id);navigate('game');}}};
    const signature=JSON.stringify([s.games.map(g=>[g.id,g.name,g.expansions,g.playerNotes,g.preparedWith,g.ready,g.updateAvailable,g.progress,g.questions,g.pendingAnswers,g.questionDrafts?.filter(d=>d.confirmed).length,g.pendingResearch?.length,g.sources?.length]),$('gameSearch').value,locale]);
    if(signature!==librarySignature){librarySignature=signature;$('gameList').replaceChildren();
      for(const g of s.games.filter(g=>g.name.toLocaleLowerCase(locale).includes($('gameSearch').value.toLocaleLowerCase(locale)))){
        const button=document.createElement('button');button.className='row';button.type='button';button.dataset.game=g.id;
        const copy=document.createElement('span');copy.className='row-copy';const name=document.createElement('span');name.className='row-title';name.textContent=g.name;
        const status=document.createElement('span');status.className='row-description';status.textContent=t(g.progress|| (g.ready?'Ready to play':g.pendingAnswers?'Apply saved answers':g.questions?.length?'Continue preparation':g.updateAvailable?'Rule update available':g.pendingResearch?.length?'Online rule check needs retry':g.sources?.length?'Ready for AI preparation':'Needs materials'));
        if(g.questions?.length&&!g.progress)status.textContent+=' · '+(g.questionDrafts?.filter(d=>d.confirmed).length||0)+' / '+g.questions.length+' '+t('Answers saved');
        copy.append(name,status);const model=rulesModelLabel(g);if(model){const info=document.createElement('span');info.className='row-description rules-model';info.textContent=model;copy.append(info);}if(g.expansions?.length){const expansions=document.createElement('small');expansions.className='row-description game-expansions';expansions.textContent=t('Includes expansions:')+' '+g.expansions.map(e=>e.name).join(' · ');copy.append(expansions);}if(g.playerNotes){const notes=document.createElement('small');notes.className='row-description';notes.textContent=g.playerNotes;copy.append(notes);}const arrow=document.createElement('span');arrow.textContent='→';arrow.setAttribute('aria-hidden','true');button.append(copy,arrow);
        button.onclick=()=>{selectLibrary?.(g.id);navigate('game');};$('gameList').append(deletableRow(button,deleteButton('Delete game',()=>deleteGame?.(g.id))));
      }
      if(!$('gameList').children.length){const p=document.createElement('p');p.textContent=t('No games found');$('gameList').append(p);}
    }
    const g=s.games.find(g=>g.id===$('librarySelect').value);if(wizard?.mode==='library'&&route==='game'&&g?.ready){wizard=null;trail=[];save();show(false);}if(g){$('libraryTitle').textContent=g.name;$('playLibrary').hidden=!g.ready;$('prepareActions').hidden=!!g.progress;$('preparationHint').hidden=g.id==='santiago'||!!g.progress;$('builtinMaterial').hidden=g.id!=='santiago';}
    controls();
    if(['lobby','preparing'].includes(s.phase) && ['match','match-menu','usage'].includes(route))go('home',{replace:true});
    else window.chairMotion?.space();
  }
  show(false);
  return{go,update,canStart,
    prepareSignIn(){authorizing=true;if(creating())sessionStorage.setItem('tsoup-setup-auth-return',String(Date.now()+600000));},
    cancelSignIn(){authorizing=false;sessionStorage.removeItem('tsoup-setup-auth-return');},
    discard,get creating(){return !!creating();},
    resume(){wizard={mode:'resume',step:1};trail=[];navigate('account',{replace:true});if(state?.signedIn)step(2);},
    setGame(id){if(wizard?.mode==='match'){wizard.gameId=id;controls();save();}},
    useGame(id){start('match',{gameId:id});},
    librarySignIn(id){start('library',{existingGameId:id},true);},
    created(id){if(wizard?.mode==='library'){wizard.existingGameId=id;step(3);}else navigate('game');},
    complete,devicesConfirmed(){return !state?.resumePending&&controllerReady()&&sessionStorage.getItem('tsoup-device-proof')===deviceProof();},
    get selectedGame(){return wizard?.mode==='match'?wizard.gameId:null;},
    get forNextMatch(){return wizard?.mode==='match';},get route(){return route;}
  };
}
