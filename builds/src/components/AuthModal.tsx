'use client';

import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
  /** aria-labelledby target id — pass the id of the heading rendered inside `children`. */
  labelledBy: string;
}

/**
 * AuthModal — shared shell for the ken-auth-redesign Loop project.
 *
 * WHY: Every screen in the auth flow (signup-email, signup-otp, login, etc.) shares the
 * same centered-card-over-scrim shell. Built once here so later screens only swap the
 * inner content, not the modal chrome.
 *
 * Shell choice (spec Uncertainty #A) — attempted `ui/dialog.tsx` (Radix) this iteration,
 * then reverted; see "Shell attempt + revert" note below for the full reasoning. Landed
 * back on this hand-rolled shell, whose structural classes (overlay `bg-black/50`,
 * card `rounded-[10px]` / `p-6 md:p-8` / `shadow-2xl`, close `top-4 right-4` `w-11 h-11`
 * `text-black/40 hover:text-black`) are modeled on `atoms/ContactModal.tsx`'s real,
 * already-compiling classes — not invented.
 *
 * Shell attempt + revert (this iteration): tried rebuilding on
 * `design-system/core-v2/src/ui/dialog.tsx` (Radix `Dialog`/`DialogContent`) as the more
 * genuinely reusable, composable DS primitive — `ContactModal.tsx` is a single-purpose
 * lead-capture form that doesn't accept `children` and isn't designed as a generic shell,
 * so "reusing" it only ever means copying its JSX pattern, not consuming a shared
 * component; `ui/dialog.tsx` is a real composable wrapper meant for exactly this.
 * `@radix-ui/react-dialog` resolved cleanly (already a `core-v2` peer dep) and typecheck/
 * build/lint all passed. But a live render check caught a hard blocker invisible to
 * build tooling: `ui/dialog.tsx` has zero prior consumers anywhere in the workspace
 * (verified by grep), so its Tailwind classes — `fixed`, `top-[50%]`, `translate-x-[-50%]`,
 * `z-50`, etc. — were never captured by the DS's pre-generated
 * `design-system/core-v2/src/styles/_safelist.generated.css`, and this project's own
 * Tailwind v4 content scan doesn't reach into `core-v2/src/ui/dialog.tsx` either. Result:
 * the dialog rendered with `position: static` and no centering — content pushed below the
 * viewport, invisible, confirmed via computed-style inspection at 1440x900 (DevTools:
 * `dialog-content` rect `top: 900` = viewport height, `z-index: auto`). That is a real DS
 * build-pipeline gap (out of Loop scope to fix — would mean editing the shared DS's
 * Tailwind/safelist infra, not this project's build), not a design-fidelity judgment call,
 * so reverted rather than leaving a broken render. Flagging to Aura/tech as an infra
 * follow-up: `ui/dialog.tsx` is effectively unusable by any consumer today until either
 * its classes are added to the generated safelist or the content-scan glob is widened.
 *
 * Card sizing (baseline — geometry-strengthened re-analysis): the spec's mandatory
 * Modal/Card Geometry Target section pixel-measured the reference (not estimated) and set
 * a hard numeric target of `max-w-[480px]` with `p-10` (40px, `--spacing-10`) padding on all
 * sides — between the two real DS shell precedents (`ContactModal.tsx` 500px, `ui/dialog.tsx`
 * 512px) and never exceeding 512px. This replaced the prior iteration's `max-w-[640px]`
 * `p-6 md:p-8`, which was the confirmed mechanism behind the "too wide/stretched" user-reported
 * regression. Text wraps inside the resulting ~400px content column; the modal is not widened
 * to fit text.
 *
 * Refinement pass (`signup-flow-refinement.spec.md` §1): outer padding steps down one real DS
 * token, `--spacing-10` (40px) → `--spacing-8` (32px) (`p-10` → `p-8`), and max-width falls out
 * arithmetically from that (400px content column, held fixed, + 2×32px padding = 464px), not
 * an independently eyeballed width. Content column width (400px) and control heights (48px)
 * are unchanged. Backdrop also gains `backdrop-blur-sm` alongside the existing tokenized
 * `--semantic-scrim`, matching `ContactModal.tsx`'s scrim+blur precedent (§3 of the same spec)
 * without regressing to that file's hardcoded `bg-black/50`.
 *
 * Second geometry pass (prior iteration — explicit user-directed tightening, not a QA fix):
 * padding stepped down one more real DS token, `--spacing-8` (32px) → `--spacing-5` (20px)
 * (`p-8` → `p-5`). Content column dropped one clean step below the previous 400px to 384px
 * (400 − 16px, a `--spacing-4` step) — user-directed and explicit, not left as an open
 * question. Max-width fell out arithmetically: 384 + 2×20 = 424px (`max-w-[464px]` →
 * `max-w-[424px]`). No step file hardcodes an independent content width (confirmed by grep —
 * every field/button/label uses `w-full`/`flex-1`, none set their own `max-w`/`w-[…]` at the
 * content-column level), so the content-width change took effect everywhere via this one
 * shell file; only `EmailOtpStep.tsx`'s OTP row also picked up a `justify-center` on its
 * container (no slot resize) to stay visually balanced at the new 384px column (6×48px slots
 * + 5×8px gaps = 328px, was left-packed with 72px slack at 400px, now 56px slack at 384px —
 * centering splits that evenly rather than leaving it one-sided).
 *
 * Padding correction (this iteration — explicit user-directed, supersedes the `--spacing-5`
 * step above mid-flight): padding moves one real DS token back up, `--spacing-5` (20px) →
 * `--spacing-6` (24px) (`p-5` → `p-6`). Verified against the actual token, not assumed:
 * `design-system/tokens/build/tokens.css:260` defines `--spacing-6: 1.5rem` (24px) — confirmed
 * live via `getComputedStyle`, not read off the file alone. Tailwind v4's own default
 * `spacing-*` scale (`N × 0.25rem`) puts its stock `p-6` utility at exactly `1.5rem`/24px too,
 * the same value as this DS's `--spacing-6` token, so the bare Tailwind class is used directly
 * (no arbitrary-value `p-[var(--spacing-6)]` override needed) — matching the same
 * bare-class-when-it-matches pattern this file's own `p-5` used for `--spacing-5` one pass
 * earlier (this file's prior comment above documents that as a value match, not an override;
 * an override would only be needed if the bare Tailwind utility and the DS token diverged in
 * value, which neither `--spacing-5` nor `--spacing-6` do here).
 *
 * Content column stays fixed at 384px (unchanged by this pass — this is a padding-only
 * correction). Max-width falls out arithmetically: 384 + 2×24 = 432px (`max-w-[424px]` →
 * `max-w-[432px]`). Grep-confirmed (again) no step file (`EmailOtpStep.tsx`,
 * `CompleteProfileStep.tsx`, `SignupSuccessStep.tsx`, `SigninSuccessStep.tsx`) hardcodes the
 * old 424px/20px values independently — the sole related mention was a stale comment in
 * `EmailOtpStep.tsx` (updated alongside this change), not a functional class; the OTP row's
 * `justify-center` fix from the prior pass needs no change since the 384px column it balances
 * against is untouched.
 */
