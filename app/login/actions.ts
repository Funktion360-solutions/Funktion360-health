"use server";
import {beginLogin,endSession} from "../lib/access";
import {redirect} from "next/navigation";
export async function login(form:FormData){const u=form.get("username"),p=form.get("password");let target:string|null=null;try{if(typeof u==="string"&&typeof p==="string")target=await beginLogin(u,p);}catch{}if(!target){await new Promise(r=>setTimeout(r,700));redirect("/login?error=1");}redirect(target==="/"?"/workspace":target);}
export async function logout(){await endSession();redirect("/login");}
