import {readProtectedFileSync as readFileSync,writeProtectedFileSync as writeFileSync} from '../../src/protected-data.mjs';
import {reviewVisualSources,visualReviewVersion} from './board-visual-review.mjs';
import {internalRulesLanguage,rulesLanguageFor} from './rules-language.mjs';
import {bundledGames as referenceGameAvailable} from './edition.mjs';
import {materialText} from '../../src/material-text.mjs';
import {officePattern,officeVisualParts} from '../../src/office-text.mjs';
import {existsSync,mkdirSync,renameSync} from 'node:fs';
import { join,dirname } from 'node:path';
import {cleanupGame} from '../../src/library-layout.mjs';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { Library } from '../../src/library.mjs';
import { ContinuousResponses } from '../siwc-latency/continuous-core.mjs';
import { model } from './auth.mjs';
import { measurements, defaultEfforts, preparationEffort } from './usage.mjs';
import {researchFormat,researchTool} from './rule-research.mjs';
import {researchQuestions} from './research-run.mjs';
import {questionItems,questionsKey,numberedAnswers,answerInstructions,answerRevisionInstructions,answerFormat,applyAnswerDecisions,guideWithAnswers} from './rule-answers.mjs';
import {libraryTransfer} from './library-transfer.mjs';
import {materialRefs,materialStamp,updatePlan,updateBaseKey,updateInstructions,updateFormat,applyRuleUpdate,unverifiedQuestions} from './rule-updates.mjs';
import {isPlayerNote,pendingNotes,processNotes} from './note-work.mjs';
import {strategyStore} from './strategy.mjs';
import {hiddenPreparationInstructions} from './hidden-table.mjs';
import {activeDrafts,confirmedAnswers,deferAnswers,deferredRules,saveDraft,storeAnswerAttachment,attachmentBytes,questionAttachments} from './question-drafts.mjs';

import {expansionsSchema,expansionInstructions} from '../../src/expansions.mjs';
import {jsonReference} from './game-sources.mjs';
import {normalisePlayerCounts,playerCountInstructions} from './player-counts.mjs';
import {preparationModel,recordPreparation} from './preparation-model.mjs';
import {publicDownload} from './game-sources.mjs';
import {planMaterials,orderingPrompt,orderingFormat,extractionScope,synthesisScope} from './material-order.mjs';
import {soloSectionPages} from './solo-policy.mjs';
import {cycleProgress,preparationTime,trackPreparation} from './preparation-time.mjs';
import {boardKnowledgeVersion,componentEvidenceVersion,componentEvidenceInstructions,boardExtractionInstructions,boardAuditInstructions,boardAuditFormat,needsBoardAudit,validateBoardAudit,boardAuditKey,boardAuditQuestions,boardSupplement} from './board-knowledge.mjs';
import {compactMaterials} from './compact-materials.mjs';
export const builtIn = { id:'santiago', name:'Santiago de Cuba', bggId:104347,ready:true };
const hash = value => createHash('sha256').update(value).digest('hex');
const version = 'materials-v1';
function write(file,value,raw=false) {
  mkdirSync(dirname(file),{recursive:true});const tmp=file+'.'+randomUUID()+'.tmp'; writeFileSync(tmp,raw?value:JSON.stringify(value),{mode:0o600}); renameSync(tmp,file);
}
const textPart = text => ({type:'input_text',text});
const imagePart = (mime,data) => ({type:'input_image',detail:'high',image_url:'data:'+mime+';base64,'+data.toString('base64')});

async function* material(source,data,onPage=()=>{},review=false) {
  if (source.mime==='text/plain'||source.mime==='application/json') {
    for (const text of materialText(source,data).match(/[\s\S]{1,24000}/gu)||[]) yield [textPart(text)];
  } else if (source.mime==='application/pdf') {
    const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
    const {createCanvas}=await import('@napi-rs/canvas');
    const resources=import.meta.resolve('pdfjs-dist/package.json');
    const local=folder=>fileURLToPath(new URL(folder+'/',resources)).replaceAll('\\','/');
    const doc=await getDocument({data:new Uint8Array(data),useSystemFonts:true,isEvalSupported:false,
      cMapUrl:local('cmaps'),cMapPacked:true,standardFontDataUrl:local('standard_fonts'),wasmUrl:local('wasm')}).promise;
    try {
      const soloPages=await soloSectionPages(doc);
      for(let n=1;n<=doc.numPages;n++) {
        if(soloPages.has(n))continue;
        onPage(n,doc.numPages);
        const page=await doc.getPage(n), original=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:(review?2800:1650)/Math.max(original.width,original.height)});
        const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
        const words=(await page.getTextContent()).items.map(i=>i.str).join(' ');
        yield [textPart('Page '+n+'\n'+words),imagePart('image/jpeg',canvas.toBuffer('image/jpeg',review?92:85))]; page.cleanup();
      }
    } finally { await doc.destroy(); }
  } else {
    const {createCanvas,loadImage}=await import('@napi-rs/canvas');
    const image=await loadImage(data),scale=Math.min(1,2800/Math.max(image.width,image.height));
    const canvas=createCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    yield [textPart('Whole image: '+source.name),imagePart('image/jpeg',canvas.toBuffer('image/jpeg',90))];
    // Overlapping original-resolution quadrants preserve fine junctions and
    // symbols that can disappear in the full-board overview.
    if(review&&Math.max(image.width,image.height)>2000){
      const w=Math.ceil(image.width*.56),h=Math.ceil(image.height*.56);
      for(const [x,y,label]of [[0,0,'top left'],[image.width-w,0,'top right'],[0,image.height-h,'bottom left'],[image.width-w,image.height-h,'bottom right']]){
        const scale=Math.min(1,2400/Math.max(w,h)),tile=createCanvas(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
        tile.getContext('2d').drawImage(image,x,y,w,h,0,0,tile.width,tile.height);
        yield [textPart(source.name+' — overlapping detail '+label),imagePart('image/jpeg',tile.toBuffer('image/jpeg',94))];
      }
    }
  }
}
const extract='Study the supplied board game materials as evidence of rules. Record the mechanics, exact amounts, exceptions, reaction windows, scoring and card names, visual identifiers and effects in English. Describe spatial positions and symbols. Cite filenames and pages. Preserve every detail required to play. Mark anything illegible. Return plain text notes.';
export const compileInstructions='Build an English play guide for an AI opponent in a physical board game using the supplied excerpts and player notes. Cover setup, required information, actions, phases, reactions, hidden information, exceptions, end conditions and scoring. Include in questions only specific unresolved gaps affecting legality, cost, action or reaction order, scoring or end conditions. Keep material exceptions even if rare. Check every supplied excerpt first and incorporate clear rules without asking. Do not invent hypothetical gaps. Do not ask about strategy, player names, piece colours, preferences, atmosphere or wording that has no effect on play. The actual first player, layout, available expansions and other match-specific variables belong to setup. Each question must identify the exact phase and action so it can be researched. Avoid duplicates. Return only JSON {"guide":"clear playable rules","questions":["critical missing information"]}.';

