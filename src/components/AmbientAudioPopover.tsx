import { useEffect, useState } from 'react';
import { CloudRain, Volume2, VolumeX } from 'lucide-react';
import { AMBIENT_SOUNDS, AmbientSoundId, ambientAudio } from '../utils/ambientAudio';

export function AmbientAudioPopover() {
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState<AmbientSoundId>('off');
  const [volume, setVolume] = useState(0.45);

  useEffect(() => {
    return () => {
      ambientAudio.stop();
    };
  }, []);

  const handleSelect = (next: AmbientSoundId) => {
    setSound(next);
    ambientAudio.play(next, volume);
  };

  const handleVolume = (val: number) => {
    setVolume(val);
    ambientAudio.setVolume(val);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Ambient reading audio (offline)"
        aria-label="Ambient reading audio"
        aria-expanded={open}
        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
          sound !== 'off'
            ? 'bg-[#E11D48]/15 text-[#FDA4AF] hover:bg-[#E11D48]/25'
            : open
              ? 'bg-white/[0.12] text-white'
              : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.07]'
        }`}
      >
        {sound !== 'off' ? (
          <CloudRain className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Volume2 className="w-4 h-4" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-10 w-60 bg-[#161619] border border-white/[0.12] rounded-lg p-3.5 shadow-2xl z-40 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-white">Ambient Audio</p>
            <span className="text-[10px] font-mono text-[#71717A]">Offline</span>
          </div>

          <div className="space-y-1">
            {AMBIENT_SOUNDS.map((opt) => {
              const active = sound === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelect(opt.id)}
                  className={`w-full px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer flex items-center justify-between ${
                    active
                      ? 'bg-[#E11D48] text-white'
                      : 'bg-[#1F1F24] text-[#D4D4D8] hover:bg-[#27272A]'
                  }`}
                >
                  <div>
                    <p className="text-xs font-medium leading-tight">{opt.label}</p>
                    <p
                      className={`text-[10px] ${
                        active ? 'text-white/80' : 'text-[#71717A]'
                      }`}
                    >
                      {opt.desc}
                    </p>
                  </div>
                  {opt.id === 'off' && <VolumeX className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <label className="block space-y-1 pt-1 border-t border-white/[0.08]">
            <div className="flex justify-between text-[11px]">
              <span className="text-[#A1A1AA]">Volume</span>
              <span className="font-mono tabular-nums text-[#F4F4F5]">
                {Math.round(volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => handleVolume(Number(e.target.value))}
              className="koma-range w-full"
            />
          </label>
        </div>
      )}
    </div>
  );
}
