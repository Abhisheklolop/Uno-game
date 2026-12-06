/**
 * UNO Show 'Em No Mercy — UI Controller, Dashboard & Mobile-Ready Table
 */
(function (global) {
  'use strict';

  const AVATARS = ['😈', '🔥', '🦊', '🐉', '⚡', '👑', '🎭', '🦈', '👾', '💀'];
  const STATS_KEY = 'uno_nomercy_dashboard_v1';

  const $ = (id) => document.getElementById(id);

  let selectedAvatar = localStorage.getItem('uno_avatar') || AVATARS[0];
  let latestSync = null;
  let lastEventId = null;
  let lastTurnOwner = null;
  let lastChatCount = 0;
  let chatOpen = false;
  let timerInterval = null;
  let recordedMatchKey = null;
  const activeChatBubbles = new Map(); // playerId -> { text, expiresAt }
  const seenChatIds = new Set();

  const Audio = global.UnoNoMercy.Audio;
  const Cards = global.UnoNoMercy.Cards;

  const SAMPLE_DASHBOARD = {
    isSampleSeeded: true,
    matches: 6,
    wins: 3,
    kos: 5,
    peakStack: 16,
    leaderboard: [
      { name: 'You (Sample)', avatar: '😈', wins: 3, kos: 5 },
      { name: 'Viper (Bot)', avatar: '🤖', wins: 2, kos: 4 },
      { name: 'Blaze (Bot)', avatar: '🦊', wins: 1, kos: 3 },
      { name: 'Nova (Bot)', avatar: '🐉', wins: 0, kos: 2 },
    ],
    recentMatches: [
      {
        id: 'sample_1',
        winner: 'You',
        avatar: '😈',
        reason: 'Emptied hand (0 cards)',
        peakStack: 16,
        kos: 2,
        when: 'Sample Match',
      },
      {
        id: 'sample_2',
        winner: 'Viper (Bot)',
        avatar: '🤖',
        reason: 'Last survivor (25-Card Mercy)',
        peakStack: 12,
        kos: 3,
        when: 'Sample Match',
      },
      {
        id: 'sample_3',
        winner: 'You',
        avatar: '😈',
        reason: 'Last survivor (25-Card Mercy)',
        peakStack: 10,
        kos: 1,
        when: 'Sample Match',
      },
    ],
  };

  function loadDashboardStats() {
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return JSON.parse(JSON.stringify(SAMPLE_DASHBOARD));
  }

  function saveDashboardStats(data) {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  function recordCompletedMatch(game, myPlayerId) {
    const key = `${game.roundNumber}_${game.winnerId}_${game.logs.length}`;
    if (recordedMatchKey === key) return;
    recordedMatchKey = key;

    const stats = loadDashboardStats();
    // If still showing pure sample numbers on first real match, transition smoothly or increment
    if (stats.isSampleSeeded) {
      stats.isSampleSeeded = false;
    }

    const winner = game.players.find((p) => p.id === game.winnerId);
    const me = game.players.find((p) => p.id === myPlayerId);
    const iWon = Boolean(winner && winner.id === myPlayerId);
    const kos = game.knockoutsCount || game.players.filter((p) => p.eliminated).length;
    const peak = game.peakStack || 0;

    stats.matches += 1;
    if (iWon) stats.wins += 1;
    stats.kos += kos;
    stats.peakStack = Math.max(stats.peakStack || 0, peak);

    if (winner) {
      const displayName = winner.id === myPlayerId ? (me ? me.name : 'You') : winner.name;
      let lbEntry = stats.leaderboard.find(
        (x) => x.name === displayName || (winner.id === myPlayerId && x.name === 'You (Sample)')
      );
      if (!lbEntry) {
        lbEntry = { name: displayName, avatar: winner.avatar, wins: 0, kos: 0 };
        stats.leaderboard.push(lbEntry);
      } else if (winner.id === myPlayerId) {
        lbEntry.name = displayName;
        lbEntry.avatar = winner.avatar;
      }
      lbEntry.wins += 1;
      lbEntry.kos += kos;
      stats.leaderboard.sort((a, b) => b.wins - a.wins || b.kos - a.kos);
      stats.leaderboard = stats.leaderboard.slice(0, 6);

      stats.recentMatches.unshift({
        id: 'm_' + Date.now(),
        winner: displayName,
        avatar: winner.avatar,
        reason: game.winReason || 'Round finished',
        peakStack: peak,
        kos,
        when: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      stats.recentMatches = stats.recentMatches.slice(0, 8);
    }

    saveDashboardStats(stats);
    renderDashboard();
  }

  const roomManager = new global.UnoNoMercy.RoomManager({
    onSync: handleSync,
    onStatus: (msg) => {
      const el = $('home-status');
      if (!msg) {
        el.classList.add('hidden');
        el.textContent = '';
      } else {
        el.classList.remove('hidden');
        el.textContent = msg;
      }
    },
    onError: (msg) => {
      $('home-status').classList.add('hidden');
      showToast(msg, 'error');
      if (!latestSync || roomManager.mode === null) {
        showScreen('home');
      }
    },
    onToast: (msg) => showToast(msg, 'info'),
    onReaction: (payload) => showOpponentReaction(payload),
  });

  // --- Initialization ---
  function init() {
    renderAvatarPicker();
    renderHomeCardPreview();
    renderCardGallery();
    renderDashboard();

    const savedName = localStorage.getItem('uno_name') || '';
    if (savedName) $('input-player-name').value = savedName;

    const params = new URLSearchParams(global.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      const code = urlRoom.trim().toUpperCase();
      $('input-room-code').value = code;
      const statusEl = $('home-status');
      statusEl.classList.remove('hidden');
      statusEl.textContent = `Invite link detected for Room ${code}! Enter your name and tap Join Room.`;
    }

    bindHomeEvents();
    bindLobbyEvents();
    bindGameEvents();
    bindModalEvents();
    syncMusicButton();
  }

  function syncMusicButton() {
    const btn = $('btn-toggle-music');
    if (!btn) return;
    btn.classList.toggle('btn-music-off', !Audio.musicEnabled);
    btn.textContent = Audio.musicEnabled ? '🎵' : '🎵✕';
    btn.title = Audio.musicEnabled ? 'Music On (click to mute)' : 'Music Off (click to play)';
  }

  function renderAvatarPicker() {
    const wrap = $('avatar-picker');
    wrap.innerHTML = '';
    for (const av of AVATARS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'avatar-option' + (av === selectedAvatar ? ' selected' : '');
      btn.textContent = av;
      btn.addEventListener('click', () => {
        selectedAvatar = av;
        localStorage.setItem('uno_avatar', av);
        renderAvatarPicker();
        Audio.pop();
      });
      wrap.appendChild(btn);
    }
  }

  function renderHomeCardPreview() {
    const strip = $('home-card-strip');
    if (!strip) return;
    strip.innerHTML = '';
    const showcase = Cards.getShowcaseCards().slice(0, 4);
    for (const item of showcase) {
      strip.appendChild(Cards.createCardElement(item.card, false, false));
    }
  }

  function renderCardGallery() {
    const grid = $('card-gallery-grid');
    if (!grid) return;
    grid.innerHTML = '';
    for (const item of Cards.getShowcaseCards()) {
      const row = document.createElement('div');
      row.className = 'gallery-card-item';
      row.appendChild(Cards.createCardElement(item.card, false, false));

      const info = document.createElement('div');
      info.className = 'gallery-card-info';
      info.innerHTML = `<strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.desc)}</p>`;
      row.appendChild(info);
      grid.appendChild(row);
    }
  }

  function renderDashboard() {
    const stats = loadDashboardStats();
    const rate = stats.matches > 0 ? Math.round((stats.wins / stats.matches) * 100) : 0;

    $('kpi-matches').textContent = stats.matches;
    $('kpi-wins').textContent = stats.wins;
    $('kpi-winrate').textContent = `${rate}% Win Rate`;
    $('kpi-kos').textContent = stats.kos;
    $('kpi-peak-stack').textContent = `+${stats.peakStack || 0}`;
    $('kpi-mode-note').textContent = stats.isSampleSeeded ? 'Sample Data (Play to Update)' : 'Live + Sample History';

    const lb = $('dash-leaderboard');
    lb.innerHTML = '';
    stats.leaderboard.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = 'dash-row';
      row.innerHTML = `
        <div class="dash-row-left">
          <span class="dash-rank">${idx + 1}</span>
          <span>${p.avatar}</span>
          <div>
            <strong>${escapeHtml(p.name)}</strong>
            <span class="dash-row-sub">${p.kos} Mercy KOs</span>
          </div>
        </div>
        <strong>${p.wins} Wins</strong>`;
      lb.appendChild(row);
    });

    const recent = $('dash-recent-matches');
    recent.innerHTML = '';
    if (stats.recentMatches.length === 0) {
      recent.innerHTML = '<div class="dash-row"><span>No matches recorded yet. Start a match!</span></div>';
    } else {
      for (const m of stats.recentMatches) {
        const row = document.createElement('div');
        row.className = 'dash-row';
        row.innerHTML = `
          <div class="dash-row-left">
            <span>${m.avatar}</span>
            <div>
              <strong>${escapeHtml(m.winner)} won</strong>
              <span class="dash-row-sub">${escapeHtml(m.reason)} • Peak +${m.peakStack} • ${m.kos} KO</span>
            </div>
          </div>
          <span class="dash-pill">${escapeHtml(m.when)}</span>`;
        recent.appendChild(row);
      }
    }
  }

  function getPlayerProfile() {
    const raw = $('input-player-name').value.trim();
    const name = raw || 'Player_' + Math.floor(100 + Math.random() * 899);
    localStorage.setItem('uno_name', name);
    return { name, avatar: selectedAvatar };
  }

  function bindHomeEvents() {
    // Home Tabs
    document.querySelectorAll('.home-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.getAttribute('data-tab');
        document.querySelectorAll('.home-tab').forEach((t) => {
          const active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.home-tab-panel').forEach((p) => p.classList.remove('active'));
        $('tab-' + target).classList.add('active');
        Audio.pop();
      });
    });

    $('btn-create-room').addEventListener('click', () => {
      const { name, avatar } = getPlayerProfile();
      Audio.ensureContext();
      roomManager.createOnlineRoom(name, avatar);
    });

    $('btn-join-room').addEventListener('click', () => {
      const code = $('input-room-code').value.trim();
      const { name, avatar } = getPlayerProfile();
      Audio.ensureContext();
      roomManager.joinOnlineRoom(code, name, avatar);
    });

    $('input-room-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('btn-join-room').click();
    });

    const startSolo = () => {
      const { name, avatar } = getPlayerProfile();
      Audio.ensureContext();
      roomManager.startLocalRoom(name, avatar);
    };

    $('btn-play-solo').addEventListener('click', startSolo);
    $('btn-dash-quickplay').addEventListener('click', startSolo);
    $('btn-gallery-play').addEventListener('click', startSolo);

    $('btn-reset-stats').addEventListener('click', () => {
      const fresh = {
        isSampleSeeded: false,
        matches: 0,
        wins: 0,
        kos: 0,
        peakStack: 0,
        leaderboard: [],
        recentMatches: [],
      };
      saveDashboardStats(fresh);
      renderDashboard();
      showToast('Dashboard stats cleared!', 'info');
    });

    $('btn-home-rules').addEventListener('click', () => {
      $('modal-rules').classList.remove('hidden');
    });
  }

  function bindLobbyEvents() {
    $('btn-leave-lobby').addEventListener('click', () => {
      roomManager.destroy();
      latestSync = null;
      seenChatIds.clear();
      activeChatBubbles.clear();
      showScreen('home');
    });

    $('btn-copy-code').addEventListener('click', () => {
      if (!roomManager.roomCode) return;
      copyText(roomManager.roomCode, 'Room code copied!');
    });

    $('btn-copy-link').addEventListener('click', () => {
      if (!roomManager.roomCode || roomManager.roomCode === 'LOCAL') {
        showToast('Create an online room to share an invite link!', 'info');
        return;
      }
      const url = new URL(global.location.href);
      url.searchParams.set('room', roomManager.roomCode);
      copyText(url.toString(), 'Invite link copied! Send it to your friends.');
    });

    $('btn-add-bot').addEventListener('click', () => {
      roomManager.addBot();
      Audio.pop();
    });

    $('rule-mercy-limit').addEventListener('change', (e) => {
      roomManager.updateRules({ mercyLimit: Number(e.target.value) });
    });
    $('rule-draw-until').addEventListener('change', (e) => {
      roomManager.updateRules({ drawUntilPlayable: e.target.checked });
    });
    $('rule-seven-zero').addEventListener('change', (e) => {
      roomManager.updateRules({ sevenZeroRule: e.target.checked });
    });
    $('rule-stacking').addEventListener('change', (e) => {
      roomManager.updateRules({ stackingRule: e.target.checked });
    });
    $('rule-turn-timer').addEventListener('change', (e) => {
      roomManager.updateRules({ turnTimeLimit: Number(e.target.value) });
    });

    $('btn-start-game').addEventListener('click', () => {
      Audio.ensureContext();
      recordedMatchKey = null;
      roomManager.startGame();
    });
  }

  function bindGameEvents() {
    $('btn-leave-game').addEventListener('click', () => {
      roomManager.destroy();
      latestSync = null;
      clearInterval(timerInterval);
      Audio.stopMusic();
      activeChatBubbles.clear();
      renderDashboard();
      showScreen('home');
    });

    $('btn-draw-pile').addEventListener('click', () => {
      roomManager.sendAction({ type: 'DRAW_CARD' });
      Audio.drawCard();
    });

    $('btn-auto-draw').addEventListener('click', () => {
      roomManager.sendAction({ type: 'AUTO_DRAW' });
      Audio.drawCard();
    });

    $('btn-pass-turn').addEventListener('click', () => {
      roomManager.sendAction({ type: 'PASS_TURN' });
    });

    $('btn-call-uno').addEventListener('click', () => {
      roomManager.sendAction({ type: 'CALL_UNO' });
      Audio.unoShout();
    });

    $('btn-toggle-music').addEventListener('click', () => {
      Audio.setMusicEnabled(!Audio.musicEnabled);
      syncMusicButton();
    });

    $('btn-toggle-sound').addEventListener('click', () => {
      Audio.setMuted(!Audio.muted);
      $('btn-toggle-sound').textContent = Audio.muted ? '🔇' : '🔊';
    });

    $('quick-chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('quick-chat-input');
      const text = input.value.trim();
      if (!text) return;
      roomManager.sendAction({ type: 'CHAT', text });
      input.value = '';
    });

    $('btn-game-rules').addEventListener('click', () => {
      $('modal-rules').classList.remove('hidden');
    });

    $('btn-toggle-chat').addEventListener('click', () => {
      chatOpen = !chatOpen;
      $('chat-drawer').classList.toggle('hidden', !chatOpen);
      if (chatOpen) {
        $('chat-unread-dot').classList.add('hidden');
        $('chat-input').focus();
      }
    });

    $('btn-close-chat').addEventListener('click', () => {
      chatOpen = false;
      $('chat-drawer').classList.add('hidden');
    });

    $('chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('chat-input');
      const text = input.value.trim();
      if (!text) return;
      roomManager.sendAction({ type: 'CHAT', text });
      input.value = '';
    });

    document.querySelectorAll('.reaction-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emoji = btn.getAttribute('data-emoji');
        roomManager.sendAction({ type: 'REACTION', emoji });
        Audio.pop();
      });
    });
  }

  function bindModalEvents() {
    document.querySelectorAll('.color-quad').forEach((btn) => {
      btn.addEventListener('click', () => {
        const color = btn.getAttribute('data-color');
        if (!latestSync || !latestSync.game) return;
        if (latestSync.game.phase === 'ROULETTE_PICK') {
          roomManager.sendAction({ type: 'ROULETTE_PICK', color });
        } else {
          roomManager.sendAction({ type: 'CHOOSE_COLOR', color });
        }
        Audio.pop();
      });
    });

    $('btn-play-again').addEventListener('click', () => {
      recordedMatchKey = null;
      roomManager.startGame();
    });

    $('btn-back-lobby').addEventListener('click', () => {
      roomManager.returnToLobby();
    });

    $('btn-close-rules').addEventListener('click', () => {
      $('modal-rules').classList.add('hidden');
    });
    $('rules-backdrop').addEventListener('click', () => {
      $('modal-rules').classList.add('hidden');
    });
  }

  function showScreen(name) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
    $('screen-' + name).classList.add('active');
  }

  // --- Sync Renderer ---
  function handleSync(sync) {
    latestSync = sync;
    const { lobby, game, myPlayerId, mode } = sync;

    if (!lobby) {
      showScreen('home');
      return;
    }

    if (!game) {
      showScreen('lobby');
      hideAllGameModals();
      renderLobby(lobby, myPlayerId, mode);
      return;
    }

    showScreen('game');
    renderGame(sync);
  }

  function hideAllGameModals() {
    $('modal-color-picker').classList.add('hidden');
    $('modal-swap-picker').classList.add('hidden');
    $('modal-round-over').classList.add('hidden');
  }

  function renderLobby(lobby, myPlayerId, mode) {
    const isHost = lobby.hostId === myPlayerId;
    $('lobby-room-code').textContent = lobby.roomCode;
    $('lobby-player-count').textContent = lobby.players.length;

    const isLocal = mode === 'local';
    $('btn-copy-link').classList.toggle('hidden', isLocal);
    $('btn-copy-code').classList.toggle('hidden', isLocal);
    $('lobby-hint-text').textContent = isLocal
      ? 'Solo Practice Mode: Add or remove AI bots and test your No Mercy strategy!'
      : 'Share the invite link or room code with friends. Works on desktop & mobile!';

    const list = $('lobby-player-list');
    list.innerHTML = '';
    for (const p of lobby.players) {
      const row = document.createElement('div');
      row.className = 'lobby-player-row';

      const info = document.createElement('div');
      info.className = 'lobby-player-info';

      const av = document.createElement('span');
      av.className = 'lobby-avatar';
      av.textContent = p.avatar;
      info.appendChild(av);

      const nm = document.createElement('strong');
      nm.textContent = p.name;
      info.appendChild(nm);

      if (p.id === lobby.hostId) {
        const tag = document.createElement('span');
        tag.className = 'role-tag host';
        tag.textContent = 'Host';
        info.appendChild(tag);
      }
      if (p.isBot) {
        const tag = document.createElement('span');
        tag.className = 'role-tag bot';
        tag.textContent = 'Bot';
        info.appendChild(tag);
      }
      if (p.id === myPlayerId) {
        const tag = document.createElement('span');
        tag.className = 'role-tag you';
        tag.textContent = 'You';
        info.appendChild(tag);
      }

      row.appendChild(info);

      if (isHost && p.id !== myPlayerId) {
        const kickBtn = document.createElement('button');
        kickBtn.className = 'btn btn-sm btn-ghost';
        kickBtn.textContent = 'Remove';
        kickBtn.addEventListener('click', () => roomManager.removePlayer(p.id));
        row.appendChild(kickBtn);
      }

      list.appendChild(row);
    }

    const r = lobby.rules;
    $('rule-mercy-limit').value = String(r.mercyLimit);
    $('rule-draw-until').checked = Boolean(r.drawUntilPlayable);
    $('rule-seven-zero').checked = Boolean(r.sevenZeroRule);
    $('rule-stacking').checked = Boolean(r.stackingRule);
    $('rule-turn-timer').value = String(r.turnTimeLimit || 0);

    $('btn-add-bot').classList.toggle('hidden', !isHost);
    $('rule-mercy-limit').disabled = !isHost;
    $('rule-draw-until').disabled = !isHost;
    $('rule-seven-zero').disabled = !isHost;
    $('rule-stacking').disabled = !isHost;
    $('rule-turn-timer').disabled = !isHost;

    $('btn-start-game').classList.toggle('hidden', !isHost);
    $('waiting-for-host-msg').classList.toggle('hidden', isHost);
  }

  function renderGame(sync) {
    const { game, lobby, myPlayerId, chat } = sync;
    const isHost = lobby.hostId === myPlayerId;
    const me = game.players.find((p) => p.id === myPlayerId);
    const mercyLimit = game.rules.mercyLimit;

    if (Audio.musicEnabled) {
      Audio.startMusic();
    }

    $('hud-room-badge').textContent = 'ROOM: ' + lobby.roomCode;
    $('hud-mercy-badge').textContent = mercyLimit > 0 ? `💀 Mercy: ${mercyLimit}` : '∞ Classic';

    if (game.lastEvent) {
      const tone = game.lastEvent.tone || 'info';
      const banner = $('event-banner');
      banner.className = 'event-banner ' + tone;
      $('event-title').textContent = game.lastEvent.title;
      $('event-subtitle').textContent = game.lastEvent.subtitle;

      const mobBanner = $('mobile-event-strip');
      mobBanner.className = 'mobile-event-strip ' + tone;
      $('mobile-event-title').textContent = game.lastEvent.title;
      $('mobile-event-sub').textContent = game.lastEvent.subtitle;

      if (game.lastEvent.id !== lastEventId) {
        lastEventId = game.lastEvent.id;
        if (tone === 'danger' && game.lastEvent.title.includes('KNOCKOUT')) {
          Audio.knockout();
        } else if (tone === 'danger' && game.pendingDraw > 0) {
          Audio.dangerStack();
        } else if (tone === 'leave') {
          Audio.playerLeft();
        } else if (tone === 'win') {
          Audio.win();
        } else {
          Audio.playCard();
        }
      }
    }

    const isMyTurn = game.phase === 'PLAYING' && game.currentPlayerId === myPlayerId;
    if (isMyTurn && lastTurnOwner !== myPlayerId) {
      Audio.yourTurn();
    }
    lastTurnOwner = game.currentPlayerId;

    updateTurnTimerHUD(game);
    renderOpponents(game, myPlayerId, isHost);

    $('draw-pile-count').textContent = game.drawPileCount;
    $('direction-arrow').textContent = game.direction === 1 ? '↻' : '↺';
    $('direction-text').textContent = game.direction === 1 ? 'Clockwise' : 'Counter-CW';

    const orb = $('active-color-orb');
    orb.className = 'active-color-orb color-' + game.currentColor;
    $('active-color-label').textContent = game.currentColor.toUpperCase();

    const stackPill = $('stack-counter-pill');
    if (game.pendingDraw > 0) {
      stackPill.classList.remove('hidden');
      $('stack-counter-val').textContent = game.pendingDraw;
    } else {
      stackPill.classList.add('hidden');
    }

    const drawBtn = $('btn-draw-pile');
    const drawLabel = $('draw-action-label');
    const hasPlayable = game.playableCardIds.length > 0;
    drawBtn.disabled = !isMyTurn;
    drawBtn.classList.remove('should-draw', 'penalty-draw');
    drawLabel.classList.add('hidden');

    if (isMyTurn) {
      if (game.pendingDraw > 0) {
        drawBtn.classList.add('penalty-draw');
        drawLabel.classList.remove('hidden');
        drawLabel.textContent = `TAKE +${game.pendingDraw}`;
      } else if (!hasPlayable) {
        drawBtn.classList.add('should-draw');
        drawLabel.classList.remove('hidden');
        drawLabel.textContent = game.drawnThisTurn && game.rules.drawUntilPlayable ? 'DRAW AGAIN' : 'DRAW';
      }
    }

    const canAutoDraw = isMyTurn && game.pendingDraw === 0 && !hasPlayable && game.rules.drawUntilPlayable;
    $('btn-auto-draw').classList.toggle('hidden', !canAutoDraw);

    const canPass = isMyTurn && game.pendingDraw === 0 && game.drawnThisTurn && (!game.rules.drawUntilPlayable || hasPlayable);
    $('btn-pass-turn').classList.toggle('hidden', !canPass);

    const discardSlot = $('discard-pile-slot');
    discardSlot.innerHTML = '';
    if (game.topCard) {
      discardSlot.appendChild(Cards.createCardElement(game.topCard, false, false));
    }

    const miniLog = $('mini-log');
    miniLog.innerHTML = '';
    for (const entry of game.logs.slice(-3)) {
      const div = document.createElement('div');
      div.className = 'mini-log-line ' + (entry.tone || '');
      div.textContent = entry.text;
      miniLog.appendChild(div);
    }

    if (me) {
      $('my-avatar-badge').textContent = me.avatar;
      $('my-name-label').textContent = me.name + (me.eliminated ? ' (KNOCKED OUT 💀)' : '');
      const countText = mercyLimit > 0 ? `${me.cardCount} / ${mercyLimit} cards` : `${me.cardCount} cards`;
      $('my-card-count').textContent = countText;

      const pct = mercyLimit > 0 ? Math.min(100, Math.round((me.cardCount / mercyLimit) * 100)) : 0;
      const fill = $('my-mercy-fill');
      fill.style.width = pct + '%';
      fill.className = 'mercy-bar-fill' + (pct >= 84 ? ' danger' : pct >= 64 ? ' warn' : '');

      $('my-turn-badge').classList.toggle('hidden', !isMyTurn && game.pendingActorId !== myPlayerId);

      const chancesEl = $('my-chances-badge');
      if (chancesEl) {
        const limit = game.rules.turnTimeLimit;
        const maxT = game.rules.maxTimeouts || 3;
        if (limit > 0 && !me.eliminated) {
          const left = Math.max(0, maxT - (me.timeouts || 0));
          chancesEl.classList.remove('hidden', 'warn', 'danger');
          chancesEl.textContent = `⚡ ${left}/${maxT}`;
          if (left === 1) chancesEl.classList.add('danger');
          else if (left === 2) chancesEl.classList.add('warn');
        } else {
          chancesEl.classList.add('hidden');
        }
      }

      const showUnoBtn = !me.eliminated && me.cardCount <= 2 && !me.calledUno;
      $('btn-call-uno').classList.toggle('hidden', !showUnoBtn);
    }

    const catchWrap = $('catch-uno-container');
    catchWrap.innerHTML = '';
    if (me && !me.eliminated) {
      for (const p of game.players) {
        if (p.id !== myPlayerId && !p.eliminated && p.unoVulnerable && p.cardCount === 1) {
          const btn = document.createElement('button');
          btn.className = 'btn btn-sm btn-catch';
          btn.textContent = `🚨 CATCH ${p.name}!`;
          btn.addEventListener('click', () => {
            roomManager.sendAction({ type: 'CATCH_UNO', targetId: p.id });
          });
          catchWrap.appendChild(btn);
        }
      }
    }

    renderMyHand(game, isMyTurn);
    renderChat(chat, myPlayerId);
    renderMyChatBubble(myPlayerId);
    renderModals(game, myPlayerId, isHost);

    if (game.phase === 'ROUND_OVER') {
      recordCompletedMatch(game, myPlayerId);
    }
  }

  function renderOpponents(game, myPlayerId, isHost) {
    const row = $('opponents-row');
    row.innerHTML = '';

    const myIdx = game.players.findIndex((p) => p.id === myPlayerId);
    const ordered = [];
    for (let i = 1; i < game.players.length; i++) {
      ordered.push(game.players[(myIdx + i) % game.players.length]);
    }

    const mercyLimit = game.rules.mercyLimit;

    for (const p of ordered) {
      const chip = document.createElement('div');
      chip.className = 'opponent-chip';
      chip.setAttribute('data-player-id', p.id);

      const isTurn =
        !p.eliminated &&
        ((game.phase === 'PLAYING' && game.currentPlayerId === p.id) ||
          (game.phase !== 'PLAYING' && game.pendingActorId === p.id));

      if (isTurn) chip.classList.add('active-turn');
      if (p.eliminated) chip.classList.add('eliminated');
      else if (mercyLimit > 0 && p.cardCount >= mercyLimit - 4) chip.classList.add('danger-near');

      const av = document.createElement('span');
      av.className = 'opp-avatar';
      av.textContent = p.avatar;
      chip.appendChild(av);

      const meta = document.createElement('div');
      meta.className = 'opp-meta';

      const nm = document.createElement('span');
      nm.className = 'opp-name';
      nm.textContent = p.name + (!p.connected && !p.isBot ? ' (Offline)' : '');
      meta.appendChild(nm);

      const cnt = document.createElement('div');
      cnt.className = 'opp-count-row';
      if (p.eliminated) {
        const ko = document.createElement('span');
        ko.className = 'opp-ko-tag';
        ko.textContent = '💀 KO';
        cnt.appendChild(ko);
      } else {
        const txt = document.createElement('span');
        txt.textContent = mercyLimit > 0 ? `${p.cardCount}/${mercyLimit}` : `${p.cardCount} cards`;
        cnt.appendChild(txt);
        if (p.cardCount === 1 && p.calledUno) {
          const uno = document.createElement('span');
          uno.className = 'opp-uno-tag';
          uno.textContent = 'UNO!';
          cnt.appendChild(uno);
        }
        if (game.rules.turnTimeLimit > 0 && !p.isBot && (p.timeouts || 0) > 0) {
          const maxT = game.rules.maxTimeouts || 3;
          const left = Math.max(0, maxT - p.timeouts);
          const ch = document.createElement('span');
          ch.className = 'chances-pill ' + (left <= 1 ? 'danger' : 'warn');
          ch.textContent = `⚡${left}/${maxT}`;
          cnt.appendChild(ch);
        }
      }
      meta.appendChild(cnt);
      chip.appendChild(meta);

      if (isHost && !p.isBot && !p.connected && !p.eliminated) {
        const kick = document.createElement('button');
        kick.className = 'btn btn-sm btn-ghost';
        kick.textContent = '✕';
        kick.title = 'Remove disconnected player';
        kick.addEventListener('click', () => roomManager.removePlayer(p.id));
        chip.appendChild(kick);
      }

      const activeBubble = activeChatBubbles.get(p.id);
      if (activeBubble && activeBubble.expiresAt > Date.now()) {
        const b = document.createElement('div');
        b.className = 'player-chat-bubble';
        b.textContent = activeBubble.text;
        chip.appendChild(b);
      }

      row.appendChild(chip);
    }
  }

  function renderMyHand(game, isMyTurn) {
    const handEl = $('my-hand');
    handEl.innerHTML = '';
    const playableSet = new Set(game.playableCardIds);

    const colorOrder = { red: 0, blue: 1, green: 2, yellow: 3, wild: 4 };
    const sorted = game.myHand.slice().sort((a, b) => {
      if (colorOrder[a.color] !== colorOrder[b.color]) {
        return colorOrder[a.color] - colorOrder[b.color];
      }
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      return (a.value ?? 99) - (b.value ?? 99);
    });

    for (const card of sorted) {
      const canPlay = playableSet.has(card.id);
      const cardEl = Cards.createCardElement(card, isMyTurn, canPlay);
      if (isMyTurn && canPlay) {
        cardEl.addEventListener('click', () => {
          roomManager.sendAction({ type: 'PLAY_CARD', cardId: card.id });
        });
      }
      handEl.appendChild(cardEl);
    }
  }

  function renderModals(game, myPlayerId, isHost) {
    const needColor =
      (game.phase === 'CHOOSE_COLOR' || game.phase === 'ROULETTE_PICK') &&
      game.pendingActorId === myPlayerId;
    const colorModal = $('modal-color-picker');
    colorModal.classList.toggle('hidden', !needColor);
    if (needColor) {
      if (game.phase === 'ROULETTE_PICK') {
        $('color-modal-title').textContent = '🎰 Wild Color Roulette!';
        $('color-modal-subtitle').textContent = 'Pick a color — you will draw cards until you pull that color!';
      } else {
        $('color-modal-title').textContent = 'Choose Active Color';
        $('color-modal-subtitle').textContent = 'Select the color for the next player';
      }
    }

    const needSwap = game.phase === 'CHOOSE_SWAP' && game.pendingActorId === myPlayerId;
    const swapModal = $('modal-swap-picker');
    swapModal.classList.toggle('hidden', !needSwap);
    if (needSwap) {
      const list = $('swap-target-list');
      list.innerHTML = '';
      for (const p of game.players) {
        if (p.id !== myPlayerId && !p.eliminated) {
          const btn = document.createElement('button');
          btn.className = 'swap-target-btn';
          btn.innerHTML = `<span>${p.avatar} ${escapeHtml(p.name)}</span><span>${p.cardCount} cards</span>`;
          btn.addEventListener('click', () => {
            roomManager.sendAction({ type: 'CHOOSE_SWAP', targetId: p.id });
            Audio.pop();
          });
          list.appendChild(btn);
        }
      }
    }

    const roundOver = game.phase === 'ROUND_OVER';
    const victoryModal = $('modal-round-over');
    victoryModal.classList.toggle('hidden', !roundOver);
    if (roundOver) {
      const winner = game.players.find((p) => p.id === game.winnerId);
      $('victory-title').textContent = winner ? `${winner.avatar} ${winner.name} Wins!` : 'Round Over!';
      $('victory-subtitle').textContent = game.winReason || '';

      const standings = $('victory-standings');
      standings.innerHTML = '';
      const sorted = game.players.slice().sort((a, b) => {
        if (a.id === game.winnerId) return -1;
        if (b.id === game.winnerId) return 1;
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        return a.cardCount - b.cardCount;
      });

      for (const p of sorted) {
        const row = document.createElement('div');
        row.className = 'standing-row';
        const status =
          p.id === game.winnerId
            ? '🏆 WINNER'
            : p.eliminated
            ? '💀 Knocked Out'
            : `${p.cardCount} cards left`;
        row.innerHTML = `<span>${p.avatar} ${escapeHtml(p.name)}</span><strong>${status}</strong>`;
        standings.appendChild(row);
      }

      $('btn-play-again').classList.toggle('hidden', !isHost);
      $('btn-back-lobby').classList.toggle('hidden', !isHost);
      $('victory-wait-host').classList.toggle('hidden', isHost);
    }
  }

  function renderMyChatBubble(myPlayerId) {
    const pill = $('my-status-pill');
    if (!pill) return;
    pill.querySelectorAll('.player-chat-bubble').forEach((el) => el.remove());
    const activeBubble = activeChatBubbles.get(myPlayerId);
    if (activeBubble && activeBubble.expiresAt > Date.now()) {
      const b = document.createElement('div');
      b.className = 'player-chat-bubble';
      b.textContent = activeBubble.text;
      pill.appendChild(b);
    }
  }

  function renderChat(chat, myPlayerId) {
    if (!chat) return;
    let addedBubble = false;

    for (const m of chat) {
      if (!seenChatIds.has(m.id)) {
        seenChatIds.add(m.id);
        const isRecent = !m.ts || Date.now() - m.ts < 5000;
        if (isRecent && m.senderId !== 'system') {
          activeChatBubbles.set(m.senderId, {
            text: m.text,
            expiresAt: Date.now() + 5000,
          });
          addedBubble = true;
          setTimeout(() => {
            const cur = activeChatBubbles.get(m.senderId);
            if (cur && cur.expiresAt <= Date.now()) {
              activeChatBubbles.delete(m.senderId);
              if (latestSync && latestSync.game) {
                renderOpponents(latestSync.game, latestSync.myPlayerId, latestSync.lobby.hostId === latestSync.myPlayerId);
                renderMyChatBubble(latestSync.myPlayerId);
              }
            }
          }, 5100);
        }
      }
    }

    if (addedBubble && latestSync && latestSync.game) {
      renderOpponents(latestSync.game, myPlayerId, latestSync.lobby.hostId === myPlayerId);
    }

    if (chat.length > lastChatCount && !chatOpen) {
      $('chat-unread-dot').classList.remove('hidden');
    }
    lastChatCount = chat.length;

    const box = $('chat-messages');
    box.innerHTML = '';
    for (const m of chat) {
      const div = document.createElement('div');
      div.className = 'chat-msg' + (m.senderId === 'system' ? ' system' : '');
      if (m.senderId === 'system') {
        div.textContent = m.text;
      } else {
        div.innerHTML = `<strong>${m.avatar} ${escapeHtml(m.senderName)}:</strong> ${escapeHtml(m.text)}`;
      }
      box.appendChild(div);
    }
    box.scrollTop = box.scrollHeight;
  }

  function showOpponentReaction(payload) {
    const chip = document.querySelector(`.opponent-chip[data-player-id="${payload.playerId}"]`);
    if (chip) {
      const bubble = document.createElement('span');
      bubble.className = 'floating-reaction';
      bubble.textContent = payload.emoji;
      chip.appendChild(bubble);
      setTimeout(() => bubble.remove(), 1800);
    } else {
      showToast(`${payload.playerName}: ${payload.emoji}`, 'info');
    }
  }

  function updateTurnTimerHUD(game) {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    const timerEl = $('hud-timer');
    const limit = game.rules.turnTimeLimit;
    if (!limit || limit <= 0 || game.phase === 'ROUND_OVER') {
      timerEl.classList.add('hidden');
      return;
    }
    timerEl.classList.remove('hidden');
    const tick = () => {
      const rem = Math.max(0, Math.ceil(limit - (Date.now() - game.turnStartedAt) / 1000));
      timerEl.textContent = `⏱ ${rem}s`;
      timerEl.classList.toggle('timer-urgent', rem <= 5);
    };
    tick();
    timerInterval = setInterval(tick, 500);
  }

  function showToast(msg, tone) {
    const container = $('toast-container');
    const div = document.createElement('div');
    div.className = 'toast ' + (tone || 'info');
    div.textContent = msg;
    container.appendChild(div);
    setTimeout(() => div.remove(), 3600);
  }

  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(successMsg, 'success'),
        () => fallbackCopy(text, successMsg)
      );
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg, 'success');
    } catch (_) {
      showToast('Copy failed — please copy manually: ' + text, 'error');
    }
    ta.remove();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
