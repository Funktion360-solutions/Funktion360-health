"use server";
import { matches,beginSession,endSession } from "../lib/access";
import { redirect } from "next/navigation";
export async function login(form:FormData){const p=form.get("password");if(typeof p!=="string"||!matches(p)){await new Promise(r=>setTimeout(r,700));redirect("/login?error=1");}await beginSession();redirect("/");}
export async function logout(){await endSession();redirect("/login");}
