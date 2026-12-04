// Fixed public grouped-species artwork only. No game state, new network requests,
// arbitrary page capture, or name-based matching. Blank frames are unavailable.
export const READ_SPECIES_SPRITE=String.raw`(root)=>{
 if(!root)return null;
 try{
  const canvases=root.querySelectorAll(':scope > canvas');
  const portraits=root.querySelectorAll(':scope > img.ico-poke-sprite');
  if(canvases.length+portraits.length!==1)return null;
  const node=canvases[0]??portraits[0];
  if(!node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return null;
  const canvas=node instanceof HTMLCanvasElement;
  const portrait=node instanceof HTMLImageElement&&node.complete&&node.currentSrc.length<=100000&&/^data:image[/]png;base64,[A-Za-z0-9+/]+={0,2}$/.test(node.currentSrc);
  if(!canvas&&!portrait)return null;
  const w=canvas?node.width:node.naturalWidth,h=canvas?node.height:node.naturalHeight;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>512||h>512)return null;
  const out=document.createElement('canvas');out.width=out.height=24;
  const ctx=out.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
  ctx.imageSmoothingEnabled=false;
  const ratio=Math.min(24/w,24/h),dw=w*ratio,dh=h*ratio;
  ctx.drawImage(node,(24-dw)/2,(24-dh)/2,dw,dh);
  const pixels=ctx.getImageData(0,0,24,24).data;
  let painted=false;
  for(let i=3;i<pixels.length;i+=4){if(pixels[i]){painted=true;break;}}
  if(!painted)return null;
  const png=out.toDataURL('image/png');
  return png.length<=6500?png:null;
 }catch{return null;}
}`
