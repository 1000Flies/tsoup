import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authorization, callbackValues, sameSecret, sha256 } from '../../src/provider-helpers.mjs';
import { levelNames } from './usage.mjs';
import {chatgptModels} from '../../src/ai-providers/catalog.mjs';

const resource='https://api.openai.com/v1',issuer='https://auth.openai.com';
const jwks=createRemoteJWKSet(new URL('/.well-known/jwks.json',issuer),{timeoutDuration:30000});
export const model='gpt-6-astra';
function verify(jwt,clientId) {
  return jwtVerify(jwt,jwks,{issuer,audience:clientId,algorithms:['RS256','ES256'],requiredClaims:['sub','exp','iat','nonce']});
}
const connectionError=e=>['TypeError','TimeoutError','AbortError'].includes(e.name) || e.code==='ERR_JWKS_TIMEOUT' || e.retryable===true;
function networkCode(e){
  const codes=[e.cause?.code,...(e.cause?.errors||[]).map(x=>x.code),e.code];
  return codes.find(code=>['EACCES','EPERM','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','ERR_JWKS_TIMEOUT'].includes(code));
}
const label={exchange:"exchanging authorization",identity:"verifying identity",models:"loading available models",save:"saving registration",callback:"checking the return from ChatGPT"};
export async function createAccount(directory,{request=fetch,verifyIdentity=verify,retryDelay=700}={}) {
  const file=join(directory,'registration.json');
  let config;
  try{config=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;config={hostId:'urn:uuid:'+randomUUID()};}
  let attempt, staged, credentials, operation, refreshing, signingOut=false,notice='',error='', progress='',issue='',networkError=false,levels=[];
  let availableModels=[];
  async function diagnostic(stage,e,tryNumber) {
    const code=String(e.code || e.name || 'ERROR');
    await appendFile(join(directory,'signin-diagnostics.jsonl'),JSON.stringify({at:new Date().toISOString(),stage,
      code:/^[a-z0-9_.-]{1,60}$/i.test(code)?code:'ERROR',networkCode:networkCode(e),http:e.http || undefined,attempt:tryNumber})+'\n',{mode:0o600}).catch(()=>{});
  }
  async function exchange(fields) {
    const response=await request(issuer+'/api/accounts/oauth/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(40000),
      headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...fields,resource})});
    if(!response.ok)throw Object.assign(new Error("ChatGPT could not exchange the authorization."),{http:response.status});
    return response.json();
  }
  async function checked(stage,work) {
    for(let n=1;;n++){
      progress=label[stage]+(n>1?" retry "+n:'');
      try{return await work();}catch(e){
        await diagnostic(stage,e,n);
        if(n>=3 || !connectionError(e))throw e;
        await delay(n*retryDelay);
      }
    }
  }
  function remember(tokens,expires,oldRefresh) {
    if(!tokens.access_token)throw Error("Permission to use your subscription is missing.");
    credentials={access:tokens.access_token,refresh:tokens.refresh_token || oldRefresh,expires};error='';
  }
  function finish(work) {
    error='';issue='';networkError=false;
    operation=work().catch(async e=>{
      const stage=Object.keys(label).find(k=>progress.startsWith(label[k])) || 'callback';
      await diagnostic(stage,e);
      if(!connectionError(e) && stage!=='save')staged=null;
      issue=label[stage];const detail=e.message.includes(' ')?' '+e.message:'';
      networkError=connectionError(e);
      error='Sign-in stopped at '+label[stage]+'.'+detail+
        (staged?" Resume sign-in to use the permission already granted.":" Sign in again.");
    }).finally(()=>{operation=null;progress='';});
    return operation;
  }
  async function activate() {
    const {tokens,clientId,nonce,expires}=staged;
    if(expires<=Date.now())throw Error("The previous permission expired.");
    const {payload}=await checked('identity',()=>verifyIdentity(tokens.id_token,clientId));
    if(!sameSecret(payload.nonce,nonce) || (payload.azp && payload.azp!==clientId))throw Error("Identity details did not match.");
    if(config.subjectHash && config.subjectHash!==sha256(payload.sub))throw Error("Use the account linked to this match.");
    const scopes=new Set(String(tokens.scope || '').split(' '));
    if(!scopes.has('resource.invoke') || !scopes.has('chatgpt.tokens.use.direct') || !tokens.access_token)throw Error("Permission to use the subscription is required.");
    const catalog=await checked('models',async()=>{
      const r=await request(resource+'/models',{headers:{Authorization:'Bearer '+tokens.access_token},redirect:'error',signal:AbortSignal.timeout(35000)});
      if(!r.ok)throw Object.assign(Error("The model catalogue returned HTTP "+r.status+'.'),{http:r.status,retryable:r.status>=500||r.status===429});
      return r.json();
    });
    const entry=catalog.models?.find(x=>x.slug===model && x.visibility==='list');
    availableModels=chatgptModels.flatMap(m=>{const e=catalog.models?.find(x=>x.slug===m.id&&x.visibility==='list');const supported=levelNames.filter(v=>e?.supported_reasoning_levels?.some(x=>(x.effort||x)===v));return supported.length?[{...m,levels:supported}]:[];});
    const available=levelNames.filter(v=>entry?.supported_reasoning_levels?.some(x=>(x.effort || x)===v));
    if(!available.length)throw Error("GPT Astra is unavailable for this account.");
    progress=label.save;
    const next={hostId:config.hostId,clientId,subjectHash:sha256(payload.sub)};
    await writeFile(file+'.tmp',JSON.stringify(next),{mode:0o600});await rename(file+'.tmp',file);config=next;
    remember(tokens,expires);levels=available;staged=null;
  }
  return {
    status:(selectedModel=model)=>({signedIn:Boolean(!signingOut && credentials && (credentials.refresh || credentials.expires>Date.now())),accountError:error,accountIssue:issue,accountProgress:progress,accountNetworkError:networkError,accountSigningOut:signingOut,accountNotice:notice,
      canResumeSignIn:Boolean(staged && staged.expires>Date.now()),availableModels,levels:availableModels.length?availableModels.find(m=>m.id===selectedModel)?.levels||[]:levels}),
    begin(origin){
      if(operation||signingOut)return origin+'/';
      notice='';
      if(staged && staged.expires>Date.now()){finish(activate);return origin+'/';}
      staged=null;
      if(attempt && attempt.redirectUri===origin+'/auth/callback' && Date.now()-attempt.createdAt<600000)return attempt.url;
      error='';issue='';networkError=false;attempt=authorization({redirectUri:origin+'/auth/callback',...config,appName:'tsoup!'});return attempt.url;
    },
    async callback(params) {
      if(signingOut)return;
      if(operation)return operation;
      if(!attempt && (credentials || staged))return;
      return finish(async()=>{
        progress=label.callback;
        const current=attempt;
        if(current && sameSecret(params.get('state'),current.state))attempt=null;
        const {clientId,code}=callbackValues(params,current);
        progress=label.exchange;
        const tokens=await exchange({grant_type:'authorization_code',client_id:clientId,code,code_verifier:current.verifier,redirect_uri:current.redirectUri});
        staged={tokens,clientId,nonce:current.nonce,expires:Date.now()+(tokens.expires_in || 3600)*1000};await activate();
      });
    },
    async signOut(){
      if(operation||refreshing||signingOut)throw Error('BUSY');
      signingOut=true;attempt=null;let revoked=!credentials?.refresh;
      try{
        if(credentials?.refresh){
          for(let n=0;n<2;n++)try{
            const metadata=await request(issuer+'/.well-known/openid-configuration',{redirect:'error',signal:AbortSignal.timeout(10000)});
            if(!metadata.ok)throw Error('REVOCATION_DISCOVERY');
            const endpoint=new URL((await metadata.json()).revocation_endpoint);
            if(endpoint.origin!==issuer)throw Error('REVOCATION_ENDPOINT');
            const response=await request(endpoint.href,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
              headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:credentials.refresh,token_type_hint:'refresh_token',client_id:config.clientId})});
            if(response.status===200){revoked=true;break;}
            if(response.status<500)break;
            if(n===0)await delay(retryDelay);
          }catch{if(n===0)await delay(retryDelay);}
        }
      }finally{
        credentials=null;staged=null;levels=[];error='';issue='';networkError=false;progress='';signingOut=false;
        notice=revoked?'':'Signed out here. Remote disconnection was not confirmed. You can disconnect this app in ChatGPT Settings.';
      }
      return {revoked};
    },
    async token(){
      if(signingOut||!credentials)throw Error('SIGN_IN');
      if(credentials.expires<Date.now()+60000){
        if(!refreshing){const old=credentials;
          refreshing=(async()=>{if(!old.refresh)throw Error('SIGN_IN');
            const tokens=await exchange({grant_type:'refresh_token',client_id:config.clientId,refresh_token:old.refresh});
            remember(tokens,Date.now()+(tokens.expires_in || 3600)*1000,old.refresh);
          })().catch(()=>{credentials=null;throw Error('SIGN_IN');}).finally(()=>{refreshing=null;});
        }
        await refreshing;
      }
      return credentials.access;
    }
  };
}
