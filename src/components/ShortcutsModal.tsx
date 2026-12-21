import { useEffect, useState } from 'react';
import { Keyboard, RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_KEYBINDS,
  KEYBIND_LABELS,
  KeybindAction,
  KeybindMap,
} from '../types/reader';

interface ShortcutsModalProps {
  keybinds: KeybindMap;
  onUpdateKeybind: (action: KeybindAction, key: string) => void;
  onResetKeybinds: () => void;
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

export function ShortcutsModal({
  keybinds,
  onUpdateKeybind,
  onResetKeybinds,
  onClose,
}: ShortcutsModalProps) {
  const [capturing, setCapturing] = useState<KeybindAction | null>(null);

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

      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturing, onUpdateKeybind, onClose]);

  const isDefault = (Object.keys(DEFAULT_KEYBINDS) as KeybindAction[]).every(
    (k) => keybinds[k] === DEFAULT_KEYBINDS[k]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#141417] border border-white/[0.12] rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-white">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts panel"
            className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto koma-scroll">
          <p className="text-xs text-[#A1A1AA]">
            Click any key badge below to remap it. Press <span className="font-mono text-white">Esc</span> to cancel capturing.
          </p>

          <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
            {KEYBIND_LABELS.map((item) => {
              const isRecording = capturing === item.action;
              return (
                <div
                  key={item.action}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F4F4F5]">{item.label}</p>
                    <p className="text-xs text-[#71717A]">{item.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCapturing(isRecording ? null : item.action)}
                    className={`min-w-[82px] px-3 py-1.5 rounded-md text-xs font-mono font-medium border transition-colors cursor-pointer shrink-0 ${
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

          <div className="text-[11px] text-[#71717A] space-y-1 pt-1">
            <p>
              Fixed keys: <span className="font-mono text-[#D4D4D8]">1–5</span> Fit modes ·{' '}
              <span className="font-mono text-[#D4D4D8]">[ / ]</span> Prev/Next chapter ·{' '}
              <span className="font-mono text-[#D4D4D8]">J / K</span> Smooth scroll ·{' '}
              <span className="font-mono text-[#D4D4D8]">Shift</span> Hold for Loupe
            </p>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-white/[0.08] flex items-center justify-between">
          <button
            type="button"
            disabled={isDefault}
            onClick={onResetKeybinds}
            className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset defaults</span>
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
