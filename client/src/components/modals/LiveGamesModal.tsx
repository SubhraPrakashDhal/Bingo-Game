import React, { useEffect, useState } from 'react';
import { LiveGameSummary } from '../../../../shared/types';
import { getGameById } from '../../games/registry/gameDefinitions';
import { useBingoSocket } from '../../context/SocketContext';
import { Eye, Radio, X, Users, Clock, Tv, Loader2 } from 'lucide-react';
import { GlassButton } from '../ui/GlassButton';

interface LiveGamesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const formatDuration = (startedAt: number, now: number): string => {
  const diffSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const getStageLabel = (stage: LiveGameSummary['stage']): string => {
  switch (stage) {
    case 'BOARD_SETUP':
      return 'Board Setup';
    case 'TOSS':
      return 'Coin Toss';
    case 'TICTACTOE_MODE_SELECT':
      return 'Mode Select';
    case 'PLAYING':
    case 'DOTS_PLAYING':
    case 'TICTACTOE_PLAYING':
      return 'In Progress';
    default:
      return 'Live';
  }
};

export const LiveGamesModal: React.FC<LiveGamesModalProps> = ({ isOpen, onClose }) => {
  const { liveGames, isLoadingLiveGames, fetchLiveGames, joinAsSpectator } = useBingoSocket();
  const [joiningRoomId, setJoiningRoomId] = useState<string | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isOpen) return;
    fetchLiveGames();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleWatch = async (roomId: string) => {
    setJoiningRoomId(roomId);
    const res = await joinAsSpectator(roomId);
    setJoiningRoomId(null);
    if (res.success) {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl max-h-[85vh] flex flex-col rounded-3xl border border-white/10 bg-slate-900/95 shadow-2xl shadow-black/60 overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between p-6 border-b border-white/10 bg-slate-950/50 shrink-0">
          <div>
            <div className="flex items-center gap-2.5 mb-1">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
              </span>
              <h2 className="text-xl md:text-2xl font-extrabold tracking-tight text-white">
                LIVE GAMES
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                {liveGames.length} Active
              </span>
            </div>
            <p className="text-xs md:text-sm text-slate-400">
              Watch players compete in real time.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Close Live Games modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {isLoadingLiveGames && liveGames.length === 0 ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="p-5 rounded-2xl border border-white/5 bg-slate-950/60 animate-pulse space-y-4"
                >
                  <div className="flex justify-between">
                    <div className="h-4 w-28 bg-slate-800 rounded" />
                    <div className="h-4 w-20 bg-slate-800 rounded" />
                  </div>
                  <div className="h-6 w-3/4 bg-slate-800 rounded mx-auto" />
                  <div className="h-10 w-full bg-slate-800 rounded-xl" />
                </div>
              ))}
            </div>
          ) : liveGames.length === 0 ? (
            <div className="py-12 text-center flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-2xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-400 mb-4">
                <Tv className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-white mb-1">No Live Matches Right Now</h3>
              <p className="text-sm text-slate-400 max-w-sm">
                There are currently no active multiplayer games to spectate. Create a room or check back in a moment!
              </p>
            </div>
          ) : (
            liveGames.map((game) => {
              const gameDef = getGameById(game.gameType);
              const GameIcon = gameDef.icon;
              const p1 = game.players[0];
              const p2 = game.players[1];
              const isJoining = joiningRoomId === game.roomId;

              return (
                <div
                  key={game.roomId}
                  className="p-4 md:p-5 rounded-2xl border border-white/10 bg-slate-950/70 hover:border-emerald-500/30 transition-all duration-200 shadow-lg"
                >
                  {/* Top Row: Room ID + LIVE + Duration */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-300 bg-white/5 px-2.5 py-1 rounded-lg border border-white/10">
                        Room #{game.roomId}
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-[11px] font-bold">
                        <Radio className="w-3 h-3 animate-pulse" />
                        LIVE
                      </span>
                      <span className="text-[11px] text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded-md">
                        {getStageLabel(game.stage)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                        {formatDuration(game.startedAt, now)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5 text-emerald-400" />
                        {game.spectatorCount}
                      </span>
                    </div>
                  </div>

                  {/* Players VS Row */}
                  <div className="flex items-center justify-between gap-3 py-3 px-4 rounded-xl bg-slate-900/80 border border-white/5 mb-4">
                    <div className="flex-1 text-left min-w-0">
                      <p className="text-sm md:text-base font-bold text-white truncate">
                        {p1?.nickname || 'Player 1'}
                      </p>
                      {p1?.score !== undefined && (
                        <p className="text-xs font-semibold text-blue-400">
                          Score: {p1.score}
                        </p>
                      )}
                    </div>

                    <div className="px-3 py-1 rounded-lg bg-white/5 border border-white/10 text-xs font-black text-slate-400 shrink-0">
                      VS
                    </div>

                    <div className="flex-1 text-right min-w-0">
                      <p className="text-sm md:text-base font-bold text-white truncate">
                        {p2?.nickname || 'Player 2'}
                      </p>
                      {p2?.score !== undefined && (
                        <p className="text-xs font-semibold text-purple-400">
                          Score: {p2.score}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Bottom Row: Game Info + Watch Button */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs text-slate-300">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center border ${gameDef.iconBg}`}>
                        <GameIcon className={`w-4 h-4 ${gameDef.iconColor}`} />
                      </div>
                      <div>
                        <span className="font-bold text-white">{gameDef.name}</span>
                        <span className="mx-2 text-slate-600">•</span>
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Users className="w-3.5 h-3.5" />
                          {game.players.length} Players
                        </span>
                      </div>
                    </div>

                    <GlassButton
                      type="button"
                      variant="primary"
                      onClick={() => handleWatch(game.roomId)}
                      disabled={isJoining}
                      className="sm:w-auto w-full py-2 px-5 text-xs font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 border-emerald-400/30"
                    >
                      {isJoining ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>JOINING...</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-4 h-4" />
                          <span>WATCH GAME</span>
                        </>
                      )}
                    </GlassButton>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
