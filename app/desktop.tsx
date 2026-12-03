"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {saveCore} from "./core-actions";
type Patient={id:string;name:string;age:number;context:string;status:string;notes:{body:string;recorded:string;unit:string;organization:string}[]};
type Unit={id:string;name:string;kind:string;unitId:string;unitName:string};
type Staff={name:string;profession:string;organization:string;active:boolean};
type Audit={action:string;patient:string;recorded:string;unit:string};
type Editor={kind:"patient"|"note";patientId:string;unitId:string;body:string;age:string;confirmed:boolean};
const links=[["Medicinkort","/medication",true],["Laboratorie","/laboratory",true],["RIS/PACS","/radiology",true],["Apotek","/pharmacy",true],["Omsorg","/homecare",true],["Lægepraksis","/practice",false],["Hospital","/hospital",false],["Akutmodtagelse","/emergency",false]] as const;
function stamp(value:string){const d=new Date(value);return Number.isNaN(d.valueOf())?value:new Intl.DateTimeFormat("da-DK",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Copenhagen"}).format(d);}
export default function Desktop({initialPatient,initial,organizations,role}:{initialPatient?:string;initial:Patient[];organizations:Unit[];role:string;staff:Staff[];audit:Audit[]}){
 const [patients,setPatients]=useState(initial),[selected,setSelected]=useState(initialPatient??""),[search,setSearch]=useState(""),[showInactive,setShowInactive]=useState(false),[noteSearch,setNoteSearch]=useState(""),[noteUnit,setNoteUnit]=useState(""),[editor,setEditor]=useState<Editor|null>(null),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("Klar");
 const dialog=useRef<HTMLDialogElement>(null),searchRef=useRef<HTMLInputElement>(null),returnFocus=useRef<HTMLElement|null>(null);
 const current=patients.find(p=>p.id===selected);
 const visible=useMemo(()=>patients.filter(p=>(showInactive||p.status==="Aktiv")&&(p.name+" "+p.id).toLocaleLowerCase("da").includes(search.trim().toLocaleLowerCase("da"))),[patients,search,showInactive]);
 const units=Array.from(new Set(current?.notes.map(n=>n.organization+" / "+n.unit)??[])).sort();
 const notes=(current?.notes??[]).filter(n=>(!noteUnit||n.organization+" / "+n.unit===noteUnit)&&(!noteSearch.trim()||(n.body+" "+n.organization+" "+n.unit).toLocaleLowerCase("da").includes(noteSearch.trim().toLocaleLowerCase("da"))));
 useEffect(()=>{const el=dialog.current;if(editor&&el&&!el.open)el.showModal();if(!editor&&el?.open){el.close();returnFocus.current?.focus();}},[editor]);
 function select(id:string){setSelected(id);setNoteSearch("");setNoteUnit("");}
 function open(kind:Editor["kind"]){if(kind==="note"&&(!current||current.status!=="Aktiv"))return;returnFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setError("");setUncertain(false);setEditor({kind,patientId:current?.id??"",unitId:"",body:"",age:"40",confirmed:false});}
 function close(){if(!busy)setEditor(null);}
 function patch(p:Partial<Editor>){setEditor(e=>e?{...e,...p}:null);}
 async function save(){if(!editor||busy||uncertain||!editor.confirmed||!editor.unitId)return;setBusy(true);setError("");try{
 const r=await saveCore({kind:editor.kind,patientNumber:editor.patientId,unitId:editor.unitId,age:Number(editor.age),body:editor.body,confirmed:editor.confirmed});
 if(!r.ok){setError(r.message);if(r.message.includes("Registreringen er gemt"))setUncertain(true);return;}
 setPatients(r.data.patients);select(r.patientNumber);setShowInactive(false);setSearch("");setMessage("Registrering gemt");setEditor(null);
 }catch{setError("Forbindelsen blev afbrudt. Det er uvist, om registreringen er gemt. Genindlæs før et nyt forsøg.");setUncertain(true);}finally{setBusy(false);}}
 return <div className="desktop core-workbench">
 <header className="titlebar"><span>Funktion360 Health · Central journal</span><span className="window-caption">SIMULATION · {role} · <a href="/logout" style={{color:"white"}}>Log af</a></span></header>
 <nav className="core-menubar"><a href="/workspace" target="_top">Skrivebord</a><button onClick={()=>open("patient")}>Ny testpatient…</button><button onClick={()=>searchRef.current?.focus()}>Find patient</button><button disabled={!current||current.status!=="Aktiv"} onClick={()=>open("note")}>Nyt notat…</button><a href="/admin">Administration</a><a href="/system">System</a><a href="/">Genindlæs</a></nav>
 <div className="core-layout">
 <aside className="core-register" aria-label="Patientregister">
 <div className="core-panehead"><strong>Patientregister</strong><span>{visible.length} / {patients.length}</span></div>
 <div className="core-search"><label htmlFor="core-search">Find patient</label><input ref={searchRef} id="core-search" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="SIM-ID eller navn"/><label className="core-check"><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/> Vis også inaktive</label></div>
 <div className="core-patientlist">{visible.map(p=><button key={p.id} aria-pressed={p.id===selected} className={p.id===selected?"chosen":""} onClick={()=>select(p.id)}><span className="core-patienticon" aria-hidden="true">▣</span><span><b>{p.name}</b><small>{p.id} · {p.age} år</small></span><span className={"core-dot "+(p.status==="Aktiv"?"active":"inactive")} title={p.status} aria-label={p.status}/></button>)}{!visible.length&&<p className="core-empty">Ingen matchende testpatienter.</p>}</div>
 <div className="core-registerfoot"><button className="classic primary" onClick={()=>open("patient")}>+ Ny testpatient</button><small>Op til 500 registrerede patienter vises.</small></div>
 </aside>
 <main className="core-record">
 {current?<><header className="core-patientheader"><div><span className="core-eyebrow">VALGT TESTPATIENT</span><h1>{current.name}</h1><p><b>{current.id}</b> · {current.age} år · {current.status}</p></div><div className="core-sim">SIM · Fiktive data</div></header>
 <nav className="core-links" aria-label="Fagmoduler">{links.map(([name,path,context])=><a key={path} href={path+(context?"?patient="+encodeURIComponent(current.id):"")}>{name}{!context&&<small> ↗</small>}</a>)}</nav>
 <div className="core-journalbar"><div><h2>Journal</h2><small>{notes.length} af {current.notes.length} hentede notater</small></div><button className="classic primary" disabled={current.status!=="Aktiv"} onClick={()=>open("note")}>✎ Nyt notat</button></div>
 <div className="core-filters"><label>Søg i notater<input type="search" value={noteSearch} onChange={e=>setNoteSearch(e.target.value)} placeholder="Tekst eller afdeling"/></label><label>Organisation / afdeling<select value={noteUnit} onChange={e=>setNoteUnit(e.target.value)}><option value="">Alle afdelinger</option>{units.map(u=><option key={u}>{u}</option>)}</select></label></div>
 <div className="core-timeline">{notes.map((n,i)=><article key={i} className="core-note"><header><b>{n.organization} · {n.unit}</b><time>{stamp(n.recorded)}</time></header><div>{n.body}</div></article>)}{!notes.length&&<div className="core-empty"><h3>{current.notes.length?"Ingen notater matcher søgningen":"Ingen journalnotater hentet"}</h3><p>{current.notes.length?"Prøv en anden søgning eller afdeling.":"Opret et fiktivt journalnotat eller anvend et fagmodul."}</p></div>}</div><p className="core-limit">Visningen omfatter de senest hentede notater (maks. 2.000 på tværs af registeret). Den er ikke en komplet journaleksport.</p>
 </>:<div className="core-blank"><span aria-hidden="true">▤</span><h1>Vælg en testpatient</h1><p>Søg i patientregisteret til venstre, eller opret en ny testpatient.</p><button className="classic" onClick={()=>searchRef.current?.focus()}>Find patient</button></div>}
 </main></div>
 <footer className="statusbar"><span role="status">{message}</span><span>Kun simulation</span><span>{current?.id??"Ingen patient valgt"}</span><span>Health Core · Arbejdsflade</span></footer>
 <dialog ref={dialog} className="core-editor" onCancel={e=>{e.preventDefault();close()}}>
 {editor&&<form onSubmit={e=>{e.preventDefault();void save()}}><div className="titlebar"><span>{editor.kind==="note"?"Nyt journalnotat":"Ny testpatient"}</span><button type="button" className="core-close" disabled={busy} onClick={close} aria-label="Luk">×</button></div><div className="dialogbody">
 {editor.kind==="note"&&<div className="core-editorpatient"><b>{patients.find(p=>p.id===editor.patientId)?.name}</b><span>{editor.patientId}</span></div>}
 <label>Registrerende afdeling<select required value={editor.unitId} onChange={e=>patch({unitId:e.target.value})} disabled={busy||uncertain}><option value="">Vælg afdeling…</option>{organizations.map(o=><option key={o.unitId} value={o.unitId}>{o.name} / {o.unitName}</option>)}</select></label>
 {editor.kind==="note"?<label>Fiktivt journalnotat<textarea autoFocus required rows={10} maxLength={4000} value={editor.body} onChange={e=>patch({body:e.target.value})} disabled={busy||uncertain}/><small>{editor.body.length}/4000 tegn</small></label>:<label>Fiktiv alder<input type="number" min={0} max={120} required value={editor.age} onChange={e=>patch({age:e.target.value})} disabled={busy||uncertain}/><small>SIM-ID og navn genereres automatisk.</small></label>}
 <label className="core-check"><input type="checkbox" required checked={editor.confirmed} onChange={e=>patch({confirmed:e.target.checked})} disabled={busy||uncertain}/> Kun fiktive oplysninger.</label>{error&&<p className="core-error" role="alert">{error}</p>}
 <div className="dialogactions"><button type="button" className="classic" onClick={close} disabled={busy}>Luk</button>{uncertain?<button type="button" className="classic primary" onClick={()=>window.location.reload()}>Genindlæs</button>:<button className="classic primary" type="submit" disabled={busy||!editor.confirmed||!editor.unitId}>{busy?"Gemmer…":"Gem"}</button>}</div>
 </div></form>}
 </dialog>
 </div>
}
