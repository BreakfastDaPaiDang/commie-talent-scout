import {api,ApiError,sessionCheckEvent,type Member} from './api';

export async function loginAndConfirm(username:FormDataEntryValue|null,password:FormDataEntryValue|null):Promise<Member>{
 const login=await api<{member:Member}>('/auth/login',{username,password});
 // Verify the identity returned on a separate request before mounting any account-specific view.
 const current=await api<{member:Member}>('/auth/me').catch(error=>{
  if(error instanceof ApiError&&error.status===401){
   throw new Error('密码验证通过，但未能保持登录。请允许本站使用 Cookie，或用系统浏览器打开。');
  }
  throw new Error('密码验证通过，暂时无法确认登录状态。请刷新页面。');
 });
 if(current.member.id!==login.member.id)throw new Error('登录账号已变化，请刷新页面后核对账号。');
 return current.member;
}

// Re-check restored pages without letting an old request overwrite a newer login.
export function watchSession(onResult:(member:Member|null,restored:boolean)=>void){
 let stopped=false,sequence=0,lastCheck=0,checkingFailure=false;
 async function check(restored:boolean,failedRequest=false){
  if(!failedRequest&&(document.visibilityState==='hidden'||(!restored&&Date.now()-lastCheck<1000)))return;
  lastCheck=Date.now();const current=++sequence;
  try{
   let member:Member|null;
   try{member=(await api<{member:Member}>('/auth/me')).member;}
   catch(error){if(error instanceof ApiError&&error.status===401)member=null;else throw error;}
   if(!stopped&&current===sequence)onResult(member,restored);
  }catch{/* A transport failure does not prove that a session has expired. */}
 }
 const shown=(event:PageTransitionEvent)=>{if(event.persisted)void check(true);};
 const visible=()=>{if(document.visibilityState==='visible')void check(false);};
 const verify=()=>{
  if(checkingFailure)return;
  checkingFailure=true;
  void check(false,true).finally(()=>{checkingFailure=false;});
 };
 window.addEventListener(sessionCheckEvent,verify);
 window.addEventListener('pageshow',shown);document.addEventListener('visibilitychange',visible);
 return()=>{stopped=true;sequence++;window.removeEventListener(sessionCheckEvent,verify);window.removeEventListener('pageshow',shown);document.removeEventListener('visibilitychange',visible);};
}
