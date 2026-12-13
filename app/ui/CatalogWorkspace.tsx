import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ResourceTool } from './ResourceTool';
import { Modal } from './Modal';
import {
  type CatalogContent,
  type CatalogEntry,
  type CatalogGroup,
  type CatalogIdentity,
  type CatalogIssue,
  type CatalogGrant,
  type CatalogPerson,
} from '../shared/catalog';
import { type Detail, type CatalogApi, noSave, time, message, issueState, grantState } from './catalog/model';
import { CatalogEditor } from './catalog/CatalogEditor';
import { SimpleForm, GroupForm, GiftForm, GiftLink } from './catalog/CatalogAccess';
import { IssuePanel } from './catalog/IssuePanel';
import './catalog.css';
export type { CatalogApi } from './catalog/model';

type Tab = 'resource' | 'position' | 'groups' | 'issues' | 'grants';

export function CatalogWorkspace({ api, identity }: { api: CatalogApi; identity: CatalogIdentity }) {
  const member = identity.kind === 'member',
    initial = new URLSearchParams(location.search).get('entry');
  const [tab, setTab] = useState<Tab>('resource'),
    [revision, setRevision] = useState(0),
    [groups, setGroups] = useState<CatalogGroup[]>([]),
    [people, setPeople] = useState<CatalogPerson[]>([]),
    [issues, setIssues] = useState<CatalogIssue[]>([]),
    [grants, setGrants] = useState<CatalogGrant[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [loading, setLoading] = useState(false);
  const [entryId, setEntryId] = useState<string | null>(initial),
    [detail, setDetail] = useState<Detail | null>(null),
    [draft, setDraft] = useState<{ kind: 'resource' | 'position'; entry?: CatalogEntry } | null>(null),
    [groupForm, setGroupForm] = useState<CatalogGroup | true | null>(null),
    [issueId, setIssueId] = useState<string | null>(null),
    [feedback, setFeedback] = useState<CatalogEntry | null>(null),
    [gift, setGift] = useState<CatalogEntry | null>(null),
    [action, setAction] = useState<{ grant: CatalogGrant; action: 'receive' | 'revoke' | 'rotate' } | null>(null),
    [link, setLink] = useState<string | null>(null);
  const refresh = () => setRevision((v) => v + 1);
  useEffect(() => {
    let current = true;
    setError('');
    Promise.all([
      api.read<{ groups: CatalogGroup[] }>('/groups'),
      member ? api.read<{ members: CatalogPerson[] }>('/members') : Promise.resolve({ members: [] }),
    ])
      .then(([g, p]) => {
        if (current) {
          setGroups(g.groups);
          setPeople(p.members);
        }
      })
      .catch((e) => {
        if (current) setError(message(e));
      });
    return () => {
      current = false;
    };
  }, [api, member, revision]);
  useEffect(() => {
    let current = true;
    setDetail(null);
    if (entryId) {
      setLoading(true);
      api
        .read<Detail>('/entries/' + entryId)
        .then((r) => {
          if (current) setDetail(r);
        })
        .catch((e) => {
          if (current) setError(message(e));
        })
        .finally(() => {
          if (current) setLoading(false);
        });
    }
    return () => {
      current = false;
    };
  }, [api, entryId, revision]);
  useEffect(() => {
    let current = true;
    setError('');
    if (tab === 'issues') {
      setLoading(true);
      void (async () => {
        const rows: CatalogIssue[] = [];
        let offset: number | null = 0;
        do {
          const r: { issues: CatalogIssue[]; next_offset: number | null } = await api.read(
            '/issues?state=all&offset=' + offset,
          );
          rows.push(...r.issues);
          offset = r.next_offset;
          if (rows.length > 2000) throw new Error('issue 较多，请先处理当前事项');
        } while (offset !== null);
        if (current) setIssues(rows);
      })()
        .catch((e) => {
          if (current) setError(message(e));
        })
        .finally(() => {
          if (current) setLoading(false);
        });
    }
    if (tab === 'grants') {
      setLoading(true);
      api
        .read<{ grants: CatalogGrant[] }>('/grants')
        .then((r) => {
          if (current) setGrants(r.grants);
        })
        .catch((e) => {
          if (current) setError(message(e));
        })
        .finally(() => {
          if (current) setLoading(false);
        });
    }
    return () => {
      current = false;
    };
  }, [api, tab, revision]);
  const load = useCallback(
    async (search: string) => {
      if (tab !== 'resource' && tab !== 'position') return { resources: [] };
      const entries: CatalogEntry[] = [];
      let offset: number | null = 0;
      do {
        const r: { entries: CatalogEntry[]; next_offset: number | null } = await api.read(
          '/entries?' + new URLSearchParams({ search, kind: tab, offset: String(offset), limit: '100' }),
        );
        entries.push(...r.entries);
        offset = r.next_offset;
        if (entries.length > 2000) throw new Error('匹配结果过多，请缩小搜索范围');
      } while (offset !== null);
      return { resources: entries };
    },
    [api, tab, revision],
  );
  function selected(id: string | null) {
    setEntryId(id);
    const url = new URL(location.href);
    if (id) url.searchParams.set('entry', id);
    else url.searchParams.delete('entry');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  function changed(text: string) {
    setNotice(text);
    setError('');
    refresh();
  }
  const toolbar = (
    <>
      <nav className="catalog-tabs" aria-label="资源库分类">
        {(
          [
            ['resource', '资源入口'],
            ['position', '岗位需求'],
            ['groups', '工作组'],
            ...(member ? [['issues', '修订 issue']] : []),
            ['grants', '接收安排'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? 'active' : ''}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => {
              setTab(id);
              setNotice('');
              setError('');
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {notice && (
        <p className="catalog-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
          <button className="button quiet" onClick={refresh}>
            重试
          </button>
        </p>
      )}
    </>
  );
  let custom: ReactNode | undefined;
  if (tab === 'groups')
    custom = (
      <div className="resource-catalog">
        {groups.map((g) => (
          <button className="resource-row" key={g.id} disabled={!member} onClick={() => setGroupForm(g)}>
            <strong>{g.name}</strong>
            <p>{g.description}</p>
            {member && (
              <span>
                维护：{g.maintainer_ids.map((id) => people.find((p) => p.id === id)?.name ?? '待核实').join('、')}
              </span>
            )}
          </button>
        ))}
        {!groups.length && <p className="resource-empty">暂无工作组</p>}
      </div>
    );
  if (tab === 'issues')
    custom = loading ? (
      <p role="status">读取中…</p>
    ) : (
      <div className="resource-catalog">
        {issues.map((i) => (
          <button className="resource-row" key={i.id} onClick={() => setIssueId(i.id)}>
            <strong>{i.title}</strong>
            <span>
              {issueState[i.state]} · {i.author_name}
            </span>
            <p>{i.body}</p>
          </button>
        ))}
        {!issues.length && <p className="resource-empty">暂无修订 issue</p>}
      </div>
    );
  if (tab === 'grants')
    custom = loading ? (
      <p role="status">读取中…</p>
    ) : (
      <div className="resource-catalog">
        {grants.map((g) => (
          <article className="catalog-reception" key={g.id}>
            <h2>{g.recipient_name}</h2>
            <p>{(g as CatalogGrant & { entry_name?: string }).entry_name ?? '资源接收安排'}</p>
            <p>接收负责人：{g.receiver_name}</p>
            {g.note && <p className="catalog-prose">{g.note}</p>}
            <small>
              {grantState[g.state]}
              {g.revoked_at ? ' · 访问已撤销' : ''}
            </small>
            <div className="catalog-actions">
              <button className="button quiet" onClick={() => selected(g.entry_id)}>
                查看资源
              </button>
              {member && !g.revoked_at && g.receiver_id === identity.id && g.state === 'pending' && (
                <button className="button primary" onClick={() => setAction({ grant: g, action: 'receive' })}>
                  确认接收
                </button>
              )}
              {member && !g.revoked_at && g.issued_by === identity.id && (
                <>
                  <button className="button quiet" onClick={() => setAction({ grant: g, action: 'rotate' })}>
                    重新生成入口
                  </button>
                  <button className="button quiet" onClick={() => setAction({ grant: g, action: 'revoke' })}>
                    撤销访问
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
        {!grants.length && <p className="resource-empty">暂无接收安排</p>}
      </div>
    );
  return (
    <>
      <ResourceTool
        title="生产资源库"
        load={load}
        save={noSave}
        toolbar={toolbar}
        content={custom}
        canCreate={member && ['resource', 'position', 'groups'].includes(tab)}
        newLabel={tab === 'groups' ? '＋ 登记工作组' : tab === 'position' ? '＋ 发布岗位' : '＋ 发布资源'}
        onCreate={() => (tab === 'groups' ? setGroupForm(true) : setDraft({ kind: tab as 'resource' | 'position' }))}
        onSelect={(r) => selected(r.id)}
      />
      {entryId && !draft && !gift && !feedback && !issueId && (
        <Modal title={detail?.entry.name ?? '读取资源'} onClose={() => selected(null)}>
          <div className="catalog-detail">
            {loading ? (
              <p role="status">读取中…</p>
            ) : detail ? (
              <>
                <EntryContent content={detail.entry} groups={groups} />
                {detail.files.length > 0 && (
                  <div className="catalog-files">
                    {detail.files.map((f) => (
                      <a key={f.id} href={api.fileUrl(f.id)} download>
                        {f.name}
                      </a>
                    ))}
                  </div>
                )}
                {member && (
                  <div className="catalog-actions">
                    <button
                      className="button"
                      onClick={() => setDraft({ kind: detail.entry.record_kind, entry: detail.entry })}
                    >
                      提出修订
                    </button>
                    <button className="button quiet" onClick={() => setFeedback(detail.entry)}>
                      提交问题
                    </button>
                    {detail.entry.record_kind === 'resource' && detail.entry.active && !detail.entry.deleted && (
                      <button className="button primary" onClick={() => setGift(detail.entry)}>
                        发放糖果入口
                      </button>
                    )}
                  </div>
                )}
                {member && (
                  <>
                    <details>
                      <summary>相关 issue（{detail.issues.length}）</summary>
                      {detail.issues.map((i) => (
                        <button className="resource-row" key={i.id} onClick={() => setIssueId(i.id)}>
                          {i.title} · {issueState[i.state]}
                        </button>
                      ))}
                    </details>
                    <details>
                      <summary>修订记录</summary>
                      {detail.versions.map((v) => (
                        <details key={v.version}>
                          <summary>
                            {time(v.created_at)} · {v.actor_name}
                          </summary>
                          <EntryContent content={v.content as CatalogContent} groups={groups} />
                        </details>
                      ))}
                    </details>
                  </>
                )}
              </>
            ) : (
              <p role="alert">{error || '无法读取记录'}</p>
            )}
          </div>
        </Modal>
      )}
      {draft && (
        <CatalogEditor
          api={api}
          identity={identity}
          existing={draft.entry}
          kind={draft.kind}
          groups={groups}
          people={people}
          onGroups={setGroups}
          onDone={(id) => {
            const editing = !!draft.entry;
            setDraft(null);
            changed(editing ? '修订 issue 已提交，发布内容待采纳后更新' : '已发布');
            selected(editing ? draft.entry!.id : id);
          }}
          close={() => setDraft(null)}
        />
      )}
      {feedback && (
        <SimpleForm
          title="提交问题"
          label="问题与依据"
          submitLabel="提交 issue"
          fields={
            <label>
              问题标题
              <input name="title" required maxLength={200} />
            </label>
          }
          close={() => setFeedback(null)}
          submit={async (form) => {
            await api.write('/issues', {
              id: crypto.randomUUID(),
              target_type: 'entry',
              target_id: feedback.id,
              base_version: feedback.version,
              title: String(form.get('title')),
              body: String(form.get('body')),
              proposal: null,
            });
            setFeedback(null);
            changed('问题已提交');
          }}
        />
      )}
      {groupForm && (
        <GroupForm
          api={api}
          identity={identity}
          value={groupForm === true ? undefined : groupForm}
          people={people}
          close={() => setGroupForm(null)}
          done={() => {
            changed(groupForm === true ? '工作组已登记' : '工作组修订 issue 已提交');
            setGroupForm(null);
          }}
        />
      )}
      {issueId && (
        <IssuePanel
          id={issueId}
          api={api}
          people={people}
          groups={groups}
          close={() => setIssueId(null)}
          changed={() => changed('issue 已更新')}
        />
      )}
      {gift && (
        <GiftForm
          api={api}
          entry={gift}
          people={people}
          identity={identity}
          close={() => setGift(null)}
          done={(key) => {
            setGift(null);
            changed('接收安排已建立');
            if (key) setLink(api.giftUrl(key));
            else {
              selected(null);
              setTab('grants');
              setNotice('接收安排已保存，可在该安排中重新生成入口');
            }
          }}
        />
      )}
      {action && (
        <SimpleForm
          title={action.action === 'receive' ? '确认接收' : action.action === 'revoke' ? '撤销访问' : '重新生成入口'}
          label={action.action === 'receive' ? '接收情况' : '原因'}
          submitLabel={action.action === 'receive' ? '确认接收' : action.action === 'revoke' ? '撤销访问' : '生成入口'}
          close={() => setAction(null)}
          submit={async (form) => {
            const result = await api.write<{ access_key: string | null }>('/grants/action', {
              id: action.grant.id,
              expected_version: action.grant.version,
              action: action.action,
              result: String(form.get('body')),
            });
            setAction(null);
            changed('接收安排已更新');
            if (result.access_key) setLink(api.giftUrl(result.access_key));
          }}
        />
      )}
      {link && <GiftLink value={link} close={() => setLink(null)} />}
    </>
  );
}

function EntryContent({ content: c, groups }: { content: CatalogContent; groups: CatalogGroup[] }) {
  const pairs = [
    ['所属组', groups.find((g) => g.id === c.group_id)?.name],
    ['提供方', c.provider],
    ['获取条件', c.conditions],
    ['联系入口', c.contact],
    ['能力要求', c.requirements],
    ['投入要求', c.time_commitment],
    ['可提供的支持', c.support],
    ['所需人数', c.headcount === null ? null : String(c.headcount)],
  ];
  return (
    <>
      {c.note && <p className="catalog-prose">{c.note}</p>}
      <dl className="catalog-facts">
        {pairs
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {label === '联系入口' && /^https?:\/\/\S+$/i.test(value!) ? (
                  <a href={value!} target="_blank" rel="noopener noreferrer">
                    {value}
                  </a>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
      </dl>
      {!c.active && <p>当前暂停提供</p>}
      {c.deleted && <p>已下架，保留历史</p>}
    </>
  );
}
