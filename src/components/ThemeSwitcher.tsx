import { THEMES, setTheme, useTheme, type ThemeId } from '../theme';
import { Segmented, cx, type ControlSize } from './ui';

/** Graphite / Paper / Steel, as one segment bar. Each option shows a swatch of the theme's canvas. */
export function ThemeSwitcher({ size = 'md', fullWidth, withLabel = true }: { size?: ControlSize; fullWidth?: boolean; withLabel?: boolean }) {
  const theme = useTheme();
  return (
    <div className={cx('flex flex-col gap-1.5', fullWidth && 'w-full')}>
      {withLabel && <span className="micro text-mist-500">Theme</span>}
      <Segmented<ThemeId>
        ariaLabel="Theme"
        size={size}
        fullWidth={fullWidth}
        value={theme}
        onChange={setTheme}
        options={THEMES.map((t) => ({
          value: t.id,
          title: t.description,
          testId: `theme-${t.id}`,
          label: (
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-xs ring-1 ring-line-strong" style={{ backgroundColor: t.canvas }} aria-hidden />
              {t.label}
            </span>
          ),
        }))}
      />
    </div>
  );
}
