import { Modal } from './Modal';
import { Button } from './Button';

export function ConfirmDialog({ open, onClose, title, message, confirmLabel = 'Confirm', danger, onConfirm, loading }) {
  return (
    <Modal open={open} onClose={onClose} title={title} width={360}>
      <div className="flex flex-col gap-4">
        <p className="text-[13.5px] text-ink-secondary leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'accent' : 'primary'}
            className={danger ? '!bg-mauve' : ''}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
