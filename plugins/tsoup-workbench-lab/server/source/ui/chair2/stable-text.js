// Replacing an identical text node still resets a browser selection inside it.
export function setText(element,value){
 const text=String(value??'');
 if(element.textContent!==text)element.textContent=text;
}
