import Desktop from "./desktop";
import {getCoreWorkbench} from "./lib/access";
import {redirect} from "next/navigation";
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const q=await searchParams;
 const value=(k:string)=>typeof q[k]==="string"?q[k] as string:"";
 const pageNumber=(k:string)=>{const n=Number(value(k));return Number.isSafeInteger(n)&&n>=1?Math.min(n,1000000):1;};
 let data;try{data=await getCoreWorkbench({patient:value("patient"),search:value("search"),inactive:value("inactive")==="1",page:pageNumber("page"),note:value("note"),unit:value("unit"),journalPage:pageNumber("jp")});}catch{return <main className="login-shell"><section className="login-window"><div className="titlebar">Funktion360 Health – Systembesked</div><div className="dialogbody"><h2>Patientregisteret kunne ikke læses</h2><p>Adgangskontrol eller databaseforbindelse kunne ikke verificeres. Ingen patientdata er vist.</p><a href="/">Prøv igen</a> · <a href="/logout">Log af</a></div></section></main>;}
 if(!data)redirect("/login");return <Desktop data={data}/>;
}
