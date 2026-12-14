import React, { useEffect, useState } from 'react';
import { AVATAR_COLOR_PRESETS, normalizeHexColor, toHexColor } from '../../utils/avatarColor';

interface ColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({ value, onChange }) => {
  const currentHex = toHexColor(value);
  const [draft, setDraft] = useState(currentHex);

  useEffect(() => {
    setDraft(currentHex);
  }, [currentHex]);

  const commitDraft = (next: string) => {
    setDraft(next);
    const hex = normalizeHexColor(next.startsWith('#') ? next : `#${next}`);
    if (hex) onChange(hex);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-2 justify-center">
        {AVATAR_COLOR_PRESETS.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => onChange(hex)}
            style={{ backgroundColor: hex }}
            className={`w-7 h-7 rounded-xl transition-all cursor-pointer ${
              currentHex === hex ? 'ring-2 ring-indigo-500 ring-offset-2 scale-110 shadow-sm' : 'hover:scale-105'
            }`}
            aria-label={hex}
          />
        ))}
      </div>
      <div className="flex items-center justify-center gap-2">
        <input
          type="color"
          value={currentHex}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          className="w-8 h-8 p-0 border border-slate-200 rounded-lg bg-white cursor-pointer"
          aria-label="색상 선택"
        />
        <input
          type="text"
          value={draft}
          onChange={(e) => commitDraft(e.target.value)}
          onBlur={() => setDraft(currentHex)}
          maxLength={7}
          spellCheck={false}
          placeholder="#4f46e5"
          className="w-24 px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        />
      </div>
    </div>
  );
};
