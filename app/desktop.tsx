"use client";
import {useState} from "react";
import {saveCore} from "./core-actions";

type Patient = {id:string; name:string; age:number; context:string; status:string; notes:{body:string;recorded:string;unit:string;organization:string}[]};

const modules = [
 ["Health Core","✚","Central patientjournal"],["Hospital","▦","Indlæggelse og sengeafsnit"],["Lægepraksis","♟","Konsultation og booking"],["Medicinkort","℞","Ordinationer og recepter"],["Laboratorie","⚗","Rekvisitioner og analysesvar"],["RIS/PACS","▧","Billeddiagnostik"],["Akutmodtagelse","✚","Triage og patientflow"],["Apotek","✚","Receptekspedition"],["Omsorg","⌂","Besøg og ydelser"],["Administration","⚙","Organisationer og brugere"],["Systemcenter","▤","Integrationer og drift"]
] as const;
const tabs=["Overblik","Journal","Medicinkort","Prøver og svar","Forløb","Dokumenter"] as const;
type Tab = typeof tabs[number];
function Panel({title,children}:{title:string;children:React.ReactNode}) {
 return <section className="panel"><h2>{title}</h2><div className="panel-body">{children}</div></section>;
}
type Unit={id:string;name:string;kind:string;unitId:string;unitName:string};
type Staff={name:string;profession:string;organization:string;active:boolean};
type Audit={action:string;patient:string;recorded:string;unit:string};
export default function Desktop({initialPatient,initial, organizations, role, staff, audit:initialAudit}:{initialPatient?:string;initial:Patient[];organizations:Unit[];role:string;staff:Staff[];audit:Audit[]}){
 const [unit,setUnit]=useState(organizations[0]?.unitId??"");
 const [audit,setAudit]=useState(initialAudit);
 const [age,setAge]=useState("40");
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [patients,setPatients]=useState(initial);
 const [selected,setSelected]=useState(initial.find(p=>p.id===initialPatient)?.id??initial[0]?.id??"");
 const [search,setSearch]=useState("");
 const [module,setModule]=useState<string>("Health Core");
 const [tab,setTab]=useState<Tab>("Overblik");
 const [dialog,setDialog]=useState<"note"|"patient"|null>(null);
 const [draft,setDraft]=useState("");
 const [message,setMessage]=useState("Klar");
 const current=patients.find(p=>p.id===selected) || patients[0];
 const filtered=patients.filter(p=>(p.name+" "+p.id).toLowerCase().includes(search.toLowerCase()));
 function open(kind:"note"|"patient"){setDraft("");setConfirmed(false);setError("");setDialog(kind)}
 async function save(){
  if(!dialog||busy||!confirmed)return;
  setBusy(true);setError("");
  try{
   const result=await saveCore({kind:dialog,patientNumber:current?.id??"",unitId:unit,age:Number(age),body:draft,confirmed});
   if(!result.ok){setError(result.message);return;}
   setPatients(result.data.patients);setAudit(result.data.audit);setSelected(result.patientNumber);setTab(dialog==="note"?"Journal":"Overblik");setSearch("");setMessage("Registrering gemt i PostgreSQL");setDialog(null);
  }catch{setError("Forbindelsen afbrudt. Genindlæs før et nyt forsøg.");}finally{setBusy(false);}
 }
 if(!current)return <main className="main"><h1>Ingen testpatienter</h1><a href="/logout">Log ud</a></main>;
 return <div className="desktop">
  <header className="titlebar"><span>✚ &nbsp; Funktion360 Health – {module} (v0.19.0)</span><span className="window-caption">SIMULATION · {role} · <a href="/logout" style={{color:"white"}}>Log ud</a></span></header>
  <div className="menubar" aria-label="Systemmenu"><a href="/workspace" target="_top" style={{padding:"5px 10px",color:"#18324f"}}>Skrivebord</a><button onClick={()=>open("patient")}>Filer</button><button onClick={()=>open("note")}>Journal</button><button onClick={()=>setTab("Overblik")}>Vis</button><button onClick={()=>window.location.assign("/admin")}>Administration</button><button onClick={()=>setModule("Systemcenter")}>System</button></div>
  <div className="toolbar">
   {[["♟","Ny patient",()=>open("patient")],["⌕","Søg patient",()=>document.getElementById("patient-search")?.focus()],["▤","Journal",()=>setTab("Journal")],["✎","Nyt notat",()=>open("note")],["℞","Medicinkort",()=>window.location.assign("/medication?patient="+encodeURIComponent(current.id))],["⚗","Laboratorie",()=>window.location.assign("/laboratory?patient="+encodeURIComponent(current.id))],["⚙","Systemcenter",()=>setModule("Systemcenter")]].map(([icon,label,action])=><button key={String(label)} onClick={action as ()=>void}><span className="toolicon">{String(icon)}</span>{String(label)}</button>)}
   <div className="brand"><b>✚ Funktion360 Health</b><small>Integreret sundhedsplatform</small></div>
  </div>
  <div className="workspace">
   <nav className="sidebar"><div className="sidehead">Funktion360 Health</div><div className="sidegroup">Min arbejdsplads</div><div className="unit-picker"><label htmlFor="unit">Organisation / afdeling</label><select id="unit" value={unit} onChange={e=>setUnit(e.target.value)}>{organizations.map(o=><option key={o.unitId} value={o.unitId}>{o.name} — {o.unitName}</option>)}</select></div>
    {modules.map(([name,icon,desc])=><button title={desc} key={name} className={module===name?"active":""} onClick={()=>{if(name==="Lægepraksis"){window.location.assign("/practice");return;}if(name==="Medicinkort"){window.location.assign("/medication?patient="+encodeURIComponent(current.id));return;}if(name==="Apotek"){window.location.assign("/pharmacy?patient="+encodeURIComponent(current.id));return;}if(name==="Hospital"){window.location.assign("/hospital");return;}if(name==="Akutmodtagelse"){window.location.assign("/emergency");return;}if(name==="Laboratorie"){window.location.assign("/laboratory?patient="+encodeURIComponent(current.id));return;}if(name==="RIS/PACS"){window.location.assign("/radiology?patient="+encodeURIComponent(current.id));return;}if(name==="Omsorg"){window.location.assign("/homecare?patient="+encodeURIComponent(current.id));return;}if(name==="Administration"){window.location.assign("/admin");return;}setModule(name);setTab("Overblik");}}><span>{icon}</span>{name}</button>)}
    <div className="sidegroup">Miljø</div><p>Kun syntetiske data<br/>Ingen ekstern integration</p>
   </nav>
   <main className="main">
    <div className="module-heading">{module} <span> / {modules.find(m=>m[0]===module)?.[2]}</span></div>
    <div className="patient-strip"><div className="avatar">♟</div><div><h1>{current.name}</h1><b>{current.id}</b> {current.age>0&&" · "+current.age+" år"}</div><div className="patient-context">{current.context}<br/><b>● {current.status}</b></div><div className="demo-banner">FIKTIVE DATA<br/><small>Ikke til klinisk brug</small></div></div>
    <div className="tabs" role="tablist">{tabs.map(t=><button key={t} role="tab" aria-selected={tab===t} className={tab===t?"selected":""} onClick={()=>{if(t==="Medicinkort"){window.location.assign("/medication?patient="+encodeURIComponent(current.id));return;}if(t==="Prøver og svar"){window.location.assign("/laboratory?patient="+encodeURIComponent(current.id));return;}setTab(t);}}>{t}</button>)}</div>
    <div className="content-grid">{module==="Administration"&&<Panel title="Medarbejderoversigt"><table><thead><tr><th>Medarbejder</th><th>Fagrolle</th><th>Organisation</th><th>Status</th></tr></thead><tbody>{staff.map(s=><tr key={s.name}><td>{s.name}</td><td>{s.profession}</td><td>{s.organization}</td><td>{s.active?"Aktiv":"Inaktiv"}</td></tr>)}</tbody></table><p>Læsning; redigering følger.</p></Panel>}{module==="Systemcenter"&&<Panel title="Revisionslog – seneste 100 ændringer"><p><a href="/integration">Åbn integrationsmotor / meddelelsescentral</a></p><p><a href="/simulation">Åbn simulationskontrol</a></p><table><thead><tr><th>Handling</th><th>Patient</th><th>Afdeling</th><th>Tid</th></tr></thead><tbody>{audit.map((a,i)=><tr key={i}><td>{a.action}</td><td>{a.patient}</td><td>{a.unit}</td><td>{a.recorded}</td></tr>)}</tbody></table></Panel>}
     <Panel title="Patientoversigt"><label htmlFor="patient-search">Søg på navn eller patient-ID</label><input id="patient-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Søg..." /><table><thead><tr><th>Patient-ID</th><th>Navn</th><th>Status</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id} className={p.id===selected?"selected-row":""}><td><button className="textlink" onClick={()=>setSelected(p.id)}>{p.id}</button></td><td>{p.name}</td><td>{p.status}</td></tr>)}</tbody></table><button className="classic" onClick={()=>open("patient")}>Ny testpatient…</button></Panel>
     <Panel title={tab==="Overblik"?"Aktuelt patientforløb":tab}>
      {tab==="Overblik"?<><dl><dt>Patient</dt><dd>{current.name}</dd><dt>Organisatorisk enhed</dt><dd>{current.context}</dd><dt>Status</dt><dd>{current.status}</dd><dt>Journalnotater</dt><dd>{current.notes.length}</dd></dl><button className="classic" onClick={()=>setTab("Journal")}>Åbn journal</button></>:tab==="Journal"?<><table><thead><tr><th>Type</th><th>Notat</th></tr></thead><tbody>{current.notes.map((n,i)=><tr key={i}><td>Demonotat</td><td>{n.body}<small className="note-meta">{n.organization} · {n.unit} · {n.recorded}</small></td></tr>)}</tbody></table><button className="classic" onClick={()=>open("note")}>Nyt notat…</button></>:<><p>Arbejdsområdet {tab.toLowerCase()} er klargjort til næste udviklingstrin.</p><p className="muted">Fagmodulet er endnu ikke implementeret.</p></>}
     </Panel>
     <Panel title="Seneste journalnotater"><table><thead><tr><th>Type</th><th>Indhold</th></tr></thead><tbody>{current.notes.slice(0,4).map((n,i)=><tr key={i}><td>Demo</td><td>{n.body}<small className="note-meta">{n.organization} · {n.unit} · {n.recorded}</small></td></tr>)}</tbody></table><button className="classic" onClick={()=>open("note")}>✎ Nyt notat</button></Panel>
     <Panel title="Systemstatus"><dl><dt>Applikation</dt><dd className="green">● Autoriseret simulation</dd><dt>PostgreSQL</dt><dd>Tilsluttet</dd><dt>Patientregister</dt><dd>{patients.length} testpatienter</dd><dt>Adgangsstyring</dt><dd>Administrator-session</dd></dl></Panel>
    </div>
   </main>
   <aside className="rightbar"><Panel title="Dagens overblik"><dl><dt>Testpatienter</dt><dd>{patients.length}</dd><dt>Aktuelt modul</dt><dd>{module}</dd></dl></Panel><Panel title="Organisationer">{organizations.map(o=><p key={o.unitId}>{o.name} · {o.unitName}</p>)}</Panel><Panel title="Adviseringer"><p>ℹ Simulationsmiljø er aktivt.</p><p>ℹ Journal og patientoprettelse gemmes permanent.</p></Panel><Panel title="Udvikling"><p>Classic UI v0.19</p><p>Patientregister, journal og revisionslog fra PostgreSQL.</p></Panel></aside>
  </div>
  <footer className="statusbar"><span>● {message}</span><span>Miljø: Simulation</span><span>Database: Tilsluttet</span><span>v0.19.0</span></footer>
  {dialog&&<div className="overlay" onClick={()=>{if(!busy)setDialog(null)}}><form className="dialog" role="dialog" aria-modal="true" aria-label={dialog==="note"?"Nyt notat":"Ny testpatient"} onClick={e=>e.stopPropagation()} onSubmit={e=>{e.preventDefault();save()}}><div className="titlebar"><span>{dialog==="note"?"Nyt journalnotat":"Ny testpatient"}</span><button type="button" disabled={busy} onClick={()=>setDialog(null)} aria-label="Luk">×</button></div><div className="dialogbody"><p>Afdeling: {organizations.find(o=>o.unitId===unit)?.unitName}</p>{dialog==="note"?<><label htmlFor="draft">Fiktivt journalnotat</label><textarea id="draft" autoFocus value={draft} onChange={e=>setDraft(e.target.value)} rows={6} maxLength={4000} required disabled={busy}/></>:<><label htmlFor="age">Fiktiv alder (0–120)</label><input id="age" type="number" min={0} max={120} required value={age} onChange={e=>setAge(e.target.value)} disabled={busy}/><p>Navn og SIM-patientnummer genereres automatisk.</p></>}<label className="confirm-synthetic"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required disabled={busy}/> Jeg bekræfter, at alle oplysninger er fiktive.</label>{error&&<p role="alert" style={{color:"#a30000"}}>{error}</p>}<div className="dialogactions"><button type="button" className="classic" disabled={busy} onClick={()=>setDialog(null)}>Annuller</button><button className="classic primary" type="submit" disabled={busy||!confirmed||!unit}>{busy?"Gemmer…":"Gem"}</button></div></div></form></div>}
 </div>
}
