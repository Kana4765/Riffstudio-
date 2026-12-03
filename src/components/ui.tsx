import { Check, X, type LucideIcon } from 'lucide-react';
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

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

// ------------------------------------------------------------------------------------------------ buttons

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'go';
type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand-500 text-ink-950 hover:bg-brand-400 active:bg-brand-600 font-semibold',
  secondary: 'bg-ink-800 text-zinc-100 ring-1 ring-inset ring-ink-700 hover:bg-ink-750 active:bg-ink-700',
  ghost: 'text-mist-300 hover:bg-ink-800 hover:text-zinc-100 active:bg-ink-750',
  danger: 'bg-danger-500 text-white hover:bg-danger-400 font-semibold',
  go: 'bg-go-500 text-ink-950 hover:bg-go-400 font-semibold',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3 text-sm',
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

type Tone = 'brand' | 'go' | 'danger' | 'neutral';

const TONE_ACTIVE: Record<Tone, string> = {
  brand: 'bg-brand-500/15 text-brand-400 ring-1 ring-inset ring-brand-500/40',
  go: 'bg-go-500 text-ink-950',
  danger: 'bg-danger-500 text-white',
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
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        ICON_BUTTON_SIZES[size],
        showLabel ? 'px-2.5 text-sm font-medium' : 'px-0',
        active
          ? TONE_ACTIVE[tone]
          : variant === 'secondary'
            ? 'bg-ink-800 text-zinc-200 ring-1 ring-inset ring-ink-700 hover:bg-ink-750'
            : 'text-mist-300 hover:bg-ink-800 hover:text-zinc-50 active:bg-ink-750',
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

export function Segmented<T extends string | number>({ value, options, onChange, ariaLabel, size = 'md', fullWidth, className }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cx('flex shrink-0 rounded-lg bg-ink-950 p-0.5 ring-1 ring-inset ring-ink-700', fullWidth && 'w-full', className)}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cx(
              'flex items-center justify-center rounded-md px-2.5 font-medium whitespace-nowrap tabular-nums transition-colors',
              size === 'sm' ? 'h-7 text-xs' : size === 'lg' ? 'h-10 min-w-10 text-sm' : 'h-8 text-[13px]',
              fullWidth && 'flex-1',
              selected ? 'bg-ink-700 text-zinc-50 shadow-sm' : 'text-mist-400 hover:text-zinc-100',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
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
        'inline-flex shrink-0 items-center justify-center gap-1 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-35',
        size === 'sm' ? 'h-7 px-2 text-xs' : size === 'lg' ? 'h-11 min-w-11 px-3 text-sm' : 'h-8 px-2.5 text-[13px]',
        active ? 'bg-brand-500 text-ink-950 font-semibold' : 'bg-ink-800 text-mist-300 ring-1 ring-inset ring-ink-700 hover:bg-ink-750 hover:text-zinc-100',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Divider({ vertical = true, className }: { vertical?: boolean; className?: string }) {
  return <div className={cx(vertical ? 'mx-1 h-6 w-px' : 'my-1 h-px w-full', 'shrink-0 bg-ink-700', className)} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-ink-600 bg-ink-800 px-1 font-mono text-[11px] text-mist-300">
      {children}
    </kbd>
  );
}

export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-mist-400">
      {children}
    </label>
  );
}

export const inputClass =
  'h-11 w-full rounded-lg bg-ink-950 px-3 text-sm text-zinc-100 ring-1 ring-inset ring-ink-700 outline-none placeholder:text-mist-500 focus:ring-2 focus:ring-brand-500';

