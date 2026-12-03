"use server";
import {mutateAdmin} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function adminAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 let result="saved";
 try{if(get("confirmed")!=="yes")throw new Error("Confirmation required");await mutateAdmin({kind:get("kind"),staff:get("staff"),username:get("username"),password:get("password"),patient:get("patient"),grant:get("grant"),session:get("session"),unit:get("unit"),profession:get("profession")});}catch{result="error";}
 revalidatePath("/admin");redirect("/admin?result="+result);
}
