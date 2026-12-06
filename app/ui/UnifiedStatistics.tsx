import React from 'react';
import {StatisticsDashboard} from './StatisticsDashboard';
import {WorkOverview,type WorkOverviewProps} from './WorkOverview';
import type {StatisticsQuery,StatisticsResult} from '../shared/statistics';

import {VotingStatistics} from './VotingRights';
import type {VotingOverview} from '../shared/voting';

import './statistics-overview.css';

export type UnifiedStatisticsProps={loadVoting?:()=>Promise<VotingOverview>;work:WorkOverviewProps;loadStatistics:(query:StatisticsQuery)=>Promise<StatisticsResult>;getLink?:()=>Promise<string>;initialStatistics?:StatisticsResult;initialQuery?:StatisticsQuery;report?:boolean};
export function UnifiedStatistics({work,loadVoting,loadStatistics,getLink,initialStatistics,initialQuery,report=false}:UnifiedStatisticsProps){
 return <StatisticsDashboard load={loadStatistics} getLink={getLink} renderOverview={loadVoting?(revision)=><VotingStatistics load={loadVoting} revision={revision}/>:undefined} initialData={initialStatistics} initialQuery={initialQuery} report={report} renderCharts={(trend,state)=><WorkOverview {...work} embedded report={report} externalScope={state.archiveType} externalRevision={state.revision} trend={trend} onObservationSaved={state.refresh}/>}/>;
}
