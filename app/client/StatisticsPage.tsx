import React from 'react';
import {knowledgeRead} from './knowledge-api';
import {api} from './api';
import {UnifiedStatistics} from '../ui/UnifiedStatistics';
import {statisticsQueryFromSearch} from '../shared/weekly-report';
import {loadOverview,saveOverview,observeOverview,overviewRecommendations} from './WorkOverviewPage';
import type {StatisticsQuery,StatisticsResult} from '../shared/statistics';
import type {OverviewPerson} from '../shared/work-overview';
const load=(query:StatisticsQuery)=>api<StatisticsResult>('/statistics?'+new URLSearchParams(query));
const loadVoting=()=>api<import('../shared/voting').VotingOverview>('/voting/me');
const getLink=()=>api<{url:string}>('/statistics/link').then(r=>r.url);
const path=(p:OverviewPerson)=>(p.type==='org'?'/organizations':p.person_role==='member'?'/members':'/')+'?archive='+p.id;
export function StatisticsPage({navigate}:{navigate:(url:string)=>void}){return <UnifiedStatistics loadVoting={loadVoting} loadStatistics={load} getLink={getLink} initialQuery={statisticsQueryFromSearch(location.search)} work={{knowledgeRead,onResources:()=>navigate('/tools/resources'),load:loadOverview,save:saveOverview,observe:observeOverview,recommendations:overviewRecommendations,onArchive:p=>navigate(path(p)),onTask:id=>navigate('/tasks?task='+id),onCreateTask:(p,specific)=>navigate('/tasks?create_for='+p.id+(specific?'&work=specific':''))}}/>;}
