import { Milestone } from '../types/milestone';
import { getMilestoneOwners, milestoneHasOwner } from './milestoneOwners';

export const MILESTONE_CATEGORIES = [
  '기능 개발',
  '버그 수정',
  '연동/인프라',
  '기획/디자인',
  'QA/릴리즈'
] as const;

export function getCategoryOptions(milestones: Milestone[], customCategories: string[] = []): string[] {
  const set = new Set<string>(MILESTONE_CATEGORIES);
  for (const cat of customCategories) {
    const trimmed = cat.trim();
    if (trimmed) set.add(trimmed);
  }
  for (const m of milestones) {
    const trimmed = m.category?.trim();
    if (trimmed) set.add(trimmed);
  }
  return Array.from(set);
}

export function inferMilestoneCategory(m: Milestone): string {
  if (m.category && m.category.trim()) return m.category.trim();
  const title = (m.title || '').toLowerCase();
  if (m.isDiamond || title.includes('릴리즈') || title.includes('release') || title.includes('배포') || title.includes('qa')) {
    return 'QA/릴리즈';
  }
  if (title.includes('버그') || title.includes('bug') || title.includes('수정') || title.includes('충돌') || title.includes('오류')) {
    return '버그 수정';
  }
  if (title.includes('연동') || title.includes('동기화') || title.includes('mcp') || title.includes('포트') || title.includes('인프라') || title.includes('브리지')) {
    return '연동/인프라';
  }
  if (title.includes('기획') || title.includes('디자인') || title.includes('탬플릿') || title.includes('템플릿') || title.includes('카피')) {
    return '기획/디자인';
  }
  return '기능 개발';
}

export interface MilestoneFilterCriteria {
  searchQuery: string;
  filterOwner: string;
  filterFeature: string;
  filterTask: string;
  filterPhase?: string;
}

export function getUniqueOwners(milestones: Milestone[]): string[] {
  const set = new Set<string>();
  for (const m of milestones) {
    for (const owner of getMilestoneOwners(m)) {
      if (owner) set.add(owner);
    }
  }
  return Array.from(set);
}

export function getUniqueCategories(milestones: Milestone[], customCategories: string[] = []): string[] {
  const set = new Set<string>();
  for (const m of milestones) {
    set.add(inferMilestoneCategory(m));
  }
  for (const cat of customCategories) {
    const trimmed = cat.trim();
    if (trimmed) set.add(trimmed);
  }
  return Array.from(set);
}

export function getFilteredMilestones(
  milestones: Milestone[],
  criteria: MilestoneFilterCriteria
): Milestone[] {
  const q = criteria.searchQuery.trim().toLowerCase();

  return milestones.filter(m => {
    if (criteria.filterOwner !== 'all' && !milestoneHasOwner(m, criteria.filterOwner)) {
      return false;
    }

    if (criteria.filterFeature !== 'all' && inferMilestoneCategory(m) !== criteria.filterFeature) {
      return false;
    }

    if (criteria.filterTask !== 'all') {
      const doneCount = m.subtasks.filter(s => s.done).length;
      const isCompleted = m.subtasks.length > 0 && doneCount === m.subtasks.length;

      if (criteria.filterTask === 'on_track') {
        if (m.status !== 'on_track') return false;
      } else if (criteria.filterTask === 'at_risk') {
        if (m.status !== 'at_risk') return false;
      } else if (criteria.filterTask === 'delayed') {
        if (m.status !== 'delayed') return false;
      } else if (criteria.filterTask === 'incomplete') {
        if (isCompleted) return false;
      } else if (criteria.filterTask === 'completed') {
        if (!isCompleted) return false;
      } else if (criteria.filterTask === 'diamond') {
        if (!m.isDiamond) return false;
      }
    }

    if (criteria.filterPhase && criteria.filterPhase !== 'all') {
      if (criteria.filterPhase === 'unassigned') {
        if (m.phase) return false;
      } else if (m.phase !== criteria.filterPhase) {
        return false;
      }
    }

    if (q) {
      const matchesTitle = m.title.toLowerCase().includes(q);
      const matchesId = m.id.toLowerCase().includes(q);
      const matchesOwner = getMilestoneOwners(m).some(o => o.toLowerCase().includes(q));
      const matchesSubtask = m.subtasks.some(s => s.title.toLowerCase().includes(q));
      if (!matchesTitle && !matchesId && !matchesOwner && !matchesSubtask) {
        return false;
      }
    }

    return true;
  });
}
