import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n/i18n';
import { SettingsProvider } from '@/app/settings-context';
import { Chip, ChipRemove } from '@/components/ui/chip';
import { Combobox, Select } from '@/components/ui/combobox';
import { NumberField } from '@/components/ui/number-field';
import { RadioGroup, RadioItem } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/tabs';
import { ButtonRow } from '@/components/ui/button-row';

function wrap(node: React.ReactNode) {
  return render(<SettingsProvider><I18nProvider>{node}</I18nProvider></SettingsProvider>);
}

describe('Chip', () => {
  it('keeps the visible close disc inside the border and the click target at 24px', () => {
    wrap(<Chip><bdi>Daily scrum</bdi><ChipRemove label="Remove Daily scrum" onClick={() => undefined} /></Chip>);
    const chip = document.querySelector('[data-slot="chip"]')!;
    const close = screen.getByRole('button', { name: 'Remove Daily scrum' });
    // The chip is 24px with a 1px border: 22px inside. A 16px disc fits; the old 24px disc did not.
    expect(chip.className).toContain('h-6');
    expect(close.className).toContain('size-4');
    expect(close.className).toContain('before:-inset-1');
    expect(chip.className).toContain('whitespace-nowrap');
  });

  it('removes without triggering the chip', () => {
    const outer = vi.fn();
    const remove = vi.fn();
    wrap(<Chip onClick={outer}>x<ChipRemove label="Remove x" onClick={remove} /></Chip>);
    fireEvent.click(screen.getByRole('button', { name: 'Remove x' }));
    expect(remove).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
  });
});

describe('Select and Combobox', () => {
  const options = [
    { value: 'auto', label: 'Auto' },
    { value: 'jalali', label: 'Jalali' },
    { value: 'gregorian', label: 'Gregorian' },
  ];

  it('is not a native select and picks with the mouse', async () => {
    const onChange = vi.fn();
    wrap(<Select label="Calendar" value="auto" onChange={onChange} options={options} />);
    expect(document.querySelector('select')).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Calendar' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Jalali' }));
    expect(onChange).toHaveBeenCalledWith('jalali');
  });

  it('picks with the keyboard', async () => {
    const onChange = vi.fn();
    wrap(<Select label="Calendar" value="auto" onChange={onChange} options={options} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Calendar' }));
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('jalali');
  });

  it('filters by what is typed, groups, and offers custom values', async () => {
    const onChange = vi.fn();
    wrap(
      <Combobox
        label="Model"
        value=""
        onChange={onChange}
        options={[
          { value: 'a|gpt-6', label: 'gpt-6', group: 'Codex' },
          { value: 'b|llama', label: 'llama', group: 'Ollama' },
        ]}
        custom={(text) => [{ value: `a|${text}`, label: `Use ${text}` }]}
      />,
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }));
    expect(await screen.findByText('Codex')).toBeVisible();
    expect(screen.getByText('Ollama')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), { target: { value: 'lla' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(screen.getByRole('option', { name: /llama/ })).toBeVisible();
    fireEvent.click(screen.getByRole('option', { name: 'Use lla' }));
    expect(onChange).toHaveBeenCalledWith('a|lla');
  });

  it('searches in the field itself and keeps only a listed choice', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    wrap(<Combobox label="Calendar" value="auto" onChange={onChange} options={options} />);
    const field = screen.getByRole('combobox', { name: 'Calendar' });
    expect(field).toHaveValue('Auto');
    await user.click(field);
    expect(document.querySelectorAll('input')).toHaveLength(1);
    await user.keyboard('nothing like this');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(field).toHaveValue('Auto');
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard('jal');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('jalali');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('shows the placeholder when nothing is chosen', () => {
    wrap(<Select label="Calendar" value="" onChange={() => undefined} options={options} placeholder="Pick one" />);
    expect(screen.getByRole('combobox', { name: 'Calendar' })).toHaveTextContent('Pick one');
  });
});

