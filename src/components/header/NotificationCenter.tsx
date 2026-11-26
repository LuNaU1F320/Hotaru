import React, { useState, useRef, useEffect } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { Bell, Zap, AlertTriangle, CheckCircle } from 'lucide-react';

export const NotificationCenter: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const { notifications, markNotificationsAsRead, openDrawer } = useMilestoneStore();
  const unreadCount = notifications.filter(n => !n.read).length;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 rounded-xl bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 transition-colors"
        aria-label="알림 센터"
        title="실시간 협업 및 연쇄 알림"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-800">실시간 협업 알림</span>
              <span className="text-[11px] font-medium text-slate-500">{notifications.length}건</span>
            </div>
            {unreadCount > 0 && (
              <button
                onClick={markNotificationsAsRead}
                className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700"
              >
                모두 읽음
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">새로운 알림이 없습니다.</div>
            ) : (
              notifications.map(n => {
                const isCascade = n.type === 'cascade';
                const isBlocker = n.type === 'blocker';

                return (
                  <div
                    key={n.id}
                    onClick={() => {
                      if (n.milestoneId) {
                        openDrawer(n.milestoneId);
                        setIsOpen(false);
                      }
                    }}
                    className={`px-4 py-3 hover:bg-slate-50 cursor-pointer transition-colors ${
                      n.read ? 'opacity-70' : 'bg-indigo-50/20'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          isCascade
                            ? 'bg-rose-100 text-rose-600'
                            : isBlocker
                            ? 'bg-amber-100 text-amber-600'
                            : 'bg-indigo-100 text-indigo-600'
                        }`}
                      >
                        {isCascade ? (
                          <Zap className="w-3.5 h-3.5" />
                        ) : isBlocker ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : (
                          <CheckCircle className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-slate-800 truncate">{n.title}</p>
                          <span className="text-[10px] text-slate-400 shrink-0">{n.time}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{n.body}</p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
