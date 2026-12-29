import { useState } from 'react';
import { useI18n } from '@/i18n/i18n';
import { detectDirection } from '@/i18n/direction';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export type DiffLine = { kind: 'same' | 'removed' | 'added'; text: string };

/** Unchanged lines kept around each change. */
const CONTEXT = 2;

export function lineDiff(before: string, after: string, { skipBlank = false } = {}): DiffLine[] {
  const split = (text: string) => (text ? text.split('\n').filter((line) => !skipBlank || line.trim()) : []);
  const a = split(before);
  const b = split(after);
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i]! });
      i++;
      j++;
    } else if (i < a.length && (j >= b.length || common[i + 1]![j]! >= common[i]![j + 1]!)) {
      out.push({ kind: 'removed', text: a[i++]! });
    } else {
      out.push({ kind: 'added', text: b[j++]! });
    }
  }
  return out;
}

/** The lines to show, with each long unchanged run replaced by its length. */
function fold(lines: DiffLine[]): (DiffLine | DiffLine[])[] {
  const near = lines.map((_, index) => lines.slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1).some((line) => line.kind !== 'same'));
  const out: (DiffLine | DiffLine[])[] = [];
  let hidden: DiffLine[] = [];
  const flush = () => {
    // A single line takes as much room as the button that would hide it.
    if (hidden.length === 1) out.push(hidden[0]!);
    else if (hidden.length) out.push(hidden);
    hidden = [];
  };
  lines.forEach((line, index) => {
    if (near[index]) {
      flush();
      out.push(line);
    } else hidden.push(line);
  });
  flush();
  return out;
}

const markers = { same: ' ', removed: '-', added: '+' };

function Row({ line }: { line: DiffLine }) {
  const { t } = useI18n();
  return (
    <div
      data-diff={line.kind}
      className={cn(
        'flex gap-1.5 rounded px-1',
        line.kind === 'removed' && 'bg-surface-negative-secondary text-content-negative-on-secondary',
        line.kind === 'added' && 'bg-surface-positive-secondary text-content-positive-on-secondary',
      )}
    >
      <span className="w-2 shrink-0 select-none font-mono" aria-hidden="true">{markers[line.kind]}</span>
      {line.kind === 'same' ? null : <span className="sr-only">{t(line.kind === 'added' ? 'Added line' : 'Removed line')}</span>}
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words" dir={detectDirection(line.text)}>{line.text}</span>
    </div>
  );
}

/** A git-style line diff. */
export function Diff({ before, after, skipBlank }: { before: string; after: string; skipBlank?: boolean }) {
  const { t, number } = useI18n();
  const [shown, setShown] = useState<Set<number>>(new Set());
  return (
    <div className="max-h-48 overflow-y-auto rounded-lg bg-surface-default-secondary p-1.5 text-xs leading-relaxed" data-testid="diff">
      {fold(lineDiff(before, after, { skipBlank })).map((part, index) => {
        if (!Array.isArray(part)) return <Row key={index} line={part} />;
        if (shown.has(index)) return part.map((line, at) => <Row key={`${index}-${at}`} line={line} />);
        return (
          <Button key={index} variant="ghost" size="sm" onClick={() => setShown((current) => new Set(current).add(index))}>
            {t('Unchanged lines: {count}', { count: number(part.length) })}
          </Button>
        );
      })}
    </div>
  );
}
