// Request the destination before any network work so browser user activation is retained.
export async function saveGamePackage(ids,{gameName='',picker=window.showSaveFilePicker,request=fetch}={}){
 if(!picker)throw Error('To choose where to save the package, open tsoup! in Chrome or Edge on this computer.');
 let title=String(gameName).replace(/[<>:"/\\|?*\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,160).replace(/[. ]+$/g,'');
 if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(title))title='_'+title;
 const suggestedName=(ids.length===1&&title?title:'tsoup-games-'+new Date().toISOString().slice(0,10))+'.tsoup';
 const file=await picker.call(window,{suggestedName,types:[{description:'tsoup!',accept:{'application/octet-stream':['.tsoup']}}]});
 const res=await request('/pc/library/export-package',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify({ids})});
 if(!res.ok)throw Error((await res.json()).error);
 const blob=await res.blob();let writer;
 try{writer=await file.createWritable();await writer.write(blob);await writer.close();}
 catch(error){try{await writer?.abort();}catch{}throw error;}
 return file.name;
}
