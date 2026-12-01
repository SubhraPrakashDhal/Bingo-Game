import { Server, Socket } from 'socket.io';
import {
  ClientToServerEvents,
  ServerToClientEvents,
  CoinChoice,
  GameType,
} from '../../../shared/types';
import { RoomManager } from '../game/RoomManager';

export function registerGameHandlers(
  io: Server<ClientToServerEvents, ServerToClientEvents>,
  socket: Socket<ClientToServerEvents, ServerToClientEvents>,
  roomManager: RoomManager
) {
  // Helper to retrieve stable playerId attached to handshake or socket lookup
  const getPlayerId = (): string => {
    const authPlayerId = socket.handshake.auth?.playerId;
    if (authPlayerId) return authPlayerId;
    return roomManager.getPlayerIdBySocket(socket.id) || socket.id;
  };

  // Helper to broadcast live games list to all connected clients
  const broadcastLiveGames = () => {
    io.emit('live_games:updated', roomManager.getLiveGames());
  };

  // Helper to emit privacy-safe room update to all players and spectators in a room
  const broadcastRoomUpdate = (roomId: string) => {
    const room = roomManager.getRoom(roomId);
    if (!room) {
      console.log(`[GAME] broadcastRoomUpdate failed: Room ${roomId} not found`);
      broadcastLiveGames();
      return;
    }

    console.log(`[GAME] emitting room:updated for room ${roomId}, stage=${room.stage}, selectedGame=${room.selectedGame}`);

    // 1. Direct emission using registered player socket IDs
    for (const player of room.players) {
      const pId = player.playerId || player.id;
      if (player.id) {
        const clientState = roomManager.getClientRoomState(roomId, pId);
        if (clientState) {
          io.to(player.id).emit('room:updated', clientState);
        }
      }
    }

    // 2. Emit read-only state to all spectators watching this room
    const spectators = roomManager.getSpectators(roomId);
    for (const specSocketId of spectators) {
      const specState = roomManager.getSpectatorRoomState(roomId, specSocketId);
      if (specState) {
        io.to(specSocketId).emit('room:updated', specState);
      }
    }

    // 3. Keep live games list synchronized
    broadcastLiveGames();

    // 2. Dynamic lookup & sync for all active sockets joined in room.roomId
    io.in(room.roomId)
      .fetchSockets()
      .then((sockets) => {
        for (const s of sockets) {
          const authPId = s.handshake.auth?.playerId;
          const mappedPId = roomManager.getPlayerIdBySocket(s.id);
          const activePId = authPId || mappedPId;

          const player = room.players.find(
            (p) => (activePId && (p.playerId === activePId || p.id === activePId)) || p.id === s.id
          );

          if (player) {
            // Keep live socket ID updated on server
            player.id = s.id;
            player.isConnected = true;
            const pId = player.playerId || player.id;
            const clientState = roomManager.getClientRoomState(roomId, pId);
            if (clientState) {
              s.emit('room:updated', clientState);
            }
          }
        }
      })
      .catch((err) => {
        console.error('[GAME] Error fetching sockets for broadcast update:', err);
      });
  };

  // Strict server-side spectator permission guard
  const SPECTATOR_ALLOWED_EVENTS = new Set([
    'live_games:list',
    'spectator:join',
    'spectator:leave',
  ]);

  socket.use(([event, ...args], next) => {
    if (roomManager.isSpectator(socket.id) && !SPECTATOR_ALLOWED_EVENTS.has(event)) {
      const maybeCallback = args[args.length - 1];
      if (typeof maybeCallback === 'function') {
        maybeCallback({
          success: false,
          error: 'Spectators have read-only access and cannot perform gameplay actions.',
        });
      }
      return;
    }
    next();
  });

  // Live Games & Spectator Handlers
  socket.on('live_games:list', (callback) => {
    try {
      const games = roomManager.getLiveGames();
      if (typeof callback === 'function') {
        callback({ success: true, games });
      }
    } catch (err: any) {
      if (typeof callback === 'function') {
        callback({ success: false, games: [], error: err?.message || 'Failed to fetch live games' });
      }
    }
  });

  socket.on('spectator:join', ({ roomId }, callback) => {
    try {
      const cleanRoomId = (roomId || '').trim().toUpperCase();
      const res = roomManager.addSpectator(cleanRoomId, socket.id);
      if (!res.success) {
        callback({ success: false, error: res.error });
        return;
      }

      socket.join(`spectator:${cleanRoomId}`);
      const state = roomManager.getSpectatorRoomState(cleanRoomId, socket.id);
      if (!state) {
        roomManager.removeSpectator(socket.id);
        socket.leave(`spectator:${cleanRoomId}`);
        callback({ success: false, error: 'Unable to load match state.' });
        return;
      }

      const count = roomManager.getSpectatorCount(cleanRoomId);
      io.to(`spectator:${cleanRoomId}`).emit('spectator:count_updated', { roomId: cleanRoomId, count });
      broadcastRoomUpdate(cleanRoomId);
      callback({ success: true, state });
    } catch (err: any) {
      callback({ success: false, error: err?.message || 'Failed to join as spectator' });
    }
  });

  socket.on('spectator:leave', () => {
    const { roomId, count } = roomManager.removeSpectator(socket.id);
    if (roomId) {
      socket.leave(`spectator:${roomId}`);
      io.to(`spectator:${roomId}`).emit('spectator:count_updated', { roomId, count: count ?? 0 });
      broadcastRoomUpdate(roomId);
    }
  });

  socket.on('disconnect', () => {
    const { roomId, count } = roomManager.removeSpectator(socket.id);
    if (roomId) {
      io.to(`spectator:${roomId}`).emit('spectator:count_updated', { roomId, count: count ?? 0 });
      broadcastRoomUpdate(roomId);
    }
  });

  // Auto Reconnect Check on Connection
  const handshakePlayerId = socket.handshake.auth?.playerId;
  if (handshakePlayerId) {
    const reconRes = roomManager.reconnectPlayer(handshakePlayerId, socket.id);
    if (reconRes.success && reconRes.roomId) {
      socket.join(reconRes.roomId);
      broadcastRoomUpdate(reconRes.roomId);
      if (reconRes.reconnectedNickname) {
        socket.to(reconRes.roomId).emit('player:reconnected', { nickname: reconRes.reconnectedNickname });
      }
    }
  }

  // 1. Create Room
  socket.on('room:create', ({ nickname }, callback) => {
    try {
      const playerId = getPlayerId();
      const cleanName = (nickname || 'Player 1').trim().slice(0, 15);
      const { roomId } = roomManager.createRoom(playerId, socket.id, cleanName);

      console.log(`[GAME] room:create received: socket=${socket.id}, playerId=${playerId}, roomId=${roomId}`);
      socket.join(roomId);
      callback({ success: true, roomId });
      broadcastRoomUpdate(roomId);
    } catch (err: any) {
      console.error('[GAME] room:create error:', err);
      callback({ success: false, error: err?.message || 'Failed to create room' });
    }
  });

  // 2. Join Room
  socket.on('room:join', ({ roomId, nickname }, callback) => {
    try {
      const playerId = getPlayerId();
      const cleanName = (nickname || 'Player 2').trim().slice(0, 15);
      const result = roomManager.joinRoom(playerId, socket.id, roomId, cleanName);

      console.log(`[GAME] room:join received: socket=${socket.id}, playerId=${playerId}, roomId=${roomId}, success=${result.success}`);

      if (!result.success) {
        return callback({ success: false, error: result.error });
      }

      const formattedRoomId = roomId.toUpperCase().trim();
      socket.join(formattedRoomId);
      callback({ success: true });
      broadcastRoomUpdate(formattedRoomId);
    } catch (err: any) {
      console.error('[GAME] room:join error:', err);
      callback({ success: false, error: err?.message || 'Failed to join room' });
    }
  });

  // 3. Select Game (Host only, server-authoritative)
  socket.on('room:select_game', ({ game }, callback) => {
    try {
      const playerId = getPlayerId();
      const result = roomManager.selectGame(playerId, game);
      console.log(`[GAME] room:select_game received: socket=${socket.id}, playerId=${playerId}, game=${game}, success=${result.success}`);

      if (!result.success) {
        if (typeof callback === 'function') callback({ success: false, error: result.error });
        return;
      }

      if (result.room) {
        io.to(result.room.roomId).emit('game_selection_updated', { selectedGame: game });
        broadcastRoomUpdate(result.room.roomId);
      }
      if (typeof callback === 'function') callback({ success: true });
    } catch (err: any) {
      console.error('[GAME] Error selecting game:', err);
      if (typeof callback === 'function') callback({ success: false, error: err?.message || 'Failed to select game' });
    }
  });

  // 4. Start Game (Host only, server-authoritative)
  socket.on('room:start_game', (callback) => {
    try {
      const playerId = getPlayerId();
      const existingRoom = roomManager.getRoomByPlayerId(playerId);
      console.log(`[GAME] room:start_game received: socket=${socket.id}, playerId=${playerId}, roomId=${existingRoom?.roomId}, selectedGame=${existingRoom?.selectedGame}`);

      const result = roomManager.startGame(playerId);
      console.log(`[GAME] roomManager.startGame result: success=${result.success}, error=${result.error}, newStage=${result.room?.stage}`);

      if (!result.success) {
        if (typeof callback === 'function') callback({ success: false, error: result.error });
        return;
      }

      if (result.room) {
        broadcastRoomUpdate(result.room.roomId);
      }
      if (typeof callback === 'function') callback({ success: true });
    } catch (err: any) {
      console.error('[GAME] Error starting game:', err);
      if (typeof callback === 'function') callback({ success: false, error: err?.message || 'Failed to start game' });
    }
  });

  // 5. Return to Common Lobby after game end
  socket.on('room:return_to_lobby', () => {
    const playerId = getPlayerId();
    const result = roomManager.returnToLobby(playerId);
    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    }
  });

  // 6. Reconnect Room explicitly
  socket.on('room:reconnect', (payload, callback) => {
    const targetPlayerId = payload?.playerId || getPlayerId();
    const reconRes = roomManager.reconnectPlayer(targetPlayerId, socket.id);

    if (reconRes.success && reconRes.roomId) {
      socket.join(reconRes.roomId);
      broadcastRoomUpdate(reconRes.roomId);
      if (reconRes.reconnectedNickname) {
        socket.to(reconRes.roomId).emit('player:reconnected', { nickname: reconRes.reconnectedNickname });
      }
      callback({ success: true });
    } else {
      callback({ success: false, error: 'No active session found.' });
    }
  });

  // 7. Toggle Ready (Lobby)
  socket.on('room:toggle_ready', () => {
    const playerId = getPlayerId();
    const result = roomManager.toggleReady(playerId);
    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    } else if (result.error) {
      socket.emit('error:message', { message: result.error });
    }
  });

  // 8. Submit Board (5x5 Setup for Bingo)
  socket.on('board:submit', ({ board }, callback) => {
    const playerId = getPlayerId();
    const result = roomManager.submitBoard(playerId, board);
    if (!result.success) {
      callback({ success: false, error: result.error });
      return;
    }

    callback({ success: true });

    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    }
  });

  // 9. Choose Toss
  socket.on('toss:choose', ({ choice }: { choice: CoinChoice }, callback) => {
    const playerId = getPlayerId();
    const tossRes = roomManager.executeToss(playerId, choice);
    if (tossRes.room && tossRes.tossResult) {
      const roomId = tossRes.room.roomId;
      io.to(roomId).emit('toss:result', tossRes.tossResult);
      broadcastRoomUpdate(roomId);
      if (typeof callback === 'function') callback({ success: true });

      // After 3.5 seconds (allowing coin animation & winner presentation), transition stage
      setTimeout(() => {
        const updatedRoom = roomManager.completeTossAndStartGame(roomId);
        if (updatedRoom) {
          broadcastRoomUpdate(roomId);
        }
      }, 3500);
    } else if (tossRes.error) {
      if (typeof callback === 'function') callback({ success: false, error: tossRes.error });
      socket.emit('error:message', { message: tossRes.error });
    }
  });

  // 10. Call Number (Bingo)
  socket.on('game:call_number', ({ number }, callback) => {
    const playerId = getPlayerId();
    const result = roomManager.callNumber(playerId, number);
    if (!result.success) {
      callback({ success: false, error: result.error });
      return;
    }

    callback({ success: true });

    if (result.room) {
      io.to(result.room.roomId).emit('number:called', {
        number,
        calledByNickname: result.calledByNickname || 'Player',
        calledById: playerId,
      });

      broadcastRoomUpdate(result.room.roomId);

      if (result.room.stage === 'GAME_OVER' && result.winner) {
        const winnerId = result.winner.playerId || result.winner.id;
        io.to(result.room.roomId).emit('game:bingo', {
          winnerId,
          winnerNickname: result.winner.nickname,
        });
      }
    }
  });

  // 11. Request Rematch (Bingo)
  socket.on('game:rematch', () => {
    const playerId = getPlayerId();
    const result = roomManager.requestRematch(playerId);

    if (!result.room) return;

    if (result.bothReadyForRematch) {
      broadcastRoomUpdate(result.room.roomId);
      return;
    }

    const requestingPlayer = result.room.players.find(
      (p) => p.playerId === playerId
    );
    const opponent = result.room.players.find(
      (p) => p.playerId !== playerId
    );

    if (!requestingPlayer || !opponent) {
      broadcastRoomUpdate(result.room.roomId);
      return;
    }

    broadcastRoomUpdate(result.room.roomId);

    if (opponent.id && opponent.isConnected !== false) {
      io.to(opponent.id).emit('rematch:requested', {
        nickname: requestingPlayer.nickname,
      });
    }
  });

  // 12. Dots & Boxes Line Move
  socket.on('dots:move', ({ type, row, col }, callback) => {
    const playerId = getPlayerId();
    const result = roomManager.makeDotsMove(playerId, type, row, col);
    if (!result.success) {
      if (typeof callback === 'function') callback({ success: false, error: result.error });
      return;
    }

    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    }
    if (typeof callback === 'function') callback({ success: true });
  });

  // 13. Dots & Boxes Rematch
  socket.on('dots:rematch', () => {
    const playerId = getPlayerId();
    const result = roomManager.requestDotsRematch(playerId);

    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    }
  });

  // 14. Tic-Tac-Toe Mode Selection
  socket.on('tictactoe:select_mode', ({ mode }, callback) => {
    const playerId = getPlayerId();
    const result = roomManager.selectTicTacToeMode(playerId, mode);
    if (!result.success) {
      if (typeof callback === 'function') callback({ success: false, error: result.error });
      return;
    }

    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    }
    if (typeof callback === 'function') callback({ success: true });
  });

  // 15. Tic-Tac-Toe Cell Move
  socket.on('tictactoe:move', ({ cellIndex }, callback) => {
    const playerId = getPlayerId();
    const result = roomManager.makeTicTacToeMove(playerId, cellIndex);
    if (!result.success) {
      if (typeof callback === 'function') callback({ success: false, error: result.error });
      return;
    }

    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    }
    if (typeof callback === 'function') callback({ success: true });
  });

  // 15. Tic-Tac-Toe Rematch
  socket.on('tictactoe:rematch', () => {
    const playerId = getPlayerId();
    const result = roomManager.requestTicTacToeRematch(playerId);

    if (result.room) {
      broadcastRoomUpdate(result.room.roomId);
    }
  });

  // 14. Shared In-Game Chat Message
  const handleChat = (rawMessage?: string, rawText?: string, callback?: (res: { success: boolean; error?: string }) => void) => {
    const playerId = getPlayerId();
    const text = rawMessage || rawText || '';
    const result = roomManager.addChatMessage(playerId, text);

    if (!result.success) {
      if (typeof callback === 'function') callback({ success: false, error: result.error });
      return;
    }

    if (result.room && result.message) {
      io.to(result.room.roomId).emit('receive_game_chat_message', result.message);
      io.to(result.room.roomId).emit('new_message', result.message);
      broadcastRoomUpdate(result.room.roomId);
    }
    if (typeof callback === 'function') callback({ success: true });
  };

  socket.on('send_game_chat_message', ({ message, text }, callback) => {
    handleChat(message, text, callback);
  });

  socket.on('send_message', ({ text }) => {
    handleChat(undefined, text);
  });

  // 15. Explicit Leave Room
  socket.on('room:leave', () => {
    const playerId = getPlayerId();
    const result = roomManager.leaveRoom(playerId);
    if (result.roomId) {
      socket.leave(result.roomId);
      socket.to(result.roomId).emit('voice:leave', { senderSocketId: socket.id });
      if (result.disconnectedNickname) {
        socket.to(result.roomId).emit('player:disconnected', { nickname: result.disconnectedNickname });
      }
      if (result.room) {
        broadcastRoomUpdate(result.roomId);
      }
    }
  });

  // 16. Socket Disconnect
  socket.on('disconnect', () => {
    const result = roomManager.handleDisconnect(socket.id);
    if (result.roomId && result.room) {
      socket.to(result.roomId).emit('voice:leave', { senderSocketId: socket.id });
      broadcastRoomUpdate(result.roomId);
    }
  });

  // 17. WebRTC Real-Time Voice Chat Signaling (Strict Room & Opponent Security)
  const getVerifiedPlayerRoom = (targetRoomId?: string) => {
    const playerId = getPlayerId();
    const room = roomManager.getRoomByPlayerId(playerId);
    if (!room) return null;
    if (targetRoomId && room.roomId.toUpperCase().trim() !== targetRoomId.toUpperCase().trim()) return null;
    const playerInRoom = room.players.find((p) => (p.playerId || p.id) === playerId || p.id === socket.id);
    if (!playerInRoom) return null;
    return room;
  };

  socket.on('voice:ready', ({ roomId }) => {
    const room = getVerifiedPlayerRoom(roomId);
    if (!room) return;
    const opponent = room.players.find((p) => p.id && p.id !== socket.id);
    if (!opponent || !opponent.id) return;
    io.to(opponent.id).emit('voice:ready', {
      senderSocketId: socket.id,
      senderPlayerId: getPlayerId(),
    });
  });

  socket.on('voice:offer', ({ targetSocketId, offer }) => {
    const room = getVerifiedPlayerRoom();
    if (!room) return;
    const targetPlayer = room.players.find((p) => p.id === targetSocketId && p.id !== socket.id);
    if (!targetPlayer || !targetPlayer.id) return;
    io.to(targetPlayer.id).emit('voice:offer', {
      senderSocketId: socket.id,
      offer,
    });
  });

  socket.on('voice:answer', ({ targetSocketId, answer }) => {
    const room = getVerifiedPlayerRoom();
    if (!room) return;
    const targetPlayer = room.players.find((p) => p.id === targetSocketId && p.id !== socket.id);
    if (!targetPlayer || !targetPlayer.id) return;
    io.to(targetPlayer.id).emit('voice:answer', {
      senderSocketId: socket.id,
      answer,
    });
  });

  socket.on('voice:candidate', ({ targetSocketId, candidate }) => {
    const room = getVerifiedPlayerRoom();
    if (!room) return;
    const targetPlayer = room.players.find((p) => p.id === targetSocketId && p.id !== socket.id);
    if (!targetPlayer || !targetPlayer.id) return;
    io.to(targetPlayer.id).emit('voice:candidate', {
      senderSocketId: socket.id,
      candidate,
    });
  });

  socket.on('voice:leave', ({ roomId }) => {
    const room = getVerifiedPlayerRoom(roomId);
    if (!room) return;
    const opponent = room.players.find((p) => p.id && p.id !== socket.id);
    if (!opponent || !opponent.id) return;
    io.to(opponent.id).emit('voice:leave', {
      senderSocketId: socket.id,
    });
  });
}
