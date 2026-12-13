import { Icon } from './icons';
import { ScrollRegion } from './ScrollRegion';
import { shanghaiDate } from '../shared/statistics';
import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  defaultComparison,
  ownFirst,
  defaultStatisticsQuery,
  type StatisticsQuery,
  type StatisticsResult,
} from '../shared/statistics';
import './statistics.css';
import './share-link.css';

const groupLabels = { user: '成员', tag: '标签', type: '人物／组织' };
const baseColors = [
  '#9b482f',
  '#326a83',
  '#58834c',
  '#8662a1',
  '#b38025',
  '#287f79',
  '#c0507a',
  '#4c6fb0',
  '#d07a30',
  '#6f9b46',
  '#7b5ba6',
  '#b05555',
];
const colors = baseColors.map((color, index) => `var(--chart-${index},${color})`);
type Props = {
  load: (query: StatisticsQuery) => Promise<StatisticsResult>;
  getLink?: () => Promise<string>;
  renderOverview?: (revision: number) => ReactNode;
  renderCharts?: (
    trend: ReactNode,
    state: { archiveType: StatisticsQuery['archive_type']; revision: number; refresh: () => void },
  ) => ReactNode;
  initialQuery?: StatisticsQuery;
};

export function StatisticsDashboard({ load, getLink, renderCharts, initialQuery, renderOverview }: Props) {
  const [query] = useState(initialQuery ?? defaultStatisticsQuery);
  const [data, setData] = useState<StatisticsResult | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string[]>([]),
    [cumulative, setCumulative] = useState(false),
    [hover, setHover] = useState<number | null>(null),
    [lineHover, setLineHover] = useState<string | null>(null),
    [copied, setCopied] = useState(false);
  const page = useRef<HTMLElement>(null);
  const [exporting, setExporting] = useState(false),
    [exportError, setExportError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(null);
    setError('');
    setHover(null);
    setLineHover(null);
    load(query)
      .then((result) => {
        if (active) {
          setData(result);
          setSelected(defaultComparison(result));
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : '统计加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, revision, load]);
  async function copyLink() {
    if (!getLink) return;
    try {
      const link = new URL(await getLink());
      Object.entries(query).forEach(([key, value]) => link.searchParams.set(key, value));
      await navigator.clipboard.writeText(link.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  }
  const lines = useMemo(
    () =>
      (data &&
        ownFirst(data)
          .filter((s) => selected.includes(s.id))
          .map((s) => {
            let sum = 0;
            return { ...s, points: s.points.map((n) => (cumulative ? (sum += n) : n)) };
          })) ||
      [],
    [data, selected, cumulative],
  );
  const maximum = Math.max(1, ...lines.flatMap((s) => s.points));
  const ceiling = Math.ceil(maximum / 4) * 4;
  const [width, setWidth] = useState(920);
  const areaId = React.useId();
  // The work overview can mount the chart after its own request completes.
  const observeChart = React.useCallback((svg: SVGSVGElement | null) => {
    if (!svg || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.floor(entry.contentRect.width))));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const left = width < 520 ? 36 : 48,
    right = width - 24,
    span = right - left;
  const last = (data?.dates.length ?? 1) - 1;
  const ticks = Math.max(0, Math.min(last, Math.max(2, Math.min(8, Math.floor(span / 75)))));
  const x = (i: number) => left + (last ? (i * span) / last : span / 2);
  const y = (n: number) => 220 - (n / ceiling) * 186;
  const focusDay = hover === null ? null : data?.dates[hover];
  function toggle(id: string) {
    setLineHover(null);
    setSelected((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  }
  const memberName = (s: StatisticsResult['series'][number]) =>
    s.archive_path ? (
      <a className="statistics-archive-link" href={s.archive_path}>
        {s.name}
      </a>
    ) : (
      s.name
    );
  const detailTables = data ? (
    <section id="statistics-detail" className="statistics-all-members" aria-label="统计明细">
      <h2>统计明细</h2>
      <section className="statistics-details">
        <ScrollRegion className="statistics-table-scroll" label="成员明细" rows="tbody tr">
          <table>
            <thead>
              <tr>
                <th>对比</th>
                <th>{groupLabels[query.group]}</th>
                <th>记录数</th>
                <th>占去重总数</th>
              </tr>
            </thead>
            <tbody>
              {ownFirst(data).map((s) => (
                <tr key={s.id} className={s.id === data.viewer_id ? 'statistics-self' : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`对比 ${s.name}`}
                      checked={selected.includes(s.id)}
                      onChange={() => toggle(s.id)}
                    />
                  </td>
                  <th scope="row">
                    {memberName(s)}
                    {s.id === data.viewer_id && <small>我</small>}
                  </th>
                  <td>{s.total}</td>
                  <td>{data.total ? ((100 * s.total) / data.total).toFixed(1) : '0.0'}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
        {!data.series.length && <p className="statistics-empty">没有匹配的分组</p>}
      </section>
      {!!lines.length && (
        <details className="statistics-periods">
          <summary>查看逐期数据</summary>
          <ScrollRegion className="statistics-table-scroll" label="逐期数据" rows="tbody tr">
            <table>
              <thead>
                <tr>
                  <th>周期起始日</th>
                  {lines.map((s) => (
                    <th key={s.id}>{memberName(s)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.dates.map((date, i) => (
                  <tr key={date}>
                    <th scope="row">{date}</th>
                    {lines.map((s) => (
                      <td key={s.id}>{s.points[i]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </details>
      )}
    </section>
  ) : null;
  const trend = data ? (
    <section className="statistics-trend" aria-label="提交趋势与明细">
      <section id="submission-trend" className="statistics-chart-card" aria-label="提交趋势">
        <header>
          <div>
            <h2 className="visually-hidden">提交趋势</h2>
            <span className="trend-unit">记录数（条）</span>
          </div>
          <div className="statistics-cumulative" role="group" aria-label="折线模式">
            <button type="button" aria-pressed={!cumulative} onClick={() => setCumulative(false)}>
              新增
            </button>
            <button type="button" aria-pressed={cumulative} onClick={() => setCumulative(true)}>
              累计
            </button>
          </div>
        </header>
        {!data.total ? (
          <p className="statistics-empty">暂无观察记录</p>
        ) : (
          <>
            {!lines.length ? (
              <p className="statistics-empty">请选择对比成员</p>
            ) : (
              <>
                <div className="statistics-chart-scroll">
                  <svg
                    className="statistics-chart"
                    ref={observeChart}
                    viewBox={`0 0 ${width} 252`}
                    role="img"
                    aria-label={`${cumulative ? '累计' : '新增'}观察记录折线图`}
                    onPointerLeave={() => {
                      setHover(null);
                      setLineHover(null);
                    }}
                    onPointerMove={(e) => {
                      const svg = e.currentTarget;
                      const point = svg.createSVGPoint();
                      point.x = e.clientX;
                      point.y = e.clientY;
                      const local = point.matrixTransform(svg.getScreenCTM()!.inverse());
                      setHover(
                        Math.max(0, Math.min(data.dates.length - 1, Math.round(((local.x - left) / span) * last))),
                      );
                    }}
                  >
                    {[0, 1, 2, 3, 4].map((i) => (
                      <g key={i}>
                        <line
                          x1={left}
                          x2={right}
                          strokeDasharray={i ? '4 4' : undefined}
                          y1={y((i * ceiling) / 4)}
                          y2={y((i * ceiling) / 4)}
                          stroke="#e6e5df"
                        />
                        <text x={left - 10} y={y((i * ceiling) / 4) + 4} textAnchor="end">
                          {(i * ceiling) / 4}
                        </text>
                      </g>
                    ))}
                    <defs>
                      <linearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
                        <stop stopColor={colors[0]} stopOpacity=".17" />
                        <stop offset="1" stopColor={colors[0]} stopOpacity=".01" />
                      </linearGradient>
                    </defs>
                    {Array.from({ length: ticks + 1 }, (_, step) => {
                      const i = ticks ? Math.round((step * last) / ticks) : 0;
                      return (
                        <text key={i} x={x(i)} y="244" textAnchor="middle">
                          {data.dates[i]?.slice(5)}
                        </text>
                      );
                    })}
                    {lines.map((line, index) => {
                      const active = lineHover === line.id,
                        dim = lineHover !== null && !active,
                        color = colors[index % colors.length],
                        pts = line.points.map((n, i) => `${x(i)},${y(n)}`).join(' ');
                      return (
                        <g
                          key={line.id}
                          onMouseEnter={() => setLineHover(line.id)}
                          onMouseLeave={() => setLineHover(null)}
                        >
                          {lines.length === 1 && last > 0 && (
                            <polygon
                              fill={`url(#${areaId})`}
                              points={`${left},220 ${pts} ${right},220`}
                              pointerEvents="none"
                            />
                          )}
                          <polyline
                            fill="none"
                            stroke="transparent"
                            strokeWidth="16"
                            points={pts}
                            style={{ pointerEvents: 'stroke' }}
                          />
                          <polyline
                            fill="none"
                            stroke={color}
                            strokeWidth={active ? 4.5 : 2.5}
                            points={pts}
                            className="statistics-line"
                            style={{ opacity: dim ? 0.2 : 1, pointerEvents: 'none' }}
                          />
                          {line.points.map((n, i) => (
                            <circle
                              key={i}
                              cx={x(i)}
                              cy={y(n)}
                              r={hover === i ? 5 : active ? 3.5 : last === 0 ? 4 : last > 60 ? 1 : 2}
                              fill={color}
                              style={{ opacity: dim ? 0.2 : 1, pointerEvents: 'none' }}
                            />
                          ))}
                        </g>
                      );
                    })}
                    {hover !== null && (
                      <line
                        x1={x(hover)}
                        x2={x(hover)}
                        y1="30"
                        y2="220"
                        pointerEvents="none"
                        stroke="#888"
                        strokeDasharray="4 4"
                      />
                    )}
                    {focusDay && hover !== null && lines.length === 1 && (
                      <g
                        pointerEvents="none"
                        transform={`translate(${Math.max(65, Math.min(width - 65, x(hover)))} ${Math.max(15, y(lines[0].points[hover]) - 24)})`}
                      >
                        <rect x="-61" y="-14" width="122" height="26" rx="5" fill="#242424" />
                        <text y="3" textAnchor="middle" style={{ fill: '#fff' }}>
                          {focusDay.slice(5)} · {lines[0].points[hover]} 条
                        </text>
                      </g>
                    )}
                  </svg>
                </div>
                <div className="statistics-legend" aria-live="polite">
                  {focusDay && <strong>{focusDay}</strong>}
                  {lines.map((line, i) => {
                    const active = lineHover === line.id,
                      dim = lineHover !== null && !active;
                    return (
                      <span
                        key={line.id}
                        className={active ? 'statistics-legend-active' : dim ? 'statistics-legend-dim' : undefined}
                      >
                        <i style={{ background: colors[i % colors.length] }} />
                        {memberName(line)}
                        {hover !== null && <b>{line.points[hover]} 条</b>}
                      </span>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
      </section>
      {detailTables}
    </section>
  ) : (
    <section className="statistics-trend" aria-label="提交趋势与明细">
      <h2>提交趋势</h2>
      <p className="statistics-empty">{loading ? '正在汇总…' : '提交统计暂不可用'}</p>
    </section>
  );
  async function download() {
    if (!page.current || exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const { downloadStatisticsPdf } = await import('./statistics-pdf');
      await downloadStatisticsPdf(page.current);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'PDF 导出失败，请重试');
    } finally {
      setExporting(false);
    }
  }
  const date = shanghaiDate();
  return (
    <main ref={page} className={`statistics-page ${renderCharts ? 'unified-statistics' : ''} statistics-current`}>
      {
        <header className="statistics-heading">
          <h1>人事工作总览</h1>
          <div className="statistics-heading-actions">
            <time dateTime={date}>
              {date.slice(0, 4)} 年 {Number(date.slice(5, 7))} 月
            </time>
            <button className="button statistics-export" onClick={download} disabled={loading || exporting || !!error}>
              <Icon name="download" />
              {exporting ? '正在生成…' : '导出当前页 PDF'}
            </button>
          </div>
        </header>
      }
      {exportError && (
        <p className="form-error" role="alert">
          {exportError}
        </p>
      )}
      {loading && (
        <p role="status" className="statistics-empty">
          正在汇总提交记录…
        </p>
      )}
      {error && (
        <div role="alert" className="statistics-empty">
          <p>{error}</p>
          <button className="button" onClick={() => setRevision((v) => v + 1)}>
            重试
          </button>
        </div>
      )}
      {renderOverview?.(revision)}
      <div className="statistics-snapshot">
        {data && (
          <>
            {
              <div className="observation-heading">
                <h2>观察概况</h2>
                <small>
                  {query.from} — {query.to}
                </small>
              </div>
            }
            <section className="statistics-summary" aria-label="统计概览">
              {[
                [data.total, '观察记录'],
                [data.members, '提交成员'],
                [data.archives, '涉及档案'],
                [data.groups, '统计分组'],
              ].map(([value, label]) => (
                <div key={label}>
                  <strong>{Number(value).toLocaleString('zh-CN')}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </section>
          </>
        )}
        {
          <div className="statistics-index">
            <nav aria-label="统计分节">
              <a href="#entry-progress">入社进度</a>
              <a href="#submission-trend">提交趋势</a>
              <a href="#statistics-detail">统计明细</a>
            </nav>
            <div>
              {getLink && (
                <button type="button" onClick={copyLink}>
                  <Icon name="copy" size={16} />
                  {copied ? '已复制' : '复制链接'}
                </button>
              )}
              <button type="button" onClick={() => setRevision((v) => v + 1)} disabled={loading}>
                <Icon name="refresh" size={16} />
                刷新统计
              </button>
            </div>
          </div>
        }
      </div>
      {renderCharts
        ? renderCharts(trend, { archiveType: query.archive_type, revision, refresh: () => setRevision((v) => v + 1) })
        : trend}
    </main>
  );
}
