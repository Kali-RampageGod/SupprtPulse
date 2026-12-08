import type { MemberRole } from '../types.ts';

export const MEMBER_ROLES: MemberRole[] = ['Owner', 'Admin', 'Agent'];

export function canManageWorkspace(role: MemberRole): boolean {
  return role === 'Owner' || role === 'Admin';
}

export function memberChangeError(input: {
  actorRole: MemberRole;
  targetRole: MemberRole;
  nextRole: MemberRole | null;
  ownerCount: number;
}): string | null {
  const { actorRole, targetRole, nextRole, ownerCount } = input;
  if (!canManageWorkspace(actorRole)) {
    return 'Only an Owner or Admin can manage team members.';
  }
  if (actorRole !== 'Owner' && (targetRole === 'Owner' || nextRole === 'Owner')) {
    return 'Only an Owner can add, change or remove an Owner.';
  }
  if (targetRole === 'Owner' && nextRole !== 'Owner' && ownerCount <= 1) {
    return 'A workspace must keep at least one Owner.';
  }
  return null;
}
