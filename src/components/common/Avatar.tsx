import React from 'react';
import { colorProps } from '../../utils/avatarColor';
import { isSafeAvatarDataUrl } from '../../utils/avatarImage';

interface AvatarProps {
  name: string;
  color?: string;
  image?: string;
  /** Tailwind size/shape classes, e.g. "w-7 h-7 rounded-xl text-xs". */
  className?: string;
  initialLength?: number;
  title?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  color,
  image,
  className = 'w-7 h-7 rounded-xl text-xs',
  initialLength = 1,
  title
}) => {
  const tone = colorProps(color, 'bg-indigo-600 text-white');
  const safeImage = isSafeAvatarDataUrl(image) ? image : null;
  return (
    <div
      className={`flex items-center justify-center font-bold overflow-hidden shrink-0 ${className} ${tone.className}`}
      style={tone.style}
      title={title}
    >
      {safeImage ? (
        <img src={safeImage} alt="" className="w-full h-full object-cover" draggable={false} />
      ) : (
        name.slice(0, initialLength) || '나'
      )}
    </div>
  );
};
