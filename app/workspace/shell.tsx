"use client";
import {useEffect,useRef,useState} from "react";
import type {PointerEvent as ReactPointerEvent} from "react";
import {programs,type Program,type ProgramId} from "./programs";
import {activeFrame,constrain,launch,raise,type Frame,type Bounds} from "./window-model";

function ProgramIcon({program,size=42}:{program:Program;size?:number}){
 const c=program.color;
 const shape:Record<string,React.ReactNode>={
 cross:<path d="M25 14h14v11h11v14H39v11H25V39H14V25h11z" fill="#fff"/>,
 clipboard:<><rect x="17" y="15" width="31" height="38" rx="3" fill="#f3f6fc"/><rect x="24" y="11" width="17" height="10" rx="3" fill="#c4d4e5"/><path d="M23 29h18M23 36h18M23 43h12" stroke={c} strokeWidth="3"/></>,
 pill:<><g transform="rotate(-38 32 32)"><rect x="13" y="23" width="38" height="18" rx="9" fill="#fff" stroke="#264d77"/><path d="M32 23v18" stroke="#264d77"/><path d="M32 23h10a9 9 0 0 1 0 18H32z" fill="#b9d8ed"/></g></>,
 bottle:<><rect x="22" y="12" width="20" height="9" rx="2" fill="#e1e9e9"/><rect x="19" y="20" width="26" height="34" rx="4" fill="#f8f6dd"/><rect x="19" y="30" width="26" height="15" fill="#a3d8b8"/><path d="M32 32v11m-6-5h12" stroke={c} strokeWidth="3"/></>,
 hospital:<><path d="M12 52V22h12V13h16v9h12v30z" fill="#edf5ff"/><path d="M32 18v12m-6-6h12" stroke="#b7403a" strokeWidth="4"/><path d="M19 34h6m14 0h6M19 41h6m14 0h6M29 52V41h6v11" stroke={c} strokeWidth="3"/></>,
 ambulance:<><path d="M9 29h29V18h9l9 15v13H9z" fill="#f4f4f4"/><path d="M23 29v12m-6-6h12" stroke="#b44d40" strokeWidth="4"/><path d="M41 23h5l5 8H41z" fill="#aec8e2"/><circle cx="19" cy="47" r="6" fill="#27374c"/><circle cx="46" cy="47" r="6" fill="#27374c"/></>,
 flask:<><path d="M24 13h16v6h-4v12l14 18a4 4 0 0 1-3 6H17a4 4 0 0 1-3-6l14-18V19h-4z" fill="#ecf1f8" stroke="#52617b"/><path d="M23 40h18l8 11H15z" fill="#a9d2b7"/><path d="M25 47h3m8-3h3" stroke="#557b69" strokeWidth="3"/></>,
 scan:<><rect x="11" y="13" width="42" height="37" rx="3" fill="#222e3b" stroke="#e1e7ef" strokeWidth="3"/><circle cx="32" cy="31" r="14" fill="#76889a"/><circle cx="32" cy="31" r="10" fill="#c9d1da"/><circle cx="32" cy="31" r="5" fill="#4a5967"/><path d="M24 55h16" stroke="#e5edf5" strokeWidth="4"/></>,
 house:<><path d="M10 31 32 12l22 19-6 1v21H16V32z" fill="#f6efdb"/><path d="m9 31 23-20 23 20" fill="none" stroke="#a94b41" strokeWidth="5"/><path d="M27 53V38h10v15M20 34h5m14 0h5" stroke={c} strokeWidth="4"/></>,
 users:<><circle cx="23" cy="23" r="9" fill="#ffe1aa"/><circle cx="43" cy="25" r="8" fill="#f3cb93"/><path d="M8 51v-7c0-15 30-15 30 0v7zm32 0v-9q0-7-5-10c14-6 21 3 21 12v7z" fill="#f2f5fa"/></>,
 network:<><path d="M32 24v11M16 43v-8h32v8" stroke="#e8f4ff" strokeWidth="3"/><rect x="21" y="10" width="22" height="17" rx="2" fill="#d9e8f4"/><rect x="6" y="41" width="21" height="14" rx="2" fill="#d9e8f4"/><rect x="37" y="41" width="21" height="14" rx="2" fill="#d9e8f4"/></>,
 clock:<><circle cx="32" cy="32" r="23" fill="#eaf3f9" stroke="#b7c8db" strokeWidth="2"/><path d="M32 17v16l12 7" stroke={c} strokeWidth="4" fill="none" strokeLinecap="round"/><circle cx="32" cy="32" r="3" fill={c}/></>
 };
 return <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="9" fill={c} stroke="#24415d" strokeWidth="1.5"/><path d="M6 13q0-7 8-7h36q8 0 8 8v14H6z" fill="#fff" opacity=".19"/>{shape[program.icon]}</svg>
}
const initialBounds={w:1200,h:750};
export default function WorkspaceShell(){
 const [frames,setFrames]=useState<Frame[]>([]),[bounds,setBounds]=useState<Bounds>(initialBounds),[compact,setCompact]=useState(false);
 const [start,setStart]=useState(false),[search,setSearch]=useState(""),[clock,setClock]=useState(""),[context,setContext]=useState<ProgramId|null>(null),[notice,setNotice]=useState("");
 const stage=useRef<HTMLDivElement>(null),drag=useRef<{id:ProgramId;type:"move"|"resize";px:number;py:number;frame:Frame}|null>(null);
 const [dragging,setDragging]=useState(false);
 const top=activeFrame(frames);
 useEffect(()=>{const el=stage.current;if(!el)return;const observer=new ResizeObserver(()=>{const b={w:el.clientWidth,h:el.clientHeight};setBounds(b);setCompact(b.w<760||b.h<420);setFrames(fs=>fs.map(f=>constrain(f,b)));});observer.observe(el);return()=>observer.disconnect()},[]);
 useEffect(()=>{const tick=()=>setClock(new Intl.DateTimeFormat("da-DK",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Copenhagen"}).format(new Date()));tick();const id=setInterval(tick,15000);return()=>clearInterval(id)},[]);
 useEffect(()=>{function key(e:KeyboardEvent){if(e.key==="Escape"){setStart(false);setContext(null);}}window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[]);
 function open(id:ProgramId){setFrames(fs=>launch(fs,id,bounds));setStart(false);setContext(null);setSearch("");setNotice("");}
 function update(id:ProgramId,fn:(f:Frame)=>Frame){setFrames(fs=>fs.map(f=>f.id===id?fn(f):f))}
 function focus(id:ProgramId){setFrames(fs=>activeFrame(fs)?.id===id?fs:raise(fs,id))}
 function minimize(id:ProgramId){update(id,f=>({...f,minimized:true}));}
 function toggleMax(id:ProgramId){setFrames(fs=>raise(fs,id).map(f=>f.id===id?{...f,maximized:!f.maximized}:f));}
 function close(id:ProgramId){setFrames(fs=>fs.filter(f=>f.id!==id));setNotice("Vindue lukket. Ikke-gemte formularfelter kan være gået tabt.");}
 function task(id:ProgramId){setFrames(fs=>activeFrame(fs)?.id===id?fs.map(f=>f.id===id?{...f,minimized:true}:f):raise(fs,id));setStart(false);}
 function showDesktop(){setFrames(fs=>fs.map(f=>({...f,minimized:true})));setStart(false)}
 function begin(e:ReactPointerEvent<HTMLElement>,f:Frame,type:"move"|"resize"){if(compact||f.maximized||e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);focus(f.id);drag.current={id:f.id,type,px:e.clientX,py:e.clientY,frame:f};setDragging(true)}
 function move(e:ReactPointerEvent<HTMLElement>){const d=drag.current;if(!d)return;const x=e.clientX-d.px,y=e.clientY-d.py;update(d.id,f=>constrain(d.type==="move"?{...f,x:d.frame.x+x,y:d.frame.y+y}:{...f,w:d.frame.w+x,h:d.frame.h+y},bounds))}
 function finish(){drag.current=null;setDragging(false)}
 function frameLoaded(id:ProgramId,element:HTMLIFrameElement){try{const path=element.contentWindow?.location.pathname;if(path==="/login"){window.location.replace("/login");return}if(path==="/workspace"){close(id);return}}catch{/* Navigation is restricted by the browser; never inspect a foreign frame. */}}
 const matches=programs.filter(p=>(p.name+" "+p.description).toLocaleLowerCase("da").includes(search.toLocaleLowerCase("da")));
 return <div className="health-os"><div className="os-top"><span>Funktion360 Health <small>Enterprise Simulation Environment</small></span><span className="os-warning">SIMULATION · FIKTIVE DATA</span></div>
 <div className="os-stage" ref={stage} onClick={()=>{setStart(false);setContext(null)}}>
  <div className="os-wallpaper"><div className="os-wordmark"><strong>Funktion360<span>Health</span></strong><div>Integrated healthcare workstation</div><small>Desktop Experience · v0.18</small></div></div>
  <div className="os-shortcuts" aria-label="Programgenveje">{programs.map(p=><button key={p.id} className="os-shortcut" onClick={e=>{e.stopPropagation();open(p.id)}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();setContext(p.id);setStart(false)}}><ProgramIcon program={p}/><span>{p.name}</span></button>)}</div>
  {context&&<div className="os-context" onClick={e=>e.stopPropagation()}><strong>{programs.find(p=>p.id===context)?.name}</strong><button onClick={()=>open(context)}>Åbn</button><button onClick={()=>{const p=programs.find(p=>p.id===context);if(p)window.location.assign(p.path)}}>Åbn på hele siden</button><button onClick={()=>setContext(null)}>Luk menu</button></div>}
  {frames.map(f=>{const p=programs.find(p=>p.id===f.id)!;const max=f.maximized||compact;const active=top?.id===f.id;
   return <section key={f.id} hidden={f.minimized} className={"os-window "+(active?"os-active":"os-inactive")+(max?" os-max":"")} style={{left:max?0:f.x,top:max?0:f.y,width:max?"100%":f.w,height:max?"100%":f.h,zIndex:f.z}} onPointerDown={()=>focus(f.id)} aria-label={p.name}>
    <header className="os-caption" onDoubleClick={()=>toggleMax(f.id)}><div className="os-drag" onPointerDown={e=>begin(e,f,"move")} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}><ProgramIcon program={p} size={19}/><span>{p.name} – Funktion360 Health</span></div><div className="os-window-actions"><button title="Minimér" aria-label={"Minimér "+p.name} onClick={()=>minimize(f.id)}>—</button><button title={max?"Gendan":"Maksimér"} aria-label={max?"Gendan vindue":"Maksimér vindue"} disabled={compact} onClick={()=>toggleMax(f.id)}>{max?"❐":"□"}</button><button className="os-close" title="Luk vindue" aria-label={"Luk "+p.name} onClick={()=>close(f.id)}>×</button></div></header>
    <div className="os-window-menu"><button onClick={()=>{if(window.confirm("Genindlæs modulet? Ikke-gemte felter kan gå tabt."))update(f.id,x=>({...x,reload:x.reload+1}))}}>Genindlæs</button><a href={p.path} target="_top">Hele siden</a><span>SIM · {p.description}</span></div>
    <iframe key={f.reload} title={p.name} src={p.path} onFocus={()=>focus(f.id)} onLoad={e=>frameLoaded(f.id,e.currentTarget)} referrerPolicy="same-origin" style={{pointerEvents:dragging?"none":"auto"}}/>
    {!max&&<div className="os-resize" title="Træk for at ændre størrelse" onPointerDown={e=>begin(e,f,"resize")} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}/>}
   </section>
  })}
 </div>
 {notice&&<div className="os-notice" role="status">{notice}<button onClick={()=>setNotice("")} aria-label="Luk meddelelse">×</button></div>}
 {start&&<section className="os-startmenu" aria-label="Startmenu"><header><span className="os-usericon">✚</span><div><b>Simulationsadministrator</b><small>Funktion360 Health</small></div><button onClick={()=>setStart(false)} aria-label="Luk startmenu">×</button></header><div className="os-search"><input autoFocus placeholder="Søg efter programmer…" aria-label="Søg efter programmer" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="os-startlist">{matches.map(p=><button key={p.id} onClick={()=>open(p.id)}><ProgramIcon program={p} size={32}/><span><b>{p.name}</b><small>{p.description}</small></span></button>)}{!matches.length&&<p>Ingen programmer fundet.</p>}</div><footer><button onClick={showDesktop}>Vis skrivebord</button><a href="/logout" target="_top">Log af…</a></footer></section>}
 <footer className="os-taskbar"><button className="os-start" aria-expanded={start} onClick={()=>{setStart(v=>!v);setContext(null)}}><span className="os-startorb">✚</span>Start</button><button className="os-showdesktop" title="Vis skrivebord" aria-label="Vis skrivebord" onClick={showDesktop}>▱</button><div className="os-tasks" aria-label="Åbne programmer">{frames.map(f=>{const p=programs.find(p=>p.id===f.id)!;return <button key={f.id} title={p.name} className={top?.id===f.id?"current":""} onClick={()=>task(f.id)}><ProgramIcon program={p} size={22}/><span>{p.name}</span></button>})}</div><div className="os-tray"><span className="os-tray-label">SIM</span><span aria-label="Dansk lokaltid">{clock||"–:–"}</span><a href="/logout" target="_top" title="Log af">↪</a></div></footer>
 </div>
}
