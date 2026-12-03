"use server";
import {mutateSystem} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function systemAction(form:FormData){let result="saved";try{if(form.get("confirmed")!=="yes")throw new Error("Confirmation");await mutateSystem(form.get("mail")==="on",String(form.get("mode")??""));}catch{result="error";}revalidatePath("/system");revalidatePath("/mail");redirect("/system?result="+result);}
