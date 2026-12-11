import {join} from 'node:path';
import {homedir} from 'node:os';
export function localDataRoot({platform=process.platform,env=process.env,home=homedir()}={}){
 if(platform==='darwin')return join(home,'Library','Application Support');
 if(platform==='win32'&&env.LOCALAPPDATA)return env.LOCALAPPDATA;
 throw Error('tsoup supports Windows and macOS desktop hosts.');
}
export function macClientCandidates(home=homedir()){
 return ['/Applications',join(home,'Applications')].flatMap(root=>['ChatGPT.app','Codex.app'].flatMap(app=>[
  join(root,app,'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'),
  join(root,app,'Contents/Resources/codex')
 ]));
}
