import type { ProjectProfileOverride, UserProfile } from '../types/milestone';

/** The profile shown to others while a project is open: project overrides on top of the global profile. */
export function getEffectiveProfile(profile: UserProfile, projectId: string | null | undefined): UserProfile {
  const override = projectId ? profile.projectProfiles?.[projectId] : undefined;
  if (!override) return profile;
  return {
    ...profile,
    nickname: override.nickname?.trim() || profile.nickname,
    role: override.role?.trim() || profile.role,
    color: override.color || profile.color
  };
}

/** Stores an override; empty fields are dropped so the global value applies again. */
export function withProjectProfileOverride(
  profile: UserProfile,
  projectId: string,
  override: ProjectProfileOverride
): UserProfile {
  const cleaned: ProjectProfileOverride = {};
  if (override.nickname?.trim()) cleaned.nickname = override.nickname.trim();
  if (override.role?.trim()) cleaned.role = override.role.trim();
  if (override.color) cleaned.color = override.color;
  const next = { ...(profile.projectProfiles || {}) };
  if (Object.keys(cleaned).length > 0) next[projectId] = cleaned;
  else delete next[projectId];
  return { ...profile, projectProfiles: next };
}
