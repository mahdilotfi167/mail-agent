#!/usr/bin/env node
// DESIGN.md §16.2: components use role tokens and logical properties only.
// Raw hex values are allowed in tokens.css (and only there). Arbitrary type
// sizes and physical margins/paddings are rejected in components.
// DESIGN.md §6.1a: feature code uses the shared controls in components/ui/ and
// never native form widgets, hand-made toggle groups or hand-made chip closers.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../ui/src/', import.meta.url).pathname;
const failures = [];

// Single toggle buttons whose pressed state is their meaning. Groups of
// options use SegmentedControl instead.
const TOGGLE_FILES = new Set([
  'components/mail/flag-button.tsx',
  'components/mail/meeting-card.tsx',
  'components/shell/sidebar.tsx',
]);
const NATIVE_INPUT_TYPES = /type=(?:"|')(?:number|radio|checkbox|range|date|time|datetime-local|month|week|color)(?:"|')/g;

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path);
    else if (/\.(tsx?|css)$/.test(entry)) check(path);
  }
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

function check(path) {
  const rel = relative(root, path);
  if (rel === 'styles/tokens.css' || rel.endsWith('tokens.css')) return;
  // The CSS allowlist has to name physical properties because sender mail uses
  // them; those strings are policy data, not component styling.
  const policyFile = rel.endsWith('mail/content/sanitize.ts');
  const source = readFileSync(path, 'utf8');
  const inControls = rel.startsWith('components/ui/');
  const inDev = rel.startsWith('components/dev/');

  // Known gap: there is no shared date-time picker yet. New code must not add
  // more native date inputs; this file is the only exception.
  const dateGap = rel === 'components/calendar/calendar-view.tsx';
  if (!inControls && /\.tsx?$/.test(rel)) {
    for (const [label, pattern] of [
      ['native <select> (use Select or Combobox)', /<select\b/g],
      ['native <datalist> (use Combobox)', /<datalist\b/g],
      ['native input type (use NumberField, RadioGroup, Checkbox, Switch)', NATIVE_INPUT_TYPES],
      ['hand-made aria-pressed group (use SegmentedControl)', /aria-pressed=/g],
      ['hand-made chip close button (use ChipRemove)', /flex size-[\d.]+ items-center justify-center rounded-full[^"'`]*\bhover:bg-surface-hover/g],
      ['border/rounded/size override on a control (use layout classes only)', /<(?:Input|Select|Combobox|NumberField|SegmentedControl)\b[^>]*className=(?:"|')[^"']*\b(?:border|rounded|h-\d|bg-)[^"']*(?:"|')/g],
    ]) {
      let match;
      while ((match = pattern.exec(source))) {
        if (label.startsWith('hand-made aria-pressed') && TOGGLE_FILES.has(rel)) continue;
        if (label.startsWith('hand-made chip') && TOGGLE_FILES.has(rel)) continue;
        if (inDev) continue;
        if (dateGap && label.startsWith('native input type')) continue;
        failures.push(`${rel}:${lineOf(source, match.index)} ${label}`);
      }
    }
  }

  for (const [label, pattern] of [
    ['raw hex colour', /#[0-9a-fA-F]{3,8}\b/g],
    ['arbitrary type size', /text-\[\d/g],
    ['physical margin', /\b(?:ml|mr)-[a-z0-9[]/g],
    ['physical padding', /\b(?:pl|pr)-[a-z0-9[]/g],
    ['physical inset', /\b(?:left|right)-[a-z0-9[]/g],
    ['physical text align', /text-(?:left|right)\b/g],
  ]) {
    let match;
    while ((match = pattern.exec(source))) {
      // Allow hex inside CSS variables in the mail frame fallbacks only.
      if (rel.includes('mail-body-frame') && label === 'raw hex colour') continue;
      if (policyFile && label.startsWith('physical')) continue;
      failures.push(`${rel}:${lineOf(source, match.index)} ${label}: ${match[0]}`);
    }
  }
}

walk(root);
if (failures.length > 0) {
  console.error('Token/logical-property check failed:\n' + failures.map((item) => `  ${item}`).join('\n'));
  process.exit(1);
}
console.log('Token/logical-property check passed.');
