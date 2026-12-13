import type { RecommendationAPI, RecommendationData } from '../shared/work-recommendations';
import type { ObservationDraft } from '../ui/WorkOverviewDetail';
import { api } from './api';
import { mutate } from './mutations';
import type { WorkOverviewData, OverviewSave } from '../shared/work-overview';
export const loadOverview = (type: 'all' | 'person' | 'org') => api<WorkOverviewData>('/work-overview?type=' + type);
export const saveOverview = (input: OverviewSave) =>
  mutate(
    input.entity === 'resource' || input.entity === 'resource_delete' ? '/resources/save' : '/work-overview/save',
    input,
  );
export const observeOverview = (input: ObservationDraft) => mutate('/observations/create', input);
export const overviewRecommendations: RecommendationAPI = {
  load: (id, observation) =>
    api<RecommendationData>(
      '/work-overview/recommendations?archive_id=' + id + (observation ? '&observation_id=' + observation : ''),
    ),
  accept: (input) => mutate('/work-tasks/create', input) as Promise<{ id: string; reused?: boolean }>,
};
