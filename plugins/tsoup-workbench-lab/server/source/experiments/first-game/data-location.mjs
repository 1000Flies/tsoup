import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';

export function userDataPath({env=process.env,platform=process.platform,home=homedir()}={}){
 if(env.TSOUP_DATA_DIR||env.CHAIR2_DATA_DIR)return resolve(env.TSOUP_DATA_DIR||env.CHAIR2_DATA_DIR);
 const parent=platform==='win32'?(env.LOCALAPPDATA||join(home,'AppData','Local')):platform==='darwin'?join(home,'Library','Application Support'):(env.XDG_DATA_HOME||join(home,'.local','share'));
 return join(parent,'tsoup','data');
}

export async function applicationData(options={}){
 const dest=resolve(userDataPath(options));
 await mkdir(dest,{recursive:true});
 return dest;
}
