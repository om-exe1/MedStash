import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";

interface DialogModalProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  children: React.ReactNode;
  maxWidthClass?: string;
  closeDisabled?: boolean;
  closeLabel?: string;
}

export const DialogModal: React.FC<DialogModalProps> = ({
  open,
  onClose,
  titleId,
  children,
  maxWidthClass = "max-w-lg",
  closeDisabled = false,
  closeLabel = "Close dialog",
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>, el: HTMLDialogElement) => {
    const r = el.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (closeDisabled) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        pressedOutsideRef.current = isOutsideDialog(e, dialog);
      }}
      onPointerUp={(e) => {
        const dialog = dialogRef.current;
        if (!dialog || closeDisabled) return;
        if (pressedOutsideRef.current && isOutsideDialog(e, dialog)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className={`${maxWidthClass} w-full rounded-2xl shadow-elevated`}
    >
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 relative text-left">
        <button
          type="button"
          onClick={() => {
            if (!closeDisabled) onClose();
          }}
          disabled={closeDisabled}
          className="absolute top-4 right-4 p-2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] rounded-xl hover:bg-[#F1F5F9] transition-colors disabled:opacity-40"
          aria-label={closeLabel}
        >
          <X size={18} aria-hidden="true" />
        </button>
        {children}
      </div>
    </dialog>
  );
};
