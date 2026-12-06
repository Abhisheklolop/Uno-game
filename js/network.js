/**
 * UNO Show 'Em No Mercy — P2P Multiplayer & Local Game Controller
 * Uses PeerJS (WebRTC) with Host-authoritative state and sanitized per-player views.
 */
(function (global) {
  'use strict';

  const PEER_PREFIX = 'uno-nomercy-v1-';
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const BOT_NAMES = ['Viper', 'Blaze', 'Nova', 'Jinx', 'Rogue', 'Pixel', 'Kaos'];
  const BOT_AVATARS = ['🤖', '🦊', '🐉', '⚡', '🎭', '👾', '🦈'];

  function generateRoomCode() {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return code;
  }

  function getSessionToken() {
    let token = sessionStorage.getItem('uno_nomercy_session');
    if (!token) {
      token = 'tok_' + Math.random().toString(36).slice(2, 12) + '_' + Date.now().toString(36);
      sessionStorage.setItem('uno_nomercy_session', token);
    }
    return token;
  }

  class RoomManager {
    constructor(callbacks) {
      this.cb = callbacks || {};
      this.mode = null; // 'host' | 'client' | 'local'
      this.peer = null;
      this.hostConn = null;
      this.clientConns = new Map(); // peerId -> { conn, playerId }
      this.roomCode = null;
      this.myPlayerId = null;
      this.sessionToken = getSessionToken();

      // Host/local authoritative state
      this.lobby = null;
      this.gameState = null;
      this.botTimer = null;
      this.turnTimerInterval = null;
      this.chatHistory = [];
    }

    clearTimers() {
      if (this.botTimer) {
        clearTimeout(this.botTimer);
        this.botTimer = null;
      }
      if (this.turnTimerInterval) {
        clearInterval(this.turnTimerInterval);
        this.turnTimerInterval = null;
      }
    }

    destroy() {
      this.clearTimers();
      if (this.hostConn) {
        try { this.hostConn.close(); } catch (_) {}
        this.hostConn = null;
      }
      for (const entry of this.clientConns.values()) {
        try { entry.conn.close(); } catch (_) {}
      }
      this.clientConns.clear();
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }
      this.mode = null;
      this.roomCode = null;
      this.myPlayerId = null;
      this.lobby = null;
      this.gameState = null;
      this.chatHistory = [];
    }

    getPeerConfig() {
      return {
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun.cloudflare.com:3478' },
          ],
        },
      };
    }

    // --- Solo / Local Mode ---
    startLocalRoom(playerName, avatar) {
      this.destroy();
      this.mode = 'local';
      this.roomCode = 'LOCAL';
      this.myPlayerId = 'p_host';
      const Engine = global.UnoNoMercy.Engine;

      this.lobby = {
        roomCode: 'LOCAL',
        hostId: this.myPlayerId,
        rules: Object.assign({}, Engine.DEFAULT_RULES),
        started: false,
        players: [
          {
            id: this.myPlayerId,
            name: playerName || 'You',
            avatar: avatar || '😈',
            isBot: false,
            connected: true,
            sessionToken: this.sessionToken,
          },
        ],
      };

      // Pre-populate 3 AI bots for instant solo play
      for (let i = 0; i < 3; i++) {
        this.addBotInternal();
      }
      this.emitLocalSync();
    }

    // --- Online Host Mode ---
    createOnlineRoom(playerName, avatar) {
      this.destroy();
      if (typeof global.Peer === 'undefined') {
        this.emitError('P2P networking library failed to load. Check your internet connection or try Solo vs Bots.');
        return;
      }

      this.mode = 'host';
      this.myPlayerId = 'p_host';
      const Engine = global.UnoNoMercy.Engine;
      const code = generateRoomCode();
      this.roomCode = code;

      this.lobby = {
        roomCode: code,
        hostId: this.myPlayerId,
        rules: Object.assign({}, Engine.DEFAULT_RULES),
        started: false,
        players: [
          {
            id: this.myPlayerId,
            name: playerName || 'Host',
            avatar: avatar || '😈',
            isBot: false,
            connected: true,
            sessionToken: this.sessionToken,
          },
        ],
      };

      this.emitStatus('Creating room ' + code + '...');
      const peer = new global.Peer(PEER_PREFIX + code, this.getPeerConfig());
      this.peer = peer;

      peer.on('open', () => {
        this.emitStatus('');
        this.emitLocalSync();
      });

      peer.on('connection', (conn) => {
        this.setupHostClientConnection(conn);
      });

      peer.on('error', (err) => {
        if (err && err.type === 'unavailable-id') {
          // Rare collision — retry with a fresh code
          const retryCode = generateRoomCode();
          this.createOnlineRoomWithCode(playerName, avatar, retryCode);
          return;
        }
        this.emitError('Room connection error: ' + (err.message || err.type || 'Unknown error'));
      });
    }

    createOnlineRoomWithCode(playerName, avatar, code) {
      this.roomCode = code;
      if (this.lobby) this.lobby.roomCode = code;
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
      }
      const peer = new global.Peer(PEER_PREFIX + code, this.getPeerConfig());
      this.peer = peer;
      peer.on('open', () => {
        this.emitStatus('');
        this.emitLocalSync();
      });
      peer.on('connection', (conn) => this.setupHostClientConnection(conn));
      peer.on('error', (err) => {
        this.emitError('Could not open room: ' + (err.message || err.type));
      });
    }

    setupHostClientConnection(conn) {
      conn.on('data', (msg) => {
        this.handleHostMessage(conn, msg);
      });
      conn.on('close', () => {
        const entry = this.clientConns.get(conn.peer);
        if (entry) {
          this.clientConns.delete(conn.peer);
          this.handlePlayerDisconnect(entry.playerId);
        }
      });
      conn.on('error', () => {
        const entry = this.clientConns.get(conn.peer);
        if (entry) {
          this.clientConns.delete(conn.peer);
          this.handlePlayerDisconnect(entry.playerId);
        }
      });
    }

    handlePlayerDisconnect(playerId) {
      if (!this.lobby) return;
      const lp = this.lobby.players.find((p) => p.id === playerId);
      if (lp) lp.connected = false;

      if (this.gameState) {
        const gp = this.gameState.players.find((p) => p.id === playerId);
        if (gp) gp.connected = false;
        // Note: We keep their seat marked disconnected so they can refresh & rejoin!
        // Host can kick/eliminate them if they don't return.
      } else {
        // In waiting lobby, remove disconnected player after brief grace or immediately
        this.lobby.players = this.lobby.players.filter((p) => p.id !== playerId);
      }
      this.broadcastAll();
    }

    handleHostMessage(conn, msg) {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'HELLO') {
        const name = String(msg.name || 'Player').trim().slice(0, 18) || 'Player';
        const avatar = String(msg.avatar || '😎').slice(0, 4);
        const token = String(msg.sessionToken || '');

        // Check if player is reconnecting to an existing seat via sessionToken
        let existing = token
          ? this.lobby.players.find((p) => !p.isBot && p.sessionToken === token)
          : null;

        if (existing) {
          existing.connected = true;
          existing.name = name;
          existing.avatar = avatar;
          if (this.gameState) {
            const gp = this.gameState.players.find((p) => p.id === existing.id);
            if (gp) {
              gp.connected = true;
              gp.name = name;
              gp.avatar = avatar;
            }
          }
          this.clientConns.set(conn.peer, { conn, playerId: existing.id });
          this.sendSyncToPeer(conn, existing.id);
          this.broadcastAll();
          return;
        }

        if (this.lobby.started) {
          conn.send({ type: 'REJECT', reason: 'Game already started in this room!' });
          setTimeout(() => { try { conn.close(); } catch (_) {} }, 300);
          return;
        }

        if (this.lobby.players.length >= 8) {
          conn.send({ type: 'REJECT', reason: 'Room is full (max 8 players).' });
          setTimeout(() => { try { conn.close(); } catch (_) {} }, 300);
          return;
        }

        const newId = 'p_' + Math.random().toString(36).slice(2, 9);
        this.lobby.players.push({
          id: newId,
          name,
          avatar,
          isBot: false,
          connected: true,
          sessionToken: token,
        });
        this.clientConns.set(conn.peer, { conn, playerId: newId });
        this.pushSystemChat(`${name} joined the room.`);
        this.broadcastAll();
        return;
      }

      const entry = this.clientConns.get(conn.peer);
      if (!entry) return;
      this.processPlayerAction(entry.playerId, msg);
    }

    // --- Online Client Mode ---
    joinOnlineRoom(roomCode, playerName, avatar) {
      this.destroy();
      if (typeof global.Peer === 'undefined') {
        this.emitError('P2P networking library failed to load. Check your internet connection.');
        return;
      }

      const cleanCode = String(roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanCode.length < 4) {
        this.emitError('Please enter a valid room code.');
        return;
      }

      this.mode = 'client';
      this.roomCode = cleanCode;
      this.emitStatus('Connecting to room ' + cleanCode + '...');

      const peer = new global.Peer(this.getPeerConfig());
      this.peer = peer;

      peer.on('open', () => {
        const conn = peer.connect(PEER_PREFIX + cleanCode, { reliable: true });
        this.hostConn = conn;

        const timeout = setTimeout(() => {
          if (!this.lobby) {
            this.emitError('Timed out connecting to room ' + cleanCode + '. Verify the code and make sure the host is online.');
          }
        }, 12000);

        conn.on('open', () => {
          clearTimeout(timeout);
          this.emitStatus('Joining table...');
          conn.send({
            type: 'HELLO',
            name: playerName || 'Player',
            avatar: avatar || '😎',
            sessionToken: this.sessionToken,
          });
        });

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'REJECT') {
            clearTimeout(timeout);
            this.emitError(msg.reason || 'Unable to join room.');
            this.destroy();
            return;
          }
          if (msg.type === 'SYNC') {
            clearTimeout(timeout);
            this.emitStatus('');
            this.myPlayerId = msg.yourPlayerId;
            this.lobby = msg.lobby;
            this.chatHistory = msg.chat || [];
            if (this.cb.onSync) {
              this.cb.onSync({
                mode: this.mode,
                roomCode: this.roomCode,
                myPlayerId: this.myPlayerId,
                lobby: msg.lobby,
                game: msg.game,
                chat: this.chatHistory,
              });
            }
          }
          if (msg.type === 'REACTION') {
            if (this.cb.onReaction) this.cb.onReaction(msg);
          }
          if (msg.type === 'ERROR_TOAST') {
            this.emitToast(msg.message);
          }
        });

        conn.on('close', () => {
          clearTimeout(timeout);
          this.emitError('Disconnected from host.');
        });

        conn.on('error', () => {
          clearTimeout(timeout);
          this.emitError('Connection lost with host.');
        });
      });

      peer.on('error', (err) => {
        if (err && err.type === 'peer-unavailable') {
          this.emitError('Room "' + cleanCode + '" was not found. Double-check the code or ask the host to create a new room.');
        } else {
          this.emitError('Network error: ' + (err.message || err.type || 'Connection failed'));
        }
      });
    }

    // --- Actions sent by Local UI (works seamlessly for Host, Local, or Client) ---
    sendAction(action) {
      if (this.mode === 'client') {
        if (this.hostConn && this.hostConn.open) {
          this.hostConn.send(action);
        }
        return;
      }
      if (this.mode === 'host' || this.mode === 'local') {
        this.processPlayerAction(this.myPlayerId, action);
      }
    }

    addBot() {
      if (this.mode === 'client' || !this.lobby || this.lobby.started) return;
      if (this.lobby.players.length >= 8) {
        this.emitToast('Maximum 8 players per table.');
        return;
      }
      this.addBotInternal();
      this.broadcastAll();
    }

    addBotInternal() {
      const usedNames = new Set(this.lobby.players.map((p) => p.name));
      let idx = 0;
      while (idx < BOT_NAMES.length && usedNames.has(BOT_NAMES[idx] + ' (Bot)')) idx++;
      const base = BOT_NAMES[idx % BOT_NAMES.length];
      const avatar = BOT_AVATARS[idx % BOT_AVATARS.length];
      this.lobby.players.push({
        id: 'bot_' + Math.random().toString(36).slice(2, 8),
        name: base + ' (Bot)',
        avatar,
        isBot: true,
        connected: true,
        sessionToken: null,
      });
    }

    removePlayer(playerId) {
      if (this.mode === 'client' || !this.lobby) return;
      if (playerId === this.myPlayerId) return;

      if (!this.lobby.started) {
        this.lobby.players = this.lobby.players.filter((p) => p.id !== playerId);
        for (const [peerId, entry] of this.clientConns.entries()) {
          if (entry.playerId === playerId) {
            try {
              entry.conn.send({ type: 'REJECT', reason: 'Removed by host.' });
              entry.conn.close();
            } catch (_) {}
            this.clientConns.delete(peerId);
          }
        }
        this.broadcastAll();
        return;
      }

      // Mid-game kick/remove disconnected player
      if (this.gameState) {
        global.UnoNoMercy.Engine.eliminateDisconnectedPlayer(this.gameState, playerId);
        this.broadcastAll();
        this.scheduleBotIfNeeded();
      }
    }

    updateRules(partialRules) {
      if (this.mode === 'client' || !this.lobby || this.lobby.started) return;
      this.lobby.rules = Object.assign({}, this.lobby.rules, partialRules);
      this.broadcastAll();
    }

    startGame() {
      if (this.mode === 'client' || !this.lobby) return;
      if (this.lobby.players.length < 2) {
        this.emitToast('Need at least 2 players (add a Bot or invite a friend!).');
        return;
      }
      this.lobby.started = true;
      this.gameState = global.UnoNoMercy.Engine.createGameState(this.lobby.players, this.lobby.rules);
      this.broadcastAll();
      this.startTurnWatcher();
      this.scheduleBotIfNeeded();
    }

    returnToLobby() {
      if (this.mode === 'client' || !this.lobby) return;
      this.clearTimers();
      this.lobby.started = false;
      this.gameState = null;
      this.broadcastAll();
    }

    // --- Host-Authoritative Action Processor ---
    processPlayerAction(playerId, msg) {
      if (!msg || !msg.type) return;
      const Engine = global.UnoNoMercy.Engine;

      if (msg.type === 'CHAT') {
        const text = String(msg.text || '').trim().slice(0, 140);
        if (!text) return;
        const player = this.lobby.players.find((p) => p.id === playerId);
        this.chatHistory.push({
          id: Date.now() + '_' + Math.random().toString(36).slice(2, 5),
          senderId: playerId,
          senderName: player ? player.name : 'Player',
          avatar: player ? player.avatar : '💬',
          text,
          ts: Date.now(),
        });
        if (this.chatHistory.length > 50) this.chatHistory = this.chatHistory.slice(-50);
        this.broadcastAll();
        return;
      }

      if (msg.type === 'REACTION') {
        const emoji = String(msg.emoji || '🔥').slice(0, 4);
        const player = this.lobby.players.find((p) => p.id === playerId);
        const payload = {
          type: 'REACTION',
          playerId,
          playerName: player ? player.name : 'Player',
          emoji,
        };
        if (this.cb.onReaction) this.cb.onReaction(payload);
        for (const entry of this.clientConns.values()) {
          if (entry.conn.open) entry.conn.send(payload);
        }
        return;
      }

      if (!this.gameState) return;

      let res = { ok: false, error: 'Unknown action.' };
      switch (msg.type) {
        case 'PLAY_CARD':
          res = Engine.playCard(this.gameState, playerId, msg.cardId);
          break;
        case 'DRAW_CARD':
          res = Engine.drawCard(this.gameState, playerId);
          break;
        case 'AUTO_DRAW':
          res = Engine.drawUntilPlayableAction(this.gameState, playerId);
          break;
        case 'PASS_TURN':
          res = Engine.passTurn(this.gameState, playerId);
          break;
        case 'CHOOSE_COLOR':
          res = Engine.chooseColor(this.gameState, playerId, msg.color);
          break;
        case 'CHOOSE_SWAP':
          res = Engine.chooseSwapTarget(this.gameState, playerId, msg.targetId);
          break;
        case 'ROULETTE_PICK':
          res = Engine.resolveRouletteColor(this.gameState, playerId, msg.color);
          break;
        case 'CALL_UNO':
          res = Engine.callUno(this.gameState, playerId);
          break;
        case 'CATCH_UNO':
          res = Engine.catchUno(this.gameState, playerId, msg.targetId);
          break;
        default:
          break;
      }

      if (!res.ok) {
        if (playerId === this.myPlayerId) {
          this.emitToast(res.error);
        } else {
          for (const entry of this.clientConns.values()) {
            if (entry.playerId === playerId && entry.conn.open) {
              entry.conn.send({ type: 'ERROR_TOAST', message: res.error });
            }
          }
        }
        return;
      }

      this.broadcastAll();
      this.scheduleBotIfNeeded();
    }

    scheduleBotIfNeeded() {
      if (this.botTimer) {
        clearTimeout(this.botTimer);
        this.botTimer = null;
      }
      if (!this.gameState || this.gameState.phase === 'ROUND_OVER') return;

      const Engine = global.UnoNoMercy.Engine;
      let actorId = null;
      if (['CHOOSE_COLOR', 'CHOOSE_SWAP', 'ROULETTE_PICK'].includes(this.gameState.phase)) {
        actorId = this.gameState.pendingActorId;
      } else if (this.gameState.phase === 'PLAYING') {
        const curr = this.gameState.players[this.gameState.currentPlayerIndex];
        actorId = curr ? curr.id : null;
      }

      const actor = this.gameState.players.find((p) => p.id === actorId);
      if (!actor || !actor.isBot || actor.eliminated) return;

      const delay = 750 + Math.floor(Math.random() * 450);
      this.botTimer = setTimeout(() => {
        if (!this.gameState || this.gameState.phase === 'ROUND_OVER') return;
        const action = global.UnoNoMercy.Bot.chooseBotAction(this.gameState, actor.id);
        if (!action) return;

        if (action.type === 'PLAY_CARD' && action.shouldCallUno) {
          Engine.callUno(this.gameState, actor.id);
        }

        if (action.type === 'CATCH_UNO') {
          Engine.catchUno(this.gameState, actor.id, action.targetId);
          this.broadcastAll();
          this.scheduleBotIfNeeded();
          return;
        }

        this.processPlayerAction(actor.id, action);
      }, delay);
    }

    startTurnWatcher() {
      if (this.turnTimerInterval) clearInterval(this.turnTimerInterval);
      this.turnTimerInterval = setInterval(() => {
        if (!this.gameState || this.gameState.phase === 'ROUND_OVER') return;
        const limit = this.gameState.rules.turnTimeLimit;
        if (!limit || limit <= 0) return;

        const elapsed = (Date.now() - this.gameState.turnStartedAt) / 1000;
        if (elapsed < limit) return;

        // Auto-resolve timed-out turn on host
        const Engine = global.UnoNoMercy.Engine;
        if (this.gameState.phase === 'CHOOSE_COLOR') {
          Engine.chooseColor(this.gameState, this.gameState.pendingActorId, Engine.COLORS[0]);
        } else if (this.gameState.phase === 'ROULETTE_PICK') {
          Engine.resolveRouletteColor(this.gameState, this.gameState.pendingActorId, Engine.COLORS[0]);
        } else if (this.gameState.phase === 'CHOOSE_SWAP') {
          const opp = this.gameState.players.find(
            (p) => !p.eliminated && p.id !== this.gameState.pendingActorId
          );
          if (opp) Engine.chooseSwapTarget(this.gameState, this.gameState.pendingActorId, opp.id);
        } else if (this.gameState.phase === 'PLAYING') {
          const curr = this.gameState.players[this.gameState.currentPlayerIndex];
          if (curr && !curr.isBot) {
            Engine.drawCard(this.gameState, curr.id);
            // If draw-until-playable didn't pass turn, force pass or auto-play drawn playable card
            if (
              this.gameState.phase === 'PLAYING' &&
              this.gameState.players[this.gameState.currentPlayerIndex]?.id === curr.id
            ) {
              const playable = curr.hand.find((c) => Engine.canPlayCard(this.gameState, curr.id, c));
              if (playable) {
                Engine.playCard(this.gameState, curr.id, playable.id);
              } else {
                // Force advance if still stuck
                this.gameState.currentPlayerIndex =
                  (this.gameState.currentPlayerIndex + this.gameState.direction + this.gameState.players.length) %
                  this.gameState.players.length;
                this.gameState.turnStartedAt = Date.now();
              }
            }
          }
        }
        this.broadcastAll();
        this.scheduleBotIfNeeded();
      }, 1000);
    }

    pushSystemChat(text) {
      this.chatHistory.push({
        id: Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        senderId: 'system',
        senderName: 'Table',
        avatar: '🔔',
        text,
        ts: Date.now(),
      });
      if (this.chatHistory.length > 50) this.chatHistory = this.chatHistory.slice(-50);
    }

    sanitizeLobby() {
      if (!this.lobby) return null;
      return {
        roomCode: this.lobby.roomCode,
        hostId: this.lobby.hostId,
        rules: this.lobby.rules,
        started: this.lobby.started,
        players: this.lobby.players.map((p) => ({
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          isBot: p.isBot,
          connected: p.connected,
        })),
      };
    }

    sendSyncToPeer(conn, playerId) {
      if (!conn || !conn.open) return;
      const Engine = global.UnoNoMercy.Engine;
      conn.send({
        type: 'SYNC',
        yourPlayerId: playerId,
        lobby: this.sanitizeLobby(),
        game: this.gameState ? Engine.getPlayerView(this.gameState, playerId) : null,
        chat: this.chatHistory,
      });
    }

    emitLocalSync() {
      const Engine = global.UnoNoMercy.Engine;
      if (this.cb.onSync) {
        this.cb.onSync({
          mode: this.mode,
          roomCode: this.roomCode,
          myPlayerId: this.myPlayerId,
          lobby: this.sanitizeLobby(),
          game: this.gameState ? Engine.getPlayerView(this.gameState, this.myPlayerId) : null,
          chat: this.chatHistory,
        });
      }
    }

    broadcastAll() {
      this.emitLocalSync();
      for (const entry of this.clientConns.values()) {
        this.sendSyncToPeer(entry.conn, entry.playerId);
      }
    }

    emitStatus(msg) {
      if (this.cb.onStatus) this.cb.onStatus(msg);
    }

    emitError(msg) {
      if (this.cb.onError) this.cb.onError(msg);
    }

    emitToast(msg) {
      if (this.cb.onToast) this.cb.onToast(msg);
    }
  }

  global.UnoNoMercy = global.UnoNoMercy || {};
  global.UnoNoMercy.RoomManager = RoomManager;
})(window);
