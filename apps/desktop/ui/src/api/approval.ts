import { mockRuntime } from './mock';
import { useMock } from './client';
import { nativeApprovalDecide, nativeApprovalList } from './native';
import type { ApprovalDecisionResult, PendingApprovals } from './types';

export async function approvalList(): Promise<PendingApprovals> {
  return useMock() ? mockRuntime().approvalList() : nativeApprovalList();
}

export async function approvalDecide(
  approvalId: string,
  decision: 'approve' | 'deny',
): Promise<ApprovalDecisionResult> {
  return useMock() ? mockRuntime().approvalDecide(approvalId, decision) : nativeApprovalDecide(approvalId, decision);
}
