import React, { lazy, Suspense } from 'react';

const knowledge = () => import('../KnowledgePage');
const catalog = () => import('../CatalogPage');
const statistics = () => import('../StatisticsPage');
const messages = () => import('../NotificationCenter');

export const KnowledgePage = lazy(() => knowledge().then((m) => ({ default: m.KnowledgePage })));
export const CatalogPage = lazy(() => catalog().then((m) => ({ default: m.CatalogPage })));
export const StatisticsPage = lazy(() => statistics().then((m) => ({ default: m.StatisticsPage })));
export const NotificationCenter = lazy(() => messages().then((m) => ({ default: m.NotificationCenter })));
export const ResourcePage = lazy(() => import('../ResourcePage').then((m) => ({ default: m.ResourcePage })));
export const AuxiliaryTools = lazy(() =>
  import('../../ui/AuxiliaryTools').then((m) => ({ default: m.AuxiliaryTools })),
);
export const MembersPage = lazy(() => import('../MembersPage').then((m) => ({ default: m.MembersPage })));
export const CallsPage = lazy(() => import('../TaskReviewPage').then((m) => ({ default: m.CallsPage })));
export const MemberBackfill = lazy(() =>
  import('../../ui/MemberBackfill').then((m) => ({ default: m.MemberBackfill })),
);

export function warmRouteModule(path: string) {
  const load =
    path === '/knowledge'
      ? knowledge
      : path === '/catalog'
        ? catalog
        : path === '/statistics' || path === '/statistics/work'
          ? statistics
          : path === '/messages'
            ? messages
            : undefined;
  void load?.().catch(() => {});
}

// A tab kept open across a release may request a chunk from the previous build.
// Offer a manual reload so a transient failure never discards input automatically.
export class RouteFrame extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <main className="account-content">
          <p role="alert">页面加载失败，请刷新后重试。</p>
          <button className="button" onClick={() => location.reload()}>
            刷新页面
          </button>
        </main>
      );
    return (
      <Suspense
        fallback={
          <main className="initial-loading" role="status">
            正在打开工作台…
          </main>
        }
      >
        {this.props.children}
      </Suspense>
    );
  }
}
