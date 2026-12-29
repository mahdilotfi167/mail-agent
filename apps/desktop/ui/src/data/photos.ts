import { useSyncExternalStore } from 'react';
import { mailCommand } from '@/api/client';

/**
 * Profile pictures for the people on screen. An avatar asks for its address;
 * everything asked for in the same moment goes to the runtime as one request.
 * The runtime keeps the pictures (and the "no picture" answers) on disk, so this
 * only holds what the window has seen. An address is asked about at most once
 * per window unless `refreshPhotos` is called.
 */
const MAX_PER_REQUEST = 40;
const BATCH_DELAY_MS = 30;
/** How long an address the runtime could not reach waits before it is asked again. */
const RETRY_AFTER_MS = 30_000;

type Listener = () => void;

const photos = new Map<string, string>();
const asked = new Set<string>();
const queue = new Set<string>();
const retryAt = new Map<string, number>();
const listeners = new Set<Listener>();
let timer: ReturnType<typeof setTimeout> | undefined;
let version = 0;
let enabled = true;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

export function normalizeAddress(address: string | undefined): string {
  return (address ?? '').trim().toLowerCase();
}

async function flush() {
  timer = undefined;
  const batch = [...queue].slice(0, MAX_PER_REQUEST);
  for (const address of batch) queue.delete(address);
  if (batch.length === 0) return;
  try {
    const response = await mailCommand('people_photos', { addresses: batch });
    let changed = false;
    for (const [address, url] of Object.entries(response.photos ?? {})) {
      if (photos.get(address) !== url) {
        photos.set(address, url);
        changed = true;
      }
    }
    // Addresses the runtime could not reach (offline, throttled) are asked
    // about again by a later render, after a pause.
    for (const address of response.unchecked ?? []) retryAt.set(address, Date.now() + RETRY_AFTER_MS);
    if (changed) emit();
  } catch {
    // Not connected or offline: forget the attempt so a later render asks again.
    for (const address of batch) asked.delete(address);
  }
  if (queue.size > 0) schedule();
}

function schedule() {
  if (timer === undefined) timer = setTimeout(() => void flush(), BATCH_DELAY_MS);
}

function request(address: string) {
  if (!enabled || !address.includes('@')) return;
  if (asked.has(address) && !((retryAt.get(address) ?? Infinity) <= Date.now())) return;
  retryAt.delete(address);
  asked.add(address);
  queue.add(address);
  schedule();
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The picture for `email` as a `data:` URL, or undefined (initials are shown). */
export function usePhoto(email: string | undefined): string | undefined {
  const address = normalizeAddress(email);
  useSyncExternalStore(subscribe, () => version, () => 0);
  if (address) request(address);
  return photos.get(address);
}

/** Ask the server again for every address on screen (used by a manual refresh). */
export async function refreshPhotos(addresses: string[]) {
  const wanted = [...new Set(addresses.map(normalizeAddress).filter((address) => address.includes('@')))].slice(0, MAX_PER_REQUEST);
  if (wanted.length === 0) return;
  const response = await mailCommand('people_photos', { addresses: wanted, refresh: true });
  for (const address of wanted) {
    const url = response.photos[address];
    if (url) photos.set(address, url);
    else photos.delete(address);
  }
  emit();
}

/** Tests and sign-out: drop everything this window knows. */
export function resetPhotos(options: { enabled?: boolean } = {}) {
  photos.clear();
  asked.clear();
  queue.clear();
  retryAt.clear();
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  enabled = options.enabled ?? true;
  emit();
}
