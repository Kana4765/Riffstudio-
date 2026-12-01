import { ArrowRight, Copy, Download, Drum, FolderOpen, Guitar, Layers, MoreHorizontal, Music2, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { TEMPLATES, createBlankProject, createTemplate, type TemplateId } from '../data/templates';
import { useIsMobile } from '../hooks/useMediaQuery';
import type { RecentProject } from '../services/recentProjects';
import { isDrumTrack, type Song } from '../types/song';
import { NewProjectDialog } from './studio/Dialogs';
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

const TEMPLATE_ART: Record<TemplateId, { icon: ReactNode; from: string; to: string }> = {
  'full-band': { icon: <Layers size={22} />, from: '#ff8a1f', to: '#e11d48' },
  'riff-sketchpad': { icon: <Guitar size={22} />, from: '#facc15', to: '#ea580c' },
  'dual-harmony': { icon: <Music2 size={22} />, from: '#38bdf8', to: '#6366f1' },
  'drum-groove': { icon: <Drum size={22} />, from: '#f43f5e', to: '#a21caf' },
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
          <rect x={0} y={i * rowH + rowH * 0.2} width={100} height={rowH * 0.6} fill="#ffffff" fillOpacity={0.03} rx={1} />
          {[...r.filled].map((b) => (
            <rect key={b} x={(b / bars) * 100} y={i * rowH + rowH * 0.2} width={Math.max(0.8, 100 / bars - 0.4)} height={rowH * 0.6} fill={r.color} fillOpacity={0.75} />
          ))}
        </g>
      ))}
    </svg>
  );
}

function TemplateCard({ id, name, description, tracks, onOpen }: { id: TemplateId; name: string; description: string; tracks: string[]; onOpen: () => void }) {
  const art = TEMPLATE_ART[id];
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid={`template-${id}`}
      className="group flex w-64 shrink-0 flex-col overflow-hidden rounded-2xl bg-ink-900 text-left ring-1 ring-ink-700 transition hover:ring-ink-500 sm:w-auto"
    >
      <div className="relative flex h-20 items-end p-3" style={{ background: `linear-gradient(135deg, ${art.from}, ${art.to})` }}>
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-black/25 text-white">{art.icon}</span>
        <ArrowRight size={18} className="absolute top-3 right-3 text-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <span className="text-sm font-semibold text-zinc-50">{name}</span>
        <span className="line-clamp-2 text-xs leading-snug text-mist-400">{description}</span>
        <span className="mt-auto flex flex-wrap gap-1 pt-1">
          {tracks.map((t) => (
            <span key={t} className="rounded-md bg-ink-800 px-1.5 py-0.5 text-[11px] text-mist-300">
              {t}
            </span>
          ))}
        </span>
      </div>
    </button>
  );
}

function RecentItem({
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
  const meta = `${song.tracks.length} track${song.tracks.length === 1 ? '' : 's'} · ${Math.round(song.bpm)} BPM · ${song.bars.length} bar${song.bars.length === 1 ? '' : 's'}`;
  const menu = (
    <MenuButton
      label={`${song.title || 'Untitled'} options`}
      icon={MoreHorizontal}
      size={list ? 'lg' : 'md'}
      items={[
        { label: 'Duplicate', icon: Copy, onSelect: onDuplicate },
        { label: 'Export project file (.json)', icon: Download, onSelect: onExport },
        { separator: true },
        { label: 'Delete', icon: Trash2, danger: true, onSelect: onDelete },
      ]}
    />
  );
  if (list) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-ink-900 p-2 pr-1 ring-1 ring-ink-700">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-ink-950 p-1.5 ring-1 ring-ink-800">
            <SongPreview song={song} className="h-full w-full" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-zinc-50">{song.title || 'Untitled'}</span>
              {isCurrent && <span className="shrink-0 rounded-full bg-go-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-go-400">Open</span>}
            </span>
            <span className="block truncate text-xs text-mist-400">{meta}</span>
            <span className="block text-xs text-mist-500">{relativeTime(project.updatedAt)}</span>
          </span>
        </button>
        {menu}
      </div>
    );
  }
  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl bg-ink-900 ring-1 ring-ink-700 transition hover:ring-ink-500">
      <button type="button" onClick={onOpen} className="block h-28 bg-ink-950 p-3 text-left" aria-label={`Open ${song.title || 'Untitled'}`}>
        <SongPreview song={song} className="h-full w-full" />
      </button>
      <div className="flex items-start gap-2 p-3 pr-2">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-zinc-50">{song.title || 'Untitled'}</span>
            {isCurrent && <span className="shrink-0 rounded-full bg-go-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-go-400">Open</span>}
          </span>
          <span className="block truncate text-xs text-mist-400">{meta}</span>
          <span className="block text-xs text-mist-500">Edited {relativeTime(project.updatedAt)}</span>
        </button>
        {menu}
      </div>
    </div>
  );
}