export function AuthModal({ isOpen, onClose, children, labelledBy }: AuthModalProps) {
  useEffect(() => {
    /* Fix (iter2 P2 #4): a nested Radix popover (Select/Dropdown/Popover) handles its own
     * Escape-to-close via a document-level `capture: true` listener (Radix's
     * `useEscapeKeydown`), but it does NOT call `stopPropagation()` or `preventDefault()`
     * after dismissing itself — so the same Escape keypress kept bubbling up to this
     * modal's own (bubble-phase) listener and closed the whole modal too. Root cause was
     * listener *timing*, not a missing DS prop: registering our own listener with
     * `capture: true` on `window` means it now runs BEFORE Radix's document-capture
     * listener (capture order is outermost → innermost: window, then document), so we can
     * read the DOM while the popover is still open and bail out — leaving Radix's own
     * handler (which fires next) to close just the popover, per standard combobox
     * behavior. A second Escape press, with no open popover, closes the modal as before. */
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isOpen) return;
      const openPopover = document.querySelector(
        '[data-slot="select-content"], [data-slot="dropdown-menu-content"], [data-slot="popover-content"]',
      );
      if (openPopover) return;
      onClose();
    };
    window.addEventListener('keydown', handleEscape, { capture: true });
    return () => window.removeEventListener('keydown', handleEscape, { capture: true });
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      data-component="AuthModal"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[var(--semantic-scrim)] backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div
        className="bg-white rounded-[var(--radius-card)] max-w-[432px] w-full p-6 relative shadow-2xl animate-in zoom-in-95 duration-200 max-h-[calc(100vh-4rem)] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-11 h-11 flex items-center justify-center text-black/40 hover:text-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-red)] focus-visible:ring-offset-2 rounded"
          aria-label="Close modal"
        >
          <X className="w-6 h-6" />
        </button>
        {children}
      </div>
    </div>
  );
}
