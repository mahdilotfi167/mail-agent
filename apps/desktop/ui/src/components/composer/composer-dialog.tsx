import { useRef, type ComponentProps } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Composer } from './composer';

export function ComposerDialog(props: Omit<ComponentProps<typeof Composer>, 'handle' | 'inline'>) {
  const handle = useRef<{ requestClose: () => void } | null>(null);
  return (
    <Dialog open>
      <DialogContent
        width={760}
        className="p-0"
        onOpenAutoFocus={(event) => event.preventDefault()}
        // A stray click must not close a message, and Escape asks first.
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          if (!(event.target as HTMLElement | null)?.closest?.('input, textarea')) handle.current?.requestClose();
        }}
      >
        <div className="h-[min(680px,calc(100vh-96px))]">
          <Composer {...props} handle={handle} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
