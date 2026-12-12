import React, {type CSSProperties} from 'react';
import {dayMs, experienceTypes, type backlogForecast, type overviewResourceDistribution} from '../shared/work-overview';

type Resources = ReturnType<typeof overviewResourceDistribution>;
type Forecast = ReturnType<typeof backlogForecast>;

function sector(start:number, end:number, radius:number) {
  const point = (angle:number,r:number) => `${120+Math.cos(angle)*r},${120+Math.sin(angle)*r}`;
  const large = end-start > Math.PI ? 1 : 0;
  return `M${point(start,radius)} A${radius},${radius} 0 ${large} 1 ${point(end,radius)}
    L${point(end,75)} A75,75 0 ${large} 0 ${point(start,75)} Z`;
}

export function ResourceChart({rows,mode}:{rows:Resources;mode:'count'|'capacity'}) {
  const capacity = mode==='capacity';
  const total = rows.reduce((n,r)=>n+r.count,0);
  const known = rows.reduce((n,r)=>n+r.capacity,0);
  const unknown = rows.reduce((n,r)=>n+r.unknown,0);
  const peak = Math.max(1,...rows.map(r=>r.capacity));
  const amount = capacity ? (total && unknown===total ? '未知' : `${known}人`) : `${total}项`;
  let angle = -Math.PI/2;
  return <>
    <div className="wo-resource-chart">
      <div className="wo-ring">
        <svg viewBox="0 0 240 240" role="img" aria-label={capacity?'资源个数与可接收人数':'资源个数用途分布'}>
          {rows.map(r=>{
            const sweep = r.count/total*Math.PI*2;
            const start = angle;
            angle += sweep;
            // Keep the separation smaller than a slice, even with very uneven groups.
            const gap = Math.min(.018,sweep/5);
            const radius = capacity ? 75+Math.max(r.unknown?8:2,41*r.capacity/peak) : 116;
            return <path key={r.id} d={sector(start+gap,angle-gap,radius)} fill={r.color}
              stroke={r.id==='white'?'#a3a5aa':'none'}>
              <title>{r.label} · {r.count}项{r.count>r.unknown&&` · 可接收${r.capacity}人`}{r.unknown>0&&` · ${r.unknown}项容量未知`}</title>
            </path>;
          })}
          {!total&&<circle cx="120" cy="120" r="95" fill="none" stroke="#ececea" strokeWidth="40"/>}
        </svg>
        <div className="wo-ring-total"><strong>{amount}</strong><span>{capacity?'已知可接收':'资源总数'}</span></div>
      </div>
      <table>
        <thead><tr><th>使用环节</th><th>资源</th><th>可接收</th></tr></thead>
        <tbody>
          {rows.map(r=><tr key={r.id}>
            <td><span><i className={r.id==='white'?'wo-unknown':undefined} style={{background:r.color}}/>{r.label}</span></td>
            <td>{r.count}项</td>
            <td>{r.unknown===r.count?'未知':`${r.capacity}人`}{r.unknown>0&&r.unknown<r.count&&<small>另有{r.unknown}项未知</small>}</td>
          </tr>)}
          {!total&&<tr><td colSpan={3}>暂无资源</td></tr>}
        </tbody>
      </table>
    </div>
    {(capacity||unknown>0)&&<p className="wo-caption">{[
      capacity && '环宽表示已知容量', unknown>0 && `${unknown}项容量未知`
    ].filter(Boolean).join(' · ')}</p>}
  </>;
}

const label = (day:number)=>day===0?'今天':`${day}天后`;
const dateLabel = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric'});