export function HomePage({ recent, currentSong, onContinue, onOpenSong, onOpenFile, onDuplicateRecent, onExportRecent, onDeleteRecent }: HomePageProps) {
  const isMobile = useIsMobile();
  const [newOpen, setNewOpen] = useState(false);
  const [toDelete, setToDelete] = useState<RecentProject | null>(null);

  return (
    <div className="touch-pan h-full overflow-y-auto bg-ink-950" data-testid="home">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 pt-5 pb-10 sm:px-8 sm:pt-8">
        <header className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-danger-500 text-lg font-black text-ink-950" aria-hidden>
            R
          </div>
          <div className="mr-auto min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-zinc-50 sm:text-2xl">RiffForge Studio</h1>
            <p className="text-xs text-mist-400 sm:text-sm">Write riffs, tabs and drum parts</p>
          </div>
          <Button icon={FolderOpen} size="lg" onClick={onOpenFile} testId="open-file" title="Open a RiffForge .json project or a Guitar Pro / MusicXML file">
            {isMobile ? 'Open' : 'Open file…'}
          </Button>
        </header>

        {currentSong && (
          <button
            type="button"
            onClick={onContinue}
            data-testid="continue"
            className="flex items-center gap-3 rounded-2xl bg-ink-900 p-3 text-left ring-1 ring-ink-700 transition hover:ring-brand-500"
          >
            <span className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-ink-950 p-1 ring-1 ring-ink-800">
              <SongPreview song={currentSong} className="h-full w-full" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-mist-400">Continue working on</span>
              <span className="block truncate text-base font-semibold text-zinc-50">{currentSong.title || 'Untitled'}</span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-500 text-ink-950">
              <ArrowRight size={18} />
            </span>
          </button>
        )}

        <section aria-labelledby="new-heading">
          <h2 id="new-heading" className="mb-3 text-base font-semibold text-zinc-50">
            New project
          </h2>
          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-5">
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              data-testid="new-empty"
              className="flex w-44 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-ink-600 p-4 text-center transition hover:border-brand-500 hover:bg-ink-900 sm:w-auto"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-800 text-zinc-50">
                <Plus size={22} />
              </span>
              <span className="text-sm font-semibold text-zinc-50">Empty project</span>
              <span className="text-xs text-mist-400">Guitar, bass and drums, your tempo</span>
            </button>
            {TEMPLATES.map((t) => (
              <TemplateCard key={t.id} id={t.id} name={t.name} description={t.description} tracks={t.tracks} onOpen={() => onOpenSong(createTemplate(t.id))} />
            ))}
          </div>
        </section>

        <section aria-labelledby="recent-heading">
          <div className="mb-3 flex items-baseline gap-2">
            <h2 id="recent-heading" className="text-base font-semibold text-zinc-50">
              Recent
            </h2>
            <span className="text-xs text-mist-500">{recent.length > 0 ? `${recent.length} on this device` : ''}</span>
          </div>
          {recent.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-ink-700 px-6 py-10 text-center">
              <p className="text-sm text-mist-300">No projects yet</p>
              <p className="mt-1 text-xs text-mist-500">Start one above. Everything you write is saved on this device automatically.</p>
            </div>
          ) : (
            <div className={cx('grid gap-3', isMobile ? 'grid-cols-1 gap-2' : 'sm:grid-cols-2 lg:grid-cols-4')}>
              {recent.map((p) => (
                <RecentItem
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
        </section>

        <p className="text-center text-xs text-mist-500">
          Opens RiffForge projects (.json), Guitar Pro 3–8 (.gp, .gpx, .gp5, .gp4, .gp3) and MusicXML. Projects are saved automatically on this device.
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
