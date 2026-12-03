"use server";
import {mutatePractice} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function practiceAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const kind=get("kind"),day=get("viewDay");const safeDay=/^\d{4}-\d{2}-\d{2}$/.test(day)?day:"";
 let result="saved";
 try{if(get("confirmed")!=="yes"||!["book","arrive","start","complete","cancel"].includes(kind))throw new Error("Invalid input");
 await mutatePractice({kind,id:get("id"),patient:get("patient"),unit:get("unit"),day:get("day"),time:get("time"),duration:Number(get("duration")),reason:get("reason"),body:get("body")});
 }catch(e){result=e instanceof Error&&e.message==="Overlap"?"overlap":"error";}
 revalidatePath("/practice");revalidatePath("/");
 redirect("/practice?result="+result+(safeDay?"&day="+safeDay:""));
}
