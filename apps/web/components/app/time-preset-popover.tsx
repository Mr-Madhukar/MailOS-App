"use client";

import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { CalendarClock, Clock } from "lucide-react";
import { toast } from "sonner";
import { getTimePresetOptions, isValidFutureSchedule } from "@repo/services/time/presets";

type TimePresetPopoverProps = Readonly<{
  label: string;
  triggerLabel?: string;
  triggerTitle?: string;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
  disabled?: boolean;
  align?: "left" | "right";
  onPickDate: (date: Date) => void;
}>;

/**
 * Shared preset time picker reused by Snooze (Inbox) and Send Later / Schedule
 * (Compose, Reply, Queue). Zero duplicated menu or datetime logic.
 */
export function TimePresetPopover({
  label,
  triggerLabel,
  triggerTitle,
  triggerClassName = "mailos-btn-ghost",
  triggerIcon,
  disabled = false,
  align = "right",
  onPickDate,
}: TimePresetPopoverProps) {
  const [open, setOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const presets = open ? getTimePresetOptions() : [];

  const handleCustomSubmit = () => {
    if (!customValue) return;
    const parsed = new Date(customValue);
    if (!isValidFutureSchedule(parsed)) {
      toast.error("Pick a date/time in the future (within 180 days).");
      return;
    }
    onPickDate(parsed);
    setCustomValue("");
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="mailos-popover-wrap">
      <button
        type="button"
        className={triggerClassName}
        disabled={disabled}
        title={triggerTitle ?? label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {triggerIcon ?? <Clock size={13} />}
        {triggerLabel ? <span>{triggerLabel}</span> : null}
      </button>

      {open ? (
        <div
          role="menu"
          tabIndex={-1}
          aria-label={label}
          className="mailos-time-popover"
          data-align={align}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        >
          <p className="mailos-time-popover-head">{label}</p>
          {presets.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitem"
              className="mailos-time-popover-item"
              onClick={() => {
                onPickDate(option.date);
                setOpen(false);
              }}
            >
              <span>{option.label}</span>
              <span className="mailos-time-popover-hint">{option.hint}</span>
            </button>
          ))}
          <div className="mailos-time-popover-custom">
            <label className="mailos-time-popover-hint" style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <CalendarClock size={11} />
              Custom date &amp; time
            </label>
            <div className="mailos-time-popover-custom-row">
              <input
                type="datetime-local"
                className="mailos-set-input"
                value={customValue}
                onChange={(e) => setCustomValue(e.target.value)}
                aria-label="Custom date and time"
              />
              <button
                type="button"
                className="mailos-btn-accent"
                disabled={!customValue}
                onClick={handleCustomSubmit}
              >
                Set
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
