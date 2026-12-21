import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, FolderOpen, RotateCw, X } from 'lucide-react';
import { CrashEvent, subscribeCrashEvents } from '../utils/crashCodes';
import { isDesktopApp, openDesktopStorageFolder } from '../utils/desktopBridge';

interface QueuedCrash extends CrashEvent {
  count: number;
}

export function CrashPopup() {
  const [events, setEvents] = useState<QueuedCrash[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return subscribeCrashEvents((evt) => {
      setEvents((prev) => {
        const idx = prev.findIndex((item) => item.code === evt.code);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...evt,
            count: updated[idx].count + 1,
          };
          return updated;
        }
        return [...prev, { ...evt, count: 1 }];
      });
      setCopied(false);
    });
  }, []);

  if (events.length === 0) return null;

  const active = events[events.length - 1];
  const desktop = isDesktopApp();

  const handleCopy = async () => {
    const text = active.detail ? `${active.code}: ${active.detail}` : active.code;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted; ignore safely
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="crash-popup-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E11D48]/40 bg-[#141417] text-[#F4F4F5] shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E11D48]/15 text-[#E11D48]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#E11D48]">
                Crash Code: {active.code}
                {active.count > 1 ? ` (×${active.count})` : ''}
              </p>
              <h2 id="crash-popup-title" className="text-base font-semibold text-white">
                {active.label}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setEvents([])}
            aria-label="Dismiss crash popup"
            className="rounded-md p-1 text-[#71717A] hover:bg-white/[0.06] hover:text-white cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pb-4 space-y-3">
          {active.detail && (
            <div className="rounded-lg border border-[#27272A] bg-[#0C0C0E] px-3 py-2.5 text-xs font-mono text-[#D4D4D8] break-words max-h-32 overflow-y-auto">
              {active.detail}
            </div>
          )}

          <p className="text-xs text-[#A1A1AA] leading-relaxed">
            Look up <span className="font-mono text-[#F4F4F5]">{active.code}</span> in the
            project <span className="font-mono text-[#F4F4F5]">README.md</span> on GitHub for
            what caused this and how to fix it.
            {desktop ? (
              <>
                {' '}
                Full details were saved to{' '}
                <span className="font-mono text-[#F4F4F5]">crash.log</span>.
              </>
            ) : null}
          </p>

          {events.length > 1 && (
            <p className="text-[11px] text-[#71717A]">
              Other codes recorded: {events.slice(0, -1).map((e) => e.code).join(', ')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#27272A] bg-[#111114] px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-xs font-medium text-[#E4E4E7] hover:bg-[#27272A] cursor-pointer transition-colors"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Code'}
            </button>
            {desktop && (
              <button
                type="button"
                onClick={() => void openDesktopStorageFolder()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-xs font-medium text-[#E4E4E7] hover:bg-[#27272A] cursor-pointer transition-colors"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Log Folder
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEvents([])}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white cursor-pointer transition-colors"
            >
              Dismiss
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#E11D48] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C] cursor-pointer transition-colors"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Reload
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
