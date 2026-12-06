/**
 * UNO Show 'Em No Mercy — Dual-Transport Online Multiplayer & Local Controller
 * Primary: MQTT over Secure WebSocket (wss://broker.emqx.io:8084/mqtt) — NAT/mobile-carrier proof
 * Fallback: PeerJS WebRTC with Google STUN + OpenRelay TURN (ports 80/443)
 */
(function (global) {
  'use strict';

  const PEER_PREFIX = 'uno-nomercy-v1-';
  const MQTT_BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
  ];
  const TOPIC_ROOT = 'uno-nomercy-v2/';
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
      this.transport = null; // 'mqtt' | 'peerjs'
      this.peer = null;
      this.hostConn = null;
      this.mqttClient = null;
      this.mqttClientKey = null;
      this.mqttPeers = new Map(); // clientKey -> { playerId }
      this.clientConns = new Map(); // peerId -> { conn, playerId }
      this.roomCode = null;
      this.myPlayerId = null;
      this.sessionToken = getSessionToken();

      // Host/local authoritative state
      this.lobby = null;
      this.gameState = null;
      this.botTimer = null;
      this.turnTimerInterval = null;
      this.disconnectTimers = new Map(); // playerId -> timeoutId
      this.joinTimers = [];
      this.chatHistory = [];

      this._onVisibility = this.handleVisibilityChange.bind(this);
      this._onBeforeUnload = this.handleBeforeUnload.bind(this);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this._onVisibility);
      }
      if (typeof global.addEventListener === 'function') {
        global.addEventListener('beforeunload', this._onBeforeUnload);
      }
    }

    handleBeforeUnload() {
      this.sendByeIfClient();
    }

    sendByeIfClient() {
      if (this.mode !== 'client') return;
      try {
        if (this.transport === 'mqtt' && this.mqttClient && this.mqttClient.connected && this.roomCode && this.mqttClientKey) {
          this.mqttClient.publish(`${TOPIC_ROOT}${this.roomCode}/h/${this.mqttClientKey}`, JSON.stringify({ type: 'BYE' }), { qos: 0 });
        } else if (this.hostConn && this.hostConn.open) {
          this.hostConn.send({ type: 'BYE' });
        }
      } catch (_) {}
    }

    handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return;
      if (this.mode === 'host') {
        if (this.peer && this.peer.disconnected && !this.peer.destroyed) {
          try { this.peer.reconnect(); } catch (_) {}
        }
        if (this.mqttClient && !this.mqttClient.connected) {
          try { this.mqttClient.reconnect(); } catch (_) {}
        }
      } else if (this.mode === 'client') {
        if (this.mqttClient && !this.mqttClient.connected) {
          try { this.mqttClient.reconnect(); } catch (_) {}
        }
      }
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
      for (const t of this.joinTimers) {
        clearTimeout(t);
      }
      this.joinTimers = [];
      for (const t of this.disconnectTimers.values()) {
        clearTimeout(t);
      }
      this.disconnectTimers.clear();
    }

    destroy() {
      this.sendByeIfClient();
      this.clearTimers();
      if (this.hostConn) {
        try { this.hostConn.close(); } catch (_) {}
        this.hostConn = null;
      }
      for (const entry of this.clientConns.values()) {
        try { entry.conn.close(); } catch (_) {}
      }
      this.clientConns.clear();
      this.mqttPeers.clear();

      if (this.mqttClient) {
        try { this.mqttClient.end(true); } catch (_) {}
        this.mqttClient = null;
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }

      this.mode = null;
      this.transport = null;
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
            {
              urls: 'turn:openrelay.metered.ca:80',
              username: 'openrelayproject',
              credential: 'openrelayproject',
            },
            {
              urls: 'turn:openrelay.metered.ca:443',
              username: 'openrelayproject',
              credential: 'openrelayproject',
            },
            {
              urls: 'turns:openrelay.metered.ca:443',
              username: 'openrelayproject',
              credential: 'openrelayproject',
            },
          ],
          iceCandidatePoolSize: 4,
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

      for (let i = 0; i < 3; i++) {
        this.addBotInternal();
      }
      this.emitLocalSync();
    }

    // --- Online Host Mode (Opens BOTH MQTT WSS Relay AND PeerJS TURN/P2P) ---
    createOnlineRoom(playerName, avatar) {
      this.destroy();
      const hasMqtt = typeof global.mqtt !== 'undefined';
      const hasPeer = typeof global.Peer !== 'undefined';
      if (!hasMqtt && !hasPeer) {
        this.emitError('Online libraries failed to load. Check your internet connection or try Solo vs Bots.');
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

      this.emitStatus('Opening room ' + code + '...');
      let opened = false;
      const markReady = () => {
        if (!opened) {
          opened = true;
          this.emitStatus('');
          this.emitLocalSync();
        }
      };

      if (hasMqtt) {
        this.openHostMqtt(code, 0, markReady);
      }
      if (hasPeer) {
        this.openHostPeer(code, markReady);
      }

      // Safety fallback if signaling takes slightly longer
      const t = setTimeout(() => {
        if (this.mode === 'host' && !opened) {
          this.emitError('Could not connect to online servers. Please check your internet connection.');
          this.destroy();
        }
      }, 12000);
      this.joinTimers.push(t);
    }

    openHostMqtt(code, brokerIndex, onReady) {
      if (this.mode !== 'host' || brokerIndex >= MQTT_BROKERS.length) return;
      const url = MQTT_BROKERS[brokerIndex];
      const clientId = 'unohost_' + code + '_' + Math.random().toString(16).slice(2, 8);
      const client = global.mqtt.connect(url, {
        clientId,
        clean: true,
        keepalive: 25,
        reconnectPeriod: 1500,
        connectTimeout: 8000,
      });
      this.mqttClient = client;

      const subTopic = `${TOPIC_ROOT}${code}/h/+`;

      client.on('connect', () => {
        if (this.mode !== 'host') return;
        client.subscribe(subTopic, { qos: 0 }, (err) => {
          if (!err) onReady();
        });
      });

      client.on('message', (topic, payload) => {
        if (this.mode !== 'host') return;
        const prefix = `${TOPIC_ROOT}${code}/h/`;
        if (!topic.startsWith(prefix)) return;
        const clientKey = topic.slice(prefix.length);
        let msg = null;
        try {
          msg = JSON.parse(payload.toString());
        } catch (_) {
          return;
        }
        this.handleHostMqttMessage(clientKey, msg);
      });

      client.on('error', () => {
        if (brokerIndex + 1 < MQTT_BROKERS.length && !client.connected) {
          try { client.end(true); } catch (_) {}
          this.openHostMqtt(code, brokerIndex + 1, onReady);
        }
      });
    }

    handleHostMqttMessage(clientKey, msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'HELLO') {
        const res = this.registerOrReconnectGuest(msg, (playerId) => {
          this.mqttPeers.set(clientKey, { playerId });
        });
        if (!res.ok) {
          this.publishToMqttClient(clientKey, { type: 'REJECT', reason: res.reason });
          return;
        }
        this.publishSyncToMqttClient(clientKey, res.playerId);
        this.broadcastAll();
        return;
      }

      if (msg.type === 'BYE') {
        const entry = this.mqttPeers.get(clientKey);
        if (entry) {
          this.mqttPeers.delete(clientKey);
          this.handlePlayerExplicitLeave(entry.playerId);
        }
        return;
      }

      const entry = this.mqttPeers.get(clientKey);
      if (!entry) return;
      this.processPlayerAction(entry.playerId, msg);
    }

    publishToMqttClient(clientKey, payload) {
      if (!this.mqttClient || !this.mqttClient.connected || !this.roomCode) return;
      const topic = `${TOPIC_ROOT}${this.roomCode}/c/${clientKey}`;
      this.mqttClient.publish(topic, JSON.stringify(payload), { qos: 0 });
    }

    publishSyncToMqttClient(clientKey, playerId) {
      const Engine = global.UnoNoMercy.Engine;
      this.publishToMqttClient(clientKey, {
        type: 'SYNC',
        yourPlayerId: playerId,
        lobby: this.sanitizeLobby(),
        game: this.gameState ? Engine.getPlayerView(this.gameState, playerId) : null,
        chat: this.chatHistory,
      });
    }

    openHostPeer(code, onReady) {
      const peer = new global.Peer(PEER_PREFIX + code, this.getPeerConfig());
      this.peer = peer;

      peer.on('open', () => {
        onReady();
      });

      peer.on('connection', (conn) => {
        this.setupHostClientConnection(conn);
      });

      peer.on('disconnected', () => {
        if (this.mode === 'host' && !peer.destroyed) {
          setTimeout(() => {
            if (this.mode === 'host' && peer.disconnected && !peer.destroyed) {
              try { peer.reconnect(); } catch (_) {}
            }
          }, 1000);
        }
      });

      peer.on('error', () => {
        // PeerJS error is non-fatal when MQTT is active
      });
    }

    setupHostClientConnection(conn) {
      conn.on('data', (msg) => {
        this.handleHostPeerMessage(conn, msg);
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

    handleHostPeerMessage(conn, msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'HELLO') {
        const res = this.registerOrReconnectGuest(msg, (playerId) => {
          this.clientConns.set(conn.peer, { conn, playerId });
        });
        if (!res.ok) {
          conn.send({ type: 'REJECT', reason: res.reason });
          setTimeout(() => { try { conn.close(); } catch (_) {} }, 300);
          return;
        }
        this.sendSyncToPeer(conn, res.playerId);
        this.broadcastAll();
        return;
      }

      if (msg.type === 'BYE') {
        const entry = this.clientConns.get(conn.peer);
        if (entry) {
          this.clientConns.delete(conn.peer);
          this.handlePlayerExplicitLeave(entry.playerId);
        }
        return;
      }

      const entry = this.clientConns.get(conn.peer);
      if (!entry) return;
      this.processPlayerAction(entry.playerId, msg);
    }

    registerOrReconnectGuest(msg, bindSeatFn) {
      if (!this.lobby) return { ok: false, reason: 'Room not ready.' };
      const name = String(msg.name || 'Player').trim().slice(0, 18) || 'Player';
      const avatar = String(msg.avatar || '😎').slice(0, 4);
      const token = String(msg.sessionToken || '');

      const existing = token
        ? this.lobby.players.find((p) => !p.isBot && p.sessionToken === token)
        : null;

      if (existing) {
        if (this.disconnectTimers.has(existing.id)) {
          clearTimeout(this.disconnectTimers.get(existing.id));
          this.disconnectTimers.delete(existing.id);
        }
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
        bindSeatFn(existing.id);
        return { ok: true, playerId: existing.id };
      }

      if (this.lobby.started) {
        return { ok: false, reason: 'Game already started in this room!' };
      }

      if (this.lobby.players.length >= 8) {
        return { ok: false, reason: 'Room is full (max 8 players).' };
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
      bindSeatFn(newId);
      this.pushSystemChat(`${name} joined the room.`);
      return { ok: true, playerId: newId };
    }

    handlePlayerExplicitLeave(playerId) {
      if (!this.lobby) return;
      if (this.disconnectTimers.has(playerId)) {
        clearTimeout(this.disconnectTimers.get(playerId));
        this.disconnectTimers.delete(playerId);
      }
      const lp = this.lobby.players.find((p) => p.id === playerId);
      const playerName = lp ? lp.name : 'A player';

      if (!this.gameState) {
        this.lobby.players = this.lobby.players.filter((p) => p.id !== playerId);
        this.pushSystemChat(`🚪 ${playerName} left the lobby.`);
        this.broadcastAll();
        return;
      }

      const returnedCount = global.UnoNoMercy.Engine.eliminateDisconnectedPlayer(
        this.gameState,
        playerId,
        'Left the match'
      );
      const notice = `🚪 ${playerName} left the game! (${returnedCount} card${returnedCount === 1 ? '' : 's'} returned to deck)`;
      this.pushSystemChat(notice);
      this.broadcastNotice(notice);
      this.broadcastAll();
      this.scheduleBotIfNeeded();
    }

    handlePlayerDisconnect(playerId) {
      if (!this.lobby) return;
      const lp = this.lobby.players.find((p) => p.id === playerId);
      if (lp) lp.connected = false;

      if (!this.gameState) {
        const name = lp ? lp.name : 'A player';
        this.lobby.players = this.lobby.players.filter((p) => p.id !== playerId);
        this.pushSystemChat(`🚪 ${name} disconnected from the lobby.`);
        this.broadcastAll();
        return;
      }

      const gp = this.gameState.players.find((p) => p.id === playerId);
      if (gp) gp.connected = false;
      this.broadcastAll();

      // Give 12s grace to reconnect (e.g. accidental page refresh), then return their cards & notify
      if (!this.disconnectTimers.has(playerId)) {
        const t = setTimeout(() => {
          this.disconnectTimers.delete(playerId);
          if (!this.gameState) return;
          const target = this.gameState.players.find((p) => p.id === playerId);
          if (!target || target.connected || target.eliminated) return;
          const returnedCount = global.UnoNoMercy.Engine.eliminateDisconnectedPlayer(
            this.gameState,
            playerId,
            'Disconnected'
          );
          const notice = `🚪 ${target.name} left the game! (${returnedCount} card${returnedCount === 1 ? '' : 's'} returned to deck)`;
          this.pushSystemChat(notice);
          this.broadcastNotice(notice);
          this.broadcastAll();
          this.scheduleBotIfNeeded();
        }, 12000);
        this.disconnectTimers.set(playerId, t);
      }
    }

    broadcastNotice(message) {
      this.emitToast(message);
      const payload = { type: 'PLAYER_LEFT_NOTICE', message };
      for (const entry of this.clientConns.values()) {
        if (entry.conn.open) entry.conn.send(payload);
      }
      for (const ck of this.mqttPeers.keys()) {
        this.publishToMqttClient(ck, payload);
      }
    }

    // --- Online Client Mode (MQTT WSS first, automatic PeerJS+TURN fallback) ---
    joinOnlineRoom(roomCode, playerName, avatar) {
      this.destroy();
      const hasMqtt = typeof global.mqtt !== 'undefined';
      const hasPeer = typeof global.Peer !== 'undefined';
      if (!hasMqtt && !hasPeer) {
        this.emitError('Online libraries failed to load. Check your internet connection.');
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

      if (hasMqtt) {
        this.joinViaMqtt(cleanCode, playerName, avatar, 0, hasPeer);
      } else {
        this.joinViaPeer(cleanCode, playerName, avatar);
      }
    }

    joinViaMqtt(cleanCode, playerName, avatar, brokerIndex, allowPeerFallback) {
      if (this.mode !== 'client') return;
      if (brokerIndex >= MQTT_BROKERS.length) {
        if (allowPeerFallback) {
          this.joinViaPeer(cleanCode, playerName, avatar);
        } else {
          this.emitError('Could not reach room ' + cleanCode + '. Check your connection and verify the host is open.');
        }
        return;
      }

      const url = MQTT_BROKERS[brokerIndex];
      const clientKey = 'ck_' + Math.random().toString(36).slice(2, 10);
      this.mqttClientKey = clientKey;

      const client = global.mqtt.connect(url, {
        clientId: 'unoguest_' + cleanCode + '_' + Math.random().toString(16).slice(2, 8),
        clean: true,
        keepalive: 25,
        reconnectPeriod: 1500,
        connectTimeout: 7000,
      });
      this.mqttClient = client;

      let joined = false;
      let fallbackTriggered = false;

      const triggerFallback = () => {
        if (joined || fallbackTriggered || this.mode !== 'client') return;
        fallbackTriggered = true;
        try { client.end(true); } catch (_) {}
        if (this.mqttClient === client) this.mqttClient = null;
        if (allowPeerFallback) {
          this.emitStatus('Switching to P2P backup for room ' + cleanCode + '...');
          this.joinViaPeer(cleanCode, playerName, avatar);
        } else {
          this.joinViaMqtt(cleanCode, playerName, avatar, brokerIndex + 1, false);
        }
      };

      const subTopic = `${TOPIC_ROOT}${cleanCode}/c/${clientKey}`;
      const pubTopic = `${TOPIC_ROOT}${cleanCode}/h/${clientKey}`;

      const waitHostTimeout = setTimeout(() => {
        if (!joined && this.mode === 'client') {
          triggerFallback();
        }
      }, 7500);
      this.joinTimers.push(waitHostTimeout);

      client.on('connect', () => {
        if (this.mode !== 'client' || fallbackTriggered) return;
        this.emitStatus('Found relay! Knocking on room ' + cleanCode + '...');
        client.subscribe(subTopic, { qos: 0 }, (err) => {
          if (err) {
            clearTimeout(waitHostTimeout);
            triggerFallback();
            return;
          }
          const hello = JSON.stringify({
            type: 'HELLO',
            name: playerName || 'Player',
            avatar: avatar || '😎',
            sessionToken: this.sessionToken,
          });
          client.publish(pubTopic, hello, { qos: 0 });
          // Retry HELLO once after 2.2s in case of brief packet drop
          const retryT = setTimeout(() => {
            if (!joined && this.mode === 'client' && client.connected && !fallbackTriggered) {
              client.publish(pubTopic, hello, { qos: 0 });
            }
          }, 2200);
          this.joinTimers.push(retryT);
        });
      });

      client.on('message', (topic, payload) => {
        if (topic !== subTopic || this.mode !== 'client') return;
        let msg = null;
        try {
          msg = JSON.parse(payload.toString());
        } catch (_) {
          return;
        }
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'REJECT') {
          clearTimeout(waitHostTimeout);
          this.emitError(msg.reason || 'Unable to join room.');
          this.destroy();
          return;
        }

        if (msg.type === 'SYNC') {
          joined = true;
          this.transport = 'mqtt';
          clearTimeout(waitHostTimeout);
          this.handleClientSyncMsg(msg);
          return;
        }

        if (msg.type === 'REACTION' && this.cb.onReaction) {
          this.cb.onReaction(msg);
        }
        if (msg.type === 'PLAYER_LEFT_NOTICE') {
          this.emitToast(msg.message);
        }
        if (msg.type === 'ERROR_TOAST') {
          this.emitToast(msg.message);
        }
      });

      client.on('error', () => {
        clearTimeout(waitHostTimeout);
        triggerFallback();
      });
    }

    joinViaPeer(cleanCode, playerName, avatar) {
      if (this.mode !== 'client' || typeof global.Peer === 'undefined') {
        this.emitError('Room "' + cleanCode + '" could not be reached. Make sure the host has the room open.');
        return;
      }

      this.emitStatus('Connecting via P2P/TURN to room ' + cleanCode + '...');
      const peer = new global.Peer(this.getPeerConfig());
      this.peer = peer;

      peer.on('open', () => {
        if (this.mode !== 'client') return;
        const conn = peer.connect(PEER_PREFIX + cleanCode, { reliable: true });
        this.hostConn = conn;

        const timeout = setTimeout(() => {
          if (!this.lobby && this.mode === 'client') {
            this.emitError('Timed out joining room ' + cleanCode + '. Make sure the host tab is open and the code is correct.');
            this.destroy();
          }
        }, 18000);
        this.joinTimers.push(timeout);

        conn.on('open', () => {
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
            this.transport = 'peerjs';
            clearTimeout(timeout);
            this.handleClientSyncMsg(msg);
          }
          if (msg.type === 'REACTION' && this.cb.onReaction) {
            this.cb.onReaction(msg);
          }
          if (msg.type === 'PLAYER_LEFT_NOTICE') {
            this.emitToast(msg.message);
          }
          if (msg.type === 'ERROR_TOAST') {
            this.emitToast(msg.message);
          }
        });

        conn.on('close', () => {
          clearTimeout(timeout);
          if (this.mode === 'client') {
            this.emitError('Disconnected from host.');
          }
        });

        conn.on('error', () => {
          clearTimeout(timeout);
          if (this.mode === 'client') {
            this.emitError('Connection lost with host.');
          }
        });
      });

      peer.on('error', (err) => {
        if (err && err.type === 'peer-unavailable') {
          this.emitError('Room "' + cleanCode + '" was not found. Double-check the code or ask the host to create a new room.');
        } else {
          this.emitError('Network error: ' + (err.message || err.type || 'Connection failed'));
        }
        this.destroy();
      });
    }

    handleClientSyncMsg(msg) {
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

    // --- Actions sent by Local UI ---
    sendAction(action) {
      if (this.mode === 'client') {
        if (this.transport === 'mqtt' && this.mqttClient && this.mqttClient.connected) {
          const topic = `${TOPIC_ROOT}${this.roomCode}/h/${this.mqttClientKey}`;
          this.mqttClient.publish(topic, JSON.stringify(action), { qos: 0 });
        } else if (this.hostConn && this.hostConn.open) {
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
        for (const [ck, entry] of this.mqttPeers.entries()) {
          if (entry.playerId === playerId) {
            this.publishToMqttClient(ck, { type: 'REJECT', reason: 'Removed by host.' });
            this.mqttPeers.delete(ck);
          }
        }
        this.broadcastAll();
        return;
      }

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
        for (const ck of this.mqttPeers.keys()) {
          this.publishToMqttClient(ck, payload);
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
          for (const [ck, entry] of this.mqttPeers.entries()) {
            if (entry.playerId === playerId) {
              this.publishToMqttClient(ck, { type: 'ERROR_TOAST', message: res.error });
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

        const Engine = global.UnoNoMercy.Engine;
        const outcome = Engine.handleTurnTimeout(this.gameState);
        if (!outcome) return;

        if (outcome.removed) {
          this.broadcastNotice(
            `⏱💀 ${outcome.playerName} used all ${outcome.maxStrikes} chances and was removed (${outcome.returnedCount} cards returned to deck).`
          );
        } else {
          this.broadcastNotice(
            `⏱ ${outcome.playerName} timed out (${outcome.strikes}/${outcome.maxStrikes}) — ${outcome.actionNote}!`
          );
        }

        this.broadcastAll();
        this.scheduleBotIfNeeded();
      }, 500);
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
      for (const [ck, entry] of this.mqttPeers.entries()) {
        this.publishSyncToMqttClient(ck, entry.playerId);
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
