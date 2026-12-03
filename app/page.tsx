import Desktop from "./desktop";
import { getAuthorizedData } from "./lib/access";
import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function Page(){
 let data;
 try { data=await getAuthorizedData(); } catch { return <main className="login-shell"><section className="login-window"><div className="titlebar">Funktion360 Health – Systembesked</div><div className="dialogbody"><h2>Databasen kunne ikke læses</h2><p>Adgangskontrol eller databaseforbindelse kunne ikke verificeres. Ingen patientdata er vist.</p><a href="/">Prøv igen</a> · <a href="/logout">Log ud</a></div></section></main>; }
 if(!data)redirect("/login");
 return <Desktop initial={data.patients} organizations={data.organizations} role={data.role} staff={data.staff} audit={data.audit}/>;
}
