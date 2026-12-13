import { StatisticsDashboard } from './StatisticsDashboard';
import { WorkOverview, type WorkOverviewProps } from './WorkOverview';
import type { StatisticsQuery, StatisticsResult } from '../shared/statistics';

import { VotingStatistics } from './VotingRights';
import type { VotingOverview } from '../shared/voting';

import './statistics-overview.css';

export type UnifiedStatisticsProps = {
  loadVoting?: () => Promise<VotingOverview>;
  work: WorkOverviewProps;
  loadStatistics: (query: StatisticsQuery) => Promise<StatisticsResult>;
  getLink?: () => Promise<string>;
  initialQuery?: StatisticsQuery;
};
export function UnifiedStatistics({ work, loadVoting, loadStatistics, getLink, initialQuery }: UnifiedStatisticsProps) {
  return (
    <StatisticsDashboard
      load={loadStatistics}
      getLink={getLink}
      renderOverview={loadVoting ? (revision) => <VotingStatistics load={loadVoting} revision={revision} /> : undefined}
      initialQuery={initialQuery}
      renderCharts={(trend, state) => (
        <WorkOverview
          {...work}
          embedded
          externalScope={state.archiveType}
          externalRevision={state.revision}
          trend={trend}
          onObservationSaved={state.refresh}
        />
      )}
    />
  );
}
