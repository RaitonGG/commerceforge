import type { Plan } from '../config.js';

/**
 * Plan entitlements. The only limit that blocks an action is the plan's
 * active-project count and its monthly allowances. Archived projects never
 * count and are never deleted on downgrade.
 */

export interface UsageSnapshot { activeProjects: number; aiCreditsThisMonth: number; mediaRendersThisMonth: number; }

export type Gate = { ok: true } | { ok: false; code: 'project_limit' | 'member_limit' | 'ai_limit' | 'media_limit' | 'inactive_subscription'; message: string };

export function canActivateProject(plan: Plan, usage: UsageSnapshot, subscriptionActive: boolean): Gate {
  if (!subscriptionActive) return { ok: false, code: 'inactive_subscription', message: 'Your subscription is not active. Choose a plan to continue.' };
  if (plan.activeProjects === null) return { ok: true };
  if (usage.activeProjects >= plan.activeProjects) {
    return { ok: false, code: 'project_limit', message: `${plan.name} includes ${plan.activeProjects} active product${plan.activeProjects === 1 ? '' : 's'}. Archive one or upgrade to add another.` };
  }
  return { ok: true };
}

export function canSpendAi(plan: Plan, usage: UsageSnapshot, cost: number): Gate {
  if (plan.monthlyAiCredits === null) return { ok: true };
  if (usage.aiCreditsThisMonth + cost > plan.monthlyAiCredits) {
    return { ok: false, code: 'ai_limit', message: `This would exceed the ${plan.monthlyAiCredits} AI credits included this month.` };
  }
  return { ok: true };
}

export function canRenderMedia(plan: Plan, usage: UsageSnapshot): Gate {
  if (plan.monthlyMediaRenders === null) return { ok: true };
  if (usage.mediaRendersThisMonth >= plan.monthlyMediaRenders) {
    return { ok: false, code: 'media_limit', message: `You have used the ${plan.monthlyMediaRenders} media renders included this month.` };
  }
  return { ok: true };
}

export function canAddMember(plan: Plan, members: number): Gate {
  if (plan.teamMembers === null) return { ok: true };
  if (members >= plan.teamMembers) return { ok: false, code: 'member_limit', message: `${plan.name} includes ${plan.teamMembers} team member${plan.teamMembers === 1 ? '' : 's'}. Remove one or upgrade to add another.` };
  return { ok: true };
}

/** After a downgrade: which projects must be archived (the user chooses which to keep). */
export function overLimit(plan: Plan, activeProjects: number): number {
  if (plan.activeProjects === null) return 0;
  return Math.max(0, activeProjects - plan.activeProjects);
}
