import {connectionHelpButton} from './connection-help.js';
import {t} from '/i18n/client.mjs';
export function wifiCameraSetup({before,post,onChange}){
 const box=document.createElement('section');box.className='wifi-camera-setup';box.id='wifiCameraSetup';
 const add=document.createElement('button');add.type='button';add.className='button';add.id='addWifiCamera';add.textContent='+ '+t('Smartphone / tablet camera');
 const help=document.createElement('p');help.className='hint';help.textContent=t('Replace a webcam with a smartphone / tablet on the same Wi-Fi. Assign its role below after connecting. Up to four cameras in total.');
 const warning=document.createElement('aside');warning.className='camera-device-warning';warning.setAttribute('role','note');
 warning.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 21h20L12 3Z"/><path d="M12 9v5m0 3h.01"/></svg><div><strong></strong><p></p></div>';
 warning.querySelector('strong').textContent=t('Use a separate controller');warning.querySelector('p').textContent=t('The device scanning this camera QR will stay at the table as a dedicated camera. Use another smartphone / tablet or the computer as your controller.');
 const status=document.createElement('p');status.setAttribute('role','status');const panel=document.createElement('div');panel.hidden=true;
 const image=document.createElement('img');image.width=240;image.height=240;image.alt=t('Scan to connect a camera');
 const guidance=document.createElement('p');guidance.textContent=t('Scan with the device that will stay at the table, then tap Enable camera. Keep its camera page visible. Use a different device or the PC as controller.');
 const secure=document.createElement('details'),summary=document.createElement('summary');summary.textContent=t('Camera permission / secure connection');
 const explanation=document.createElement('p');explanation.textContent=t('The browser requires trusted HTTPS for a Wi-Fi camera. If camera access is blocked, install this computer’s table certificate using the same secure-connection instructions as the microphone. A certificate from another computer does not replace it.');
 const cert=document.createElement('a');cert.href='/pc/table-ca.crt';cert.download='tsoup-Table-CA.crt';cert.textContent=t('Download this computer’s certificate');secure.append(summary,explanation,cert,connectionHelpButton());
 const close=document.createElement('button');close.className='button';close.textContent=t('Cancel camera connection');close.type='button';close.onclick=()=>void leave();
 const list=document.createElement('div');panel.append(warning,image,guidance,secure,close);box.append(add,help,status,panel,list);before.before(box);
 let currentPair,url,devicesNow=[],generation=0;
 async function leave(){++generation;panel.hidden=true;status.textContent='';status.removeAttribute('data-connection');const id=currentPair;currentPair=null;if(id&&!devicesNow.some(d=>d.deviceId===id&&d.present)){await post('/pc/wifi-cameras/cancelPair',{deviceId:id}).catch(()=>{});void onChange();}}
 add.onclick=async()=>{add.disabled=true;const attempt=++generation;status.textContent=t('Preparing camera connection…');try{
  if(currentPair)await post('/pc/wifi-cameras/cancelPair',{deviceId:currentPair}).catch(()=>{});
  const result=await post('/pc/wifi-cameras/pair');if(attempt!==generation){await post('/pc/wifi-cameras/cancelPair',{deviceId:result.deviceId});return;}currentPair=result.deviceId;if(url)URL.revokeObjectURL(url);
  url=URL.createObjectURL(new Blob([Uint8Array.from(atob(result.qr.split(',')[1]),c=>c.charCodeAt(0))],{type:'image/png'}));image.src=url;panel.hidden=false;status.textContent=t('Scan the QR, then tap Enable camera on your smartphone / tablet.');
 }catch(e){status.textContent=t(e.message);}finally{add.disabled=false;}};
 let signature='';
 return {leave,update(devices=[]){
  devicesNow=devices;
  const connected=devices.find(d=>d.deviceId===currentPair&&d.present);if(connected){currentPair=null;panel.hidden=true;status.textContent='';void onChange();}
  const next=JSON.stringify(devices);if(next===signature)return;signature=next;list.replaceChildren();
  for(const device of devices.filter(d=>d.paired||d.present)){const row=document.createElement('div');row.className='actions';const text=document.createElement('span');text.textContent=device.label+' · '+t(device.present?'Connected':device.paused?'Connection closed. Tap Enable camera to reconnect.':'Disconnected. Open the camera page and tap Enable camera.');text.dataset.connection=device.present?'connected':'disconnected';
   const closeConnection=document.createElement('button');closeConnection.type='button';closeConnection.className='button';closeConnection.textContent=t('Close connection');closeConnection.disabled=!device.present;closeConnection.onclick=async()=>{closeConnection.disabled=true;try{await post('/pc/wifi-cameras/pause',{deviceId:device.deviceId});void onChange();}catch(e){status.textContent=t(e.message);}};row.append(text,closeConnection);
   if(!device.present){const forget=document.createElement('button');forget.type='button';forget.className='text-button';forget.textContent=t('Remove camera pairing');forget.onclick=async()=>{if(!confirm(t('Remove this pairing? Reconnecting will require a new QR scan.')))return;await post('/pc/wifi-cameras/revoke',{deviceId:device.deviceId});void onChange();};row.append(forget);}list.append(row);
  }
 }};
}
