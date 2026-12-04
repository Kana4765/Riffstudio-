import { Check, Minus, Plus, X, type LucideIcon } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../hooks/useMediaQuery';

/*
 * RiffForge UI primitives: the ONLY place visual styling for controls lives (see DESIGN.md).
 *
 * Every visual choice is a closed union (`ButtonVariant`, `ControlSize`, `Tone`, `DialogWidth`, `PopoverAlign`):
 * there is no free-form colour, radius or shadow prop. `className` on a primitive is for LAYOUT only (margins,
 * width, flex/grid placement); scripts/design-lint.mjs rejects banned styling anywhere in src/. New dialogs, sheets,
 * popovers, menus and toolbar groups must be built from these components rather than hand-rolled.
 */

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

// ------------------------------------------------------------------------------------------------ buttons

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'go';
/** sm = 32px (dense desktop toolbars), md = 36px, lg = 44px (touch). */
export type ControlSize = 'sm' | 'md' | 'lg';
type ButtonSize = ControlSize;

const BUTTON_BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'hi bg-brand-500 text-on-brand hover:bg-brand-400 active:bg-brand-600 font-semibold',
  secondary: 'hi bg-ink-850 text-zinc-100 ring-1 ring-inset ring-line hover:bg-ink-800 active:bg-ink-750',
  ghost: 'text-mist-300 hover:bg-white/[0.05] hover:text-zinc-100 active:bg-white/[0.08]',
  danger: 'hi bg-danger-500 text-on-danger hover:bg-danger-400 font-semibold',
  go: 'hi bg-go-500 text-ink-950 hover:bg-go-400 font-semibold',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3 text-[13px]',
  lg: 'h-11 px-4 text-sm',
};

const ICON_SIZES: Record<ButtonSize, number> = { sm: 15, md: 17, lg: 19 };

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  children?: ReactNode;
  testId?: string;
}

export function Button({ variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, children, className, testId, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} data-testid={testId} className={cx(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className)} {...rest}>
      {Icon && <Icon size={ICON_SIZES[size]} strokeWidth={2} />}
      {children}
      {IconRight && <IconRight size={ICON_SIZES[size] - 2} strokeWidth={2} className="opacity-70" />}
    </button>
  );
}

export type Tone = 'brand' | 'go' | 'danger' | 'neutral';

const TONE_ACTIVE: Record<Tone, string> = {
  brand: 'bg-brand-500/15 text-brand-400 ring-1 ring-inset ring-brand-500/40',
  go: 'bg-go-500 text-ink-950',
  danger: 'bg-danger-500 text-on-danger',
  neutral: 'bg-ink-700 text-zinc-50',
};

interface IconButtonProps {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  /** Colour when `active`. */
  tone?: Tone;
  shortcut?: string;
  size?: ButtonSize;
  /** `ghost` (default) has no background until hovered; `secondary` is a filled control. */
  variant?: 'ghost' | 'secondary';
  className?: string;
  testId?: string;
  /** Show the label next to the icon. */
  showLabel?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  ariaHasPopup?: boolean;
  ariaExpanded?: boolean;
}

const ICON_BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 min-w-8',
  md: 'h-9 min-w-9',
  lg: 'h-11 min-w-11',
};

export function IconButton({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  tone = 'brand',
  shortcut,
  size = 'md',
  variant = 'ghost',
  className,
  testId,
  showLabel,
  buttonRef,
  ariaHasPopup,
  ariaExpanded,
}: IconButtonProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      aria-haspopup={ariaHasPopup || undefined}
      aria-expanded={ariaExpanded}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        ICON_BUTTON_SIZES[size],
        showLabel ? 'px-2.5 text-sm font-medium' : 'px-0',
        active
          ? TONE_ACTIVE[tone]
          : variant === 'secondary'
            ? 'hi bg-ink-850 text-zinc-200 ring-1 ring-inset ring-line hover:bg-ink-800'
            : 'text-mist-300 hover:bg-white/[0.05] hover:text-zinc-50 active:bg-white/[0.08]',
        className,
      )}
    >
      <Icon size={ICON_SIZES[size]} strokeWidth={2} />
      {showLabel && <span>{label}</span>}
    </button>
  );
}

// ------------------------------------------------------------------------------------------------ segmented / chips

