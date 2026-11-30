import confetti from 'canvas-confetti';
export const celebrate = () => confetti({particleCount:70,zIndex:2200,spread:65,origin:{y:.7},disableForReducedMotion:true,colors:['#16A34A','#F59E0B','#86EFAC']});
export async function compressPhoto(file) {
 const bitmap=await createImageBitmap(file); const scale=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.82));if(!blob)throw new Error('Не удалось обработать фото.');return new File([blob],'savefood-photo.jpg',{type:'image/jpeg'});
}
export const twoGis=(f,p)=>`https://2gis.kg/bishkek/directions/points/${f.longitude},${f.latitude}|${p.longitude},${p.latitude}`;
export function pin(L,latlng,kind='EDIBLE',fresh=false) {return L.marker(latlng,{icon:L.divIcon({className:'eco-marker',html:`<span class="eco-pin ${kind} ${fresh?'pulse':''}">${kind==='POINT'?'⌂':kind==='RECYCLING'?'♻':'♥'}</span>`,iconSize:[36,42],iconAnchor:[18,42]})});}
export const skeleton = () => `<div class="shell"><article class="screen skeleton-screen" aria-busy="true" role="status" aria-label="Загружаем данные"><div class="skeleton short"></div><div class="skeleton hero"></div><div class="skeleton"></div><div class="skeleton"></div><span class="sr-only">Загружаем данные…</span></article></div>`;
export const impact = kg => ({portions:Math.round(kg*52/.4),co2:Math.round(kg*52*2.5),points:Math.round(kg*52*10)});
