import type { AgentSendContext } from '@/api/types';

/** A prompt another part of the app wants the assistant to run. */
export interface AgentRequest {
  text: string;
  context?: AgentSendContext;
  /** Start a new chat instead of continuing the open one. */
  fresh?: boolean;
}

// Held until the assistant panel takes it, so a request made while the panel is
// still closed is not lost.
let pending: AgentRequest | null = null;
const listeners = new Set<() => void>();

export function askAgent(request: AgentRequest): void {
  pending = request;
  listeners.forEach((listener) => listener());
}

/** Take the waiting request, if there is one. */
export function takeAgentRequest(): AgentRequest | null {
  const request = pending;
  pending = null;
  return request;
}

export function onAgentRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
