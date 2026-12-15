import {t} from '/i18n/client.mjs';
const ns='http://www.w3.org/2000/svg';
export function playerMarker(node,state,id){
 const label=state.players?.opponents?.find(p=>p.id===id)?.name||t('AI opponent');
 const name=id==='human'?(state.players?.humanName||t('You')):(state.players?.count>1&&label!==id.replace('ai-','AI ')?id.replace('ai-','AI ')+' · ':'')+label;
 const raw=state.playerColors?.[id],color=/^#[a-f0-9]{6}$/i.test(raw||'')?raw:null;
 const signature=JSON.stringify([id,name,color]);if(node.dataset.marker===signature)return;
 node.dataset.marker=signature;node.classList.add('player-marker');node.dataset.player=id;node.classList.toggle('unassigned',!color);node.style.setProperty('--player-color',color||'#b6bdb7');
 const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 44 44');svg.setAttribute('aria-hidden','true');
 // One reusable faceted emblem; all colour comes from CSS, never generated artwork.
 for(const [tag,attrs]of [['path',{d:'M22 2 37 13 40 28 22 42 4 28 7 13Z',class:'gem-body'}],['path',{d:'M22 2 29 15 22 32 15 15Z',class:'gem-light'}],['path',{d:'M7 13 15 15 4 28 22 32 40 28 29 15 37 13M22 2V42M15 15H29',class:'gem-facets'}]]){const p=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))p.setAttribute(k,v);svg.append(p);}
 const caption=document.createElement('span');caption.textContent=name;node.replaceChildren(svg,caption);
}