export const selectClass =
  'h-9 rounded-lg bg-ink-800 pl-3 text-sm text-zinc-100 ring-1 ring-inset ring-ink-700 outline-none hover:bg-ink-750 focus:ring-2 focus:ring-brand-500';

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
        className="cursor-ns-resize touch-none rounded-full"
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
          <path d={arc(-135, 135)} stroke="#2c3038" strokeWidth={3.5} fill="none" strokeLinecap="round" />
          {Math.abs(angle - start) > 1 && <path d={arc(Math.min(start, angle), Math.max(start, angle))} stroke={color} strokeWidth={3.5} fill="none" strokeLinecap="round" />}
          <circle cx={c} cy={c} r={r - 6} fill="#262930" stroke="#3a3f49" strokeWidth={1} />
          <line x1={c} y1={c} x2={px} y2={py} stroke="#f1f2f4" strokeWidth={2.5} strokeLinecap="round" />
        </svg>
      </div>
      {!hideLabel && <span className="text-[11px] font-medium text-mist-400">{label}</span>}
      <span className="font-mono text-[11px] text-zinc-300 tabular-nums">{format(value)}</span>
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
  const thumbH = 28;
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
      <div className="absolute top-0 bottom-0 w-1.5 rounded-full bg-ink-950 ring-1 ring-ink-700" />
      <div className="absolute bottom-0 w-1.5 rounded-full" style={{ height: `${value * 100}%`, backgroundColor: color, opacity: 0.85 }} />
      <div
        className="pointer-events-none absolute left-1/2 w-9 -translate-x-1/2 rounded-md bg-gradient-to-b from-zinc-200 to-zinc-400 shadow-md ring-1 ring-black/40"
        style={{ height: thumbH, bottom: `calc(${value * 100}% - ${(thumbH * value).toFixed(1)}px)` }}
      >
        <div className="absolute top-1/2 right-1.5 left-1.5 h-px bg-ink-700" />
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
        className="sheet-panel relative flex max-h-[88dvh] flex-col rounded-t-2xl bg-ink-850 shadow-2xl ring-1 ring-ink-700"
      >
        <div className="flex shrink-0 justify-center pt-2 pb-1" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-ink-600" />
        </div>
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2">
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-zinc-50">{title}</h2>
          <IconButton icon={X} label={`Close ${title}`} onClick={onClose} size="lg" />
        </div>
        <div className="touch-pan min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
        {footer && <div className="safe-bottom shrink-0 border-t border-ink-700 px-4 py-3">{footer}</div>}
        {!footer && <div className="safe-bottom shrink-0" />}
      </div>
    </div>,
    document.body,
  );
}

interface DialogProps extends SheetProps {
  /** Desktop width. */
  width?: 'sm' | 'md' | 'lg' | 'xl';
}

const DIALOG_WIDTHS = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-5xl' };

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
        className={cx('popover-panel relative flex max-h-[88dvh] w-full flex-col rounded-2xl bg-ink-850 shadow-2xl ring-1 ring-ink-700', DIALOG_WIDTHS[width])}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-ink-700 py-3 pr-3 pl-5">
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-zinc-50">{title}</h2>
          <IconButton icon={X} label={`Close ${title}`} onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="shrink-0 border-t border-ink-700 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

interface PopoverProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  title: string;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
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
      className="popover-panel fixed z-50 overflow-y-auto rounded-xl bg-ink-850 p-1.5 shadow-2xl ring-1 ring-ink-700"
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
        if ('separator' in item) return <div key={`s${i}`} className="mx-2 my-1 h-px bg-ink-700" />;
        if ('heading' in item)
          return (
            <div key={`h${i}`} className="px-3 pt-2 pb-1 text-xs font-medium text-mist-500">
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
              'flex w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors disabled:opacity-35',
              isMobile ? 'min-h-12' : 'min-h-9',
              item.danger ? 'text-danger-400 hover:bg-danger-500/10' : 'text-zinc-100 hover:bg-ink-750',
            )}
          >
            <span className="flex w-5 shrink-0 justify-center text-mist-400">
              {item.checked ? <Check size={16} className="text-brand-400" /> : Icon ? <Icon size={16} /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.hint && !isMobile && <span className="shrink-0 text-xs text-mist-500">{item.hint}</span>}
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
  align?: 'start' | 'center' | 'end';
  className?: string;
}

export function MenuButton({ label, icon, items, testId, showLabel, size = 'md', variant = 'ghost', align = 'end', className }: MenuButtonProps) {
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
      <Popover open={open} anchorRef={ref} onClose={close} title={label} align={align}>
        <MenuList items={items} onDone={close} />
      </Popover>
    </>
  );
}

/** Empty-state / helper text block. */
export function Hint({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('text-xs leading-relaxed text-mist-400', className)}>{children}</p>;
}
