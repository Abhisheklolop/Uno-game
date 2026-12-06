/**
 * UNO Show 'Em No Mercy — UI Controller & Card Renderer
 */
(function (global) {
  'use strict';

  const AVATARS = ['😈', '🔥', '🦊', '🐉', '⚡', '👑', '🎭', '🦈', '👾', '💀'];

  const $ = (id) => document.getElementById(id);

  let selectedAvatar = localStorage.getItem('uno_avatar') || AVATARS[0];
  let latestSync = null;
  let lastEventId = null;
  let lastTurnOwner = null;
  let lastChatCount = 0;
  let chatOpen = false;
  let timerInterval = null;

  const Audio = global.UnoNoMercy.Audio;
  const Engine = global.UnoNoMercy.Engine;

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
      // If we're stuck on lobby/game after disconnect, return home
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

    const savedName = localStorage.getItem('uno_name') || '';
    if (savedName) $('input-player-name').value = savedName;

    // Auto-fill room code from ?room=CODE invite URL
    const params = new URLSearchParams(global.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      $('input-room-code').value = urlRoom.toUpperCase();
    }

    bindHomeEvents();
    bindLobbyEvents();
    bindGameEvents();
    bindModalEvents();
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

  function getPlayerProfile() {
    const raw = $('input-player-name').value.trim();
    const name = raw || 'Player_' + Math.floor(100 + Math.random() * 899);
    localStorage.setItem('uno_name', name);
    return { name, avatar: selectedAvatar };
  }

  function bindHomeEvents() {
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

    $('btn-play-solo').addEventListener('click', () => {
      const { name, avatar } = getPlayerProfile();
      Audio.ensureContext();
      roomManager.startLocalRoom(name, avatar);
    });

    $('btn-home-rules').addEventListener('click', () => {
      $('modal-rules').classList.remove('hidden');
    });
  }

  function bindLobbyEvents() {
    $('btn-leave-lobby').addEventListener('click', () => {
      roomManager.destroy();
      latestSync = null;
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
      roomManager.startGame();
    });
  }

  function bindGameEvents() {
    $('btn-leave-game').addEventListener('click', () => {
      roomManager.destroy();
      latestSync = null;
      clearInterval(timerInterval);
      showScreen('home');
    });

    $('btn-draw-pile').addEventListener('click', () => {
      roomManager.sendAction({ type: 'DRAW_CARD' });
      Audio.drawCard();
    });

    $('btn-pass-turn').addEventListener('click', () => {
      roomManager.sendAction({ type: 'PASS_TURN' });
    });

    $('btn-call-uno').addEventListener('click', () => {
      roomManager.sendAction({ type: 'CALL_UNO' });
      Audio.unoShout();
    });

    $('btn-toggle-sound').addEventListener('click', () => {
      Audio.setMuted(!Audio.muted);
      $('btn-toggle-sound').textContent = Audio.muted ? '🔇' : '🔊';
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

    const copyLinkBtn = $('btn-copy-link');
    const copyCodeBtn = $('btn-copy-code');
    const isLocal = mode === 'local';
    copyLinkBtn.classList.toggle('hidden', isLocal);
    copyCodeBtn.classList.toggle('hidden', isLocal);
    $('lobby-hint-text').textContent = isLocal
      ? 'Solo Practice Mode: Add or remove AI bots and test your No Mercy strategy!'
      : 'Share the invite link or room code with friends. Up to 8 players!';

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

    // Sync Rules Controls
    const r = lobby.rules;
    $('rule-mercy-limit').value = String(r.mercyLimit);
    $('rule-draw-until').checked = Boolean(r.drawUntilPlayable);
    $('rule-seven-zero').checked = Boolean(r.sevenZeroRule);
    $('rule-stacking').checked = Boolean(r.stackingRule);
    $('rule-turn-timer').value = String(r.turnTimeLimit || 0);

    // Disable rule editing & start for guests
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

    // HUD
    $('hud-room-badge').textContent = 'ROOM: ' + lobby.roomCode;
    $('hud-mercy-badge').textContent = mercyLimit > 0 ? `💀 Mercy: ${mercyLimit}` : '∞ Classic';

    if (game.lastEvent) {
      const banner = $('event-banner');
      banner.className = 'event-banner ' + (game.lastEvent.tone || 'info');
      $('event-title').textContent = game.lastEvent.title;
      $('event-subtitle').textContent = game.lastEvent.subtitle;

      if (game.lastEvent.id !== lastEventId) {
        lastEventId = game.lastEvent.id;
        if (game.lastEvent.tone === 'danger' && game.lastEvent.title.includes('KNOCKOUT')) {
          Audio.knockout();
        } else if (game.lastEvent.tone === 'danger' && game.pendingDraw > 0) {
          Audio.dangerStack();
        } else if (game.lastEvent.tone === 'win') {
          Audio.win();
        } else {
          Audio.playCard();
        }
      }
    }

    // Notify sound when it becomes your turn
    const isMyTurn = game.phase === 'PLAYING' && game.currentPlayerId === myPlayerId;
    if (isMyTurn && lastTurnOwner !== myPlayerId) {
      Audio.yourTurn();
    }
    lastTurnOwner = game.currentPlayerId;

    // Timer HUD
    updateTurnTimerHUD(game);

    // Opponents
    renderOpponents(game, myPlayerId, isHost);

    // Center Arena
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

    // Draw pile button state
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

    // Pass Turn button (when Draw-1 or after drawing a playable card)
    const canPass = isMyTurn && game.pendingDraw === 0 && game.drawnThisTurn && (!game.rules.drawUntilPlayable || hasPlayable);
    $('btn-pass-turn').classList.toggle('hidden', !canPass);

    // Discard Pile Top Card
    const discardSlot = $('discard-pile-slot');
    discardSlot.innerHTML = '';
    if (game.topCard) {
      discardSlot.appendChild(createCardElement(game.topCard, false, false));
    }

    // Mini log
    const miniLog = $('mini-log');
    miniLog.innerHTML = '';
    const recentLogs = game.logs.slice(-3);
    for (const entry of recentLogs) {
      const div = document.createElement('div');
      div.className = 'mini-log-line ' + (entry.tone || '');
      div.textContent = entry.text;
      miniLog.appendChild(div);
    }

    // My Status & Hand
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

      // UNO Shout Button
      const showUnoBtn = !me.eliminated && me.cardCount <= 2 && !me.calledUno;
      $('btn-call-uno').classList.toggle('hidden', !showUnoBtn);
    }

    // Catch UNO buttons for vulnerable opponents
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
    renderChat(chat);
    renderModals(game, myPlayerId, isHost);
  }

  function renderOpponents(game, myPlayerId, isHost) {
    const row = $('opponents-row');
    row.innerHTML = '';

    // Order opponents starting from seat after me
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
        txt.textContent = mercyLimit > 0 ? `${p.cardCount}/${mercyLimit} cards` : `${p.cardCount} cards`;
        cnt.appendChild(txt);
        if (p.cardCount === 1 && p.calledUno) {
          const uno = document.createElement('span');
          uno.className = 'opp-uno-tag';
          uno.textContent = 'UNO!';
          cnt.appendChild(uno);
        }
      }
      meta.appendChild(cnt);
      chip.appendChild(meta);

      // Host can remove a permanently disconnected human mid-game
      if (isHost && !p.isBot && !p.connected && !p.eliminated) {
        const kick = document.createElement('button');
        kick.className = 'btn btn-sm btn-ghost';
        kick.textContent = '✕';
        kick.title = 'Remove disconnected player';
        kick.addEventListener('click', () => roomManager.removePlayer(p.id));
        chip.appendChild(kick);
      }

      row.appendChild(chip);
    }
  }

  function renderMyHand(game, isMyTurn) {
    const handEl = $('my-hand');
    handEl.innerHTML = '';
    const playableSet = new Set(game.playableCardIds);

    // Sort hand cleanly by color then type/value for easy scanning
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
      const cardEl = createCardElement(card, isMyTurn, canPlay);
      if (isMyTurn && canPlay) {
        cardEl.addEventListener('click', () => {
          roomManager.sendAction({ type: 'PLAY_CARD', cardId: card.id });
        });
      }
      handEl.appendChild(cardEl);
    }
  }

  function createCardElement(card, isMyTurn, isPlayable) {
    const el = document.createElement('div');
    el.className = `uno-card color-${card.color}`;
    if (isMyTurn) {
      el.classList.add(isPlayable ? 'playable' : 'unplayable');
    } else {
      el.classList.add('idle-view');
    }

    const face = document.createElement('div');
    face.className = 'uno-card-face';

    const oval = document.createElement('div');
    oval.className = 'card-oval';
    face.appendChild(oval);

    const pipText = getCardPip(card);
    const tl = document.createElement('span');
    tl.className = 'card-pip tl';
    tl.textContent = pipText;
    face.appendChild(tl);

    const br = document.createElement('span');
    br.className = 'card-pip br';
    br.textContent = pipText;
    face.appendChild(br);

    const center = document.createElement('div');
    center.className = 'card-center';
    center.innerHTML = getCardCenterHtml(card);
    face.appendChild(center);

    el.appendChild(face);
    return el;
  }

  function getCardPip(card) {
    const { CARD_TYPES } = Engine;
    switch (card.type) {
      case CARD_TYPES.NUMBER: return String(card.value);
      case CARD_TYPES.SKIP: return '⊘';
      case CARD_TYPES.REVERSE: return '⇄';
      case CARD_TYPES.SKIP_EVERYONE: return '⊘⊘';
      case CARD_TYPES.DISCARD_ALL: return 'ALL';
      case CARD_TYPES.DRAW_2: return '+2';
      case CARD_TYPES.DRAW_4: return '+4';
      case CARD_TYPES.WILD_REVERSE_DRAW_4: return '⇄+4';
      case CARD_TYPES.WILD_ROULETTE: return '🎰';
      case CARD_TYPES.WILD_DRAW_6: return '+6';
      case CARD_TYPES.WILD_DRAW_10: return '+10';
      default: return '?';
    }
  }

  function getCardCenterHtml(card) {
    const { CARD_TYPES } = Engine;
    switch (card.type) {
      case CARD_TYPES.NUMBER: {
        const underline = card.value === 6 || card.value === 9 ? ' underline' : '';
        const sub = card.value === 7 ? '<span class="card-center-sub">SWAP</span>' : card.value === 0 ? '<span class="card-center-sub">PASS</span>' : '';
        return `<span class="card-center-num${underline}">${card.value}</span>${sub}`;
      }
      case CARD_TYPES.SKIP:
        return `<span class="card-center-icon">⊘</span><span class="card-center-sub">SKIP</span>`;
      case CARD_TYPES.REVERSE:
        return `<span class="card-center-icon">⇄</span><span class="card-center-sub">REVERSE</span>`;
      case CARD_TYPES.SKIP_EVERYONE:
        return `<span class="card-center-icon">⊘⊘</span><span class="card-center-sub">SKIP ALL</span>`;
      case CARD_TYPES.DISCARD_ALL:
        return `<span class="card-center-icon">🃏</span><span class="card-center-sub">DISCARD ALL</span>`;
      case CARD_TYPES.DRAW_2:
        return `<span class="card-center-num">+2</span><span class="card-center-sub">DRAW</span>`;
      case CARD_TYPES.DRAW_4:
        return `<span class="card-center-num">+4</span><span class="card-center-sub">DRAW</span>`;
      case CARD_TYPES.WILD_REVERSE_DRAW_4:
        return `<div class="wild-ring-badge"><span>+4</span></div><span class="card-center-sub">REV +4</span>`;
      case CARD_TYPES.WILD_ROULETTE:
        return `<div class="wild-ring-badge"><span>🎰</span></div><span class="card-center-sub">ROULETTE</span>`;
      case CARD_TYPES.WILD_DRAW_6:
        return `<div class="wild-ring-badge"><span>+6</span></div><span class="card-center-sub">NO MERCY</span>`;
      case CARD_TYPES.WILD_DRAW_10:
        return `<div class="wild-ring-badge"><span>+10</span></div><span class="card-center-sub">BRUTAL</span>`;
      default:
        return '?';
    }
  }

  function renderModals(game, myPlayerId, isHost) {
    // 1. Color Picker (Wild OR Roulette)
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

    // 2. 7-Swap Modal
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

    // 3. Round Over Modal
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

  function renderChat(chat) {
    if (!chat) return;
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