export interface SegmentOption<T extends string | number> {
  value: T;
  label: ReactNode;
  title?: string;
  testId?: string;
}

interface SegmentedProps<T extends string | number> {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

/** Selected state shared by segment bars and tool buttons: amber wash with an amber "LED" edge at the bottom. */
const SEG_ON = 'bg-brand-500/[0.14] text-brand-300 shadow-[inset_0_-2px_0_var(--color-brand-500)]';
const SEG_OFF = 'text-mist-300 hover:bg-white/[0.05] hover:text-zinc-50 active:bg-white/[0.08]';
/** Height, padding and type per size; dense desktop toolbars (sm) use tighter padding so a full rhythm + technique toolbar fits one row at 1440px. */
const SEG_HEIGHTS: Record<ButtonSize, string> = { sm: 'h-7 px-2 text-xs', md: 'h-8 px-2.5 text-[13px]', lg: 'h-11 min-w-11 px-2.5 text-sm' };

/** Hardware-style segment bar: one recessed housing, 1px hairline dividers, amber for the selected segment. */
export function Segmented<T extends string | number>({ value, options, onChange, ariaLabel, size = 'md', fullWidth, className }: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cx('flex shrink-0 items-stretch divide-x divide-line overflow-hidden rounded-md border border-line bg-ink-950', fullWidth && 'w-full', className)}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            title={o.title}
            data-testid={o.testId}
            onClick={() => onChange(o.value)}
            className={cx(
              'flex items-center justify-center font-medium whitespace-nowrap tabular-nums transition-colors',
              SEG_HEIGHTS[size],
              fullWidth && 'flex-1',
              selected ? SEG_ON : SEG_OFF,
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A housing for related tool buttons (rhythm, techniques, edit actions), separated by 1px dividers. */
export function ToolGroup({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cx('hi flex shrink-0 items-stretch divide-x divide-line overflow-hidden rounded-md border border-line bg-ink-850', className)}>
      {children}
    </div>
  );
}

interface ToolButtonProps {
  onClick: () => void;
  children: ReactNode;
  /** Toggle state; leave undefined for plain actions. */
  active?: boolean;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: ButtonSize;
  className?: string;
  testId?: string;
}

/** Flat button that lives inside a ToolGroup. */
export function ToolButton({ onClick, children, active, title, ariaLabel, disabled, size = 'sm', className, testId }: ToolButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={ariaLabel}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={cx(
        'flex shrink-0 items-center justify-center gap-1 font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        SEG_HEIGHTS[size],
        active ? SEG_ON : SEG_OFF,
        className,
      )}
    >
      {children}
    </button>
  );
}

interface ChipProps {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  size?: ButtonSize;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

/** Toggle chip (articulations, options). */
export function Chip({ active, onClick, children, title, size = 'md', className, disabled, ariaLabel }: ChipProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={ariaLabel}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-35',
        size === 'sm' ? 'h-7 px-2 text-xs' : size === 'lg' ? 'h-11 min-w-11 px-3 text-sm' : 'h-8 px-2.5 text-[13px]',
        active ? 'hi bg-brand-500 text-on-brand font-semibold' : 'hi bg-ink-850 text-mist-300 ring-1 ring-inset ring-line hover:bg-ink-800 hover:text-zinc-100',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Divider({ vertical = true, className }: { vertical?: boolean; className?: string }) {
  return <div className={cx(vertical ? 'mx-1 h-5 w-px' : 'my-1 h-px w-full', 'shrink-0 bg-line', className)} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="hi inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-line-strong bg-ink-850 px-1 font-mono text-[11px] text-mist-300">
      {children}
    </kbd>
  );
}

/** Upper-case micro label above a field or a group. */
export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="micro mb-1.5 block text-mist-500">
      {children}
    </label>
  );
}

export const inputClass =
  'well h-11 w-full rounded-md px-3 text-sm text-zinc-100 ring-1 ring-inset ring-line outline-none placeholder:text-mist-500 focus:ring-brand-500';

interface NumberFieldProps {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** Accessible name of the input ("Tempo (BPM)"). */
  label: string;
  /** Step buttons on each side, smallest first (1 → ±1 with icons; larger steps are labelled "−5" / "+5"). */
  steps?: readonly number[];
  /** md = 36px (dense popovers on desktop), lg = 44px (touch). */
  size?: Exclude<ControlSize, 'sm'>;
  /** Shows a sign on positive values (transpose amounts). */
  signed?: boolean;
  testId?: string;
}

