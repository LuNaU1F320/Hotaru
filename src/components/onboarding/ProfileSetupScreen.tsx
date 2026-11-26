import React, { useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { AVATAR_COLORS, ROLE_PRESETS } from '../../types/milestone';
import { User, Sparkles, ArrowRight } from 'lucide-react';

export const ProfileSetupScreen: React.FC = () => {
  const { saveProfile } = useMilestoneStore();

  const [nickname, setNickname] = useState('');
  const [role, setRole] = useState(ROLE_PRESETS[0]);
  const [customRole, setCustomRole] = useState('');
  const [selectedColor, setSelectedColor] = useState(AVATAR_COLORS[0]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim()) return;

    const finalRole = role === '직접 입력' ? customRole.trim() || '멤버' : role;
    saveProfile(nickname.trim(), finalRole, selectedColor);
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-50 via-indigo-50/40 to-slate-100 flex items-center justify-center p-4 sm:p-6 select-none">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200/90 shadow-2xl p-6 sm:p-8 space-y-6 animate-in fade-in zoom-in-95 duration-300">
        {/* Header Icon & Title */}
        <div className="text-center space-y-2">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-200">
            <Sparkles className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Hotaru 시작하기
          </h1>
          <p className="text-xs text-slate-500">
            프로젝트 협업과 타임라인에서 사용할 프로필을 설정해주세요.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Avatar Preview */}
          <div className="flex flex-col items-center gap-2 pt-1">
            <div
              className={`w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-bold shadow-md transition-all ${selectedColor}`}
            >
              {nickname.trim() ? nickname.trim().slice(0, 2) : <User className="w-8 h-8 opacity-80" />}
            </div>
            <span className="text-[11px] font-semibold text-slate-400">아바타 미리보기</span>
          </div>

          {/* Nickname Input */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              이름 또는 닉네임 <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="예: 홍길동, 김개발, Sarah"
              className="w-full px-3.5 py-2.5 text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition-all"
            />
          </div>

          {/* Role Preset Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              직무 / 담당 역할
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              {ROLE_PRESETS.map(r => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="직접 입력">직접 입력...</option>
            </select>

            {role === '직접 입력' && (
              <input
                type="text"
                value={customRole}
                onChange={(e) => setCustomRole(e.target.value)}
                placeholder="직무 직접 입력 (예: 데이터 분석가)"
                className="mt-2 w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            )}
          </div>

          {/* Color Palette */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              대표 테마 색상
            </label>
            <div className="flex flex-wrap gap-2 justify-center">
              {AVATAR_COLORS.map(colorClass => {
                const isSelected = selectedColor === colorClass;
                return (
                  <button
                    key={colorClass}
                    type="button"
                    onClick={() => setSelectedColor(colorClass)}
                    className={`w-7 h-7 rounded-xl transition-all ${colorClass} ${
                      isSelected ? 'ring-2 ring-indigo-500 ring-offset-2 scale-110 shadow-sm' : 'hover:scale-105'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={!nickname.trim()}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white shadow-md shadow-indigo-100 transition-all active:scale-[0.99] cursor-pointer"
          >
            <span>프로젝트 시작하기</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
