import {logout} from "../login/actions";
export default function Logout(){return <main className="login-shell"><section className="login-window"><div className="titlebar">Funktion360 Health – Log af</div><div className="dialogbody"><p>Vil du afslutte din session?</p><form action={logout}><button className="classic primary">Log af</button> <a href="/">Annuller</a></form></div></section></main>}
