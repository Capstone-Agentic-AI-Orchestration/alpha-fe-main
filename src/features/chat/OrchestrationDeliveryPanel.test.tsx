import { describe, expect, it } from 'vitest';
import { deliveryActionFor } from './OrchestrationDeliveryPanel';
import type { OrchestrationDelivery } from '@/shared/types/delivery';

const delivery = (stage: string, extra = {}) => ({ stage, repairAttempts: 0, ...extra }) as OrchestrationDelivery;
describe('delivery approval controls', () => {
  it('requires control rights for every release action', () => {
    for (const stage of ['dev_approval', 'uat_prepare', 'uat_approval', 'repair_required']) {
      expect(deliveryActionFor(delivery(stage), false, true)).toBeNull();
    }
  });
  it('requires the server-provided UAT capability as well as build control', () => {
    expect(deliveryActionFor(delivery('dev_approval'), true, false)).toBeNull();
    expect(deliveryActionFor(delivery('dev_approval'), true, true)?.action).toBe('enable_uat');
    expect(deliveryActionFor(delivery('uat_prepare'), true, true)?.action).toBe('enable_uat');
    // Approving the build grants delivery into dev only: UAT stays on offer, and a paused grant resumes as dev.
    const devGrant = { ...delivery('dev_sync'), authorization: { actorId: 'p', grantedAt: '', paused: false, scope: 'dev' as const } };
    expect(deliveryActionFor(devGrant, true, true)?.action).toBe('enable_uat');
    expect(deliveryActionFor({ ...devGrant, authorization: { ...devGrant.authorization, paused: true } }, true, true)?.label).toBe('Resume delivery to dev');
    expect(deliveryActionFor(delivery('uat_approval'), true, true)?.action).toBe('enable_uat');
  });
  it('offers no action when blocked, superseded or already ready', () => {
    for (const stage of ['uat_ready', 'blocked', 'superseded']) {
      expect(deliveryActionFor(delivery(stage), true, true)).toBeNull();
    }
  });
  it('lets enabled delivery proceed without another approval and exposes resume when paused', () => {
    expect(deliveryActionFor(delivery('uat_approval', { authorization: { paused: false } }), true, true)).toBeNull();
    expect(deliveryActionFor(delivery('uat_approval', { authorization: { paused: true } }), true, true)?.action).toBe('resume_delivery');
  });
  it('prevents repeated or unbounded repair proposals', () => {
    expect(deliveryActionFor(delivery('repair_required'), true, true)?.action).toBe('prepare_repair');
    expect(deliveryActionFor(delivery('repair_required', { repairAttempts: 2 }), true, true)).toBeNull();
    expect(deliveryActionFor(delivery('repair_required', { repairRunId: 'repair' }), true, true)).toBeNull();
  });
});
