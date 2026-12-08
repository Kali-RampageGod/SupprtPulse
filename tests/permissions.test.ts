import { describe, expect, it } from 'vitest';
import { canManageWorkspace, memberChangeError } from '../src/server/permissions';

describe('role permissions', () => {
  it('lets only Owner and Admin manage the workspace', () => {
    expect(canManageWorkspace('Owner')).toBe(true);
    expect(canManageWorkspace('Admin')).toBe(true);
    expect(canManageWorkspace('Agent')).toBe(false);
  });

  it('stops an Agent from changing roles', () => {
    expect(
      memberChangeError({ actorRole: 'Agent', targetRole: 'Agent', nextRole: 'Admin', ownerCount: 1 })
    ).not.toBeNull();
  });

  it('stops an Admin from creating or removing an Owner', () => {
    expect(
      memberChangeError({ actorRole: 'Admin', targetRole: 'Agent', nextRole: 'Owner', ownerCount: 1 })
    ).not.toBeNull();
    expect(
      memberChangeError({ actorRole: 'Admin', targetRole: 'Owner', nextRole: null, ownerCount: 2 })
    ).not.toBeNull();
  });

  it('keeps at least one Owner', () => {
    expect(
      memberChangeError({ actorRole: 'Owner', targetRole: 'Owner', nextRole: 'Agent', ownerCount: 1 })
    ).not.toBeNull();
    expect(
      memberChangeError({ actorRole: 'Owner', targetRole: 'Owner', nextRole: 'Agent', ownerCount: 2 })
    ).toBeNull();
  });
});
