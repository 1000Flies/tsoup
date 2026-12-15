import { SaxesParser } from 'saxes';

function parseGames(xml){
  const matches=[];let game;
  const parser=new SaxesParser();
  parser.on('doctype',()=>{throw Error('Invalid BGG response');});
  parser.on('opentag',({name,attributes:a})=>{
    if(name==='item')game=a.type==='boardgame' && /^[1-9]\d{0,9}$/.test(a.id)?{id:Number(a.id),name:'',year:null}:null;
    if(game && name==='name' && (a.type==='primary' || !game.name))game.name=String(a.value||'').trim();
    if(game && name==='yearpublished' && /^\d{1,4}$/.test(a.value))game.year=Number(a.value);
  });
  parser.on('closetag',({name})=>{if(name==='item'){if(game?.name && game.name.length<=160)matches.push(game);game=null;}});
  parser.write(xml).close();return matches;
}
export function bggCatalogue({token=process.env.BGG_API_TOKEN,request=fetch}={}){
  const cached=new Map();let nextRequest=0;
  async function get(path,params){
    if(!token)throw Error('BGG search is not connected.');
    const url=new URL('https://boardgamegeek.com/xmlapi2/'+path);url.search=new URLSearchParams(params);
    const key=url.href,hit=cached.get(key);
    if(hit && hit.until>Date.now())return hit.value;
    if(nextRequest>Date.now())throw Error('BGG is busy. Try again shortly.');
    nextRequest=Date.now()+1000;
    const response=await request(url,{headers:{Authorization:'Bearer '+token,Accept:'application/xml','User-Agent':'tsoup/1.0'},redirect:'error',signal:AbortSignal.timeout(12000)});
    if([202,429,503].includes(response.status)){
      nextRequest=Date.now()+Math.min(60,Math.max(3,Number(response.headers.get('retry-after'))||5))*1000;
      throw Error('BGG is busy. Try again shortly.');
    }
    if(!response.ok)throw Error('BGG search is unavailable.');
    const xml=await response.text();
    if(!/<items\b/.test(xml)||xml.length>5e6)throw Error('BGG search is unavailable.');
    const value=parseGames(xml);
    if(cached.size>=150)cached.delete(cached.keys().next().value);
    cached.set(key,{until:Date.now()+600000,value});return value;
  }
  return {enabled:Boolean(token),
    async search(query){
      if(typeof query!=='string'||query.trim().length<2||query.length>160)return [];
      const term=query.trim(),fold=s=>s.toLowerCase();
      const rank=g=>fold(g.name)===fold(term)?0:fold(g.name).startsWith(fold(term))?1:2;
      const items=await get('search',{type:'boardgame',query:term});
      return items.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name)).slice(0,15);
    },
    async canonical(id){
      if(!Number.isSafeInteger(id)||id<=0||id>9999999999)throw Error('Invalid BGG game.');
      // A user may select a title immediately after searching.
      const delay=nextRequest-Date.now();if(delay>0 && delay<=1000)await new Promise(r=>setTimeout(r,delay+1));
      const game=(await get('thing',{id:String(id),type:'boardgame'})).find(g=>g.id===id);
      if(!game)throw Error('Invalid BGG game.');return game;
    }};
}
