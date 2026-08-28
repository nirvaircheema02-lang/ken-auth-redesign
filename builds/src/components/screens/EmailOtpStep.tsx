'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Button, Divider, InlineLink } from '@kenresearch/design-system/atoms';
import { Input } from '@kenresearch/design-system/ui/input';
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from '@kenresearch/design-system/ui/input-otp';
import { LinkedInGlyph } from '../icons/LinkedInGlyph';

export type EmailOtpPhase = 'collecting' | 'verifying';

/** Per-phase copy set — lets both flows consume this one component (spec structural note 2)
    without re-deriving the merge logic per flow. Every string here must be transcribed
    verbatim from the consuming flow's own already-locked Copy Lock (signup-flow.spec.md /
    signin-flow.spec.md Step 1 + Step 2) — this component invents none of it. */
export interface EmailOtpStepCopy {
  collecting: {
    eyebrow: string;
    heading: string;
    subcopy: string;
    /** Helper line under the email field — the one string that genuinely differs in
        wording between flows (sign-up: "Use your professional email address."; sign-in:
        "Use your registered professional email address.") despite the rest of the
        collecting-phase copy being flow-specific too — called out separately here since it
        was previously hardcoded in this component's JSX rather than passed as copy
        (fix applied for the sign-in refinement build, otp-inline-refinement.spec.md §3). */
    helperText: string;
    primaryCta: string;
    footerPrefix: string;
    footerLinkLabel: string;
  };
  verifying: {
    eyebrow: string;
    heading: string;
    /** Function so the masked email can be interpolated at render time. */
    subcopy: (maskedEmail: string) => string;
    primaryCta: string;
    footerLinkLabel: string;
  };
}

export interface EmailOtpStepProps {
  /** Controlled email value, lifted to the parent flow (Step 3+ may reference it). */
  email: string;
  onEmailChange: (email: string) => void;
  /** Called once a well-formed 6-digit code is submitted — advances the parent flow past
      this merged step (to Complete Profile for sign-up, to Success for sign-in). */
  onVerified: () => void;
  /** Footer "Sign in"/"Create account" cross-flow link, shown only in the `collecting`
      phase. Optional + no-op default so isolated renders don't break. */
  onSignInClick?: () => void;
  copy: EmailOtpStepCopy;
  /** DOM id placed on the (phase-stable) heading, fed to `AuthModal`'s `aria-labelledby`.
      Kept the SAME string across both phases by the parent flow — see spec structural
      note 4 — so the modal's `aria-labelledby` never has to repoint mid-phase-change. */
  headingId: string;
}

const RESEND_SECONDS = 30; // Uncertainty #2 (signup-flow.spec.md), carried unchanged.

/** Mask a real email as `use***@company.com` — first 3 local chars visible, rest starred.
    Unchanged from the pre-merge `OtpVerificationStep.tsx`/`SigninOtpStep.tsx`. */
function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = local.slice(0, 3);
  return `${visible}***@${domain}`;
}

/**
 * EmailOtpStep — merged email-collection + OTP-verification step, replacing the prior
 * two-step hard cross-fade (`SignupEmail.tsx` step ⇄ `OtpVerificationStep.tsx` step) with
 * a single mounted component that tracks its own internal `phase`.
 *
 * Source: `projects/ken-auth-redesign/specs/otp-inline-refinement.spec.md` §1 — resolved
 * against direct inspection of a secondary Figma reference (node 47:2275, 4 sibling form
 * states) confirming the email/phone field and the revealed OTP block coexist in the same
 * view: the trigger field/button stays in place, the verification block grows in directly
 * below it, everything below shifts down. Every Copy Lock string still traces to the
 * primary reference (Figma nodes 554:94 "email" / 554:97 "OTP", `signup-flow.spec.md`) —
 * this component only changes which DOM slot each string renders into and how it enters.
 *
 * Interaction mechanic (replacing the old whole-step `AnimatePresence mode="wait"` swap
 * between two separately-mounted components):
 *   1. Heading block (eyebrow/heading/subcopy) — crossfades in place, 150ms, 6px/-4px y,
 *      `ease [0.4,0,0.2,1]`, `mode="wait"`. Same DOM `id` (`headingId` prop) throughout.
 *   2. Work-email field — the SAME `Input` element morphs (`readOnly`/`disabled` toggle +
 *      masked value) rather than a second field mounting; a "Change" link fades in on its
 *      label row only once verifying.
 *   3. OTP block — newly mounted directly below the email field, height+opacity expand
 *      (280ms, same easing), `overflow: hidden`, real `height: 0 -> 'auto'` (Framer measures
 *      true height, no manual math).
 *   4. Primary CTA — one physical `Button`, only its label crossfades (120ms) inside it.
 *   5. OR-divider + LinkedIn — exit-only collapse (150ms) once verifying begins; approved
 *      Step-2 screens show neither.
 *   6. Footer link — crossfades between the two approved footer strings (150ms, same
 *      treatment as the heading block).
 * `useReducedMotion()` collapses every duration above to 0.01 and removes y/height
 * interpolation (instant opacity swaps only) — mandatory project convention, never skipped.
 *
 * DS Mapping Gate: composition-only, zero new primitives — `ui/input.tsx`, `atoms/Button.tsx`,
 * `atoms/InlineLink.tsx`, `atoms/Divider.tsx`, `ui/input-otp.tsx` (already-passed per-slot
 * override preserved verbatim below), all animated via `framer-motion` only.
 *
 * Mock verification: no real backend for this Loop project — any well-formed 6-digit code
 * is treated as valid, and "sending the code" is a brief local timeout, not a network call.
 * // TODO: replace w/ real send-OTP / verify-OTP API calls at the two marked call sites.
 */
