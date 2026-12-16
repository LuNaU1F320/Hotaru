import type { Milestone } from '../types/milestone';

export const UNASSIGNED_OWNER = '미지정';

/**
 * Normalizes a list of assignee names: trims whitespace, removes empty entries and duplicates,
 * and drops the placeholder `'미지정'` whenever at least one real assignee is present.
 */
export function normalizeOwnerList(owners: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of owners) {
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    cleaned.push(name);
  }
  const concrete = cleaned.filter(name => name !== UNASSIGNED_OWNER);
  return concrete.length > 0 ? concrete : cleaned.length > 0 ? [UNASSIGNED_OWNER] : [];
}

/**
 * Returns the canonical assignee list for a milestone, reading `owners` when present
 * and falling back to legacy `owner`.
 */
export function getMilestoneOwners(
  milestone: Pick<Milestone, 'owner' | 'owners'>
): string[] {
  if (Array.isArray(milestone.owners) && milestone.owners.length > 0) {
    const normalized = normalizeOwnerList(milestone.owners);
    if (normalized.length > 0) return normalized;
  }
  const single = String(milestone.owner ?? '').trim();
  return single ? [single] : [];
}

/** Returns true when `ownerName` is among the milestone's assignees. */
export function milestoneHasOwner(
  milestone: Pick<Milestone, 'owner' | 'owners'>,
  ownerName: string
): boolean {
  const target = ownerName.trim();
  if (!target) return false;
  return getMilestoneOwners(milestone).includes(target);
}

/** Human-readable comma-separated summary of a milestone's assignees. */
export function formatMilestoneOwners(
  milestone: Pick<Milestone, 'owner' | 'owners'>,
  emptyLabel = UNASSIGNED_OWNER
): string {
  const owners = getMilestoneOwners(milestone);
  if (owners.length === 0) return emptyLabel;
  return owners.join(', ');
}

export function areOwnerListsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Builds synchronized `{ owner, owners }` fields from a candidate list of assignees.
 * `owners` is kept when multiple assignees exist or when `keepSingleArray` is true
 * (preserving CRDT list tracking once a milestone uses multi-owner editing).
 */
export function buildOwnersFields(
  owners: readonly unknown[],
  keepSingleArray = false
): { owner: string; owners?: string[] } {
  const normalized = normalizeOwnerList(owners).filter(name => name !== UNASSIGNED_OWNER);
  if (normalized.length === 0) {
    return { owner: UNASSIGNED_OWNER, owners: undefined };
  }
  return {
    owner: normalized[0],
    ...(normalized.length > 1 || keepSingleArray ? { owners: normalized } : { owners: undefined })
  };
}

/**
 * Reconciles a milestone patch that touches `owner` and/or `owners` so both fields remain consistent.
 * Returns null if the patch touches neither field.
 */
export function resolveOwnersPatch(
  current: Pick<Milestone, 'owner' | 'owners'>,
  patch: Partial<Pick<Milestone, 'owner' | 'owners'>>
): { owner: string; owners?: string[] } | null {
  const hasOwners = 'owners' in patch;
  const hasOwner = 'owner' in patch;
  if (!hasOwners && !hasOwner) return null;

  if (hasOwners && patch.owners !== undefined) {
    const keepSingleArray = Array.isArray(current.owners);
    return buildOwnersFields(patch.owners, keepSingleArray);
  }

  const single = String(patch.owner ?? '').trim();
  if (!single || single === UNASSIGNED_OWNER) {
    return { owner: UNASSIGNED_OWNER, owners: undefined };
  }
  return {
    owner: single,
    ...(Array.isArray(current.owners) ? { owners: [single] } : { owners: undefined })
  };
}

export function applyOwnersFields<T extends Pick<Milestone, 'owner' | 'owners'>>(
  milestone: T,
  resolved: { owner: string; owners?: string[] }
): T {
  const next = { ...milestone, owner: resolved.owner };
  if (resolved.owners && resolved.owners.length > 0) {
    next.owners = resolved.owners;
  } else {
    delete next.owners;
  }
  return next;
}

/** Replaces `oldName` with `newName` across `owner` and `owners` without touching unrelated milestones. */
export function renameOwnerInMilestone(m: Milestone, oldName: string, newName: string): Milestone {
  if (oldName === newName) return m;
  const currentOwners = getMilestoneOwners(m);
  if (!currentOwners.includes(oldName)) return m;

  const replaced = normalizeOwnerList(
    currentOwners.map(name => (name === oldName ? newName : name))
  );
  const keepArray = Array.isArray(m.owners) || replaced.length > 1;
  return applyOwnersFields(m, buildOwnersFields(replaced, keepArray));
}
