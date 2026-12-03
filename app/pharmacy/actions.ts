"use server";
import {mutatePharmacy} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function pharmacyAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const patient=get("patient"),unit=get("unit"),kind=get("kind");let result="saved";
 try{if(get("confirmed")!=="yes"||!["dispense","order","receive"].includes(kind))throw new Error("Invalid input");
 await mutatePharmacy({kind,patient,unit,rx:get("rx"),code:get("code"),quantity:Number(get("quantity")),purchase:get("purchase"),payment:get("payment")});
 }catch{result="error";}
 revalidatePath("/pharmacy");revalidatePath("/medication");revalidatePath("/");
 redirect("/pharmacy?result="+result+"&patient="+encodeURIComponent(patient)+"&unit="+encodeURIComponent(unit));
}