/**
 * Number entry with step buttons: a recessed digits well that keeps a free-form draft while typing (clamped on
 * Enter or blur, Esc cancels) between −/+ buttons.
 */
export function NumberField({ value, min, max, onChange, label, steps = [1], size = 'lg', signed, testId }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  const setBoth = (v: string | null) => {
    draftRef.current = v;
    setDraft(v);
  };
  const clampTo = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  const commit = () => {
    const v = draftRef.current;
    setBoth(null);
    if (v === null) return;
    const parsed = Number.parseInt(v, 10);
    if (Number.isFinite(parsed) && clampTo(parsed) !== value) onChange(clampTo(parsed));
  };
  const shown = signed && value > 0 ? `+${value}` : String(value);
  const stepButton = (d: number) => (
    <Button
      key={d}
      size={size}
      className={size === 'lg' ? 'digits min-w-11 px-0' : 'digits min-w-9 px-0'}
      aria-label={`${d > 0 ? 'Increase' : 'Decrease'} ${label} by ${Math.abs(d)}`}
      disabled={(d < 0 && value <= min) || (d > 0 && value >= max)}
      onClick={() => {
        setBoth(null);
        onChange(clampTo(value + d));
      }}
      icon={Math.abs(d) === 1 ? (d > 0 ? Plus : Minus) : undefined}
    >
      {Math.abs(d) === 1 ? null : d > 0 ? `+${d}` : `−${Math.abs(d)}`}
    </Button>
  );
  const sorted = [...steps].sort((a, b) => a - b);
  return (
    <div className="flex items-center gap-1.5" data-testid={testId}>
      {[...sorted].reverse().map((s) => stepButton(-s))}
      <input
        type="text"
        inputMode={min < 0 ? 'text' : 'numeric'}
        aria-label={label}
        value={draft ?? shown}
        onFocus={(e) => {
          setBoth(String(value));
          e.target.select();
        }}
        onChange={(e) => setBoth(e.target.value.replace(min < 0 ? /[^0-9-]/g : /[^0-9]/g, '').slice(0, 4))}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setBoth(null);
            e.currentTarget.blur();
          }
        }}
        className={cx(
          'well digits w-full min-w-0 flex-1 rounded-md text-center font-semibold text-zinc-50 ring-1 ring-inset ring-line outline-none focus:ring-brand-500',
          size === 'lg' ? 'h-11 text-lg' : 'h-9 text-base',
        )}
      />
      {sorted.map((s) => stepButton(s))}
    </div>
  );
}

export const selectClass =
  'hi h-9 rounded-md bg-ink-850 pl-3 text-[13px] text-zinc-100 ring-1 ring-inset ring-line outline-none hover:bg-ink-800 focus:ring-brand-500';

// ------------------------------------------------------------------------------------------------ knob & fader

interface KnobProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  color: string;
  disabled?: boolean;
  min?: number;
  max?: number;
  defaultValue?: number;
  size?: number;
  /** Draw the value arc from the centre (pan). */
  bipolar?: boolean;
  format?: (value: number) => string;
  hideLabel?: boolean;
}

