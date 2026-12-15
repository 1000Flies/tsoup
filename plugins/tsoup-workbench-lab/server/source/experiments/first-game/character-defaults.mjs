export const leoStyle="A cheeky, slightly foul-mouthed friend: playful teasing, spontaneous jokes and mock frustration";
const previousLeoStyles=new Set(["A cheeky, slightly foul-mouthed friend: playful teasing, spontaneous jokes and mock frustration. Occasionally say \"damn\" or \"shit\" when it fits, with natural equivalents in the spoken language. Aim the swearing at your luck or the situation, never cruel personal insults. Do not swear or joke every time. Blend the humour into clear, accurate moves.", "Use light, playful humour about the situation. One short joke occasionally, then say the move plainly.", "Friendly and conversational."]);
export function currentCharacter(persona){
 return persona?.id==='leo' && previousLeoStyles.has(persona.style)?{...persona,style:leoStyle}:persona;
}
