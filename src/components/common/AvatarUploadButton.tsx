import React, { useRef, useState } from 'react';
import { fileToAvatarDataUrl } from '../../utils/avatarImage';

interface AvatarUploadButtonProps {
  avatar?: string;
  onChange: (avatar: string | undefined) => void;
}

export const AvatarUploadButton: React.FC<AvatarUploadButtonProps> = ({ avatar, onChange }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onChange(await fileToAvatarDataUrl(file));
      setError(null);
    } catch (err: any) {
      setError(err?.message || '이미지를 불러오지 못했습니다.');
    }
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="flex items-center gap-2 text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="text-indigo-600 hover:text-indigo-800 cursor-pointer"
        >
          {avatar ? '사진 변경' : '사진 등록'}
        </button>
        {avatar && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="text-slate-400 hover:text-rose-600 cursor-pointer"
          >
            삭제
          </button>
        )}
      </div>
      {error && <span className="text-[11px] text-rose-600">{error}</span>}
      <input ref={inputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
    </div>
  );
};
