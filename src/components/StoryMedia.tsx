import {useState} from 'react';
import {memoirImageUrl,type MemoirImage} from '../data/memoirContent';
function StoryImageFile({image,alt}:{image:MemoirImage;alt:string}){
 const[failed,setFailed]=useState(false),[fallback,setFallback]=useState(false);
 const url=(path:string)=>memoirImageUrl(path,import.meta.env.BASE_URL);
 return failed?<span className="story-media__placeholder">配图暂时无法加载，可切换图片后重试</span>:<picture>
  {!fallback&&image.src.endsWith('.webp')&&<source type="image/webp" srcSet={url(image.src)} />}
  <img src={url(image.fallbackSrc)} alt={alt} decoding="async" onError={()=>{if(!fallback&&image.src!==image.fallbackSrc)setFallback(true);else setFailed(true);}} />
 </picture>;
}
export function StoryMedia({images,index,onSelect,imageAlt}:{images:MemoirImage[];index:number;onSelect:(index:number)=>void;imageAlt:string}) {
 const selected=Math.min(index,Math.max(0,images.length-1)),image=images[selected];
 if(!image)return null;
 return <figure className="story-media">
  <div className={`story-card__image${image?'':' is-empty'}`} aria-label={image?undefined:'故事配图预留区'} role={image?undefined:'img'}>
   <StoryImageFile key={image.src+'|'+image.fallbackSrc} image={image} alt={image.alt||imageAlt} />
  </div>
  {images.length>1&&<div className="story-media__controls" aria-label="故事图片切换">
   <button type="button" className="btn" aria-label="上一张故事图片" disabled={selected===0} onClick={()=>onSelect(selected-1)}>‹ 上一张</button>
   <span aria-live="polite">{selected+1} / {images.length}</span>
   <button type="button" className="btn" aria-label="下一张故事图片" disabled={selected===images.length-1} onClick={()=>onSelect(selected+1)}>下一张 ›</button>
  </div>}
 </figure>;
}
