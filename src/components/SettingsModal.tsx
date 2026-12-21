import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Database,
  Download,
  FolderOpen,
  FolderSync,
  HardDrive,
  Image as ImageIcon,
  Keyboard,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DesktopUpdateStatus,
  checkForDesktopUpdates,
  getDesktopStoragePath,
  getDesktopVersion,
  installDesktopUpdate,
  isDesktopApp,
  openDesktopFolderPath,
  openDesktopStorageFolder,
} from '../utils/desktopBridge';
import type { WatchFolderEntry } from '../utils/watchFolders';
import {
  ComicLayoutMode,
  DEFAULT_KEYBINDS,
  DEFAULT_READER_SETTINGS,
  FitMode,
  KEYBIND_LABELS,
  KeybindAction,
  KeybindMap,
  NovelFont,
  NovelTheme,
  ReaderCanvas,
  ReaderSettings,
  ReadingDirection,
  ReadingGoals,
} from '../types/reader';

export type SettingsTab = 'general' | 'folders' | 'comics' | 'novels' | 'shortcuts' | 'data';

interface SettingsModalProps {
  settings: ReaderSettings;
  goals: ReadingGoals;
  keybinds: KeybindMap;
  initialTab?: SettingsTab;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onResetSettings: () => void;
  onUpdateGoals: (goals: ReadingGoals) => void;
  onUpdateKeybind: (action: KeybindAction, key: string) => void;
  onResetKeybinds: () => void;
  desktopUpdateStatus?: DesktopUpdateStatus;
  watchFolders?: WatchFolderEntry[];
  isScanningWatch?: boolean;
  onAddWatchFolder?: () => void;
  onRemoveWatchFolder?: (folderId: string) => void;
  onScanWatchFolders?: (forceRootId?: string) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onOpenStorageExplorer: () => void;
  onResetStats: () => void;
  onClearBookmarksAndHighlights: () => void;
  onResetAllProgress: () => void;
  onClose: () => void;
}

function formatKeyDisplay(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'ArrowRight') return '→';
  if (key === 'ArrowLeft') return '←';
  if (key === 'ArrowUp') return '↑';
  if (key === 'ArrowDown') return '↓';
  if (key.length === 1) return key.toUpperCase();
  return key;
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-2.5 cursor-pointer select-none">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[#F4F4F5]">{label}</p>
        {description && <p className="text-xs text-[#71717A]">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
          checked ? 'bg-[#E11D48]' : 'bg-[#27272A]'
        }`}
      >
        <span
          className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
          }`}
        />
      </button>
    </label>
  );
}

function SliderRow({
  label,
  valueLabel,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-1.5 py-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#D4D4D8]">{label}</span>
        <span className="font-mono tabular-nums text-[#A1A1AA]">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#E11D48] cursor-pointer"
      />
    </div>
  );
}

function SegmentedChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="space-y-2 py-1">
      <p className="text-xs font-medium text-[#D4D4D8]">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#E11D48] border-[#E11D48] text-white'
                  : 'bg-[#1C1C21] border-white/[0.09] text-[#A1A1AA] hover:text-white hover:border-white/[0.2]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SettingsModal({
  settings,
  goals,
  keybinds,
  initialTab = 'general',
  onUpdateSettings,
  onResetSettings,
  onUpdateGoals,
  onUpdateKeybind,
  onResetKeybinds,
  desktopUpdateStatus,
  watchFolders = [],
  isScanningWatch = false,
  onAddWatchFolder,
  onRemoveWatchFolder,
  onScanWatchFolders,
  onExportBackup,
  onImportBackup,
  onOpenStorageExplorer,
  onResetStats,
  onClearBookmarksAndHighlights,
  onResetAllProgress,
  onClose,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [capturing, setCapturing] = useState<KeybindAction | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    null | 'settings' | 'stats' | 'bookmarks' | 'progress'
  >(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [desktopVersion, setDesktopVersion] = useState<string | null>(null);
  const [desktopPath, setDesktopPath] = useState<string | null>(null);
  const [updateCheckMsg, setUpdateCheckMsg] = useState<string | null>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const inDesktop = isDesktopApp();

  useEffect(() => {
    if (!inDesktop) return;
    let active = true;
    void getDesktopVersion().then((v) => {
      if (active) setDesktopVersion(v);
    });
    void getDesktopStoragePath().then((p) => {
      if (active) setDesktopPath(p);
    });
    return () => {
      active = false;
    };
  }, [inDesktop]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (capturing) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setCapturing(null);
          return;
        }
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
        const normalized = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        onUpdateKeybind(capturing, normalized);
        setCapturing(null);
        return;
      }
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturing, onUpdateKeybind, onClose]);

  const tabs: { id: SettingsTab; label: string; icon: typeof Settings; badge?: number }[] = [
    { id: 'general', label: 'General', icon: SlidersHorizontal },
    {
      id: 'folders',
      label: 'Watch Folders',
      icon: FolderSync,
      badge: watchFolders.length > 0 ? watchFolders.length : undefined,
    },
    { id: 'comics', label: 'Comics', icon: ImageIcon },
    { id: 'novels', label: 'Novels', icon: BookOpen },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
    { id: 'data', label: 'Data', icon: Database },
  ];

  const keybindsAreDefault = (Object.keys(DEFAULT_KEYBINDS) as KeybindAction[]).every(
    (k) => keybinds[k] === DEFAULT_KEYBINDS[k]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportBackup(file);
          e.target.value = '';
        }}
      />

      <div className="w-full max-w-2xl max-h-[85vh] bg-[#141417] border border-white/[0.12] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <Settings className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-white">Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col sm:flex-row flex-1 min-h-0">
          {/* Side tabs */}
          <nav
            aria-label="Settings sections"
            className="flex sm:flex-col gap-1 p-3 sm:w-44 border-b sm:border-b-0 sm:border-r border-white/[0.08] bg-[#101013] overflow-x-auto shrink-0"
          >
            {tabs.map(({ id, label, icon: Icon, badge }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    setConfirmAction(null);
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#E11D48]/15 text-[#FDA4AF] border border-[#E11D48]/35'
                      : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </span>
                  {badge !== undefined && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#E11D48]/20 text-[#FDA4AF]">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Content pane */}
          <div className="flex-1 overflow-y-auto koma-scroll p-6 space-y-5">
            {tab === 'general' && (
              <div className="space-y-5">
                <section className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                    Reading Goals
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1.5">
                      <span className="text-xs font-medium text-[#D4D4D8]">
                        Daily goal (minutes)
                      </span>
                      <input
                        type="number"
                        min={5}
                        max={480}
                        step={5}
                        value={goals.dailyMinutes}
                        onChange={(e) =>
                          onUpdateGoals({
                            ...goals,
                            dailyMinutes: Math.max(5, Math.min(480, Number(e.target.value) || 20)),
                          })
                        }
                        className="w-full px-3 py-2 text-sm rounded-md bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] font-mono tabular-nums focus:outline-none focus:border-[#E11D48]"
                      />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-xs font-medium text-[#D4D4D8]">
                        Yearly goal (chapters)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        step={1}
                        value={goals.yearlyChapters}
                        onChange={(e) =>
                          onUpdateGoals({
                            ...goals,
                            yearlyChapters: Math.max(
                              1,
                              Math.min(2000, Number(e.target.value) || 52)
                            ),
                          })
                        }
                        className="w-full px-3 py-2 text-sm rounded-md bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] font-mono tabular-nums focus:outline-none focus:border-[#E11D48]"
                      />
                    </label>
                  </div>
                </section>

                <section className="space-y-1 border-t border-white/[0.08] pt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A] mb-2">
                    Reading Defaults
                  </h3>
                  <SegmentedChoice
                    label="Default reading direction"
                    value={settings.readingDirection}
                    options={[
                      { id: ReadingDirection.RTL, label: 'Right to Left (Manga)' },
                      { id: ReadingDirection.LTR, label: 'Left to Right (Comic)' },
                    ]}
                    onChange={(readingDirection) => onUpdateSettings({ readingDirection })}
                  />
                  <ToggleRow
                    label="Show page numbers"
                    description="Display subtle page badges while scrolling"
                    checked={settings.showPageNumbers}
                    onChange={(showPageNumbers) => onUpdateSettings({ showPageNumbers })}
                  />
                  <ToggleRow
                    label="Show progress sidebar"
                    description="Keep the left-hand progress rail open in readers"
                    checked={settings.showProgressSidebar ?? true}
                    onChange={(showProgressSidebar) => onUpdateSettings({ showProgressSidebar })}
                  />
                  <SliderRow
                    label="Auto-scroll speed"
                    valueLabel={`${settings.autoScrollSpeed} px/s`}
                    value={settings.autoScrollSpeed}
                    min={20}
                    max={220}
                    step={5}
                    onChange={(autoScrollSpeed) => onUpdateSettings({ autoScrollSpeed })}
                  />
                </section>
              </div>
            )}

            {tab === 'folders' && (
              <div className="space-y-5">
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                        Auto-Watch Manga Folders
                      </h3>
                      <p className="text-xs text-[#A1A1AA] mt-1">
                        Choose your main library folder containing a subfolder per series. Koma checks it automatically on startup and whenever new files arrive.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onAddWatchFolder && (
                      <button
                        type="button"
                        onClick={onAddWatchFolder}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md cursor-pointer"
                      >
                        <FolderSync className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add Watch Folder</span>
                      </button>
                    )}
                    {watchFolders.length > 0 && onScanWatchFolders && (
                      <button
                        type="button"
                        disabled={isScanningWatch}
                        onClick={() => onScanWatchFolders()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isScanningWatch ? 'animate-spin text-[#E11D48]' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{isScanningWatch ? 'Scanning…' : 'Scan Now'}</span>
                      </button>
                    )}
                  </div>
                </section>

                <section className="space-y-2 border-t border-white/[0.08] pt-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                      Watched Folders ({watchFolders.length})
                    </h4>
                  </div>

                  {watchFolders.length === 0 ? (
                    <div className="rounded-md border border-dashed border-white/[0.12] bg-[#0C0C0E] p-5 text-center space-y-1.5">
                      <p className="text-xs font-medium text-[#D4D4D8]">
                        No watch folders configured yet
                      </p>
                      <p className="text-[11px] text-[#71717A]">
                        Click <span className="text-[#F4F4F5]">Add Watch Folder</span> above and select your parent manga folder (e.g. <span className="font-mono text-[#A1A1AA]">Manga\Series Name\Chapter 01.cbz</span>).
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.07] rounded-md border border-white/[0.09] bg-[#0C0C0E]">
                      {watchFolders.map((folder) => (
                        <div
                          key={folder.id}
                          className="flex flex-wrap items-center justify-between gap-2.5 p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <FolderOpen className="w-3.5 h-3.5 text-[#E11D48] shrink-0" aria-hidden="true" />
                              <span className="font-medium text-[#F4F4F5] truncate">{folder.name}</span>
                              {folder.needsPermission && (
                                <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  Click Scan Now to grant access
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono text-[#71717A] truncate pl-5">
                              {folder.path || 'Browser folder permission'}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {inDesktop && folder.path && (
                              <button
                                type="button"
                                onClick={() => void openDesktopFolderPath(folder.path!)}
                                className="px-2.5 py-1 rounded bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] text-[#D4D4D8] cursor-pointer"
                              >
                                Open
                              </button>
                            )}
                            {onScanWatchFolders && (
                              <button
                                type="button"
                                disabled={isScanningWatch}
                                onClick={() => onScanWatchFolders(folder.id)}
                                title="Re-scan all files in this watched folder"
                                className="px-2.5 py-1 rounded bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.09] text-[#D4D4D8] cursor-pointer disabled:opacity-50"
                              >
                                Rescan
                              </button>
                            )}
                            {onRemoveWatchFolder && (
                              <button
                                type="button"
                                onClick={() => onRemoveWatchFolder(folder.id)}
                                aria-label={`Remove watched folder ${folder.name}`}
                                className="p-1.5 rounded text-[#71717A] hover:text-[#FDA4AF] hover:bg-[#E11D48]/15 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-[11px] text-[#71717A] pt-1 leading-relaxed">
                    Expected structure: <span className="font-mono text-[#A1A1AA]">Watched Folder / Series Name / Chapter 01.cbz</span> (supports <span className="font-mono">.cbz</span>, <span className="font-mono">.cbr</span>, <span className="font-mono">.pdf</span>, <span className="font-mono">.epub</span>, <span className="font-mono">.txt</span>, <span className="font-mono">.md</span>, chapter image folders, and <span className="font-mono">cover.jpg</span>).
                  </p>
                </section>
              </div>
            )}

            {tab === 'comics' && (
              <div className="space-y-4">
                <SegmentedChoice
                  label="Layout mode"
                  value={settings.comicLayout}
                  options={[
                    { id: ComicLayoutMode.Vertical, label: 'Vertical Scroll' },
                    { id: ComicLayoutMode.Single, label: 'Single Page' },
                    { id: ComicLayoutMode.Double, label: 'Double Spread' },
                  ]}
                  onChange={(comicLayout) => onUpdateSettings({ comicLayout })}
                />

                <SegmentedChoice
                  label="Fit mode"
                  value={settings.fitMode}
                  options={[
                    { id: FitMode.FitWidth, label: 'Fit Width' },
                    { id: FitMode.FitWidthClamped, label: 'Clamped Width' },
                    { id: FitMode.FitHeight, label: 'Fit Height' },
                    { id: FitMode.Original, label: 'Original' },
                    { id: FitMode.CustomZoom, label: 'Custom Zoom' },
                  ]}
                  onChange={(fitMode) => onUpdateSettings({ fitMode })}
                />

                <SegmentedChoice
                  label="Canvas background"
                  value={settings.canvas}
                  options={[
                    { id: ReaderCanvas.Obsidian, label: 'Obsidian' },
                    { id: ReaderCanvas.Slate, label: 'Slate' },
                    { id: ReaderCanvas.Paper, label: 'Paper' },
                  ]}
                  onChange={(canvas) => onUpdateSettings({ canvas })}
                />

                <div className="space-y-1 border-t border-white/[0.08] pt-3">
                  <SliderRow
                    label="Max clamped width"
                    valueLabel={`${settings.maxClampWidth} px`}
                    value={settings.maxClampWidth}
                    min={560}
                    max={1400}
                    step={20}
                    onChange={(maxClampWidth) => onUpdateSettings({ maxClampWidth })}
                  />
                  <SliderRow
                    label="Page gap"
                    valueLabel={`${settings.pageGap} px`}
                    value={settings.pageGap}
                    min={0}
                    max={48}
                    step={2}
                    onChange={(pageGap) => onUpdateSettings({ pageGap })}
                  />
                  {settings.fitMode === FitMode.CustomZoom && (
                    <SliderRow
                      label="Custom zoom"
                      valueLabel={`${settings.zoomPct}%`}
                      value={settings.zoomPct}
                      min={40}
                      max={220}
                      step={5}
                      onChange={(zoomPct) => onUpdateSettings({ zoomPct })}
                    />
                  )}
                </div>

                <div className="divide-y divide-white/[0.07] border-t border-white/[0.08] pt-1">
                  <ToggleRow
                    label="Show cover as single page"
                    description="Keep page 1 solo in double-spread view"
                    checked={settings.coverSinglePage}
                    onChange={(coverSinglePage) => onUpdateSettings({ coverSinglePage })}
                  />
                  <ToggleRow
                    label="Zoom loupe"
                    description="Magnify pages directly under the cursor"
                    checked={settings.loupeEnabled}
                    onChange={(loupeEnabled) => onUpdateSettings({ loupeEnabled })}
                  />
                  {settings.loupeEnabled && (
                    <SliderRow
                      label="Loupe magnification"
                      valueLabel={`${settings.loupeZoom.toFixed(1)}×`}
                      value={settings.loupeZoom}
                      min={1.4}
                      max={4.0}
                      step={0.2}
                      onChange={(loupeZoom) => onUpdateSettings({ loupeZoom })}
                    />
                  )}
                </div>
              </div>
            )}

            {tab === 'novels' && (
              <div className="space-y-4">
                <SegmentedChoice
                  label="Reading theme"
                  value={settings.novelTheme}
                  options={[
                    { id: NovelTheme.Obsidian, label: 'Obsidian' },
                    { id: NovelTheme.Charcoal, label: 'Charcoal' },
                    { id: NovelTheme.Sepia, label: 'Sepia' },
                    { id: NovelTheme.Paper, label: 'Paper' },
                  ]}
                  onChange={(novelTheme) => onUpdateSettings({ novelTheme })}
                />

                <SegmentedChoice
                  label="Typeface"
                  value={settings.novelFont}
                  options={[
                    { id: NovelFont.Serif, label: 'Serif' },
                    { id: NovelFont.Sans, label: 'Sans' },
                    { id: NovelFont.Readable, label: 'Readable' },
                    { id: NovelFont.Mono, label: 'Mono' },
                  ]}
                  onChange={(novelFont) => onUpdateSettings({ novelFont })}
                />

                <SegmentedChoice
                  label="Text alignment"
                  value={settings.novelAlign}
                  options={[
                    { id: 'left', label: 'Left' },
                    { id: 'justify', label: 'Justify' },
                  ]}
                  onChange={(novelAlign) => onUpdateSettings({ novelAlign })}
                />

                <div className="space-y-1 border-t border-white/[0.08] pt-3">
                  <SliderRow
                    label="Font size"
                    valueLabel={`${settings.novelFontSize} px`}
                    value={settings.novelFontSize}
                    min={13}
                    max={30}
                    step={1}
                    onChange={(novelFontSize) => onUpdateSettings({ novelFontSize })}
                  />
                  <SliderRow
                    label="Line height"
                    valueLabel={settings.novelLineHeight.toFixed(2)}
                    value={settings.novelLineHeight}
                    min={1.3}
                    max={2.4}
                    step={0.05}
                    onChange={(novelLineHeight) => onUpdateSettings({ novelLineHeight })}
                  />
                  <SliderRow
                    label="Line width"
                    valueLabel={`${settings.novelMeasure} px`}
                    value={settings.novelMeasure}
                    min={480}
                    max={960}
                    step={20}
                    onChange={(novelMeasure) => onUpdateSettings({ novelMeasure })}
                  />
                  <SliderRow
                    label="Paragraph spacing"
                    valueLabel={`${settings.novelParagraphSpacing.toFixed(2)} em`}
                    value={settings.novelParagraphSpacing}
                    min={0.5}
                    max={2.2}
                    step={0.05}
                    onChange={(novelParagraphSpacing) =>
                      onUpdateSettings({ novelParagraphSpacing })
                    }
                  />
                </div>

                <div className="divide-y divide-white/[0.07] border-t border-white/[0.08] pt-1">
                  <ToggleRow
                    label="First-line indent"
                    checked={settings.novelIndent}
                    onChange={(novelIndent) => onUpdateSettings({ novelIndent })}
                  />
                  <ToggleRow
                    label="Reading ruler (focus line)"
                    description="Dim surrounding paragraphs to keep your place"
                    checked={Boolean(settings.novelReadingRuler)}
                    onChange={(novelReadingRuler) => onUpdateSettings({ novelReadingRuler })}
                  />
                  <ToggleRow
                    label="Bionic reading mode"
                    description="Bold word starts to guide fast scanning"
                    checked={Boolean(settings.novelBionicMode)}
                    onChange={(novelBionicMode) => onUpdateSettings({ novelBionicMode })}
                  />
                  <ToggleRow
                    label="Highlight glossary terms"
                    checked={settings.highlightGlossary}
                    onChange={(highlightGlossary) => onUpdateSettings({ highlightGlossary })}
                  />
                </div>

                <div className="space-y-2 border-t border-white/[0.08] pt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                    Read-Aloud (TTS)
                  </h3>
                  <SliderRow
                    label="Speech speed"
                    valueLabel={`${settings.ttsRate.toFixed(2)}×`}
                    value={settings.ttsRate}
                    min={0.6}
                    max={2.0}
                    step={0.05}
                    onChange={(ttsRate) => onUpdateSettings({ ttsRate })}
                  />
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#D4D4D8]">Voice</span>
                    <select
                      value={settings.ttsVoiceURI}
                      onChange={(e) => onUpdateSettings({ ttsVoiceURI: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-md bg-[#0C0C0E] border border-white/[0.1] text-[#F4F4F5] focus:outline-none focus:border-[#E11D48]"
                    >
                      <option value="">System default voice</option>
                      {voices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {tab === 'shortcuts' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <p className="text-xs text-[#A1A1AA]">
                    Click a key badge to remap it. Press{' '}
                    <span className="font-mono text-white">Esc</span> to cancel.
                  </p>
                  <button
                    type="button"
                    disabled={keybindsAreDefault}
                    onClick={onResetKeybinds}
                    className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>
                <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
                  {KEYBIND_LABELS.map((item) => {
                    const isRecording = capturing === item.action;
                    return (
                      <div
                        key={item.action}
                        className="py-2.5 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5]">{item.label}</p>
                          <p className="text-xs text-[#71717A]">{item.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCapturing(isRecording ? null : item.action)}
                          className={`min-w-[78px] px-3 py-1.5 rounded-md text-xs font-mono font-medium border transition-colors cursor-pointer shrink-0 ${
                            isRecording
                              ? 'bg-[#E11D48] border-[#E11D48] text-white'
                              : 'bg-[#1C1C21] border-white/[0.14] text-[#F4F4F5] hover:border-[#E11D48]'
                          }`}
                        >
                          {isRecording ? 'Press key…' : formatKeyDisplay(keybinds[item.action])}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'data' && (
              <div className="space-y-6">
                <section className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                    Manga Files &amp; Desktop Updates
                  </h3>
                  <div className="rounded-md bg-[#0C0C0E] border border-white/[0.08] p-3.5 space-y-3">
                    {inDesktop && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5]">
                            Koma Desktop {desktopVersion ? `v${desktopVersion}` : ''}
                          </p>
                          <p className="text-xs text-[#71717A] truncate">
                            {desktopUpdateStatus?.state === 'checking'
                              ? 'Checking GitHub Releases for updates…'
                              : desktopUpdateStatus?.state === 'downloading'
                                ? `Downloading update (${desktopUpdateStatus.percent}%)…`
                                : desktopUpdateStatus?.state === 'downloaded'
                                  ? `Update v${desktopUpdateStatus.version ?? ''} ready to install`
                                  : desktopUpdateStatus?.state === 'up-to-date'
                                    ? 'You are on the latest version'
                                    : desktopUpdateStatus?.state === 'error'
                                      ? desktopUpdateStatus.message
                                      : updateCheckMsg || 'Checks GitHub Releases automatically on startup'}
                          </p>
                        </div>
                        {desktopUpdateStatus?.state === 'downloaded' ? (
                          <button
                            type="button"
                            onClick={() => void installDesktopUpdate()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Restart &amp; Update</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={desktopUpdateStatus?.state === 'checking' || desktopUpdateStatus?.state === 'downloading'}
                            onClick={async () => {
                              setUpdateCheckMsg(null);
                              const res = await checkForDesktopUpdates();
                              if (!res.started && res.reason) {
                                setUpdateCheckMsg(res.reason);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                desktopUpdateStatus?.state === 'checking' ? 'animate-spin text-[#E11D48]' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>Check for Updates</span>
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#D4D4D8]">
                          {inDesktop && desktopPath ? desktopPath : 'Explore stored manga archives & chapters'}
                        </p>
                        <p className="text-[11px] text-[#71717A]">
                          Inspect stored sizes, export chapters as .cbz/.txt, or remove series
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {inDesktop && (
                          <button
                            type="button"
                            onClick={() => void openDesktopStorageFolder()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                            <span>Open PC Folder</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenStorageExplorer();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer"
                        >
                          <HardDrive className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                          <span>Explore Files</span>
                        </button>
                      </div>
                    </div>

                    {onAddWatchFolder && (
                      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-white/[0.07]">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#D4D4D8]">
                            Auto-Watch Manga Folders ({watchFolders.length})
                          </p>
                          <p className="text-[11px] text-[#71717A]">
                            Pick a parent folder with a subfolder per series to auto-import new releases
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setTab('folders')}
                            className="px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer"
                          >
                            Manage
                          </button>
                          {watchFolders.length > 0 && onScanWatchFolders && (
                            <button
                              type="button"
                              disabled={isScanningWatch}
                              onClick={() => onScanWatchFolders()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer disabled:opacity-60"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${isScanningWatch ? 'animate-spin text-[#E11D48]' : ''}`}
                                aria-hidden="true"
                              />
                              <span>{isScanningWatch ? 'Scanning…' : 'Scan Now'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={onAddWatchFolder}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md cursor-pointer"
                          >
                            <FolderSync className="w-3.5 h-3.5 text-[#E11D48]" aria-hidden="true" />
                            <span>Add Watch Folder</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <section className="space-y-3 border-t border-white/[0.08] pt-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                    Backup &amp; Restore
                  </h3>
                  <p className="text-xs text-[#A1A1AA] leading-relaxed">
                    Export your reading progress, bookmarks, highlights, glossary, goals, and
                    settings as a JSON file, or restore from a previous backup.
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={onExportBackup}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Export backup JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => backupInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#F4F4F5] bg-[#1C1C21] hover:bg-[#27272A] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Restore backup</span>
                    </button>
                  </div>
                </section>

                <section className="space-y-2.5 border-t border-white/[0.08] pt-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                    Reset Options
                  </h3>

                  {(
                    [
                      {
                        id: 'settings',
                        label: 'Reset reader settings',
                        description: 'Restore default layout, fonts, themes, and sliders',
                        buttonText: 'Reset',
                        confirmText: 'Confirm reset',
                        action: () => onResetSettings(),
                      },
                      {
                        id: 'stats',
                        label: 'Clear reading statistics',
                        description: 'Erase reading history and totals (keeps your goals)',
                        buttonText: 'Clear',
                        confirmText: 'Confirm clear',
                        action: () => onResetStats(),
                      },
                      {
                        id: 'bookmarks',
                        label: 'Clear bookmarks & highlights',
                        description: 'Remove all saved bookmarks and novel highlights',
                        buttonText: 'Clear',
                        confirmText: 'Confirm clear',
                        action: () => onClearBookmarksAndHighlights(),
                      },
                      {
                        id: 'progress',
                        label: 'Reset all reading progress',
                        description: 'Mark every series and chapter back to unread',
                        buttonText: 'Reset all',
                        confirmText: 'Confirm reset',
                        action: () => onResetAllProgress(),
                      },
                    ] as const
                  ).map((row) => (
                    <div
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-md bg-[#0C0C0E] border border-white/[0.07]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F4F4F5]">{row.label}</p>
                        <p className="text-xs text-[#71717A]">{row.description}</p>
                      </div>
                      {confirmAction === row.id ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              row.action();
                              setConfirmAction(null);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                            <span>{row.confirmText}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction(null)}
                            className="px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmAction(row.id)}
                          className="px-3 py-1.5 text-xs font-medium rounded-md border border-white/[0.1] text-[#D4D4D8] hover:text-[#FDA4AF] hover:border-[#E11D48]/40 hover:bg-[#E11D48]/10 transition-colors cursor-pointer shrink-0"
                        >
                          {row.buttonText}
                        </button>
                      )}
                    </div>
                  ))}
                </section>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...DEFAULT_READER_SETTINGS })}
            className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset reader defaults</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
