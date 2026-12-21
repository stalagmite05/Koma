import { Keyboard, Settings, Upload } from 'lucide-react';
import { ActiveView } from '../types/reader';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  onOpenImport: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
  hasActiveSeries: boolean;
}

export function TopBar({
  activeView,
  onNavigate,
  onOpenImport,
  onOpenShortcuts,
  onOpenSettings,
  hasActiveSeries,
}: TopBarProps) {
  const navItems: { id: ActiveView; label: string; disabled?: boolean }[] = [
    { id: ActiveView.Browse, label: 'Browse' },
    { id: ActiveView.Library, label: 'Library' },
    { id: ActiveView.Reader, label: 'Reader', disabled: !hasActiveSeries },
    { id: ActiveView.Stats, label: 'Stats' },
  ];

  return (
    <header className="h-16 shrink-0 border-b border-white/[0.08] bg-[#0C0C0E]/95 backdrop-blur-sm px-6 flex items-center justify-between gap-6 z-30">
      {/* Zone 1: Single display wordmark */}
      <button
        type="button"
        onClick={() => onNavigate(ActiveView.Library)}
        className="font-display text-xl font-bold tracking-tight text-[#F4F4F5] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        aria-label="Koma home"
      >
        Koma
      </button>

      {/* Zone 2: Clean single-line navigation links */}
      <nav
        aria-label="Primary"
        className="hidden sm:flex items-center gap-6 text-sm font-medium"
      >
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              onClick={() => onNavigate(item.id)}
              className={`relative py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                isActive ? 'text-white' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#E11D48]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Install App, Shortcuts help, and primary Import action */}
      <div className="flex items-center gap-2 shrink-0">
        <PWAInstallButton />
        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
          className="hidden md:inline-flex p-2 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <Keyboard className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          aria-label="Settings"
          className="inline-flex p-2 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] active:scale-[0.99] rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E11D48]"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Import File</span>
        </button>
      </div>
    </header>
  );
}