export function EmailOtpStep({
  email,
  onEmailChange,
  onVerified,
  onSignInClick,
  copy,
  headingId,
}: EmailOtpStepProps) {
  const [phase, setPhase] = useState<EmailOtpPhase>('collecting');
  const [touched, setTouched] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otp, setOtp] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const [announcement, setAnnouncement] = useState('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sendTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const prefersReducedMotion = useReducedMotion();

  // Uncertainty #1 (signup-flow.spec.md): reference shows no error state; sensible default
  // is a client-side well-formed-email check before advancing the flow.
  const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  // Resend-countdown timer — structural implication #5 (otp-inline-refinement.spec.md §1):
  // gated to start only once `phase` first becomes 'verifying', not on component mount,
  // since the merged component now mounts immediately in the 'collecting' phase.
  useEffect(() => {
    if (phase !== 'verifying') return;
    setSecondsLeft(RESEND_SECONDS);
    timerRef.current = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [phase]);

  // Clear any in-flight "sending OTP" timeouts on unmount (modal close mid-send).
  useEffect(() => {
    return () => {
      sendTimeoutsRef.current.forEach(clearTimeout);
    };
  }, []);

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  const handleResend = () => {
    if (secondsLeft > 0) return;
    // TODO: replace w/ real resend-OTP API call.
    setSecondsLeft(RESEND_SECONDS);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    if (phase === 'collecting') {
      setTouched(true);
      if (!isValidEmail) return;
      // Optional polish (spec §1 structural note 6, "nice-to-have"): brief `loading` state
      // on the real Button between click and the OTP block's expand-in completing, using
      // the DS's own existing `loading` prop — no new component. Reduced-motion collapses
      // both delays to near-instant, matching every other duration in this component.
      // TODO: replace w/ real send-OTP API call.
      setSendingOtp(true);
      const revealDelay = prefersReducedMotion ? 10 : 350;
      const otpExpandDuration = prefersReducedMotion ? 10 : 280;
      const t1 = setTimeout(() => {
        setPhase('verifying');
        setAnnouncement(`Verification code sent to ${maskEmail(email)}.`);
        const t2 = setTimeout(() => setSendingOtp(false), otpExpandDuration);
        sendTimeoutsRef.current.push(t2);
      }, revealDelay);
      sendTimeoutsRef.current.push(t1);
      return;
    }

    // phase === 'verifying'
    // TODO: replace w/ real verify-OTP API call — mock/demo flow treats any well-formed
    // 6-digit entry as valid, per task brief.
    if (otp.length !== 6) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onVerified();
  };

  const maskedEmail = maskEmail(email);
  const headingCrossfade = { duration: prefersReducedMotion ? 0.01 : 0.15, ease: [0.4, 0, 0.2, 1] as const };

  return (
    <>
      {/* 1. Heading block — crossfade in place, same DOM id throughout (#O3/structural note 4) */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={phase}
          initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
          transition={headingCrossfade}
        >
          <p
            className="text-[var(--color-brand-red)] font-medium uppercase tracking-wide mb-2"
            style={{ fontSize: 'var(--typography-size-xs)' }}
          >
            {phase === 'collecting' ? copy.collecting.eyebrow : copy.verifying.eyebrow}
          </p>
          <h1
            id={headingId}
            className="text-black font-bold mb-2"
            style={{ fontFamily: 'var(--typography-family-body)', fontSize: 'var(--typography-size-xl)' }}
          >
            {phase === 'collecting' ? copy.collecting.heading : copy.verifying.heading}
          </h1>
          <p className="text-black/60 mb-5 leading-relaxed" style={{ fontSize: 'var(--typography-size-sm)' }}>
            {phase === 'collecting' ? copy.collecting.subcopy : copy.verifying.subcopy(maskedEmail)}
          </p>
        </motion.div>
      </AnimatePresence>

      <form onSubmit={handleSubmit} noValidate>
        {/* 2. Work-email field row — same Input element morphs; "Change" fades in */}
        <div className="flex items-center justify-between mb-2">
          <label
            htmlFor="work-email"
            className="block text-black font-medium"
            style={{ fontSize: 'var(--typography-size-sm)' }}
          >
            Work email
          </label>
          <AnimatePresence>
            {phase === 'verifying' && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.15 }}
              >
                <InlineLink
                  href="#"
                  variant="solid"
                  onClick={(e) => {
                    e.preventDefault();
                    setPhase('collecting');
                  }}
                  className="font-medium"
                  style={{ fontSize: 'var(--typography-size-sm)' }}
                >
                  Change
                </InlineLink>
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <Input
          id="work-email"
          name="work-email"
          type={phase === 'collecting' ? 'email' : 'text'}
          required={phase === 'collecting'}
          readOnly={phase === 'verifying'}
          disabled={phase === 'verifying'}
          value={phase === 'collecting' ? email : maskedEmail}
          onChange={(e) => onEmailChange(e.target.value)}
          onBlur={() => setTouched(true)}
          aria-invalid={phase === 'collecting' && touched && !isValidEmail}
          placeholder="name@company.com"
          autoComplete="email"
          className={phase === 'verifying' ? 'h-[var(--button-height-md)] px-4 mb-5' : 'h-[var(--button-height-md)] px-4'}
        />

        {phase === 'collecting' && (
          <p className="text-[var(--semantic-ink-subtle)] mt-2 mb-5" style={{ fontSize: 'var(--typography-size-xs)' }}>
            {copy.collecting.helperText}
          </p>
        )}

        {/* 3. OTP block — height+opacity expand, mounted only once verifying, directly below
            the email field (the literal "OTP verification area directly below the relevant
            field" evidenced by the secondary reference's 2 sibling states, spec §1). */}
        <AnimatePresence initial={false}>
          {phase === 'verifying' && (
            <motion.div
              key="otp-block"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.28, ease: [0.4, 0, 0.2, 1] }}
              style={{ overflow: 'hidden' }}
            >
              <div>
                <label
                  className="block text-black font-medium mb-2"
                  style={{ fontSize: 'var(--typography-size-sm)' }}
                >
                  Enter 6-digit code
                </label>
                <InputOTP
                  maxLength={6}
                  value={otp}
                  onChange={(value) => {
                    setOtp(value);
                    setInvalid(false);
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  /* Alignment fix (user-reported, live-screenshot-directed): a prior geometry
                     pass added `justify-center` here to split the 384px-column row's leftover
                     slack (328px fixed 6-slot row width vs. 384px column = 56px) evenly on
                     both sides. That directly contradicts the approved reference: both
                     `signup-flow.spec.md` ("reference shows the OTP group left-aligned to the
                     same left edge as the label above it, not centered") and
                     `signin-flow.spec.md` ("OTP row left-aligned to the label above it") are
                     explicit that this row shares the content column's left edge with its
                     "Enter 6-digit code" label sibling above and its "Resend code in mm:ss"
                     sibling below — centering it broke that shared left edge, which is exactly
                     what the user's screenshot flagged. No `containerClassName` override is
                     needed: `ui/input-otp.tsx`'s own default (`flex items-center gap-2`, no
                     justify-content set → browser default `normal`, which packs flex items at
                     flex-start) already left-aligns the row inside its full-width container. */
                >
                  {/* 6 separate single-slot groups — unchanged override from the pre-merge
                      `OtpVerificationStep.tsx`: DS default renders a connected/shared-border
                      6-slot group, the approved reference shows fully separated boxes. */}
                  {Array.from({ length: 6 }).map((_, i) => (
                    <InputOTPGroup key={i}>
                      <InputOTPSlot
                        index={i}
                        aria-invalid={invalid}
                        /* P1 fix (fix cycle iter 2, otp-inline-refinement report): the DS's own
                           default error border (`aria-invalid:border-destructive`) silently
                           fails — `--destructive`/`--input` are undefined anywhere in this
                           workspace, so both fall back to `currentColor` (black), indistinguishable
                           from the default border. Mirrors the already-working, already-passed
                           pattern from `ui/input.tsx`'s own `aria-invalid:border-[var(--brand-red)]`
                           override (report's recommended fix option b) rather than defining the
                           undefined tokens project-wide (option a) — keeps the fix scoped to the
                           one component actually exhibiting the gap. */
                        className="h-[var(--button-height-md)] w-[var(--button-height-md)] !rounded-[var(--radius-button)] data-[active=true]:border-[var(--color-brand-red)] data-[active=true]:ring-[var(--color-brand-red)]/50 aria-invalid:border-[var(--brand-red)]"
                      />
                    </InputOTPGroup>
                  ))}
                </InputOTP>
                {invalid && (
                  <p className="text-[var(--brand-red)] mt-2" style={{ fontSize: 'var(--typography-size-xs)' }}>
                    Enter all 6 digits to continue.
                  </p>
                )}

                {/* Resend row — status left, link right, same row-pairing as email/Change */}
                <div className="flex items-center justify-between mt-4 mb-5">
                  <span className="text-[var(--semantic-ink-subtle)]" style={{ fontSize: 'var(--typography-size-xs)' }}>
                    Resend code in {mm}:{ss}
                  </span>
                  <InlineLink
                    href="#"
                    variant="solid"
                    aria-disabled={secondsLeft > 0}
                    onClick={(e) => {
                      e.preventDefault();
                      if (secondsLeft > 0) return;
                      handleResend();
                    }}
                    className={secondsLeft > 0 ? 'font-medium opacity-40 pointer-events-none' : 'font-medium'}
                    style={{ fontSize: 'var(--typography-size-xs)' }}
                  >
                    Didn&apos;t receive it?
                  </InlineLink>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 4. Primary CTA — one physical Button; only the label crossfades inside it */}
        <Button type="submit" variant="brand" size="md" fullWidth loading={sendingOtp}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={phase}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.12 }}
            >
              {phase === 'collecting' ? copy.collecting.primaryCta : copy.verifying.primaryCta}
            </motion.span>
          </AnimatePresence>
        </Button>
      </form>

      {/* 5. OR divider + LinkedIn — exit-only collapse once verifying begins; approved
          Step-2 screens (554:97 / 554:88) show neither. */}
      <AnimatePresence initial={false}>
        {phase === 'collecting' && (
          <motion.div
            key="alt-methods"
            initial={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.15 }}
            style={{ overflow: 'hidden' }}
          >
            <div className="flex items-center gap-3 my-4">
              <Divider variant="subtle" className="flex-1" />
              <span className="text-[var(--semantic-ink-subtle)] uppercase" style={{ fontSize: 'var(--typography-size-xs)' }}>
                OR
              </span>
              <Divider variant="subtle" className="flex-1" />
            </div>
            <Button
              variant="secondary"
              background="light"
              size="md"
              fullWidth
              icon={<LinkedInGlyph className="w-[18px] h-[18px]" />}
              iconPosition="left"
            >
              Continue with LinkedIn
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 6. Footer link — crossfades between the two approved footer strings, same
          treatment as the heading block. */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={phase}
          initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
          transition={headingCrossfade}
        >
          {phase === 'collecting' ? (
            <p className="text-black/60 mt-5 text-center" style={{ fontSize: 'var(--typography-size-sm)' }}>
              {copy.collecting.footerPrefix}{' '}
              <InlineLink
                href="#"
                variant="solid"
                onClick={(e) => {
                  e.preventDefault();
                  onSignInClick?.();
                }}
              >
                {copy.collecting.footerLinkLabel}
              </InlineLink>
            </p>
          ) : (
            <p className="text-center mt-5">
              <InlineLink
                href="#"
                variant="muted"
                onClick={(e) => {
                  e.preventDefault();
                  setPhase('collecting');
                }}
                className="font-medium"
                style={{ fontSize: 'var(--typography-size-sm)' }}
              >
                {copy.verifying.footerLinkLabel}
              </InlineLink>
            </p>
          )}
        </motion.div>
      </AnimatePresence>

      {/* #O3 (advisory, non-blocking): polite aria-live announcement standing in for a focus
          move, per the spec's own alternative — gives screen-reader users positive
          confirmation content changed in place, no page navigation occurred. */}
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </>
  );
}
