// Keep a drag that starts in a readable block inside that block. Textareas keep
// their native selection; links, buttons and selections started elsewhere work normally.
export function containTextSelection(root,selector){
 let block=null;
 root.ownerDocument.addEventListener('pointerdown',event=>{
  block=null;
  if(event.button!==0||!(event.target instanceof Element)||event.target.closest('input,textarea,button,a,summary,[contenteditable]'))return;
  const candidate=event.target.closest(selector);
  if(candidate&&root.contains(candidate))block=candidate;
 },true);
 root.ownerDocument.addEventListener('selectionchange',()=>{
  const selection=root.ownerDocument.getSelection();
  if(!block?.isConnected||!selection?.rangeCount||selection.isCollapsed||!block.contains(selection.anchorNode)||block.contains(selection.focusNode))return;
  const bounds=root.ownerDocument.createRange();bounds.selectNodeContents(block);
  const side=bounds.comparePoint(selection.focusNode,selection.focusOffset);
  if(side)selection.setBaseAndExtent(selection.anchorNode,selection.anchorOffset,block,side<0?0:block.childNodes.length);
 });
}