// Preparing a rulebook is long-running research, not a turn in an active match.
export const preparationTiming=Object.freeze({deadlineMs:15*60*1000,idleTimeoutMs:5*60*1000,watchdogMs:15*60*1000+30000});
export function gameLibrary(directory,{account,journal,includeReferenceGame=false,locale=()=>'en-US',socketFactory=(token,options)=>new ContinuousResponses({token,...options}),timing=preparationTiming,fetcher=publicDownload}) {
  const bundledGames=referenceGameAvailable&&includeReferenceGame;
  const dir=join(directory,'library'), lib=new Library(dir);
  const record=id=>bundledGames&&id===builtIn.id?builtIn:lib.gameRecord(id);
  const cache=(id,name)=>lib.cachePath(record(id),name);
  const assets=id=>ref=>lib.assetPath(record(id),ref);
  const clean=id=>{
    const p=prepared.get(id),compact=compactMaterials(lib,id,p);
    if(compact!==p)prepared.set(id,compact);
    return cleanupGame(dir,record(id),prepared.get(id),strategies.read(id));
  };
  const prepared=new Map(),jobs=new Map(),preparation=new Map();
  const stateFile=id=>cache(id,id+'.progress.json');
  const updateJob=(id,change)=>{
    const previous=cycleProgress(preparation.get(id),prepared.get(id)),seed=preparationTime(previous,prepared.get(id),journal.list('preparation',id));
    const state=trackPreparation(previous,change,seed);preparation.set(id,state);write(stateFile(id),state);return state;
  };
  for(const g of lib.view().games) {
    const file=cache(g.id,g.id+'.json'); if(existsSync(file)) prepared.set(g.id,JSON.parse(readFileSync(file,'utf8')));
    if(existsSync(stateFile(g.id))){
      const state=JSON.parse(readFileSync(stateFile(g.id),'utf8'));
      preparation.set(g.id,state.status==='running'?trackPreparation(state,{status:'interrupted',stage:'interrupted'},preparationTime(null,prepared.get(g.id),journal.list('preparation',g.id)),state.lastClockAt||state.lastActivityAt||state.stageStartedAt||state.startedAt):state);
    }
  }
  const stamp=materialStamp;
  async function auditBoards(g,p,notes,references,effort,job,stage){
    if(!needsBoardAudit(g.sources,p,notes))return null;
    stage('compiling');
    const context={game:g.name,inventory:g.sources.map(s=>({name:s.name,sha256:s.sha256,mime:s.mime,...(officePattern.test(s.name)?{unrenderedVisualParts:officeVisualParts(lib.file(s.id).data)}:{})})),guide:guideWithAnswers(p),sourceNotes:notes,references:references.map(r=>r.reference)};
    const path=cache(g.id,boardAuditKey(context));
    if(existsSync(path))return validateBoardAudit(JSON.parse(readFileSync(path,'utf8')),g.sources);
    const raw=await ask(g.id,effort,boardAuditInstructions+'\n'+rulesLanguageFor('compile',locale()),[textPart(JSON.stringify(context))],'Board and component coverage',job,false,boardAuditFormat);
    let audit=validateBoardAudit(JSON.parse(raw),g.sources);
    write(path,audit);return audit;
  }
  async function finishBoardAudit(g,p,effort,job,stage){
    const audit=await auditBoards(g,p,p.notes,p.references||[],effort,job,stage);
    if(!audit)return;
    // The playable supplement lives once in guide; the receipt keeps coverage.
    p.boardAudit={...audit,supplement:''};
    p.guide+=boardSupplement(audit);
    const accepted=new Set([...(p.playerClarifications||[]).filter(a=>a.status==='accepted'&&!a.superseded),...(p.deferredQuestions||[])].map(a=>a.question));
    const auditQuestions=boardAuditQuestions(audit).filter(q=>!accepted.has(q));
    const check=()=>{if(job.cancelled)throw Error('CANCELLED');};
    // Board gaps are discovered after the initial rule research. They must
    // follow the same verified search/retry pipeline, never bypass it.
    const research=await researchQuestions({items:questionItems({digest:p.digest,questions:auditQuestions}),digest:p.digest,
      context:{game:g.name,bggId:g.bggId,bggUrl:g.bggId?'https://boardgamegeek.com/boardgame/'+g.bggId:null,guide:guideWithAnswers(p),materialNotes:p.notes,references:(p.references||[]).map(r=>r.reference)},
      read:name=>existsSync(cache(g.id,name))?JSON.parse(readFileSync(cache(g.id,name),'utf8')):null,write:(name,value)=>write(cache(g.id,name),value),check,
      progress:({scope,count,total,first})=>stage('researching',{question:first,questionCount:total,batchCount:count,searchScope:scope}),
      ask:({instructions,input,scope,format,stage:label,capture})=>ask(g.id,effort,instructions+'\n'+rulesLanguageFor('research',locale()),[textPart(JSON.stringify(input))],label,job,scope,format,capture)});
    const checked=new Map(research.clarifications.map(c=>[c.question,c])),pending=new Map((p.pendingResearch||[]).map(q=>[q.question,q]));
    for(const q of auditQuestions)pending.delete(q);
    for(const q of research.pendingResearch)pending.set(q.question,q);
    p.pendingResearch=[...pending.values()];
    p.researchNotice=p.pendingResearch.length?'Online checking did not finish. Retry the search; the saved rule analysis will be reused.':'';
    const resolved=research.clarifications.filter(c=>c.resolved);
    if(resolved.length)p.guide+='\n\nSourced component clarifications (apply to the corresponding component):\n'+resolved.map(c=>c.answer+'\nAuthority: '+c.authority+'\n'+c.sources.map(s=>s.url).join('\n')).join('\n\n');
    p.clarifications=[...(p.clarifications||[]).filter(c=>!checked.has(c.question)),...research.clarifications];
    for(const row of p.boardAudit.coverage){
      const settled=row.questions.filter(q=>checked.get(q)?.resolved);
      if(settled.length){row.questions=row.questions.filter(q=>!checked.get(q)?.resolved);row.evidence+='\nResolved online: '+settled.map(q=>q+' — '+checked.get(q).sources.map(s=>s.url).join(', ')).join('; ');if(!row.questions.length)row.status='complete';}
    }
    const items=questionItems(p).filter(q=>!auditQuestions.includes(q.question)),known=new Set(items.map(q=>q.question));
    for(const c of research.clarifications.filter(c=>!c.resolved))if(!known.has(c.question)){
      items.push(...questionItems({digest:p.digest,questions:[c.question]}).map(q=>({...q,reason:c.answer||'',suggestion:c.suggestion||''})));known.add(c.question);
    }
    p.questionItems=items;p.questions=items.map(q=>q.question);
  }
  function games() {
    const entries=lib.view().games;
    return [...(!bundledGames||lib.s.dismissedBuiltIns?.includes(builtIn.id)||entries.some(g=>g.bggId===builtIn.bggId)?[]:[builtIn]),...entries.map(g=>{
      const p=prepared.get(g.id), current=p?.digest===stamp(g),update=updatePlan(g,p),available=!!p&&(current||!!update),pending=pendingNotes(g,p);let noteNumber=0;
      return {id:g.id,name:g.name,playerCounts:normalisePlayerCounts(p?.playerCounts),playerCountNote:p?.playerCountNote||'',bggId:g.bggId,expansions:g.expansions||[],playerNotes:g.playerNotes||'',ready:!!current && !p.questions.length&&!p.pendingAnswers&&!p.pendingResearch?.length&&!pending.length,questions:available?p.questions:[],pendingResearch:available?p.pendingResearch||[]:[],
        sources:g.sources.map(s=>s.name),sourceDetails:g.sources.map(s=>({id:s.id,name:s.name,sha256:s.sha256,originalSha256:lib.originalHash(s),...(isPlayerNote(s)?{noteNumber:++noteNumber,text:lib.file(s.id).data.toString('utf8'),at:s.imported_at}:{} )})),noteWork:p?.noteWork||null,lastUpdate:p?.lastUpdate||null,references:(p?.references||[]).map(({reference,...r})=>r),preparedWith:preparationModel(p,journal.list('preparation',g.id)),
        updateAvailable:!!update||!!(p&&pending.length),addedMaterials:update?.added.map(s=>s.name)||[],removedMaterials:update?.removed?.map(s=>s.name)||[],progress:jobs.has(g.id)?'Preparing the game…':'',preparation:preparation.get(g.id),review:available?guideWithAnswers(p):'',
        clarifications:available?p.clarifications||[]:[],researchNotice:available?p.researchNotice||'':'',
        questionItems:available?questionItems(p):[],pendingAnswers:available&&!!p.pendingAnswers,
        questionDrafts:available?activeDrafts(p):[],answerHistory:available?[...(p.playerClarifications||[]),...(p.questionDrafts||[]).filter(d=>!activeDrafts(p).includes(d)&&!p.playerClarifications?.some(a=>a.id===d.id&&a.question===d.question))]:[],
        deferredQuestions:available?p.deferredQuestions||[]:[],
        questionsKey:available?questionsKey(p):'',preparationTime:preparationTime(preparation.get(g.id),p,journal.list('preparation',g.id)),usage:journal.list('preparation',g.id)};
    })].map(g=>({...g,strategy:strategies.view(g.id)})).sort((a,b)=>a.name.localeCompare(b.name,locale(),{sensitivity:'base',numeric:true}));
  }
  function preparationChoice(options){
    const selected=account.selection?.(),requested=options.model;
    const models=account.status().providers?.find(p=>p.id===selected?.provider)?.models;
    if(requested&&models&&!models.some(m=>m.id===requested))throw Error('Choose an available AI model.');
    if(requested&&!models&&requested!==(account.model?.()||model))throw Error('Choose an available AI model.');
    const scoped=selected&&account.forSelection?account.forSelection({...selected,model:requested||selected.model}):account;
    const levels=scoped.status().levels||[],effort=options.effort||preparationEffort(levels);
    if(!levels.includes(effort))throw Error('Choose a reasoning level available to your account.');
    return {account:scoped,effort};
  }
  async function ask(id,effort,instructions,input,stage,job,web=false,format=null,onResult=()=>{}) {
    const started=performance.now();let socket,timer,expired=false,requestStarted=false,recorded=false,lastProgress=0,lastSearchCount=-1;
    const check=()=>{if(expired)throw Error('MODEL_TIMEOUT');if(job.cancelled)throw Error('CANCELLED');};
    const work=async()=>{
      const token=await (job.account||account).token();check();socket=socketFactory(token,{deadlineMs:timing.deadlineMs,idleTimeoutMs:timing.idleTimeoutMs,onProgress:p=>{
        if(job.cancelled)return;
        if(Date.now()-lastProgress<3000&&p.searchesCompleted===lastSearchCount)return;
        lastProgress=Date.now();lastSearchCount=p.searchesCompleted;
        (job.onProgress||((change)=>updateJob(id,change)))({lastActivityAt:p.lastEventAt,searchesCompleted:p.searchesCompleted,activityPhase:p.phase||'working'});
      }});job.socket=socket;
      await socket.open();check();
      requestStarted=true;
      const result=await socket.request({model:(job.account||account).model?.()||model,effort,instructions,input:[{role:'user',content:input}],...(web?{tools:[researchTool(web===true?'official':web)],tool_choice:'required',include:['web_search_call.action.sources'],text:{format:format||researchFormat}}:format?{text:{format}}:{})});check();
      job.model=result.response?.model||(job.account||account).model?.()||model;job.effort=effort;
      journal.add({scope:job.scope||'preparation',id,stage,...measurements(result,effort,performance.now()-started)});
      recorded=true;
      onResult(result);
      if(!result.text?.trim()) throw new Error('EMPTY_AI_TEXT');
      return web?result:result.text;
    };
    try {
      return await Promise.race([work(),new Promise((_,reject)=>{
        job.stop=()=>reject(Error('CANCELLED'));
        timer=setTimeout(()=>{expired=true;reject(Error('MODEL_TIMEOUT'));},timing.watchdogMs);
      })]);
    } catch(e) {
      if(requestStarted&&!recorded){
        recorded=true;
        const errorCode=/^[A-Z0-9_.:-]{1,100}$/i.test(e.message)?e.message:'REQUEST_FAILED';
        journal.add({scope:job.scope||'preparation',id,stage,...measurements(e.receipt||{},effort,performance.now()-started),status:'failed',errorCode});
        if(e.receipt)onResult(e.receipt);
      }
      throw e;
    } finally {clearTimeout(timer);job.stop=null;job.socket=null;socket?.close();}
  }
  const builtinRules=bundledGames?readFileSync(new URL('../../PlayTests/Test_01_Santiago_de_Cuba/experiment/rules-extracted.txt',import.meta.url),'utf8'):'';
  const strategies=strategyStore({cache,blobs:assets,game:id=>bundledGames&&id===builtIn.id?builtIn:lib.view().games.find(g=>g.id===id),
    rules:id=>{const g=api.snapshot(id);return {...g,rules:g.rules||builtinRules};},write,ask,material,journal,
    effort:()=>defaultEfforts(account.status().levels).strategic,locale,ruleBusy:id=>jobs.has(id),signedIn:()=>account.status().signedIn});
  const api={
    games,
    storage:lib,
    remove(id){
      if(jobs.has(id)||strategies.busy(id))throw Error('Stop preparation before deleting this game.');
      if(bundledGames&&id===builtIn.id){const next=structuredClone(lib.s);next.dismissedBuiltIns=[...new Set([...(next.dismissedBuiltIns||[]),id])];lib.commit(next);return {removed:id};}
      const result=lib.remove(id,{dismissBuiltIns:record(id).bggId===builtIn.bggId?[builtIn.id]:[]});prepared.delete(id);preparation.delete(id);return result;
    },
    rulesContext(id){
      if(bundledGames&&id===builtIn.id)return {name:builtIn.name,rules:builtinRules};
      const g=lib.view().games.find(g=>g.id===id),p=prepared.get(id);if(!g)throw Error('Game not found.');
      if(!p?.guide)throw Error('No analysed rules are available yet.');
      return {name:g.name,rules:guideWithAnswers(p)+'\n'+(p.notes||[]).join('\n\n')+'\n'+(p.references||[]).map(r=>r.reference).join('\n\n')};
    },
    strategy:strategies,
    transfer:libraryTransfer({lib,cache,prepared,preparation,jobs,stamp,builtIn,strategies,bundledGames,builtinRules}),
    materials(input){
      if(jobs.has(input.id)||strategies.busy(input.id))throw Error('Wait for game preparation to finish.');
      const {id,...data}=input,g=lib.view().games.find(g=>g.id===id),p=prepared.get(id);lib.materials({game_id:id,...data});
      if(p&&!p.materials&&g&&p.digest===stamp(g)){const saved={...p,materials:materialRefs(g),preparedWith:preparationModel(p,journal.list('preparation',id))||undefined};write(cache(id,id+'.json'),saved);prepared.set(id,saved);}
      updateJob(id,{status:'idle',stage:'idle',error:'',noteIssue:null});return {ok:true};
    },
    expansions(id,items,playerNotes){
      if(jobs.has(id)||strategies.busy(id))throw Error('Wait for game preparation to finish.');
      const expansions=expansionsSchema.parse(items);
      lib.command({command:'set_expansions',game_id:id,expansions,playerNotes,expected_revision:lib.view().revision});
    },
    create(name,bggId,expansions=[],playerNotes="") {
      expansions=expansionsSchema.parse(expansions);
      if(typeof name!=='string'||!name.trim()||name.length>160)throw Error('Enter a game name.');
      const fold=s=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
      const all=[...lib.view().games,...(bundledGames?[builtIn]:[])];
      const existing=(bggId && all.find(g=>g.bggId===bggId)) || all.find(g=>fold(g.name)===fold(name) && (!bggId || !g.bggId));
      if(existing){
        if(existing.id===builtIn.id&&lib.s.dismissedBuiltIns?.includes(builtIn.id)){const next=structuredClone(lib.s);next.dismissedBuiltIns=next.dismissedBuiltIns.filter(id=>id!==builtIn.id);lib.commit(next);}
        if(bggId && !existing.bggId)lib.command({command:'link_bgg',name,bggId,game_id:existing.id,expected_revision:lib.view().revision});
        if(expansions.length||playerNotes){const id=existing.id===builtIn.id?this.editRules(existing.id):existing.id;
          const prior=lib.view().games.find(g=>g.id===id),merged=[...(prior.expansions||[])];for(const item of expansions)if(!merged.some(x=>fold(x.name)===fold(item.name)))merged.push(item);
          this.expansions(id,merged,playerNotes||prior.playerNotes||'');return id;}
        return existing.id;
      }
      const view=lib.command({command:'create_game',name,bggId,expected_revision:lib.view().revision});const id=view.games.at(-1).id;if(expansions.length||playerNotes)this.expansions(id,expansions,playerNotes);return id;
    },
    editRules(id){
      if(!bundledGames||id!==builtIn.id){if(!lib.view().games.some(g=>g.id===id))throw Error('Game not found.');return id;}
      if(strategies.busy(id))throw Error('A request is in progress.');
      const existing=lib.view().games.find(g=>g.bggId===builtIn.bggId);if(existing)return existing.id;
      // An explicit, reusable edit action creates a personal rule edition. Existing
      // matches keep the immutable bundled rules; no startup migration is involved.
      const gameId=randomUUID(),at=new Date().toISOString(),bytes=Buffer.from(builtinRules),sha256=hash(bytes);
      const g={id:gameId,name:builtIn.name,bggId:builtIn.bggId,created_at:at,sources:[{id:randomUUID(),name:'Built-in rules.txt',sha256,mime:'text/plain',bytes:bytes.length,imported_at:at,origin:'user_import'}]};
      const p={digest:stamp(g),guide:builtinRules,questions:[],notes:[],materials:materialRefs(g)};
      if(!existsSync(lib.assetPath(g,g.sources[0])))write(lib.assetPath(g,g.sources[0]),bytes,true);
      write(lib.cachePath(g,gameId+'.json'),p);
      if(strategies.has(id)){const s=strategies.read(id);if(s.analysis?.rulesDigest===hash(builtinRules))s.analysis.rulesDigest=hash(builtinRules+'\n\nSource notes:\n');write(lib.cachePath(g,gameId+'.strategy.json'),s);}
      const next=structuredClone(lib.s);next.games.push(g);lib.commit(next);prepared.set(gameId,p);return gameId;
    },
    import(id,name,base64) {
      if(jobs.has(id)||strategies.busy(id)) throw new Error('A request is in progress.');
      const duplicate=lib.import({game_id:id,name,base64,expected_revision:lib.view().revision},{largeFiles:true}).duplicate;
      if(!duplicate){const p=prepared.get(id);updateJob(id,{status:'idle',stage:p?.questions.length?'questions':'idle'});}return duplicate;
    },
    note(id,base64){const g=lib.view().games.find(g=>g.id===id);if(!g)throw Error('Game not found.');return this.import(id,'Player instruction '+String(g.sources.filter(isPlayerNote).length+1).padStart(3,'0')+'.txt',base64);},
    answers(id,text,key){
      const g=lib.view().games.find(g=>g.id===id),p=prepared.get(id);
      if(jobs.has(id)||strategies.busy(id))throw Error('A request is in progress.');
      if(!g||!p||(p.digest!==stamp(g)&&!updatePlan(g,p))||!p.questions.length||p.pendingAnswers||key!==questionsKey(p))throw Error('The questions have changed. Review them again.');
      const answers=text===undefined?confirmedAnswers(p):numberedAnswers(text,questionItems(p));
      if(!answers.length)throw Error('Save at least one answer with OK before continuing.');
      const base=deferAnswers(p,answers),review=answers.filter(a=>a.certainty!=='in_game');
      const next={...base,questionItems:questionItems(base),pendingAnswers:review.length?{id:randomUUID(),answers:review,at:new Date().toISOString()}:null};
      write(cache(id,id+'.json'),next);prepared.set(id,next);
      const done=!next.questions.length&&!next.pendingAnswers&&!next.pendingResearch?.length&&next.digest===stamp(g)&&!pendingNotes(g,next).length;
      updateJob(id,done?{status:'complete',stage:'complete'}:{status:'idle',stage:'idle'});
      return {ok:true};
    },
    answerDraft(id,input){
      const g=lib.view().games.find(g=>g.id===id),p=prepared.get(id);
      if(jobs.has(id)||strategies.busy(id))throw Error('A request is in progress.');
      if(!g||!p||(p.digest!==stamp(g)&&!updatePlan(g,p)))throw Error('The questions have changed. Review them again.');
      const next=saveDraft(p,input,{storeAttachment:file=>storeAnswerAttachment(file,assets(id),write)});
      write(cache(id,id+'.json'),next);prepared.set(id,next);return {draft:activeDrafts(next).find(d=>d.id===input.questionId)};
    },
    answerAttachment(id,sha){const ref=questionAttachments(prepared.get(id)).find(s=>s.sha256===sha);if(!ref)throw Error('Attachment not found.');return {data:attachmentBytes(ref,assets(id)),mime:ref.mime,name:ref.name};},
    reopenAnswer(id,questionId){
      const g=lib.view().games.find(g=>g.id===id),p=prepared.get(id);
      if(jobs.has(id)||strategies.busy(id)||p?.pendingAnswers)throw Error('A request is in progress.');
      if(!g||!p||(p.digest!==stamp(g)&&!updatePlan(g,p)))throw Error('Game not found.');
      if(questionItems(p).some(q=>q.id===questionId))return {ok:true};
      const old=[...(p.questionDrafts||[]),...(p.playerClarifications||[])].findLast(q=>q.id===questionId);if(!old)throw Error('Question not found.');
      const q={id:old.id,question:old.question,previousAnswer:old.answer},items=[...questionItems(p),q];
      const draft={id:q.id,question:q.question,answer:old.answer||'',certainty:old.certainty??null,attachments:old.attachments||[],confirmed:false,revision:((p.questionDrafts||[]).find(d=>d.id===q.id)?.revision||0)+1,at:new Date().toISOString()};
      const next={...p,questions:items.map(q=>q.question),questionItems:items,questionDrafts:[...(p.questionDrafts||[]).filter(d=>d.id!==q.id),draft]};
      write(cache(id,id+'.json'),next);prepared.set(id,next);updateJob(id,{status:'complete',stage:'questions'});return {ok:true};
    },
    snapshot(id,useStrategy=false) {
      const advice=()=>useStrategy?{strategy:strategies.snapshot(id)}:{};
      if(bundledGames&&id===builtIn.id) return {id,name:builtIn.name,rules:builtinRules,...advice()};
      const g=lib.view().games.find(g=>g.id===id), p=prepared.get(id);
      if(!g || !p || p.digest!==stamp(g) || p.questions.length || p.pendingAnswers || p.pendingResearch?.length||pendingNotes(g,p).length) throw new Error('Clarification needed');
      return {id,name:g.name,expansions:g.expansions||[],digest:hash(JSON.stringify([p.digest,p.playerClarifications||[],...(p.references?.length?[p.references.map(r=>r.sha256)]:[])])),rules:(g.expansions?.length?expansionInstructions+'\nRegistered expansions (ask which are in play): '+JSON.stringify(g.expansions)+'\n\n':'')+guideWithAnswers(p)+'\n\nSource notes:\n'+p.notes.join('\n\n')+(p.references?.length?'\n\nPublic reference catalogues (not private hands; community transcriptions may differ from the physical card/official errata):\n'+p.references.map(r=>r.reference).join('\n\n'):'')+deferredRules(p),...advice()};
    },
    start(id,options={}){
      preparationChoice(options);
      if(jobs.has(id))return;
      if(strategies.busy(id))throw Error('A request is in progress.');
      const g=lib.view().games.find(g=>g.id===id);
      if(!g?.sources.length)throw Error('Add materials and start preparation.');
      if(!account.status().signedIn)throw Error('Sign in to use the AI opponent.');
      // The job owns its outcome; navigating away does not lose completion or errors.
      void this.prepare(id,options).catch(()=>{});
    },
    cancel(id){const job=jobs.get(id);if(job){job.cancelled=true;job.stop?.();job.socket?.close();}},
    close(){for(const id of jobs.keys())this.cancel(id);strategies.close();},
    busy(){return jobs.size>0||strategies.busy();},
    async prepare(id,options={}) {
      const choice=preparationChoice(options);
      const g=lib.view().games.find(g=>g.id===id);
      if(!g?.sources.length) throw new Error('Add materials and start preparation.');
      if(jobs.has(id)||strategies.busy(id)) throw new Error('A request is in progress.');
      const digest=stamp(g);
      let existing=prepared.get(id);
      // A preparation retry must apply confirmed responses, even if more base
      // materials were saved after the questions first appeared.
      if(existing&&!existing.pendingAnswers&&(existing.digest===digest||updatePlan(g,existing))&&confirmedAnswers(existing).length){this.answers(id,undefined,questionsKey(existing));existing=prepared.get(id);}
      const newNotes=pendingNotes(g,existing),update=updatePlan(g,existing)||(existing?.digest===digest&&newNotes.length?{prior:materialRefs(g),added:[]}:null),answerBatch=existing&&(existing.digest===digest||update)?existing.pendingAnswers:null;
      if(existing?.digest===digest && !existing.researchNotice && !existing.pendingResearch?.length && !answerBatch&&!newNotes.length) return;
      if(!account.status().signedIn) throw new Error('Sign in to use the AI opponent.');
      const effort=choice.effort, notes=[];
      const elapsed=preparationTime(cycleProgress(preparation.get(id),existing),existing,journal.list('preparation',id));
      const job={account:choice.account,cancelled:false,socket:null,stop:null,startedAt:Date.now(),elapsedBeforeMs:elapsed.activeMs,timeApproximate:elapsed.approximate};jobs.set(id,job);
      const check=()=>{if(job.cancelled)throw Error('CANCELLED');};
      const stage=(name,detail={})=>{check();updateJob(id,{status:'running',stage:name,stageStartedAt:Date.now(),lastActivityAt:null,searchesCompleted:0,activityPhase:'',...detail});};
      try {
      updateJob(id,{status:'running',stage:'reading',mode:update?'update':'prepare',startedAt:Date.now(),stageStartedAt:Date.now(),endedAt:null,error:'',noteIssue:null,source:'',sourceIndex:0,sourceCount:update?update.added.length:g.sources.length,page:0,pages:0,part:0});
        if(answerBatch){
          stage('applying');
          const evidence=[];
          for(const answer of answerBatch.answers)for(const ref of answer.attachments||[]){
            const key=hash('answer-attachment-v1'+ref.sha256),file=cache(id,key+'.notes.json');
            let extracted=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null;
            if(!extracted){const parts=[];for await(const part of material(ref,attachmentBytes(ref,assets(id))))parts.push(await ask(id,effort,extract+'\n'+componentEvidenceInstructions+'\n'+internalRulesLanguage,[textPart('Answer attachment: '+ref.name),...part],'Answer attachment · '+ref.name,job));extracted=parts;check();write(file,extracted);}
            evidence.push({questionId:answer.id,file:ref.name,notes:extracted});
          }
          const raw=await ask(id,effort,answerInstructions+'\n'+answerRevisionInstructions+'\n'+rulesLanguageFor('answers',locale()),
            [textPart(JSON.stringify({game:g.name,guide:guideWithAnswers(existing),baseGuide:existing.guide,previousRulings:(existing.playerClarifications||[]).filter(a=>a.status==='accepted'&&(!a.superseded||existing.guide.includes(a.rule))),sourceNotes:existing.notes,references:(existing.references||[]).map(r=>r.reference),answers:answerBatch.answers,answerAttachments:evidence}))],'Player answers',job,false,answerFormat);
          check();const next=applyAnswerDecisions(existing,JSON.parse(raw));
          recordPreparation(next,existing,journal.list('preparation',id),job,'answers');stage('saving');write(cache(id,id+'.json'),next);prepared.set(id,next);
          if(!update&&!newNotes.length){updateJob(id,{status:next.pendingResearch?.length?'failed':'complete',stage:next.pendingResearch?.length?'research_failed':next.questions.length?'questions':'complete',endedAt:Date.now(),error:next.pendingResearch?.length?'research':''});return;}
          existing=next;
        }
        const sources=update?update.added:g.sources;
        if(sources.length>1)stage('ordering',{source:'',sourceIndex:0,sourceCount:sources.length});
        const ordered=await planMaterials({game:g,sources,load:s=>lib.file(s.id).data,check,
          read:name=>existsSync(cache(id,name))?JSON.parse(readFileSync(cache(id,name),'utf8')):null,write:(name,value)=>write(cache(id,name),value),
          progress:detail=>stage('ordering',detail),
          ask:input=>ask(id,account.status().levels?.includes('low')?'low':effort,orderingPrompt,input,'Identify rulebooks and reading order',job,false,orderingFormat)});
        const inventory=ordered.map(s=>({name:s.name,role:s.readingRole})),fileReferences=[];
        for(const [sourceIndex,source] of ordered.entries()) {
          if(source.readingRole==='solo_only'){write(cache(id,hash(JSON.stringify([version,g.name,source.name,source.sha256]))+'.notes.json'),[]);continue;}
          stage('reading',{source:source.name,sourceIndex:sourceIndex+1,page:0,pages:0,part:0});
          if(source.mime==='application/json'){
            const ref=jsonReference(lib.file(source.id).data,{name:source.name,originSha256:source.sha256});fileReferences.push(ref);notes.push(source.name+'\nStructured reference retained without summarising: '+ref.entryCount+' records. The complete reference is supplied separately.');continue;
          }
          const key=hash(JSON.stringify([version,g.name,source.name,source.sha256]));
          const file=cache(id,key+'.notes.json');
          const extractionVersion=cache(id,key+'.extraction-version.json');
          if(existsSync(file)&&existsSync(extractionVersion)&&JSON.parse(readFileSync(extractionVersion,'utf8'))===boardKnowledgeVersion) {stage('reusing');notes.push(...JSON.parse(readFileSync(file,'utf8'))); continue;}
          const {data}=lib.file(source.id), parts=[]; let batch=[], pages=0;
          if((update||isPlayerNote(source))&&source.mime==='text/plain'){const direct=[source.name+'\n'+materialText(source,data)];write(file,direct);notes.push(...direct);continue;}
          const flush=async()=>{
            if(!batch.length) return;
            stage('analysing',{part:parts.length+1});
            const chunkFile=cache(id,key+'-'+boardKnowledgeVersion+'-'+parts.length+'.json');
            let result;
            if(existsSync(chunkFile)) result=JSON.parse(readFileSync(chunkFile,'utf8'));
            else { result=await ask(id,effort,extract+'\n'+componentEvidenceInstructions+'\n'+internalRulesLanguage+'\n'+extractionScope+'\n'+boardExtractionInstructions,[textPart(g.name+' / '+source.name+'\nReading inventory (not all read yet): '+JSON.stringify(inventory)+'\nCurrent source role: '+source.readingRole),...batch],source.name,job);check();write(chunkFile,result); }
            parts.push(source.name+'\n'+result);batch=[];pages=0;
          };
          for await(const page of material(source,data,(page,pages)=>stage('reading',{page,pages}))) {
            check();
            batch.push(...page);pages++;if(pages===4) await flush();
          }
          await flush();write(file,parts);write(extractionVersion,boardKnowledgeVersion);notes.push(...parts);
        }
        const visualNotes=await reviewVisualSources({game:g.name,sources:ordered,notes,load:s=>lib.file(s.id).data,
          material:(s,data)=>material(s,data,()=>{},true),check,
          read:name=>existsSync(cache(id,name))?JSON.parse(readFileSync(cache(id,name),'utf8')):null,write:(name,value)=>write(cache(id,name),value),
          progress:detail=>stage('verifying_boards',detail),
          ask:({instructions,input,format})=>ask(id,effort,instructions+'\n'+internalRulesLanguage,input,'Independent board verification',job,false,format)});
        notes.push(...visualNotes);
        const allPlayerNotes=g.sources.filter(isPlayerNote).map(s=>({...s,text:lib.file(s.id).data.toString('utf8')}));
        const removed=update?.removed||[],removedHashes=new Set(removed.map(s=>s.sha256)),removedInstruction=removed.some(s=>isPlayerNote({...s,mime:'text/plain'}));
        const noteBase=existing?{...existing,noteWork:removedInstruction?null:existing.noteWork,references:(existing.references||[]).filter(r=>!removedHashes.has(r.originSha256)&&(!removedInstruction||r.originSha256))}:null;
        const noteResult=await processNotes({game:g,prior:noteBase,pending:allPlayerNotes.filter(s=>removedInstruction||newNotes.some(n=>n.sha256===s.sha256)),allNotes:allPlayerNotes,fetcher,check,stage,
          read:name=>existsSync(cache(id,name))?JSON.parse(readFileSync(cache(id,name),'utf8')):null,write:(name,v)=>write(cache(id,name),v),
          ask:({instructions,input,format,label,web=false})=>ask(id,effort,instructions+'\n'+internalRulesLanguage,[textPart(JSON.stringify(input))],label,job,web,format)});
        for(const ref of fileReferences){const i=noteResult.references.findIndex(r=>r.originSha256===ref.originSha256);if(i<0)noteResult.references.push(ref);else noteResult.references[i]=ref;}
        const structuredContext=fileReferences.map(r=>r.reference);
        const removedNotes=new Set(removed.flatMap(s=>{const path=cache(id,hash(JSON.stringify([version,g.name,s.name,s.sha256]))+'.notes.json');return existsSync(path)?JSON.parse(readFileSync(path,'utf8')):[];}));
        const oldFindings=(existing?.noteWork?.results||[]).filter(r=>r.kind==='research').map(r=>r.findings+'\nSources actually checked:\n'+(r.sources||[]).map(s=>s.url+' — '+s.detail).join('\n'));
        const retainedNotes=(existing?.notes||[]).filter(n=>!removedNotes.has(n)&&!removed.some(s=>n.startsWith(s.name+'\n'))&&(!removedInstruction||!oldFindings.includes(n)&&!n.startsWith('A separate complete card reference was downloaded and saved:')));
        // Repairing a previously ignored note needs the original instruction as
        // well as the completed work, while never rereading the original PDF.
        if(update&&!update.added.length)notes.push(...allPlayerNotes.filter(s=>newNotes.some(n=>n.sha256===s.sha256)).map(s=>s.text));
        notes.push(...noteResult.findings);
        if(update){
          stage('updating');
          const checkpointFile=cache(id,digest+'.incremental.json'),baseKey=hash(visualReviewVersion+boardKnowledgeVersion+componentEvidenceVersion+updateBaseKey(existing)+JSON.stringify([retainedNotes,noteResult.work,noteResult.references.map(r=>r.sha256)]));
          let checkpoint=existsSync(checkpointFile)?JSON.parse(readFileSync(checkpointFile,'utf8')):null;
          if(checkpoint?.baseKey!==baseKey){
            const raw=await ask(id,effort,updateInstructions+'\n'+componentEvidenceInstructions+'\n'+playerCountInstructions+'\n'+synthesisScope+'\n'+expansionInstructions+'\n'+hiddenPreparationInstructions+'\n'+rulesLanguageFor('update',locale()),
              [textPart(JSON.stringify({game:g.name,expansions:g.expansions||[],previousExpansions:existing.expansions||[],existingPlayerCounts:existing.playerCounts||[],existingPlayerCountNote:existing.playerCountNote||'',existingGuide:guideWithAnswers(existing),existingSourceNotes:retainedNotes,existingReferences:noteResult.references.map(r=>r.reference),existingQuestions:[...questionItems(existing),...unverifiedQuestions(existing)],deferredQuestions:existing.deferredQuestions||[],existingClarifications:existing.clarifications||[],removedMaterials:removed,remainingMaterials:g.sources.map(s=>s.name),removedMaterialNotes:existing.notes.filter(n=>!retainedNotes.includes(n)),addedMaterial:[...notes,...structuredContext]}))],'Rule update',job,false,updateFormat);
            check();checkpoint={baseKey,...applyRuleUpdate(existing,JSON.parse(raw))};write(checkpointFile,checkpoint);
          }
          const known=new Set([...checkpoint.remainingQuestions,...(existing.deferredQuestions||[])].map(q=>q.question.trim()));
          const items=questionItems({digest,questions:checkpoint.questions.filter(q=>!known.has(q.trim()))});
          for(const pending of checkpoint.remainingResearch||[])if(!items.some(q=>q.question===pending.question))items.push(pending);
          const research=await researchQuestions({items,digest,context:{game:g.name,bggId:g.bggId,bggUrl:g.bggId?'https://boardgamegeek.com/boardgame/'+g.bggId:null,guide:checkpoint.guide,materialNotes:notes},
            read:name=>existsSync(cache(id,name))?JSON.parse(readFileSync(cache(id,name),'utf8')):null,write:(name,value)=>write(cache(id,name),value),check,
            progress:({scope,count,total,first})=>stage('researching',{question:first,questionCount:total,batchCount:count,searchScope:scope}),
            ask:({instructions,input,scope,format,stage:label,capture})=>ask(id,effort,instructions+'\n'+rulesLanguageFor('research',locale()),[textPart(JSON.stringify(input))],label,job,scope,format,capture)});
          if(research.pendingResearch.length)throw Error('The new rules could not be checked online. Retry the update; completed work is saved.');
          const resolved=research.clarifications.filter(c=>c.resolved),unresolved=research.clarifications.filter(c=>!c.resolved),retained=checkpoint.remainingQuestions.filter(q=>!research.clarifications.some(c=>c.question===q.question));
          const newItems=questionItems({digest,questions:unresolved.map(c=>c.question)}).map(q=>({...q,reason:unresolved.find(c=>c.question===q.question)?.answer||'',suggestion:unresolved.find(c=>c.question===q.question)?.suggestion||''}));
          const p={...existing,digest,playerCounts:checkpoint.playerCounts,playerCountNote:checkpoint.playerCountNote,expansions:g.expansions||[],materials:materialRefs(g),guide:checkpoint.guide+(resolved.length?'\n\nSourced clarifications for the added material:\n'+resolved.map(c=>c.answer+'\nAuthority: '+c.authority+'\n'+c.sources.map(s=>s.url).join('\n')).join('\n\n'):''),
            notes:[...retainedNotes,...notes],questions:[...retained,...newItems].map(q=>q.question),questionItems:[...retained,...newItems],
            clarifications:[...checkpoint.clarifications.filter(c=>!research.clarifications.some(n=>n.question===c.question)),...research.clarifications],pendingResearch:[],researchNotice:'',
            playerClarifications:existing.playerClarifications||[],embeddedPlayerClarifications:(existing.playerClarifications||[]).length,pendingAnswers:null,noteWork:noteResult.work,references:noteResult.references,
            lastUpdate:{at:new Date().toISOString(),changedPassages:checkpoint.changedPassages||0,addedPassages:checkpoint.addedPassages||0,completedTasks:noteResult.work?.results.length||0}};
          await finishBoardAudit(g,p,effort,job,stage);
          recordPreparation(p,existing,journal.list('preparation',id),job,'update');stage('saving');write(cache(id,id+'.json'),p);prepared.set(id,p);updateJob(id,{status:p.pendingResearch?.length?'failed':'complete',stage:p.pendingResearch?.length?'research_failed':p.questions.length?'questions':'complete',endedAt:Date.now(),error:p.pendingResearch?.length?'research':''});return;
        }
        stage('compiling');
        const draftFile=cache(id,hash(visualReviewVersion+boardKnowledgeVersion+componentEvidenceVersion+digest+JSON.stringify(noteResult.work))+'.draft.json');
        const englishGeneration=!existsSync(draftFile)||JSON.parse(JSON.parse(readFileSync(draftFile,'utf8'))).rulesLanguage==='en';
        const raw=existsSync(draftFile)?JSON.parse(readFileSync(draftFile,'utf8')):await ask(id,effort,compileInstructions+'\n'+componentEvidenceInstructions+'\n'+playerCountInstructions+'\n'+synthesisScope+'\n'+expansionInstructions+'\n'+hiddenPreparationInstructions+'\n'+rulesLanguageFor('compile',locale()),[textPart(g.name+'\nRegistered expansions: '+JSON.stringify(g.expansions||[])+'\n'+[...notes,...structuredContext].join('\n\n'))],'Game guide',job);
        const result=JSON.parse(raw);
        if(typeof result.guide!=='string'||!result.guide.trim()||!Array.isArray(result.questions)||!result.questions.every(q=>typeof q==='string')) throw new Error('Check the files and try again.');
        if(englishGeneration)result.rulesLanguage='en';
        write(draftFile,JSON.stringify(result));
        const playerClarifications=existing?.digest===digest?existing.playerClarifications||[]:[];
        const deferredQuestions=existing?.digest===digest?existing.deferredQuestions||[]:[];
        const acceptedIds=new Set([...playerClarifications.filter(a=>a.status==='accepted'&&!a.superseded),...deferredQuestions].map(a=>a.id));
        const items=questionItems({digest,questions:result.questions}).filter(q=>!acceptedIds.has(q.id));
        const {clarifications,pendingResearch}=await researchQuestions({items,digest,context:{game:g.name,bggId:g.bggId,bggUrl:g.bggId?'https://boardgamegeek.com/boardgame/'+g.bggId:null,guide:result.guide,materialNotes:notes},
          read:name=>existsSync(cache(id,name))?JSON.parse(readFileSync(cache(id,name),'utf8')):null,
          write:(name,value)=>write(cache(id,name),value),check,
          progress:({scope,count,total,first})=>stage('researching',{question:first,questionCount:total,batchCount:count,searchScope:scope}),
          ask:({instructions,input,scope,format,stage:label,capture})=>ask(id,effort,instructions+'\n'+rulesLanguageFor('research',locale()),[textPart(JSON.stringify(input))],label,job,scope,format,capture)
        });
        const unresolved=clarifications.filter(c=>!c.resolved).map(c=>c.question);
        const researchNotice=pendingResearch.length?'Online checking did not finish. Retry the search; the saved rule analysis will be reused.':'';
        const resolved=clarifications.filter(c=>c.resolved);
        stage('saving');
        const p={...(englishGeneration?{rulesLanguage:'en'}:{}),digest,playerCounts:normalisePlayerCounts(result.playerCounts),playerCountNote:typeof result.playerCountNote==='string'?result.playerCountNote.slice(0,1000):'',guide:result.guide+(resolved.length?'\n\nSourced rule clarifications (apply to the corresponding rule; authority is labelled):\n'+resolved.map(c=>c.answer+'\nAuthority: '+c.authority+'\n'+c.sources.map(s=>s.url).join('\n')).join('\n\n'):''),questions:unresolved,notes,clarifications,researchNotice,pendingResearch,playerClarifications,deferredQuestions,questionDrafts:existing?.questionDrafts||[]};
        p.materials=materialRefs(g);p.expansions=g.expansions||[];p.noteWork=noteResult.work;p.references=noteResult.references;p.questionItems=questionItems(p).map(q=>({...q,reason:clarifications.find(c=>c.question===q.question)?.answer||'',suggestion:clarifications.find(c=>c.question===q.question)?.suggestion||''}));
        await finishBoardAudit(g,p,effort,job,stage);
        recordPreparation(p,existing,journal.list('preparation',id),job,'prepare');write(cache(id,id+'.json'),p);prepared.set(id,p);
        updateJob(id,{status:p.pendingResearch?.length?'failed':'complete',stage:p.pendingResearch?.length?'research_failed':p.questions.length?'questions':'complete',endedAt:Date.now(),error:p.pendingResearch?.length?'research':''});
      } catch(e) {
        const error=e.message==='CANCELLED'?'cancelled':['MODEL_TIMEOUT','MODEL_IDLE_TIMEOUT'].includes(e.message)?'timeout':e.message==='SIGN_IN'?'signin':e.message==='PLAYER_NOTE_WORK_INCOMPLETE'?'note_failed':'failed';
        updateJob(id,{status:'failed',stage:error,error,noteIssue:e.noteWork?e.noteWork.results.filter(r=>r.status!=='complete').flatMap(r=>r.remaining||[r.summary]):[e.message],endedAt:Date.now()});throw e;
      } finally {jobs.delete(id);if(preparation.get(id)?.status==='complete')clean(id);}
    }
  };
  return api;
}
