import React, {useEffect, useState} from 'react';
import {knowledgeDocumentPath, type KnowledgeApi, type KnowledgeCategory, type KnowledgeVersion} from '../shared/knowledge';

type Library = {
  categories: Pick<KnowledgeCategory,'id'|'name'|'count'|'pending'>[];
  documents: Pick<KnowledgeVersion,'document_id'|'title'|'created_at'>[];
};
const date = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit'});

export function KnowledgeStatistics({read,preview}:{read:KnowledgeApi['read'];preview:boolean}) {
  const [library,setLibrary]=useState<Library|'forbidden'|null>();
  const [revision,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    setLibrary(undefined);
    // Counts are for the entire published branch, independent of document pagination.
    read<Library>('/documents?branch_id=main&scope=main&limit=3').then(page=>{
      if (!active) return;
      setLibrary({
        categories:page.categories.filter(t=>t.count>0&&!t.pending).sort((a,b)=>b.count-a.count).slice(0,5),
        documents:page.documents.slice(0,3).map(({document_id,title,created_at})=>({document_id,title,created_at}))
      });
    }).catch(error=>{if(active)setLibrary(error?.status===403?'forbidden':null);});
    return ()=>{active=false;};
  },[read,revision]);
  const link=(path:string)=>preview?path.replace('/knowledge?', '/?knowledge&'):path;
  return <section className="wo-panel wo-knowledge" aria-label="知识库">
    <header className="wo-panel-head">
      <h2>知识库</h2>
      {library!=='forbidden'&&<a href={link('/knowledge?scope=main')}>打开知识库 <span aria-hidden="true">↗</span></a>}
    </header>
    {library===undefined ? <p className="wo-caption" role="status">正在读取知识库…</p>
      : library==='forbidden' ? <p className="wo-caption">暂无知识库访问权限</p>
      : library===null ? <p className="wo-caption">暂时无法读取知识库 <button type="button" className="button quiet" onClick={()=>retry(n=>n+1)}>重试</button></p>
      : !library.documents.length ? <p className="wo-caption">暂无已发布文档</p>
      : <>
        {library.categories.length>0&&<>
          <h3>标签分布 <span>文档数</span></h3>
          <ol className="wo-tag-bars">
            {library.categories.map(tag=><li key={tag.id}>
              <span title={tag.name}>{tag.name}</span>
              <div aria-hidden="true"><i style={{width:`${100*tag.count/library.categories[0].count}%`}}/></div>
              <b>{tag.count}</b>
            </li>)}
          </ol>
        </>}
        <h3>最近更新</h3>
        <ul className="wo-documents">
          {library.documents.map(doc=><li key={doc.document_id}>
            <a href={link(knowledgeDocumentPath(doc.document_id)+'&scope=main')}>
              <span title={doc.title}>{doc.title}</span>
              <time dateTime={doc.created_at}>{date.format(new Date(doc.created_at))}</time>
            </a>
          </li>)}
        </ul>
      </>}
  </section>;
}
