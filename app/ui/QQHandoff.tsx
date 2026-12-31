import {useState} from 'react';
import {qceTool} from '../shared/auxiliary-tools';
import {qqPrompt} from '../shared/qq-handoff';
import {Icon} from './icons';

export function QQHandoff(){
 const [state,setState]=useState<'idle'|'busy'|'copied'|'manual'>('idle');
 const prompt=qqPrompt();
 async function copy(){
  setState('busy');
  try{await navigator.clipboard.writeText(prompt);setState('copied');}
  catch{setState('manual');}
 }
 return <section className="qq-handoff" aria-labelledby="qq-handoff-title">
  <h2 id="qq-handoff-title">写观察，还在来回复制 QQ 聊天记录？</h2>
  <p>告诉 Agent 看哪段私聊或群聊，它会把关键事实和判断整理成观察草稿，交给你确认。</p>
  <div className="qq-actions">
   <button type="button" className="button" onClick={copy} disabled={state==='busy'}>
    <Icon name={state==='copied'?'check':'copy'} size={16}/>复制 QQ 接入提示词
   </button>
   <a href={qceTool.termsUrl} target="_blank" rel="noopener noreferrer">第三方接入有封号风险 ↗</a>
  </div>
  {state==='copied'&&<p role="status">已复制，粘贴给本机 Agent 完成配置。</p>}
  {state==='manual'&&<label className="qq-manual">请手动复制 QQ 接入提示词<textarea rows={6} readOnly value={prompt} onFocus={e=>e.currentTarget.select()}/></label>}
 </section>;
}
