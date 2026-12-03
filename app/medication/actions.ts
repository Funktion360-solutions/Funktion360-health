"use server";
import {mutateMedication} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function medicationAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const patient=get("patient"),kind=get("kind");const valid=/^SIM-[0-9]{6,12}$/.test(patient);let result="saved";
 try{if(!valid||get("confirmed")!=="yes"||!["create","pause","resume","stop","issue","renew","cancel"].includes(kind))throw new Error("Invalid input");
 await mutateMedication({kind,patient,order:get("order"),product:get("product"),unit:get("unit"),schedule:get("schedule"),prescription:get("prescription")});
 }catch{result="error";}
 revalidatePath("/medication");revalidatePath("/");
 redirect("/medication?result="+result+(valid?"&patient="+encodeURIComponent(patient):""));
}
