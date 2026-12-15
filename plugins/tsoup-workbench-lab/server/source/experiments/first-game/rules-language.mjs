// Storage language is independent of the player's interface and conversation.
export const internalRulesLanguage=`Write newly generated internal rule analysis, summaries, resolved rulings and playable rules in English, regardless of the source or interface language. Preserve original game terminology, proper names, place names, printed component labels, symbols, numbers and identifiers for recognition. Explain meanings and effects in English in the same entry. Keep each entry unique. Never invent official translations or alter the certainty of a rule. Source files and verbatim user evidence remain unchanged.`;
export function rulesLanguageFor(stage,locale='en-US'){
 const language='English';
 if(stage==='research')return internalRulesLanguage+` For resolved findings, write a self-contained English answer that names the relevant rule or component. For unresolved findings, write the explanation and proposed suggestion addressed to the user in ${language}.`;
 if(stage==='answers')return internalRulesLanguage+` In decisions, rule and guideEdits.after must be English and self-contained; followup and reason must be in ${language}. Copy guideEdits.before exactly from the existing text, even when it is not English. Do not translate or rewrite unaffected legacy guide passages.`;
 if(stage==='update')return internalRulesLanguage+` Write edits.after, additions and playerCountNote in English. Write questions for the user in ${language}. Copy edits.before exactly from existingGuide. Do not translate or rewrite unaffected legacy guide passages.`;
 if(stage==='compile')return internalRulesLanguage+` Write guide and playerCountNote in English. Write only the clarification questions addressed to the user in ${language}. The final guide's language is always English, not the interface language.`;
 return internalRulesLanguage;
}
