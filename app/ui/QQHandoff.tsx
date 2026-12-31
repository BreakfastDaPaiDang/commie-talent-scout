import {useState} from 'react';
import {qceTool} from '../shared/auxiliary-tools';
import {qqBase,qqPrompt} from '../shared/qq-handoff';
import {Icon} from './icons';

export function QQHandoff(){
 const [groups,setGroups]=useState(true);
 const [send,setSend]=useState(false);
 return <details className="qq-handoff">
  <summary>
   <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
    <path d="M5 14H3V4h14v10H9l-4 3zm14-6h2v11h-3v3l-4-3h-4"/><path d="M7 9h.1M10 9h.1M13 9h.1" strokeWidth="2"/>
   </svg>
   <strong>接入本机 QQ</strong><span>可选 · Windows</span><Icon name="down"/>
  </summary>
  <div className="qq-settings">
   <p>用指定的聊天记录起草观察。电脑需运行 QQ Chat Exporter（Framework 版）。<a href="/tools" target="_blank" rel="noopener noreferrer">准备步骤 ↗</a></p>
   <aside><Icon name="warning" size={17}/><div>{qceTool.risk} <a href={qceTool.termsUrl} target="_blank" rel="noopener noreferrer">QQ 协议第 8 条 ↗</a></div></aside>
   <fieldset>
    <legend>好友私聊默认可读</legend>
    <label><input type="checkbox" checked={groups} onChange={e=>setGroups(e.target.checked)}/>包含指定群聊</label>
    <label><input type="checkbox" checked={send} onChange={e=>setSend(e.target.checked)}/>允许发送文字</label>
   </fieldset>
   <p>{send?'收件人和正文须逐条预览，在电脑弹窗确认后才发送。':'只读模式，不启用发送工具。'}选择只影响下方配置，已连接的权限不会自动更改。</p>
   <QQCopy key={String(groups)+String(send)} groups={groups} send={send}/>
   <p className="qq-note">连接时不会把 QQ 凭据或聊天原文传给本站。Agent 读取的内容可能传给模型服务。也可手动粘贴必要片段。</p>
  </div>
 </details>;
}

function QQCopy({groups,send}:{groups:boolean;send:boolean}){
 const [state,setState]=useState<'idle'|'busy'|'copied'|'manual'>('idle');
 const prompt=qqPrompt(groups,send);
 async function copy(){
  setState('busy');
  try{await navigator.clipboard.writeText(prompt);setState('copied');}
  catch{setState('manual');}
 }
 return <>
  <div className="qq-actions">
   <button type="button" className="button" onClick={copy} disabled={state==='busy'}>
    <Icon name={state==='copied'?'check':'copy'} size={16}/>复制 QQ 接入提示词
   </button>
   <span><a href={qqBase+'qq_history.py'} download>读取脚本</a>
   {send&&<a href={qqBase+'qq_send.py'} download>发送脚本</a>}</span>
  </div>
  {state==='copied'&&<p role="status">已复制，粘贴给本机 Agent 完成配置。</p>}
  {state==='manual'&&<label className="qq-manual">请手动复制 QQ 接入提示词<textarea rows={6} readOnly value={prompt} onFocus={e=>e.currentTarget.select()}/></label>}
 </>;
}
