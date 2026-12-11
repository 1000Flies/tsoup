// Display swatches only. Never change the physical colour stored in match state.
import {colorPalette} from '../../experiments/first-game/player-colors.mjs';
const swatches={red:'#d88779',blue:'#78a6bd',green:'#86b28e',yellow:'#d8c477',orange:'#dca278',purple:'#b49ac7',pink:'#d79db7',white:'#eee9dc',black:'#646e68',brown:'#b29279',gray:'#a7b2ac',grey:'#a7b2ac',cyan:'#81bec5',teal:'#7bb9aa'};
export function playerPresentationColor(value){
 const raw=String(value||'').toLowerCase();
 const name=swatches[raw]?raw:Object.keys(colorPalette).find(k=>colorPalette[k]===raw);
 return swatches[name]||(/^#[a-f0-9]{6}$/.test(raw)?raw:'#b2c4b8');
}
