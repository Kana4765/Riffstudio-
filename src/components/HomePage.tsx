import { ArrowRight, ChevronRight, Copy, Download, Drum, FolderOpen, Guitar, Layers, MoreHorizontal, Music2, Plus, Settings2, Trash2, type LucideIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { TEMPLATES, createBlankProject, createTemplate, type TemplateId } from '../data/templates';
import { useIsMobile } from '../hooks/useMediaQuery';
import type { RecentProject } from '../services/recentProjects';
import { isDrumTrack, type Song } from '../types/song';
import { NewProjectDialog } from './studio/Dialogs';
import { trackSubtitle } from './studio/trackInfo';
import { ThemeSwitcher } from './ThemeSwitcher';
import { Button, Dialog, MenuButton, cx } from './ui';

interface HomePageProps {
  recent: RecentProject[];
  /** The project currently loaded in the studio, if any. */
  currentSong: Song | null;
  onContinue: () => void;
  onOpenSong: (song: Song) => void;
  onOpenFile: () => void;
  onDuplicateRecent: (id: string) => void;
  onExportRecent: (song: Song) => void;
  onDeleteRecent: (id: string) => void;
}

const TEMPLATE_ICONS: Record<TemplateId, LucideIcon> = {
  'full-band': Layers,
  'riff-sketchpad': Guitar,
  'dual-harmony': Music2,
  'drum-groove': Drum,
};

function relativeTime(ts: number): string {
  const diffSec = Math.round((ts - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 86400 * 7) return rtf.format(Math.round(diffSec / 86400), 'day');
  return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** "6-STR DROP D" for the first pitched track, or the kit for a drums-only song. */
function leadSubtitle(song: Song): string {
  const lead = song.tracks.find((t) => !isDrumTrack(t)) ?? song.tracks[0];
  if (!lead) return '';
  return isDrumTrack(lead) ? trackSubtitle(lead) : lead.tuningPreset;
}

function songMeta(song: Song): string {
  return [leadSubtitle(song), `${Math.round(song.bpm)} BPM`, `${song.tracks.length} TRK`].filter(Boolean).join(' · ');
}

/** Tiny arrangement thumbnail: one row per track, filled where a bar has notes or hits. */
function SongPreview({ song, className }: { song: Song; className?: string }) {
  const rows = useMemo(() => {
    const tracks = song.tracks.slice(0, 6);
    return tracks.map((t) => {
      const filled = new Set<number>();
      if (isDrumTrack(t)) for (const h of t.hits) filled.add(h.barIndex);
      else for (const b of t.beats) if (!b.isRest && b.notes.length > 0) filled.add(b.barIndex);
      return { id: t.id, color: t.color, filled };
    });
  }, [song]);
  const bars = Math.max(1, song.bars.length);
  const rowH = 100 / Math.max(rows.length, 3);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={cx('block', className)} aria-hidden>
      {rows.map((r, i) => (
        <g key={r.id}>
          <rect x={0} y={i * rowH + rowH * 0.22} width={100} height={rowH * 0.56} className="fill-white" fillOpacity={0.04} />
          {[...r.filled].map((b) => (
            <rect key={b} x={(b / bars) * 100} y={i * rowH + rowH * 0.22} width={Math.max(0.8, 100 / bars - 0.5)} height={rowH * 0.56} fill={r.color} fillOpacity={0.7} />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** Track colours as thin vertical ticks, like the channel strips of the project. */
function TrackTicks({ colors }: { colors: string[] }) {
  return (
    <span className="flex shrink-0 items-center gap-[3px]" aria-hidden>
      {colors.slice(0, 6).map((c, i) => (
        <span key={i} className="h-3.5 w-[3px]" style={{ backgroundColor: c }} />
      ))}
    </span>
  );
}

function Panel({ title, aside, children, className, labelledBy }: { title: string; aside?: ReactNode; children: ReactNode; className?: string; labelledBy: string }) {
  return (
    <section aria-labelledby={labelledBy} className={cx('overflow-hidden rounded-md border border-line bg-ink-900', className)}>
      <div className="hi flex h-9 items-center gap-2 border-b border-line bg-ink-850 px-3">
        <h2 id={labelledBy} className="micro text-mist-300">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function NewRow({ icon: Icon, name, meta, title, colors, testId, onClick }: { icon: LucideIcon; name: string; meta: string; title?: string; colors?: string[]; testId: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      data-testid={testId}
      className="group flex min-h-14 w-full items-center gap-3 border-b border-line-soft px-3 py-2 text-left transition-colors last:border-b-0 hover:bg-white/[0.035] active:bg-white/[0.06]"
    >
      <span className="hi flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-line bg-ink-850 text-mist-300 group-hover:text-zinc-50">
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-zinc-50">{name}</span>
        <span className="micro block truncate text-mist-500">{meta}</span>
      </span>
      {colors && <TrackTicks colors={colors} />}
      <ChevronRight size={16} className="shrink-0 text-mist-500 group-hover:text-zinc-200" />
    </button>
  );
}

// The title column takes every pixel the fixed columns don't need.
const TABLE_COLS = 'grid-cols-[72px_minmax(8rem,1fr)_minmax(0,7rem)_44px_40px_minmax(0,6.5rem)_32px]';

function RecentRow({
  project,
  isCurrent,
  list,
  onOpen,
  onDuplicate,
  onExport,
  onDelete,
}: {
  project: RecentProject;
  isCurrent: boolean;
  list: boolean;
  onOpen: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const { song } = project;
  const title = song.title || 'Untitled';
  const menu = (
    <MenuButton
      label={`${title} options`}
      icon={MoreHorizontal}
      size={list ? 'lg' : 'sm'}
      items={[
        { label: 'Duplicate', icon: Copy, onSelect: onDuplicate },
        { label: 'Export project file (.json)', icon: Download, onSelect: onExport },
        { separator: true },
        { label: 'Delete', icon: Trash2, danger: true, onSelect: onDelete },
      ]}
    />
  );
  const openBadge = isCurrent && <span className="micro shrink-0 rounded-sm bg-go-500/15 px-1 text-go-400">Open</span>;
  if (list) {
    return (
      <div className="flex items-center gap-3 border-b border-line-soft py-2 pr-1 pl-3 last:border-b-0">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="well h-11 w-16 shrink-0 overflow-hidden rounded-sm p-1 ring-1 ring-line">
            <SongPreview song={song} className="h-full w-full" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-zinc-50">{title}</span>
              {openBadge}
            </span>
            <span className="micro block truncate text-mist-500">{songMeta(song)}</span>
            <span className="block text-xs text-mist-500">{relativeTime(project.updatedAt)}</span>
          </span>
        </button>
        {menu}
      </div>
    );
  }
  return (
    <div className={cx('grid h-14 items-center gap-3 border-b border-line-soft px-3 transition-colors last:border-b-0 hover:bg-white/[0.03]', TABLE_COLS)}>
      <button type="button" onClick={onOpen} aria-label={`Open ${title}`} className="well h-8 overflow-hidden rounded-sm p-1 ring-1 ring-line hover:ring-line-strong">
        <SongPreview song={song} className="h-full w-full" />
      </button>
      <button type="button" onClick={onOpen} className="flex min-w-0 items-center gap-2 text-left">
        <span className="truncate text-[13px] font-semibold text-zinc-50 hover:underline">{title}</span>
        {openBadge}
      </button>
      <span className="micro truncate text-mist-400">{leadSubtitle(song)}</span>
      <span className="digits text-xs text-mist-300">{Math.round(song.bpm)}</span>
      <span className="digits text-xs text-mist-300">{song.bars.length}</span>
      <span className="truncate text-xs text-mist-400">{relativeTime(project.updatedAt)}</span>
      <span className="flex justify-end">{menu}</span>
    </div>
  );
}

function LogoMark() {
  // Three strings and a fret marker: a tab staff in miniature.
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden className="shrink-0">
      <rect x="0.5" y="0.5" width="21" height="21" rx="3" className="fill-ink-850 stroke-line-strong" />
      <path d="M4 7.5h14M4 11h14M4 14.5h14" className="stroke-mist-400" strokeWidth="1" />
      <rect x="9" y="9" width="4" height="4" className="fill-brand-500" />
    </svg>
  );
}

export function HomePage({ recent, currentSong, onContinue, onOpenSong, onOpenFile, onDuplicateRecent, onExportRecent, onDeleteRecent }: HomePageProps) {
  const isMobile = useIsMobile();
  const [newOpen, setNewOpen] = useState(false);
  const [toDelete, setToDelete] = useState<RecentProject | null>(null);
  // Badges come from the real template songs, so they can never drift from what the template creates.
  const templateInfo = useMemo(
    () =>
      TEMPLATES.map((t) => {
        const song = createTemplate(t.id);
        return { ...t, meta: songMeta(song), colors: song.tracks.map((tr) => tr.color) };
      }),
    [],
  );

  return (
    <div className="touch-pan h-full overflow-y-auto bg-ink-950" data-testid="home">
      <header className="hi sticky top-0 z-10 border-b border-line bg-ink-900">
        <div className={cx('mx-auto flex max-w-6xl items-center gap-2.5 px-3 sm:px-6', isMobile ? 'h-14' : 'h-12')}>
          <LogoMark />
          <div className="mr-auto flex min-w-0 items-baseline gap-2.5">
            <h1 className="shrink-0 text-sm font-semibold tracking-tight whitespace-nowrap text-zinc-50">
              RiffForge <span className="font-normal text-mist-400">Studio</span>
            </h1>
            {!isMobile && <span className="micro truncate text-mist-500">Offline · saved on this device</span>}
          </div>
          {isMobile ? (
            <MenuButton
              label="Settings"
              icon={Settings2}
              size="lg"
              testId="home-settings"
              header={<ThemeSwitcher size="lg" fullWidth />}
              items={[{ heading: 'Saved on this device, works offline' }]}
            />
          ) : (
            <ThemeSwitcher size="sm" withLabel={false} />
          )}
          <Button icon={FolderOpen} size={isMobile ? 'lg' : 'md'} onClick={onOpenFile} testId="open-file" title="Open a RiffForge project, a Guitar Pro / MusicXML file or a MIDI file">
            {isMobile ? 'Open' : 'Open file…'}
          </Button>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-4 px-3 pt-4 pb-10 sm:px-6 sm:pt-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] lg:items-start">
        {currentSong && (
          <button
            type="button"
            onClick={onContinue}
            data-testid="continue"
            className="hi group flex items-center gap-3 rounded-md border border-line bg-ink-900 p-2 pl-3 text-left transition-colors hover:border-line-strong lg:col-start-1"
          >
            <span className="min-w-0 flex-1">
              <span className="micro block text-mist-500">Last session</span>
              <span className="block truncate text-[15px] font-semibold text-zinc-50">{currentSong.title || 'Untitled'}</span>
              <span className="micro block truncate text-mist-400">{songMeta(currentSong)}</span>
            </span>
            {!isMobile && (
              <span className="well h-10 w-32 shrink-0 overflow-hidden rounded-sm p-1 ring-1 ring-line">
                <SongPreview song={currentSong} className="h-full w-full" />
              </span>
            )}
            <span className="hi flex h-10 shrink-0 items-center gap-1.5 rounded-md bg-ink-800 px-3 text-[13px] font-semibold text-zinc-50 ring-1 ring-inset ring-line group-hover:bg-ink-750">
              Resume <ArrowRight size={15} className="text-brand-400" />
            </span>
          </button>
        )}

        <Panel title="New project" labelledBy="new-heading" className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <NewRow icon={Plus} name="Empty project" meta="Your title, tempo and meter" testId="new-empty" onClick={() => setNewOpen(true)} />
          {templateInfo.map((t) => (
            <NewRow
              key={t.id}
              icon={TEMPLATE_ICONS[t.id]}
              name={t.name}
              meta={t.meta}
              title={t.description}
              colors={t.colors}
              testId={`template-${t.id}`}
              onClick={() => onOpenSong(createTemplate(t.id))}
            />
          ))}
        </Panel>

        <Panel
          title="Recent projects"
          labelledBy="recent-heading"
          className="lg:col-start-1"
          aside={recent.length > 0 && <span className="digits ml-auto text-[11px] text-mist-500">{recent.length}</span>}
        >
          {recent.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-[13px] text-mist-300">No projects yet</p>
              <p className="mt-1 text-xs text-mist-500">Start one from New project. Everything you write is saved on this device automatically.</p>
            </div>
          ) : (
            <div>
              {!isMobile && (
                <div className={cx('grid h-7 items-center gap-3 border-b border-line px-3 text-mist-500', TABLE_COLS)} aria-hidden>
                  <span className="micro">Preview</span>
                  <span className="micro">Title</span>
                  <span className="micro">Tuning / kit</span>
                  <span className="micro">BPM</span>
                  <span className="micro">Bars</span>
                  <span className="micro">Edited</span>
                  <span />
                </div>
              )}
              {recent.map((p) => (
                <RecentRow
                  key={p.song.id}
                  project={p}
                  list={isMobile}
                  isCurrent={currentSong?.id === p.song.id}
                  onOpen={() => (currentSong?.id === p.song.id ? onContinue() : onOpenSong(p.song))}
                  onDuplicate={() => onDuplicateRecent(p.song.id)}
                  onExport={() => onExportRecent(p.song)}
                  onDelete={() => setToDelete(p)}
                />
              ))}
            </div>
          )}
        </Panel>

        <p className="border-t border-line pt-3 text-[11px] leading-relaxed text-mist-500 lg:col-span-2">
          Opens RiffForge projects (.json), Guitar Pro 3–8 (.gp, .gpx, .gp5, .gp4, .gp3) and MusicXML. Exports Guitar Pro and MIDI for your DAW.
        </p>
      </div>

      <NewProjectDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreate={(v) => {
          setNewOpen(false);
          onOpenSong(createBlankProject(v));
        }}
      />
      <Dialog
        open={toDelete !== null}
        title="Delete project?"
        onClose={() => setToDelete(null)}
        width="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button size="lg" onClick={() => setToDelete(null)}>
              Keep
            </Button>
            <Button
              size="lg"
              variant="danger"
              icon={Trash2}
              onClick={() => {
                if (toDelete) onDeleteRecent(toDelete.song.id);
                setToDelete(null);
              }}
            >
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-sm text-mist-300">
          “{toDelete?.song.title || 'Untitled'}” will be removed from this device. Export it first if you want to keep a copy.
        </p>
      </Dialog>
    </div>
  );
}
