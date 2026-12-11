import {randomInt} from 'node:crypto';
const fail=()=>Object.assign(Error('Choose at least one available model and thinking level.'),{status:400});
export function difficultyPool(value,provider,models){
 if(!Array.isArray(value)||!value.length||value.length>60)throw fail();
 const seen=new Set();return value.map(item=>{
  const model=models?.find(m=>m.id===item?.model&&!m.disabled),key=JSON.stringify([item?.model,item?.effort]);
  if(!model||!model.levels?.includes(item.effort)||seen.has(key))throw fail();seen.add(key);
  return {provider,model:item.model,effort:item.effort};
 });
}
export function drawDifficulty(players,choose=randomInt){
 if(!players)return players;
 return {...players,opponents:players.opponents.map(p=>{
  if(!p.randomDifficulty?.length)return p;
  const chosen=p.randomDifficulty[choose(p.randomDifficulty.length)];
  return {...p,ai:{provider:chosen.provider,model:chosen.model},efforts:{strategic:chosen.effort,simple:chosen.effort},customThinking:true};
 })};
}
