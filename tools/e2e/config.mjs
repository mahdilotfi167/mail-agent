// Real test accounts and servers come from the environment, never from the repo.
const env = (name, fallback) => (process.env[name] || fallback).trim();

export const origin = new URL(env('E2E_ORIGIN', 'https://mail.example.test')).origin;
export const me = env('E2E_ME', 'me@example.test').toLowerCase();
export const peer = env('E2E_PEER', 'peer@example.test').toLowerCase();
// Text shown on each mailbox's root folder in Outlook on the web.
export const meLabel = env('E2E_ME_LABEL', me).toLowerCase();
export const peerLabel = env('E2E_PEER_LABEL', peer).toLowerCase();

export const sameAddress = (value, expected) => typeof value === 'string' && value.trim().toLowerCase() === expected;
