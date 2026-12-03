"use client";
import {useState} from "react";

type Patient = {id:string; name:string; age:number; context:string; status:string; notes:string[]};
const initial: Patient[] = [
 {id:"SIM-000001",name:"Testpatient Alfa",age:67,context:"Medicinsk afdeling A",status:"Indlagt",notes:["Demoforløb oprettet. Afventer simuleret stuegang."]},
 {id:"SIM-000002",name:"Testpatient Beta",age:42,context:"Birkely Lægehus (fiktivt)",status:"Ambulant",notes:["Planlagt konsultation i simulationsmiljøet."]},
 {id:"SIM-000003",name:"Testpatient Gamma",age:81,context:"Omsorg Team Øst",status:"Aktivt forløb",notes:["Planlagt besøg. Alle oplysninger er syntetiske."]}
];
const modules = [
 ["Health Core","✚","Central patientjournal"],["Hospital","▦","Indlæggelse og sengeafsnit"],["Lægepraksis","♟","Konsultation og booking"],["Medicinkort","℞","Ordinationer og recepter"],["Laboratorie","⚗","Rekvisitioner og analysesvar"],["RIS/PACS","▧","Billeddiagnostik"],["Akutmodtagelse","✚","Triage og patientflow"],["Apotek","✚","Receptekspedition"],["Omsorg","⌂","Besøg og ydelser"],["Administration","⚙","Organisationer og brugere"],["Systemcenter","▤","Integrationer og drift"]
] as const;
const tabs=["Overblik","Journal","Medicinkort","Prøver og svar","Forløb","Dokumenter"] as const;
type Tab = typeof tabs[number];
function Panel({title,children}:{title:string;children:React.ReactNode}) {
 return <section className="panel"><h2>{title}</h2><div className="panel-body">{children}</div></section>;
}
export default function Page(){
 const [patients,setPatients]=useState(initial);
 const [selected,setSelected]=useState(initial[0].id);
 const [search,setSearch]=useState("");
 const [module,setModule]=useState<string>("Health Core");
 const [tab,setTab]=useState<Tab>("Overblik");
 const [dialog,setDialog]=useState<"note"|"patient"|null>(null);
 const [draft,setDraft]=useState("");
 const [message,setMessage]=useState("Klar");
 const current=patients.find(p=>p.id===selected) || patients[0];
 const filtered=patients.filter(p=>(p.name+" "+p.id).toLowerCase().includes(search.toLowerCase()));
 function open(kind:"note"|"patient"){setDraft("");setDialog(kind)}
 function save(){
  if(!draft.trim())return;
  if(dialog==="note"){setPatients(old=>old.map(p=>p.id===current.id?{...p,notes:[draft.trim(),...p.notes]}:p));setTab("Journal");setMessage("Demonotat registreret");}
  else {const id="SIM-"+String(patients.length+1).padStart(6,"0");setPatients(old=>[...old,{id,name:"Testpatient "+draft.trim(),age:0,context:"Simulationsmiljø",status:"Oprettet",notes:[]}]);setSelected(id);setSearch("");setMessage("Testpatient oprettet");}
  setDialog(null);
 }
 return <div className="desktop">
  <header className="titlebar"><span>✚ &nbsp; Funktion360 Health – {module} (v0.3.0)</span><span className="window-caption">SIMULATION</span></header>
  <div className="menubar" aria-label="Systemmenu"><button onClick={()=>open("patient")}>Filer</button><button onClick={()=>open("note")}>Journal</button><button onClick={()=>setTab("Overblik")}>Vis</button><button onClick={()=>setModule("Administration")}>Administration</button><button onClick={()=>setModule("Systemcenter")}>System</button></div>
  <div className="toolbar">
   {[["♟","Ny patient",()=>open("patient")],["⌕","Søg patient",()=>document.getElementById("patient-search")?.focus()],["▤","Journal",()=>setTab("Journal")],["✎","Nyt notat",()=>open("note")],["℞","Medicinkort",()=>{setModule("Medicinkort");setTab("Medicinkort")}],["⚗","Laboratorie",()=>{setModule("Laboratorie");setTab("Prøver og svar")}],["⚙","Systemcenter",()=>setModule("Systemcenter")]].map(([icon,label,action])=><button key={String(label)} onClick={action as ()=>void}><span className="toolicon">{String(icon)}</span>{String(label)}</button>)}
   <div className="brand"><b>✚ Funktion360 Health</b><small>Integreret sundhedsplatform</small></div>
  </div>
  <div className="workspace">
   <nav className="sidebar"><div className="sidehead">Funktion360 Health</div><div className="sidegroup">Min arbejdsplads</div>
    {modules.map(([name,icon,desc])=><button title={desc} key={name} className={module===name?"active":""} onClick={()=>{setModule(name);setTab(name==="Medicinkort"?"Medicinkort":name==="Laboratorie"?"Prøver og svar":"Overblik");}}><span>{icon}</span>{name}</button>)}
    <div className="sidegroup">Miljø</div><p>Kun syntetiske data<br/>Ingen ekstern integration</p>
   </nav>
   <main className="main">
    <div className="module-heading">{module} <span> / {modules.find(m=>m[0]===module)?.[2]}</span></div>
    <div className="patient-strip"><div className="avatar">♟</div><div><h1>{current.name}</h1><b>{current.id}</b> {current.age>0&&" · "+current.age+" år"}</div><div className="patient-context">{current.context}<br/><b>● {current.status}</b></div><div className="demo-banner">FIKTIVE DATA<br/><small>Ikke til klinisk brug</small></div></div>
    <div className="tabs" role="tablist">{tabs.map(t=><button key={t} role="tab" aria-selected={tab===t} className={tab===t?"selected":""} onClick={()=>setTab(t)}>{t}</button>)}</div>
    <div className="content-grid">
     <Panel title="Patientoversigt"><label htmlFor="patient-search">Søg på navn eller patient-ID</label><input id="patient-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Søg..." /><table><thead><tr><th>Patient-ID</th><th>Navn</th><th>Status</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id} className={p.id===selected?"selected-row":""}><td><button className="textlink" onClick={()=>setSelected(p.id)}>{p.id}</button></td><td>{p.name}</td><td>{p.status}</td></tr>)}</tbody></table><button className="classic" onClick={()=>open("patient")}>Ny testpatient…</button></Panel>
     <Panel title={tab==="Overblik"?"Aktuelt patientforløb":tab}>
      {tab==="Overblik"?<><dl><dt>Patient</dt><dd>{current.name}</dd><dt>Organisatorisk enhed</dt><dd>{current.context}</dd><dt>Status</dt><dd>{current.status}</dd><dt>Journalnotater</dt><dd>{current.notes.length}</dd></dl><button className="classic" onClick={()=>setTab("Journal")}>Åbn journal</button></>:tab==="Journal"?<><table><thead><tr><th>Type</th><th>Notat</th></tr></thead><tbody>{current.notes.map((n,i)=><tr key={i}><td>Demonotat</td><td>{n}</td></tr>)}</tbody></table><button className="classic" onClick={()=>open("note")}>Nyt notat…</button></>:<><p>Arbejdsområdet {tab.toLowerCase()} er klargjort til næste udviklingstrin.</p><p className="muted">Ingen klinisk logik eller databaseintegration aktiveret.</p></>}
     </Panel>
     <Panel title="Seneste journalnotater"><table><thead><tr><th>Type</th><th>Indhold</th></tr></thead><tbody>{current.notes.slice(0,4).map((n,i)=><tr key={i}><td>Demo</td><td>{n}</td></tr>)}</tbody></table><button className="classic" onClick={()=>open("note")}>✎ Nyt notat</button></Panel>
     <Panel title="Systemstatus"><dl><dt>Applikation</dt><dd className="green">● Lokal demo</dd><dt>PostgreSQL</dt><dd>Ikke tilsluttet</dd><dt>Patientregister</dt><dd>{patients.length} testpatienter</dd><dt>Adgangsstyring</dt><dd>Ikke implementeret</dd></dl></Panel>
    </div>
   </main>
   <aside className="rightbar"><Panel title="Dagens overblik"><dl><dt>Testpatienter</dt><dd>{patients.length}</dd><dt>Aktuelt modul</dt><dd>{module}</dd></dl></Panel><Panel title="Adviseringer"><p>ℹ Simulationsmiljø er aktivt.</p><p>⚠ Databaseforbindelse afventer.</p></Panel><Panel title="Udvikling"><p>Classic UI v0.3</p><p>Modulnavigation og lokal journalprototype.</p></Panel></aside>
  </div>
  <footer className="statusbar"><span>● {message}</span><span>Miljø: Simulation</span><span>Database: Ikke tilsluttet</span><span>v0.3.0</span></footer>
  {dialog&&<div className="overlay" onClick={()=>setDialog(null)}><form className="dialog" role="dialog" aria-modal="true" aria-label={dialog==="note"?"Nyt notat":"Ny testpatient"} onClick={e=>e.stopPropagation()} onSubmit={e=>{e.preventDefault();save()}}><div className="titlebar"><span>{dialog==="note"?"Nyt journalnotat":"Ny testpatient"}</span><button type="button" onClick={()=>setDialog(null)} aria-label="Luk">×</button></div><div className="dialogbody"><label htmlFor="draft">{dialog==="note"?"Fiktivt journalnotat":"Syntetisk kaldenavn (ikke et virkeligt navn)"}</label><textarea id="draft" autoFocus value={draft} onChange={e=>setDraft(e.target.value)} rows={dialog==="note"?6:2} required/><div className="dialogactions"><button type="button" className="classic" onClick={()=>setDialog(null)}>Annuller</button><button className="classic primary" type="submit">OK</button></div></div></form></div>}
 </div>
}