describe('NumberField', () => {
  function Host({ onChange }: { onChange?: (value: number) => void }) {
    const [value, setValue] = useState(3);
    return <NumberField label="Days" min={1} max={30} value={value} onChange={(next) => { setValue(next); onChange?.(next); }} />;
  }

  it('is not a native number input and steps within its range', () => {
    const onChange = vi.fn();
    wrap(<Host onChange={onChange} />);
    expect(document.querySelector('input[type="number"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    expect(onChange).toHaveBeenLastCalledWith(4);
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    expect(onChange).toHaveBeenLastCalledWith(1);
    expect(screen.getByRole('button', { name: 'Decrease' })).toBeDisabled();
  });

  it('clamps typed values when it loses focus and never reports an invalid number', () => {
    const onChange = vi.fn();
    wrap(<Host onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Days' });
    fireEvent.change(input, { target: { value: '99' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(30);
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.blur(input);
    expect(input).toHaveValue('30');
  });
});

describe('SegmentedControl', () => {
  it('never wraps a segment, truncates with a tooltip, and keeps the pressed state', () => {
    const onChange = vi.fn();
    wrap(
      <SegmentedControl
        label="Categories"
        value="suggest"
        onChange={onChange}
        options={[
          { value: 'suggest', label: 'Suggest categories (recommended)' },
          { value: 'auto', label: 'Apply automatically' },
        ]}
      />,
    );
    const first = screen.getByRole('button', { name: 'Suggest categories (recommended)' });
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(first).toHaveAttribute('title', 'Suggest categories (recommended)');
    expect(first.className).toContain('whitespace-nowrap');
    expect(first.className).toContain('h-7');
    fireEvent.click(screen.getByRole('button', { name: 'Apply automatically' }));
    expect(onChange).toHaveBeenCalledWith('auto');
  });

  it('can be disabled as a whole', () => {
    wrap(<SegmentedControl label="x" disabled value="a" onChange={() => undefined} options={[{ value: 'a', label: 'A' }]} />);
    expect(screen.getByRole('button', { name: 'A' })).toBeDisabled();
  });
});

describe('RadioGroup and ButtonRow', () => {
  it('uses real radios from the shared component', async () => {
    const onChange = vi.fn();
    wrap(
      <RadioGroup value="new" onValueChange={onChange} aria-label="Backfill">
        <RadioItem value="new">Only new mail</RadioItem>
        <RadioItem value="3">Last 3 days</RadioItem>
      </RadioGroup>,
    );
    expect(document.querySelector('input[type="radio"]')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Last 3 days' }));
    expect(onChange).toHaveBeenCalledWith('3');
  });

  it('wraps between buttons, not inside them', () => {
    wrap(<ButtonRow><button type="button" className="whitespace-nowrap">One</button></ButtonRow>);
    expect(document.querySelector('[data-slot="button-row"]')!.className).toContain('flex-wrap');
  });
});

describe('the lint that keeps the controls in one place', () => {
  it('rejects a native select in feature code', async () => {
    const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { spawnSync } = await import('node:child_process');
    const root = mkdtempSync(join(tmpdir(), 'lint-'));
    const feature = join(root, 'ui/src/components/settings');
    mkdirSync(feature, { recursive: true });
    mkdirSync(join(root, 'scripts'), { recursive: true });
    const { readFileSync } = await import('node:fs');
    const script = readFileSync(join(__dirname, '../../scripts/check-tokens.mjs'), 'utf8');
    writeFileSync(join(root, 'scripts/check-tokens.mjs'), script);
    writeFileSync(join(feature, 'bad.tsx'), 'export const A = () => <select><option>x</option></select>;\n');
    const result = spawnSync('node', [join(root, 'scripts/check-tokens.mjs')], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('native <select>');
    writeFileSync(join(feature, 'bad.tsx'), 'export const A = () => <input type="number" />;\n');
    expect(spawnSync('node', [join(root, 'scripts/check-tokens.mjs')], { encoding: 'utf8' }).stderr).toContain('native input type');
    writeFileSync(join(feature, 'bad.tsx'), 'export const A = () => <Input className="rounded-full h-12" />;\n');
    expect(spawnSync('node', [join(root, 'scripts/check-tokens.mjs')], { encoding: 'utf8' }).stderr).toContain('border/rounded/size override');
    writeFileSync(join(feature, 'bad.tsx'), 'export const A = () => <Input className="w-24" />;\n');
    expect(spawnSync('node', [join(root, 'scripts/check-tokens.mjs')], { encoding: 'utf8' }).status).toBe(0);
  });
});

