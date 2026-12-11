import {t} from '/i18n/client.mjs';
export function cameraLabel(camera,playerName=id=>id.replace('ai-','AI ')){
 const name=(camera?.label||'').trim();
 const automatic=!name||/^(?:camera|κάμερα|kamera|caméra|cámara)[ -]*[1-4]$/iu.test(name);
 if(!automatic)return name;
 return camera?.role==='ai_cards'?t('Private hand')+' · '+(camera.owner===''?t('Choose an opponent'):playerName(camera.owner||'ai-1')):t('Table');
}
