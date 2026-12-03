import {redirect} from "next/navigation";
import {getWorkspaceRole} from "../lib/access";
import WorkspaceShell from "./shell";
export const dynamic="force-dynamic";
export default async function Workspace(){let role;try{role=await getWorkspaceRole()}catch{return <main className="login-shell"><section className="login-window"><div className="titlebar">Funktion360 Health</div><div className="dialogbody">Adgangskontrol kunne ikke verificeres. <a href="/login">Log ind igen</a></div></section></main>}if(!role)redirect("/login");if(role!=="owner")redirect("/employee");return <WorkspaceShell/>}
