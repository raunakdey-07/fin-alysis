"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils/cn";
import type { EducationKey } from "@/lib/education";
import { EXPLANATIONS } from "@/lib/education";

/**
 * Only one explanation is open at a time, so opening a second closes the
 * first. A module-level key plus a subscriber set is the smallest thing that
 * does this without threading state through the card components.
 */
let openKey: string | null = null;
const subscribers = new Set<() => void>();

function setOpenKey(next: string | null): void {
  openKey = next;
  subscribers.forEach((notify) => notify());
}

function useExclusiveOpen(groupKey: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  /**
   * Two controls can share a group. Keying only on the group made both report
   * themselves as the open one, so they opened together and each closed the other. The
   * instance id is part of the key, so exactly one of a group is ever open.
   */
  const instanceId = useId();
  const key = `${groupKey}#${instanceId}`;

  useEffect(() => {
    const sync = () => setOpen(openKey === key);
    sync();
    subscribers.add(sync);
    return () => {
      subscribers.delete(sync);
    };
  }, [key]);

  const toggle = useCallback(
    (next: boolean) => {
      if (next) {
        setOpenKey(key);
      } else {
        setOpenKey(null);
      }
    },
    [key]
  );

  return [open, toggle];
}

type PopoverProps = {
  localKey: string;
  title: string;
  body: React.ReactNode;
  label: string;
  /** The trigger sits on the deep band, so it takes that band's ink. */
  onField?: boolean;
  className?: string;
};

const VIEWPORT_MARGIN = 8;

export function ExplanationPopover({
  localKey,
  title,
  body,
  label,
  onField = false,
  className,
}: PopoverProps) {
  const [open, setOpen] = useExclusiveOpen(localKey);
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const instanceId = useId();
  const panelId = `${instanceId}-panel`;

  /**
   * The panel is wider than a phone is. Centring it on a trigger near the left
   * edge pushed a third of the explanation off screen where it was clipped and
   * unreachable.
   *
   * The offset is written straight to the element rather than held in state.
   * This is a measurement of the rendered layout, not application state, and
   * routing it through state would re-render on every open for a value the DOM
   * can carry itself.
   */
  useLayoutEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const wrapper = wrapperRef.current;
    if (!panel || !wrapper) return;

    const panelWidth = panel.offsetWidth;
    const wrapperLeft = wrapper.getBoundingClientRect().left;
    const viewportWidth = document.documentElement.clientWidth;

    const minLeft = VIEWPORT_MARGIN - wrapperLeft;
    const maxLeft = viewportWidth - VIEWPORT_MARGIN - panelWidth - wrapperLeft;

    panel.style.transform = 'none';
    panel.style.left = `${Math.max(minLeft, Math.min(0, maxLeft))}px`;
  }, [open, localKey, instanceId]);

  useEffect(() => {
    if (!open) return;

    // Pointer events, not `mousedown`: an iPhone sends no mouse event for a tap
    // on plain page, so an open explanation could not be closed by tapping away.
    // A finger counts when it lifts, which a scroll never reports, so reading on
    // down the page does not close it.
    const onPointer = (event: PointerEvent) => {
      if ((event.type === "pointerup") !== (event.pointerType === "touch")) return;
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("pointerup", onPointer);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("pointerup", onPointer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpen]);

  // The panel only exists while open, so focus has to move into it for a
  // keyboard or screen-reader user to reach the explanation at all.
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  // Hover is deliberately not a trigger.
  //
  // The panel is wider than the rows below it and is click-through, so a
  // hover-opened panel is a thing you can see but cannot reach: moving the
  // pointer towards it lands on whatever is underneath, which closes it. That
  // also makes it fail WCAG 2.1.1's content-on-hover expectations, since the
  // content is not hoverable. Click only behaves identically on mouse and
  // touch, and lets a click on the next row's "?" land on that control.
  const close = useCallback(() => setOpen(false), [setOpen]);

  return (
    <span className={cn("relative ml-2 inline-flex items-start align-middle", className)} ref={wrapperRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        onBlur={(event) => {
          if (!wrapperRef.current?.contains(event.relatedTarget as Node)) close();
        }}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={label}
        className={cn(
          // The glyph is small; the target is not. The 44px hit area is the
          // pseudo-element, so rows do not have to grow to fit it.
          "relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-sm",
          "outline-none transition-colors before:absolute before:-inset-2.5 before:content-['']",
          onField
            ? "border-field-line text-field-quiet hover:border-field-quiet hover:text-field-ink focus-visible:ring-2 focus-visible:ring-field-ink"
            : "border-line-strong text-ink-quiet hover:border-ink hover:text-ink focus-visible:ring-2 focus-visible:ring-ink"
        )}
      >
        <span aria-hidden="true">?</span>
      </button>

      {open ? (
        <span
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={title}
          tabIndex={-1}
          className={cn(
            // Click-through on purpose. The panel is wider and taller than the
            // rows beneath it, so making it opaque to the pointer meant the next
            // metric's "?" could not be clicked while this one was open. A click
            // that lands on it now reaches the control underneath, and the
            // outside-pointerdown handler swaps the panel. Not on a touch screen,
            // where a tap on the panel would open whatever link lies beneath it.
            "pointer-events-none pointer-coarse:pointer-events-auto absolute left-0 top-full z-30 mt-2",
            "w-[min(21rem,calc(100vw-1.5rem))] select-none",
            "rounded-lg border border-line bg-surface p-4 text-left text-base font-normal leading-relaxed",
            "tracking-normal text-ink-soft shadow-xl outline-none"
          )}
        >
          <span className="mb-1.5 block font-semibold text-ink">{title}</span>
          {body}
        </span>
      ) : null}
    </span>
  );
}

/** The "?" beside a term. It explains the term and leaves the figures to the page. */
export function MetricExplanation({ metric, label }: { metric: EducationKey; label?: string }) {
  const { name, meaning, caution } = EXPLANATIONS[metric];
  return (
    <ExplanationPopover
      localKey={`metric-${metric}`}
      label={label ?? `What ${name} means`}
      title={name}
      body={
        <>
          <span className="block">{meaning}</span>
          <span className="mt-2 block">{caution}</span>
        </>
      }
    />
  );
}
