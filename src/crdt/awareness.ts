import { getAwareness } from './provider';
import { ActiveEditor, UserProfile } from '../types/milestone';

let localUser: UserProfile = {
  id: 'u-default',
  nickname: '사용자',
  role: '멤버',
  color: '#4f46e5',
  createdAt: new Date().toISOString()
};

export function setCurrentUserProfile(profile: UserProfile): void {
  localUser = profile;
  getAwareness().setLocalStateField('user', {
    name: profile.nickname,
    role: profile.role,
    color: profile.color,
    avatar: profile.avatar
  });
}

export function getCurrentUserProfile(): UserProfile {
  return localUser;
}

/**
 * Initialize local awareness state
 */
export function initAwareness(): void {
  getAwareness().setLocalState({
    user: {
      name: localUser.nickname,
      role: localUser.role,
      color: localUser.color,
      avatar: localUser.avatar
    },
    milestoneId: null
  });
}

/**
 * Broadcast which milestone the current user is inspecting or editing in the drawer
 */
export function setActiveEditingMilestone(milestoneId: string | null): void {
  getAwareness().setLocalStateField('milestoneId', milestoneId);
}

/**
 * Get list of active editors from all connected instances
 */
export function getActiveEditors(): ActiveEditor[] {
  const states = getAwareness().getStates();
  const editors: ActiveEditor[] = [];

  states.forEach((state, clientId) => {
    if (state.user) {
      editors.push({
        clientId,
        user: state.user,
        milestoneId: state.milestoneId || null
      });
    }
  });

  return editors;
}
