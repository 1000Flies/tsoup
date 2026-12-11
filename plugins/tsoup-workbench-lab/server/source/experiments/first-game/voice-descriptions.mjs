// Speaker descriptions, not an inference from the selected character or menu order.
// Piper model cards and linked source corpora; see reports/Match-Fixes-2026-12-02/voice-sources.json.
const female=new Set(['en_US-ljspeech','en_US-kristin','en_US-amy','de_DE-kerstin','de_DE-ramona','de_DE-eva_k','fr_FR-siwis']);
const male=new Set(['en_US-john','en_US-norman','en_US-bryce','de_DE-thorsten','de_DE-thorsten_emotional']);
const speakers={'en_US-arctic':{2:'Female voice',4:'Female voice',7:'Male voice'},'fr_FR-upmc':{0:'Female voice',1:'Male voice'},'es_ES-sharvard':{0:'Male voice',1:'Female voice'}};
export function voiceDescription(voice){
  const base=(voice.baseKey||voice.key.split('@')[0]).replace(/-(?:x_low|low|medium|high)$/,'');
  const voiceType=speakers[base]?.[voice.speakerId]||(female.has(base)?'Female voice':male.has(base)?'Male voice':base==='en_US-sam'?'Neutral voice':'Voice type not specified');
  return {voiceType};
}
