"use client";
import {useState,useEffect,useRef} from "react";
export default function Viewer({seed,frames,uid,modality}:{seed:number;frames:number;uid:string;modality:string}){
 const [frame,setFrame]=useState(0),[zoom,setZoom]=useState(1),[contrast,setContrast]=useState(100),[brightness,setBrightness]=useState(100),[invert,setInvert]=useState(false);
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  const canvas=ref.current,ctx=canvas?.getContext("2d");if(!ctx||!canvas)return;
  const w=256,h=256,img=ctx.createImageData(w,h);
  let state=(seed+frame*7919)>>>0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   state=(Math.imul(state,1664525)+1013904223)>>>0;
   const dx=x-128,dy=y-128,r=Math.sqrt(dx*dx+dy*dy),noise=(state>>>24)/255;
   let v=r<98?40+30*Math.sin((x+y+frame)/12)+noise*24:8+noise*5;
   if(r<88&&r>80)v=170+noise*25;
   for(let k=0;k<6;k++){const a=k*Math.PI/3+seed%17/12;const cx=128+55*Math.cos(a),cy=128+55*Math.sin(a),rr=Math.hypot(x-cx,y-cy);if(rr<10+k*1.3+frame/8)v=55+k*23+noise*12;}
   if(Math.abs(dx)<9&&Math.abs(dy)<9)v=220;
   if(modality==="SIM-XR")v=255-v;
   const i=(y*w+x)*4;img.data[i]=img.data[i+1]=img.data[i+2]=Math.max(0,Math.min(255,v));img.data[i+3]=255;
  }
  ctx.putImageData(img,0,0);
 },[seed,frame,modality]);
 return <section className="pacs-viewer"><div className="pacs-tools"><button onClick={()=>setFrame(f=>Math.max(0,f-1))} disabled={frame===0}>◀</button><span>Snit {frame+1}/{frames}</span><button onClick={()=>setFrame(f=>Math.min(frames-1,f+1))} disabled={frame===frames-1}>▶</button><button onClick={()=>setInvert(x=>!x)}>Invertér</button><button onClick={()=>{setFrame(0);setZoom(1);setContrast(100);setBrightness(100);setInvert(false)}}>Nulstil</button></div><div className="pacs-image"><canvas ref={ref} width={256} height={256} style={{transform:"scale("+zoom+")",filter:"contrast("+contrast+"%) brightness("+brightness+"%) invert("+(invert?100:0)+"%)"}}/><span className="pacs-watermark">SIM-FANTOM · IKKE ANATOMI</span></div><div className="pacs-sliders"><label>Snit<input type="range" min={0} max={frames-1} value={frame} onChange={e=>setFrame(Number(e.target.value))}/></label><label>Zoom {zoom.toFixed(1)}×<input type="range" min={1} max={3} step={.1} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label><label>Kontrast<input type="range" min={50} max={200} value={contrast} onChange={e=>setContrast(Number(e.target.value))}/></label><label>Lysstyrke<input type="range" min={50} max={180} value={brightness} onChange={e=>setBrightness(Number(e.target.value))}/></label></div><small className="note-meta">SIM-metadata · Study UID: {uid}</small></section>
}
