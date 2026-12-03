import Desktop from "../../desktop";
const units=[{id:"demo1",name:"Birkely Demoklinik",kind:"practice",unitId:"demo-consult",unitName:"Konsultation"},{id:"demo2",name:"Nordby Demolab",kind:"laboratory",unitId:"demo-lab",unitName:"Prøvemodtagelse"},{id:"demo3",name:"Nordby Simulationshospital",kind:"hospital",unitId:"demo-ward",unitName:"Medicinsk afdeling A"}];
const patients=Array.from({length:62},(_,i)=>({id:"SIM-"+String(i+1).padStart(6,"0"),name:"Testpatient "+(["Alfa","Beta","Gamma","Delta","Epsilon"][i]??String(i+1)),age:35+i%46,status:i===5?"Inaktiv":"Aktiv"}));
const notes=[{id:"demo-note-1",organization:units[1].name,unit:units[1].unitName,unitId:units[1].unitId,recorded:"03-12-2026 10:15",body:"SIM-laboratoriesvar registreret og godkendt. Fiktiv analyse Alfa. Ingen klinisk betydning."},{id:"demo-note-2",organization:units[0].name,unit:units[0].unitName,unitId:units[0].unitId,recorded:"03-12-2026 08:40",body:"Fiktivt konsultationsnotat. Testforløb oprettet til afprøvning af journalens arbejdsgang.\n\nOpfølgning: SIM-arbejdsopgave registreret."},{id:"demo-note-3",organization:units[2].name,unit:units[2].unitName,unitId:units[2].unitId,recorded:"02-12-2026 14:30",body:"SIM-hospital: fiktivt journalnotat vedrørende et afsluttet simulationsforløb."}];
export default async function Preview({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const q=await searchParams;const str=(key:string)=>typeof q[key]==="string"?q[key] as string:"";
 const search=str("search").slice(0,100),inactive=str("inactive")==="1",id=q.patient===undefined?"SIM-000001":str("patient"),note=str("note").slice(0,200),unit=str("unit");
 const current=patients.find(p=>p.id===id)??null;
 const filtered=patients.filter(p=>(inactive||p.status==="Aktiv")&&(p.name+" "+p.id).toLowerCase().includes(search.toLowerCase()));
 const n=Number(str("page"));const page=Number.isSafeInteger(n)&&n>0?Math.min(n,Math.max(1,Math.ceil(filtered.length/50))):1;
 const all=current?.id==="SIM-000001"?notes:[];const journal=all.filter(n=>(!unit||n.unitId===unit)&&(n.body+" "+n.organization+" "+n.unit).toLowerCase().includes(note.toLowerCase()));
 return <Desktop demo data={{role:"layoutpreview",patients:filtered.slice((page-1)*50,page*50),current,missing:Boolean(id&&!current),total:filtered.length,page,search,inactive,units,note,unit,journal,journalTotal:journal.length,allNotes:all.length,journalPage:1}}/>;
}
