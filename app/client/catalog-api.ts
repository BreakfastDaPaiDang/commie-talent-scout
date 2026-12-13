import type {CatalogFile} from '../shared/catalog';
import {receiptClient} from './receipt-client';
export const {read:catalogRead, write:catalogWrite}=receiptClient('catalog');
const files=new WeakMap<File,string>();
export async function catalogUpload(file:File,entryId:string|null):Promise<CatalogFile>{
 if(file.size>10485760||file.size===0)throw new Error('请选择不超过 10 MiB 的文档或图片');
 const id=files.get(file)??crypto.randomUUID();files.set(file,id);const bytes=await file.arrayBuffer(),sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
 const mime=file.type||(/\.md$/i.test(file.name)?'text/markdown':/\.txt$/i.test(file.name)?'text/plain':'');
 await catalogWrite('/files/prepare',{id,name:file.name,mime,bytes:file.size,sha256,entry_id:entryId});
 const response=await fetch('/api/catalog/files/'+id+'/content',{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:bytes,credentials:'same-origin'}),data=await response.json() as {error?:{message?:string}};if(!response.ok)throw new Error(data.error?.message??'上传失败，请重试');
 return {id,name:file.name,mime,bytes:file.size,state:'ready',entry_id:entryId};
}