export function ForecastChart({forecast,asOf,day,unit,onDay,onList,membersOnly,onMembers,stage,filters,onClear}:{
  membersOnly:boolean;onMembers?:(value:boolean)=>void;
  asOf:string;stage:string;filters:string[];onClear:()=>void;
  forecast:Forecast;day:number;unit:string;onDay:(day:number)=>void;onList:()=>void;
}) {
  const last = forecast.length-1;
  const selected = forecast[day];
  const selectedDate=dateLabel.format(Date.parse(asOf)+day*dayMs);
  const peak = forecast[last].total;
  const step = Math.max(1,Math.ceil(peak/5));
  const intervals = Math.max(2,Math.ceil(peak*1.08/step));
  const ceiling = intervals*step;
  const stages = experienceTypes.filter(t=>stage==='all'||t.id===stage);
  const position = day/last*100;
  // Keep the total and all stage boundaries on the same integer scale as the slider.
  const points=(values:number[])=>values.map((n,i)=>`${i},${ceiling-n}`);
  const totals=points(forecast.map(p=>p.total)).join(' ');
  let lower=forecast.map(()=>0);
  const bands=stages.map(t=>{
    if(!forecast[last].counts[t.id])return null;
    const upper=forecast.map((p,i)=>lower[i]+p.counts[t.id]);
    const outline=[...points(upper),...points(lower).reverse()].join(' ');
    lower=upper;
    return <polygon key={t.id} points={outline} fill={t.color} fillOpacity=".17"/>;
  });
  function selectAt(event:React.MouseEvent<SVGSVGElement>){
    const bounds=event.currentTarget.getBoundingClientRect();
    onDay(Math.max(0,Math.min(last,Math.round(last*(event.clientX-bounds.left)/bounds.width))));
  }

  return <section className="wo-panel wo-prediction" aria-label="待跟进预测">
    <header className="wo-panel-head">
      <h2>待跟进预测</h2>
      <div className="wo-forecast-options">
        {onMembers&&<label className="wo-check"><input type="checkbox" checked={membersOnly} onChange={e=>onMembers(e.target.checked)}/>仅看社员</label>}
        <span className="wo-backlog">当前 <b>{forecast[0].total}</b> {unit}</span>
      </div>
    </header>
    {filters.length>0&&<div className="wo-forecast-filters">
      <span>{filters.join(' · ')}</span>
      <button type="button" onClick={onClear}>清除筛选</button>
    </div>}
    <div className="wo-forecast-chart" style={{
      '--forecast-day':`${position}%`, '--forecast-shift':`${-position}%`, '--forecast-gutter':`${String(ceiling).length+1}ch`
    } as CSSProperties}>
      <button type="button" className="wo-forecast-selection" onClick={onList} aria-label={`查看${label(day)}待跟进名单`}>
        {label(day)} · {selectedDate} · {selected.total}{unit} <span aria-hidden="true">→</span>
      </button>
      <div className="wo-plot">
        {Array.from({length:intervals+1},(_,i)=><div key={i} className="wo-grid-line" style={{bottom:`${i/intervals*100}%`}}>
          <span>{i*step}</span>
        </div>)}
        <svg className="wo-forecast" role="img" viewBox={`0 0 ${last} ${ceiling}`} preserveAspectRatio="none"
          aria-label={`未来${last}天待跟进折线图，${label(day)}共${selected.total}${unit}`}
          onClick={selectAt} onPointerMove={event=>{if(event.buttons===1)selectAt(event);}}>
          {bands}
          <polyline points={totals} fill="none" stroke="#e14236" strokeWidth="2.6"
            strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
        </svg>
        {forecast.map((p,i)=>(i===0||i===last||forecast[i-1].total!==p.total)&&
          <i key={p.day} aria-hidden="true" className="wo-forecast-point"
            style={{left:`${p.day/last*100}%`,bottom:`${p.total/ceiling*100}%`}}/>)}
        <div className="wo-crosshair" style={{height:`${selected.total/ceiling*100}%`}}/>
        <div className="wo-forecast-axis">
          <input type="range" min="0" max={last} step="1" aria-label="预测天数"
            aria-valuetext={`${label(day)}，${selected.total}${unit}待跟进，${selectedDate}`} value={day}
            onChange={e=>onDay(Number(e.target.value))}
            onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();onList();}}}/>
        </div>
      </div>
      <div className="wo-forecast-ticks">
        {[0,7,14,21,last].map(n=><button key={n} type="button" style={{left:`${n/last*100}%`}}
          aria-pressed={day===n} onClick={()=>onDay(n)}>{label(n)}</button>)}
      </div>
    </div>
    <div className="wo-breakdown" aria-label={`${label(day)}待跟进分布`}>
      {stages.map(t=><span key={t.id} className={selected.counts[t.id]?'':'is-zero'}><i style={{background:t.color}}/>{t.label} <b>{selected.counts[t.id]}</b></span>)}
    </div>
    <p className="wo-caption">{peak===0?'未来 30 天暂无待跟进对象。':'连续 30 天无新观察计入待跟进，新增观察后重新计算。'}</p>
  </section>;
}
