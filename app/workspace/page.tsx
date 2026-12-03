import {redirect} from "next/navigation";
import {getWorkspaceSnapshot} from "../lib/access";
import WorkspaceShell from "./shell";
export const dynamic="force-dynamic";
export default async function Workspace(){let data;try{data=await getWorkspaceSnapshot()}catch{return <main className="login-shell"><section className="login-window"><div className="titlebar">Funktion360 Health</div><div className="dialogbody">Adgangskontrol kunne ikke verificeres. <a href="/login">Log ind igen</a></div></section></main>}if(!data)redirect("/login");if(data.role!=="owner"||!data.status)redirect("/employee");return <WorkspaceShell initialPatients={data.patients} initialStatus={data.status}/>}