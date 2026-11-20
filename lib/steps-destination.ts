import { createHash } from 'node:crypto';
import { env } from '@/lib/runtime';
export type StepsDestination = { scope:'personal'|'shared'; goalId:string };
export const personalStepsId = (groupId:string,userId:string) => 'steps-watch-'+createHash('sha256').update(groupId+':'+userId).digest('hex').slice(0,32);
export async function stepsDestination(groupId:string,userId:string):Promise<StepsDestination> {
  const saved=await env.DB.prepare('SELECT scope,goal_id AS goalId FROM steps_destinations WHERE group_id=? AND user_id=?').bind(groupId,userId).first<StepsDestination>();
  if(saved)return saved;
  const goalId=personalStepsId(groupId,userId);
  const promoted=await env.DB.prepare('SELECT id FROM shared_goals WHERE id=? AND group_id=? AND creator_id=?').bind(goalId,groupId,userId).first();
  return {scope:promoted?'shared':'personal',goalId};
}
export async function stepsOptions(groupId:string,userId:string) {
  const personal=await env.DB.prepare("SELECT id AS goalId,title,'personal' AS scope FROM goals WHERE group_id=? AND user_id=? AND period='daily' AND unit='보' AND deleted_at IS NULL ORDER BY created_at").bind(groupId,userId).all<{goalId:string;title:string;scope:'personal'}>();
  const shared=await env.DB.prepare("SELECT g.id AS goalId,g.title,'shared' AS scope FROM shared_goals g JOIN shared_participants p ON p.goal_id=g.id AND p.user_id=? WHERE g.group_id=? AND g.period='daily' AND g.unit='보' AND g.deleted_at IS NULL ORDER BY g.created_at").bind(userId,groupId).all<{goalId:string;title:string;scope:'shared'}>();
  const id=personalStepsId(groupId,userId);
  // A private default is available without creating records during a read.
  return [...shared.results,...personal.results,...(personal.results.some(g=>g.goalId===id)?[]:[{goalId:id,title:'하루 7,000보 · 개인 목표',scope:'personal' as const}])];
}
