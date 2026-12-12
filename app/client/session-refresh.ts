import {api,ApiError,sessionCheckEvent,type Member} from './api';

type SessionOptions={retryUnauthorized?:boolean;isCurrent?:()=>boolean};

// Retry only the read-only session check. Login and other writes must run just once.
export async function readSession({retryUnauthorized=true,isCurrent=()=>true}:SessionOptions={}):Promise<Member>{
 const read=async()=>(await api<{member:Member}>('/auth/me')).member;
 try{return await read();}
 catch(error){
  const retry=error instanceof ApiError
   ? (retryUnauthorized&&error.status===401)||error.status>=500
   : error instanceof TypeError;
  if(!retry||!isCurrent())throw error;
  await new Promise(resolve=>setTimeout(resolve,200));
  if(!isCurrent())throw error;
  return read();
 }
}

export async function loginAndConfirm(username:FormDataEntryValue|null,password:FormDataEntryValue|null):Promise<Member>{
 const login=await api<{member:Member}>('/auth/login',{username,password});
 // Verify the identity returned on a separate request before mounting any account-specific view.
 const current=await readSession().catch(error=>{
  if(error instanceof ApiError&&error.status===401){
   throw new Error('密码验证通过，但未能保持登录。请允许本站使用 Cookie，或用系统浏览器打开。');
  }
  throw new Error('密码验证通过，暂时无法确认登录状态。请刷新页面。');
 });
 if(current.id!==login.member.id)throw new Error('登录账号已变化，请刷新页面后核对账号。');
 return current;
}

// Re-check restored pages without letting an old request overwrite a newer login.
export function watchSession(onResult:(member:Member|null,restored:boolean)=>void,signedIn=true){
 let stopped=false,sequence=0,lastCheck=0,checkingFailure=false;
 async function check(restored:boolean,failedRequest=false){
  if(!failedRequest&&(document.visibilityState==='hidden'||(!restored&&Date.now()-lastCheck<1000)))return;
  lastCheck=Date.now();const current=++sequence;
  const isCurrent=()=>!stopped&&current===sequence;
  try{
   let member:Member|null;
   try{member=await readSession({retryUnauthorized:signedIn,isCurrent});}
   catch(error){if(error instanceof ApiError&&error.status===401)member=null;else throw error;}
   if(isCurrent())onResult(member,restored);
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
