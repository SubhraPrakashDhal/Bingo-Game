import React from 'react';
import { useBingoSocket } from '../../context/SocketContext';
import { BingoBoard } from '../game/BingoBoard';
import { BingoProgress } from '../game/BingoProgress';
import { NumberHistory } from '../game/NumberHistory';
import { CalledPopup } from '../game/CalledPopup';
import { WinnerModal } from './WinnerModal';
import { Badge } from '../ui/Badge';
import { ShieldCheck, Zap, Lock } from 'lucide-react';

export const GameScreen: React.FC = () => {
  const { roomState, calledNotification, callNumber } = useBingoSocket();

  if (!roomState) return null;

  const isSpectator = !!roomState.isSpectator;
  if (!isSpectator && !roomState.myBoard) return null;

  const me = roomState.players.find((p) => p.id === roomState.myPlayerId || p.id === roomState.mySocketId);
  const opponent = roomState.players.find((p) => p.id !== me?.id);
  const isMyTurn = !isSpectator && roomState.currentTurnPlayerId === me?.id;
  const currentTurnPlayer = roomState.players.find((p) => p.id === roomState.currentTurnPlayerId);

  const handleCallNumber = async (num: number) => {
    if (isSpectator) return;
    await callNumber(num);
  };

  if (isSpectator) {
    const p1 = roomState.players[0];
    const p2 = roomState.players[1];
    const p1Board = p1 ? roomState.spectatorBoards?.[p1.id] : undefined;
    const p2Board = p2 ? roomState.spectatorBoards?.[p2.id] : undefined;

    return (
      <div className="flex-1 min-h-[calc(100vh-57px)] flex flex-col items-center justify-between p-3 md:p-6 max-w-6xl mx-auto w-full relative">
        <CalledPopup notification={calledNotification} mySocketId={roomState.mySocketId} />
        <WinnerModal />

        {/* Top Game Status Bar */}
        <div className="w-full glass-panel p-4 rounded-2xl border border-white/10 mb-6 shadow-xl">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="text-sm font-bold text-blue-300">{p1?.nickname || 'Player 1'}</span>
              <span className="text-xs font-mono text-slate-600 font-black">VS</span>
              <span className="text-sm font-bold text-purple-300">{p2?.nickname || 'Player 2'}</span>
            </div>

            <Badge variant="amber" className="!px-4 !py-2 text-xs md:text-sm flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-300" />
              <span>{currentTurnPlayer?.nickname || 'Player'}&apos;s TURN</span>
            </Badge>
          </div>
        </div>

        {/* Spectator Dual-Board View */}
        <div className="w-full flex flex-col xl:flex-row items-center xl:items-start justify-center gap-6 my-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 flex-1 w-full">
            {[
              { player: p1, board: p1Board, color: 'text-blue-300' },
              { player: p2, board: p2Board, color: 'text-purple-300' },
            ].map(({ player, board, color }, idx) => (
              <div key={player?.id || idx} className="flex flex-col items-center gap-3">
                <div className="flex items-center justify-between w-full max-w-[380px] px-2">
                  <span className={`text-sm font-bold ${color}`}>
                    {player?.nickname || `Player ${idx + 1}`}
                  </span>
                  <BingoProgress completedLinesCount={player?.completedLines || 0} />
                </div>
                {board ? (
                  <BingoBoard
                    board={board}
                    calledNumbers={roomState.calledNumbers}
                    winningLineIndices={[]}
                    isMyTurn={false}
                    onCallNumber={async () => {}}
                  />
                ) : (
                  <div className="w-full max-w-[380px] aspect-square rounded-2xl border border-white/10 bg-slate-900/60 flex items-center justify-center text-xs text-slate-400">
                    Waiting for board...
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="w-full xl:w-72 shrink-0">
            <NumberHistory calledNumbers={roomState.calledNumbers} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-[calc(100vh-57px)] flex flex-col items-center justify-between p-3 md:p-6 max-w-6xl mx-auto w-full relative">
      {/* 2-Second Call Popup */}
      <CalledPopup notification={calledNotification} mySocketId={roomState.mySocketId} />

      {/* Victory Glass Modal */}
      <WinnerModal />

      {/* Top Game Status Bar */}
      <div className="w-full glass-panel p-4 rounded-2xl border border-white/10 mb-6 shadow-xl">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
          {/* Players Info */}
          <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-start">
            {/* You */}
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center font-bold text-blue-300 text-sm shadow-md">
                {me?.nickname.charAt(0).toUpperCase()}
              </div>
              <div className="text-left">
                <span className="block text-xs font-bold text-white leading-none">{me?.nickname} (You)</span>
              </div>
            </div>

            <span className="text-xs font-mono text-slate-600 font-black">VS</span>

            {/* Opponent */}
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-purple-600/30 border border-purple-400/40 flex items-center justify-center font-bold text-purple-300 text-sm shadow-md">
                {opponent?.nickname.charAt(0).toUpperCase() || 'O'}
              </div>
              <div className="text-left">
                <span className="block text-xs font-bold text-white leading-none">{opponent?.nickname || 'Opponent'}</span>
              </div>
            </div>
          </div>

          {/* B-I-N-G-O Progress Indicator */}
          <BingoProgress completedLinesCount={roomState.myCompletedLines} />

          {/* Turn Indicator Badge */}
          <div className="w-full md:w-auto flex justify-center">
            {isMyTurn ? (
              <Badge variant="emerald" className="!px-4 !py-2 text-xs md:text-sm animate-pulse flex items-center gap-2 shadow-lg shadow-emerald-500/20">
                <Zap className="w-4 h-4 text-emerald-300" />
                <span>YOUR TURN — CALL A NUMBER!</span>
              </Badge>
            ) : (
              <Badge variant="amber" className="!px-4 !py-2 text-xs md:text-sm flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-300" />
                <span>OPPONENT'S TURN ({currentTurnPlayer?.nickname || 'Opponent'})</span>
              </Badge>
            )}
          </div>
        </div>
      </div>

      {/* Main Gameplay Layout */}
      <div className="w-full flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6 lg:gap-10 my-auto">
        {/* Center: 5x5 Bingo Board */}
        <div className="w-full max-w-[460px] shrink-0 flex flex-col items-center mx-auto">
          <BingoBoard
            board={roomState.myBoard!}
            calledNumbers={roomState.calledNumbers}
            winningLineIndices={roomState.myWinningLineIndices}
            isMyTurn={isMyTurn}
            onCallNumber={handleCallNumber}
          />

          <div className="mt-4 inline-flex items-center gap-2 text-xs text-slate-400 bg-slate-900/60 px-4 py-2 rounded-xl border border-white/5 shadow-inner">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Private Board • Click any unmarked cell on your turn to call number</span>
          </div>
        </div>

        {/* Right Sidebar: Number History */}
        <div className="w-full lg:w-72 shrink-0">
          <NumberHistory calledNumbers={roomState.calledNumbers} />
        </div>
      </div>
    </div>
  );
};
