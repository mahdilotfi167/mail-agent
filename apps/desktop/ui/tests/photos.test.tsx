import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import * as client from '@/api/client';
import { Avatar } from '@/components/ui/avatar';
import { refreshPhotos, resetPhotos } from '@/data/photos';

const PIXEL = 'data:image/png;base64,AAAA';

describe('profile pictures in avatars', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetPhotos();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function spyPhotos(photos: Record<string, string>) {
    return vi.spyOn(client, 'mailCommand').mockImplementation((async (op: string) => {
      if (op === 'people_photos') return { photos };
      throw new Error(`unexpected ${op}`);
    }) as never);
  }

  it('shows initials first, then the picture, and asks once for everyone on screen', async () => {
    const spy = spyPhotos({ 'sara@example.test': PIXEL });
    const { container } = render(
      <>
        <Avatar name="Sara Ahmadi" email="Sara@Example.Test" />
        <Avatar name="Sara Ahmadi" email="sara@example.test" size={18} />
        <Avatar name="Ali Reza" email="ali@example.test" />
      </>,
    );
    expect(screen.getAllByText('SA').length).toBe(2);
    expect(container.querySelector('img')).toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(60); });

    // One batched request, addresses lower-cased and de-duplicated.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![1]).toEqual({ addresses: ['sara@example.test', 'ali@example.test'] });
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute('src', PIXEL);
    expect(images[0]).toHaveAttribute('alt', '');
    // The person without a picture keeps initials.
    expect(screen.getByText('AR')).toBeVisible();
  });

  it('does not ask again for an address it already asked about', async () => {
    const spy = spyPhotos({});
    const { rerender } = render(<Avatar name="Ali" email="ali@example.test" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    rerender(<><Avatar name="Ali" email="ali@example.test" /><Avatar name="Ali" email="ali@example.test" size={20} /></>);
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('keeps initials and tries again later when the runtime is unreachable', async () => {
    const spy = vi.spyOn(client, 'mailCommand').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ photos: { 'ali@example.test': PIXEL } } as never);
    const { container, rerender } = render(<Avatar name="Ali Reza" email="ali@example.test" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(screen.getByText('AR')).toBeVisible();
    expect(container.querySelector('img')).toBeNull();
    rerender(<Avatar name="Ali Reza" email="ali@example.test" size={40} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(container.querySelector('img')).not.toBeNull();
  });

  it('asks again later for addresses the runtime could not reach, but not for the others', async () => {
    const spy = vi
      .spyOn(client, 'mailCommand')
      .mockResolvedValueOnce({ photos: { 'a@example.test': PIXEL }, unchecked: ['c@example.test'] } as never)
      .mockResolvedValue({ photos: { 'c@example.test': PIXEL }, unchecked: [] } as never);
    const people = (size: number) => (
      <>
        <Avatar name="Ann" email="a@example.test" size={size} />
        <Avatar name="Bob" email="b@example.test" size={size} />
        <Avatar name="Cy" email="c@example.test" size={size} />
      </>
    );
    const { container, rerender } = render(people(32));
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(container.querySelectorAll('img')).toHaveLength(1);
    // Not at once: an unreachable server is given a pause.
    rerender(people(33));
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
    rerender(people(34));
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    // Only the address that was not reached is asked about again.
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1]![1]).toEqual({ addresses: ['c@example.test'] });
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });

  it('never asks for something that is not an address', async () => {
    const spy = spyPhotos({});
    render(<><Avatar name="Team" /><Avatar name="Group" email="not-an-address" /></>);
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(spy).not.toHaveBeenCalled();
  });

  it('a manual refresh replaces and removes pictures', async () => {
    spyPhotos({ 'sara@example.test': PIXEL });
    const { container } = render(<Avatar name="Sara Ahmadi" email="sara@example.test" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(container.querySelector('img')).not.toBeNull();
    spyPhotos({});
    await act(async () => { await refreshPhotos(['sara@example.test']); });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('SA')).toBeVisible();
  });
});
