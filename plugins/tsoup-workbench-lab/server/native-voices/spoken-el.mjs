// Keep the previous Pocket Greek number pronunciation without changing displayed match text.
const units='μηδέν ένα δύο τρία τέσσερα πέντε έξι επτά οκτώ εννέα δέκα έντεκα δώδεκα δεκατρία δεκατέσσερα δεκαπέντε δεκαέξι δεκαεπτά δεκαοκτώ δεκαεννέα'.split(' ')
const tens='  είκοσι τριάντα σαράντα πενήντα εξήντα εβδομήντα ογδόντα ενενήντα'.split(' ')
const hundreds=' εκατό διακόσια τριακόσια τετρακόσια πεντακόσια εξακόσια επτακόσια οκτακόσια εννιακόσια'.split(' ')
function count(n){
 if(n<20)return units[n]
 const step=n<100?10:100
 const lead=step===10?tens[Math.floor(n/10)]:n>100&&n<200?'εκατόν':hundreds[Math.floor(n/100)]
 return lead+(n%step?' '+count(n%step):'')
}
export function spokenGreek(text){
 const result=text.trim().replace(/(?<![\p{L}\p{M}\p{N}_])\d+(?![\p{L}\p{M}\p{N}_])/gu,(digits,index,source)=>{
  const before=source.slice(0,index),after=source.slice(index+digits.length)
  if(digits.length>3||/^0\d/.test(digits)||/\d[.,:/−-]$/.test(before)||/^[.,:/−-]\d/.test(after))return digits
  const spoken=count(Number(digits))
  const noun=after.toLowerCase().match(/^\s+((?:κάρτ|θέσ|μονάδ|πόντ|παίκτ|δρόμ)\p{L}*)/u)?.[1]
  if(!noun)return spoken
  const feminine=/^(κάρτ|θέσ|μονάδ)/.test(noun)
  const forms={ένα:feminine?'μία':/(ος|ης)$/.test(noun)?'ένας':'έναν',τρία:'τρεις',τέσσερα:'τέσσερις',δεκατρία:'δεκατρείς',δεκατέσσερα:'δεκατέσσερις'}
  return spoken.split(' ').map(w=>forms[w]||w).join(' ').replace('κόσια',feminine?'κόσιες':noun.endsWith('οι')?'κόσιοι':'κόσιους')
 })
 const suffix=result.match(/["'”’»)\]}]*$/u)[0]
 const core=result.slice(0,result.length-suffix.length)
 if(!core||/[.!?;;…]$/u.test(core))return result
 return core.replace(/[,·:–—\- ]+$/u,'')+'.'+suffix
}