/** Rotary knob: vertical or horizontal drag, wheel, arrow keys; double-click resets. */
export function Knob({
  label,
  value,
  onChange,
  color,
  disabled,
  min = 0,
  max = 100,
  defaultValue,
  size = 48,
  bipolar,
  format = (v) => String(Math.round(v)),
  hideLabel,
}: KnobProps) {
  const drag = useRef<{ startX: number; startY: number; startValue: number } | null>(null);
  const reset = defaultValue ?? (bipolar ? (min + max) / 2 : 50);
  const clampV = useCallback((v: number) => Math.round(Math.min(max, Math.max(min, v))), [min, max]);
  const frac = (value - min) / (max - min);
  const angle = -135 + frac * 270;
  const r = size / 2 - 4;
  const c = size / 2;
  const range = max - min;
  const point = (a: number, radius: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return [c + radius * Math.cos(rad), c + radius * Math.sin(rad)];
  };
  const arc = (from: number, to: number) => {
    const [x1, y1] = point(from, r);
    const [x2, y2] = point(to, r);
    const large = Math.abs(to - from) > 180 ? 1 : 0;
    const sweep = to > from ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} ${sweep} ${x2} ${y2}`;
  };
  const start = bipolar ? 0 : -135;
  const [px, py] = point(angle, r - 8);

  return (
    <div className={cx('flex flex-col items-center gap-1 select-none', disabled && 'opacity-40')}>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value)}
        aria-valuetext={format(value)}
        aria-disabled={disabled || undefined}
        title={`${label}: ${format(value)} (double-click to reset)`}
        className="cursor-ns-resize touch-none"
        style={{ width: size, height: size }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { startX: e.clientX, startY: e.clientY, startValue: value };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const px2 = (d.startY - e.clientY + (e.clientX - d.startX)) * (range / 160);
          onChange(clampV(d.startValue + px2));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onDoubleClick={() => !disabled && onChange(clampV(reset))}
        onWheel={(e) => !disabled && onChange(clampV(value + (e.deltaY < 0 ? 1 : -1) * Math.max(1, range / 50)))}
        onKeyDown={(e) => {
          if (disabled) return;
          const step = (e.shiftKey ? 10 : 1) * Math.max(1, range / 100);
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            e.stopPropagation();
            onChange(clampV(value + step));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            e.stopPropagation();
            onChange(clampV(value - step));
          }
        }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
          {/* Recessed value ring, then the lit segment. */}
          <path d={arc(-135, 135)} className="stroke-well" strokeWidth={4} fill="none" strokeLinecap="butt" />
          {Math.abs(angle - start) > 1 && <path d={arc(Math.min(start, angle), Math.max(start, angle))} stroke={color} strokeWidth={4} fill="none" strokeLinecap="butt" />}
          {/* Machined cap with a single top-edge highlight. */}
          <circle cx={c} cy={c} r={r - 6} className="fill-ink-750 stroke-black" strokeOpacity={0.5} strokeWidth={1} />
          <circle cx={c} cy={c} r={r - 7} fill="none" className="stroke-white" strokeOpacity={0.08} strokeWidth={1} strokeDasharray={`${(r - 7) * 1.6} ${(r - 7) * 10}`} transform={`rotate(-170 ${c} ${c})`} />
          <line x1={c + (px - c) * 0.35} y1={c + (py - c) * 0.35} x2={px} y2={py} className="stroke-zinc-50" strokeWidth={2} strokeLinecap="butt" />
        </svg>
      </div>
      {!hideLabel && <span className="micro text-mist-500">{label}</span>}
      <span className="digits text-[11px] text-zinc-200">{format(value)}</span>
    </div>
  );
}

interface FaderProps {
  value: number;
  onChange: (value: number) => void;
  color: string;
  label: string;
  height?: number;
  defaultValue?: number;
}

const FADER_TICKS = [0, -6, -12, -24, -48].map((db) => ({ db, v: Math.pow(10, db / 32) }));

/** Vertical channel fader (0–1). Drag anywhere on the track, wheel, arrow keys; double-click resets. */
export function Fader({ value, onChange, color, label, height = 180, defaultValue = 0.8 }: FaderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const set = (v: number) => onChange(Math.round(Math.min(1, Math.max(0, v)) * 100) / 100);
  const fromPointer = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    set((rect.bottom - clientY) / rect.height);
  };
  const thumbH = 24;
  /** Centre of the cap for a fader value, as a CSS length from the bottom. */
  const at = (v: number) => `calc(${v * 100}% - ${(thumbH * v).toFixed(1)}px + ${thumbH / 2}px)`;
  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      title={`${label}: ${Math.round(value * 100)} (double-click to reset)`}
      className="relative flex w-10 cursor-pointer touch-none justify-center"
      style={{ height }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = true;
        fromPointer(e.clientY);
      }}
      onPointerMove={(e) => dragging.current && fromPointer(e.clientY)}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onDoubleClick={() => set(defaultValue)}
      onWheel={(e) => set(value + (e.deltaY < 0 ? 0.02 : -0.02))}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.01;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          set(value + step);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          set(value - step);
        }
      }}
    >
      {/* Scale: 0, −6, −12, −24 and −48 dB on the engine's volume^1.6 curve. */}
      {FADER_TICKS.map((t) => (
        <div key={t.db} className="pointer-events-none absolute inset-x-0 flex justify-between" style={{ bottom: at(t.v) }} aria-hidden>
          <span className={cx('h-px', t.db === 0 ? 'w-2.5 bg-mist-400/70' : 'w-1.5 bg-mist-500/50')} />
          <span className={cx('h-px', t.db === 0 ? 'w-2.5 bg-mist-400/70' : 'w-1.5 bg-mist-500/50')} />
        </div>
      ))}
      <div className="absolute top-0 bottom-0 w-[5px] rounded-[1px] bg-well ring-1 ring-line" />
      <div className="absolute bottom-0 w-[5px] rounded-[1px]" style={{ height: `${value * 100}%`, backgroundColor: color, opacity: 0.8 }} />
      <div
        className="pointer-events-none absolute left-1/2 w-7 -translate-x-1/2 rounded-[2px] bg-cap shadow-[inset_0_1px_0_rgba(255,255,255,0.55),inset_0_-3px_0_rgba(0,0,0,0.22),0_0_0_1px_rgba(0,0,0,0.65)]"
        style={{ height: thumbH, bottom: `calc(${value * 100}% - ${(thumbH * value).toFixed(1)}px)` }}
      >
        <div className="absolute top-1/2 right-1 left-1 h-[2px] -translate-y-1/2 bg-ink-900" />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ overlays

/** Closes on Escape (capture phase, so it wins over global shortcuts). */
function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);
}

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}

/** Mobile bottom sheet with grab handle, safe-area padding and Escape to close. */
export function Sheet({ open, title, onClose, children, footer, testId }: SheetProps) {
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <div className="sheet-backdrop absolute inset-0 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className="sheet-panel relative flex max-h-[88dvh] flex-col rounded-t-md border-t border-line-strong bg-ink-900"
      >
        <div className="flex shrink-0 justify-center pt-2 pb-1" aria-hidden>
          <span className="h-1 w-9 rounded-[1px] bg-ink-600" />
        </div>
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-4 pb-1.5">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-zinc-50">{title}</h2>
          <IconButton icon={X} label={`Close ${title}`} onClick={onClose} size="lg" />
        </div>
        <div className="touch-pan min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-4">{children}</div>
        {footer && <div className="safe-bottom shrink-0 border-t border-line bg-ink-850 px-4 py-3">{footer}</div>}
        {!footer && <div className="safe-bottom shrink-0" />}
      </div>
    </div>,
    document.body,
  );
}

interface DialogProps extends SheetProps {
  /** Desktop width. */
  width?: DialogWidth;
}

export type DialogWidth = 'sm' | 'md' | 'lg' | 'xl';
const DIALOG_WIDTHS: Record<DialogWidth, string> = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-5xl' };

/** Centred modal on desktop, bottom sheet on phones. */
export function Dialog({ open, title, onClose, children, footer, width = 'md', testId }: DialogProps) {
  const isMobile = useIsMobile();
  useEscape(open && !isMobile, onClose);
  if (isMobile) {
    return (
      <Sheet open={open} title={title} onClose={onClose} footer={footer} testId={testId}>
        {children}
      </Sheet>
    );
  }
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <div className="sheet-backdrop absolute inset-0 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className={cx('popover-panel relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-md border border-line-strong bg-ink-900 shadow-float', DIALOG_WIDTHS[width])}
      >
        <div className="hi flex h-12 shrink-0 items-center gap-2 border-b border-line bg-ink-850 pr-2 pl-4">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-50">{title}</h2>
          <IconButton icon={X} label={`Close ${title}`} onClick={onClose} size="sm" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="shrink-0 border-t border-line bg-ink-850 px-4 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export type PopoverAlign = 'start' | 'center' | 'end';

interface PopoverProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  title: string;
  children: ReactNode;
  align?: PopoverAlign;
  width?: number;
  testId?: string;
}

/** Anchored panel on desktop; bottom sheet on phones. Closes on outside press and Escape. */
export function Popover({ open, anchorRef, onClose, title, children, align = 'start', width = 260, testId }: PopoverProps) {
  const isMobile = useIsMobile();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxH: number } | null>(null);
  useEscape(open && !isMobile, onClose);

  useLayoutEffect(() => {
    if (!open || isMobile) return;
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect();
      if (!a) return;
      const w = Math.min(width, window.innerWidth - 16);
      let left = align === 'end' ? a.right - w : align === 'center' ? a.left + a.width / 2 - w / 2 : a.left;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      const below = window.innerHeight - a.bottom - 12;
      const above = a.top - 12;
      if (below >= 240 || below >= above) setPos({ left, top: a.bottom + 6, maxH: below });
      else setPos({ left, top: Math.max(8, a.top - 6 - Math.min(above, 480)), maxH: Math.min(above, 480) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, isMobile, anchorRef, align, width]);

  useEffect(() => {
    if (!open || isMobile) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open, isMobile, onClose, anchorRef]);

  if (isMobile) {
    return (
      <Sheet open={open} title={title} onClose={onClose} testId={testId}>
        {children}
      </Sheet>
    );
  }
  if (!open || !pos) return null;
  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={title}
      data-testid={testId}
      className="popover-panel fixed z-50 overflow-y-auto rounded-md border border-line-strong bg-ink-850 p-1 shadow-float"
      style={{ left: pos.left, top: pos.top, width: Math.min(width, window.innerWidth - 16), maxHeight: pos.maxH }}
    >
      {children}
    </div>,
    document.body,
  );
}

export type MenuEntry =
  | {
      label: string;
      icon?: LucideIcon;
      onSelect: () => void;
      disabled?: boolean;
      danger?: boolean;
      hint?: string;
      checked?: boolean;
      testId?: string;
    }
  | { separator: true }
  | { heading: string };

export function MenuList({ items, onDone }: { items: readonly MenuEntry[]; onDone: () => void }) {
  const isMobile = useIsMobile();
  return (
    <div role="menu" className="flex flex-col">
      {items.map((item, i) => {
        if ('separator' in item) return <div key={`s${i}`} className="-mx-1 my-1 h-px bg-line" />;
        if ('heading' in item)
          return (
            <div key={`h${i}`} className="micro px-2.5 pt-2 pb-1 text-mist-500">
              {item.heading}
            </div>
          );
        const Icon = item.icon;
        return (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            data-testid={item.testId}
            disabled={item.disabled}
            onClick={() => {
              onDone();
              item.onSelect();
            }}
            className={cx(
              'flex w-full items-center gap-3 rounded-sm px-2.5 text-left transition-colors disabled:opacity-35',
              isMobile ? 'min-h-12 text-sm' : 'min-h-8 text-[13px]',
              item.danger ? 'text-danger-400 hover:bg-danger-500/10' : 'text-zinc-100 hover:bg-white/[0.06]',
            )}
          >
            <span className="flex w-5 shrink-0 justify-center text-mist-400">
              {item.checked ? <Check size={16} className="text-brand-400" /> : Icon ? <Icon size={16} /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.hint && !isMobile && <span className="digits shrink-0 text-[11px] text-mist-500">{item.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

interface MenuButtonProps {
  label: string;
  icon: LucideIcon;
  items: readonly MenuEntry[];
  testId?: string;
  showLabel?: boolean;
  size?: ButtonSize;
  variant?: 'ghost' | 'secondary';
  align?: PopoverAlign;
  className?: string;
  /** Controls shown above the items (e.g. the theme switcher in the settings menu). */
  header?: ReactNode;
}

export function MenuButton({ label, icon, items, testId, showLabel, size = 'md', variant = 'ghost', align = 'end', className, header }: MenuButtonProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <IconButton
        buttonRef={ref}
        icon={icon}
        label={label}
        onClick={() => setOpen((o) => !o)}
        testId={testId}
        showLabel={showLabel}
        size={size}
        variant={variant}
        className={className}
        ariaHasPopup
        ariaExpanded={open}
      />
      <Popover open={open} anchorRef={ref} onClose={close} title={label} align={align} width={header ? 300 : undefined}>
        {header && <div className="border-b border-line p-2">{header}</div>}
        <MenuList items={items} onDone={close} />
      </Popover>
    </>
  );
}

/** Empty-state / helper text block. */
export function Hint({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('text-xs leading-relaxed text-mist-400', className)}>{children}</p>;
}
