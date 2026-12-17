-- Preserve the original creation event and all individual proposals.
INSERT INTO work_task_events(id,task_id,actor_id,source,kind,before_json,after_json,reason,created_at)
 SELECT 'removal-review-initiator-'||t.id,t.id,s.id,'system','task.initiator_bound',
   json_object('created_by',t.created_by,'initiator_id',t.initiator_id),
   json_object('service_key',s.service_key,'created_by',s.id,'initiator_id',s.id),
   '将清退复核任务的发起人更正为早纪（人事版）',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM work_tasks t JOIN service_subjects s ON s.service_key='saki-hr'
 WHERE t.automation_rule='member.removal_review' AND t.source='rule'
   AND t.initiator_kind='system' AND t.initiator_id IS NULL;

UPDATE work_tasks SET (initiator_id,created_by)=(SELECT id,id FROM service_subjects WHERE service_key='saki-hr')
 WHERE automation_rule='member.removal_review' AND source='rule'
   AND initiator_kind='system' AND initiator_id IS NULL;
