import {createHash} from 'node:crypto';
import {userInfo} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
let cached;

// Compare the launcher and service without publishing a Windows account name.
export function runtimeUserTag(){
  if(cached)return cached;
  // Environment variables may belong to the parent rather than the process token.
  // whoami reads the actual Windows SID, including restricted test accounts.
  const identity=process.platform==='win32'
    ?execFileSync(join(process.env.SystemRoot,'System32/whoami.exe'),['/user','/fo','csv','/nh'],{encoding:'utf8',windowsHide:true,timeout:5000}).trim()
    :JSON.stringify(userInfo());
  cached=createHash('sha256').update(identity).digest('hex');return cached;
}
