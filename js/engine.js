/**
 * UNO Show 'Em No Mercy — Core Authoritative Game Engine
 * Pure state machine shared by Host (online P2P) and Local/Solo mode.
 */
(function (global) {
  'use strict';

  const COLORS = ['red', 'blue', 'green', 'yellow'];

  const CARD_TYPES = {
    NUMBER: 'number',
    SKIP: 'skip',
    REVERSE: 'reverse',
    SKIP_EVERYONE: 'skip_everyone',
    DISCARD_ALL: 'discard_all',
    DRAW_2: 'draw_2',
    DRAW_4: 'draw_4',
    WILD_REVERSE_DRAW_4: 'wild_reverse_draw_4',
    WILD_ROULETTE: 'wild_roulette',
    WILD_DRAW_6: 'wild_draw_6',
    WILD_DRAW_10: 'wild_draw_10',
  };

  const DRAW_VALUES = {
    [CARD_TYPES.DRAW_2]: 2,
    [CARD_TYPES.DRAW_4]: 4,
    [CARD_TYPES.WILD_REVERSE_DRAW_4]: 4,
    [CARD_TYPES.WILD_DRAW_6]: 6,
    [CARD_TYPES.WILD_DRAW_10]: 10,
  };

  const DEFAULT_RULES = {
    mercyLimit: 25,        // 0 = disabled, otherwise 20 / 25 / 30
    drawUntilPlayable: true,
    sevenZeroRule: true,
    stackingRule: true,
    unoPenalty: 2,
    turnTimeLimit: 15,     // default 15 seconds per turn (0 = off)
    maxTimeouts: 3,        // 3 chances before player is removed
  };

  let uidCounter = 1;
  function nextCardId() {
    return 'c_' + (uidCounter++);
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function buildDeck() {
    const deck = [];
    for (const color of COLORS) {
      // Numbers 0-9 (2 of each in No Mercy for fast chaotic hands)
      for (let n = 0; n <= 9; n++) {
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.NUMBER, value: n });
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.NUMBER, value: n });
      }
      // Colored Action Cards (2 of each per color, 3 for Draw +2 & Skip)
      for (let i = 0; i < 3; i++) {
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.SKIP, value: null });
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.REVERSE, value: null });
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.DRAW_2, value: null });
      }
      for (let i = 0; i < 2; i++) {
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.SKIP_EVERYONE, value: null });
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.DISCARD_ALL, value: null });
        deck.push({ id: nextCardId(), color, type: CARD_TYPES.DRAW_4, value: null });
      }
    }

    // Brutal Wild Cards
    for (let i = 0; i < 4; i++) {
      deck.push({ id: nextCardId(), color: 'wild', type: CARD_TYPES.WILD_REVERSE_DRAW_4, value: null });
      deck.push({ id: nextCardId(), color: 'wild', type: CARD_TYPES.WILD_ROULETTE, value: null });
      deck.push({ id: nextCardId(), color: 'wild', type: CARD_TYPES.WILD_DRAW_6, value: null });
    }
    // Wild Draw +10 (4 copies for maximum chaos)
    for (let i = 0; i < 4; i++) {
      deck.push({ id: nextCardId(), color: 'wild', type: CARD_TYPES.WILD_DRAW_10, value: null });
    }

    return shuffle(deck);
  }

  function formatCardLabel(card) {
    if (!card) return '';
    switch (card.type) {
      case CARD_TYPES.NUMBER:
        return String(card.value);
      case CARD_TYPES.SKIP:
        return 'Skip';
      case CARD_TYPES.REVERSE:
        return 'Reverse';
      case CARD_TYPES.SKIP_EVERYONE:
        return 'Skip Everyone';
      case CARD_TYPES.DISCARD_ALL:
        return 'Discard All';
      case CARD_TYPES.DRAW_2:
        return '+2';
      case CARD_TYPES.DRAW_4:
        return '+4';
      case CARD_TYPES.WILD_REVERSE_DRAW_4:
        return 'Wild Reverse +4';
      case CARD_TYPES.WILD_ROULETTE:
        return 'Wild Color Roulette';
      case CARD_TYPES.WILD_DRAW_6:
        return 'Wild +6';
      case CARD_TYPES.WILD_DRAW_10:
        return 'Wild +10';
      default:
        return card.type;
    }
  }

  function isDrawCard(card) {
    return Object.prototype.hasOwnProperty.call(DRAW_VALUES, card.type);
  }

  function getDrawValue(card) {
    return DRAW_VALUES[card.type] || 0;
  }

  function getActivePlayers(state) {
    return state.players.filter((p) => !p.eliminated);
  }

  function getPlayerIndex(state, playerId) {
    return state.players.findIndex((p) => p.id === playerId);
  }

  function getNextActiveIndex(state, fromIndex, steps) {
    const n = state.players.length;
    if (n === 0) return -1;
    let idx = fromIndex;
    let moved = 0;
    const stepDir = state.direction;
    let safety = 0;
    while (moved < steps && safety < n * 4) {
      idx = (idx + stepDir + n) % n;
      if (!state.players[idx].eliminated) {
        moved++;
      }
      safety++;
    }
    return idx;
  }

  function ensureDeckHasCards(state) {
    if (state.drawPile.length > 0) return;
    if (state.discardPile.length <= 1) return;
    const top = state.discardPile[state.discardPile.length - 1];
    const rest = state.discardPile.slice(0, -1);
    state.discardPile = [top];
    state.drawPile = shuffle(rest);
    pushLog(state, 'Reshuffled discard pile into draw pile.', 'system');
  }

  function drawOneCardFromPile(state) {
    ensureDeckHasCards(state);
    if (state.drawPile.length === 0) {
      // Emergency fresh deck if players somehow hold everything
      const extra = buildDeck();
      state.drawPile = extra;
      pushLog(state, 'Added a fresh deck because all cards were in hands!', 'system');
    }
    return state.drawPile.pop();
  }

  function pushLog(state, text, tone) {
    state.logs.push({
      id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      text,
      tone: tone || 'info',
      ts: Date.now(),
    });
    if (state.logs.length > 40) {
      state.logs = state.logs.slice(-40);
    }
  }

  function setEventBanner(state, title, subtitle, tone) {
    state.lastEvent = {
      id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title,
      subtitle: subtitle || '',
      tone: tone || 'info',
    };
  }

  function createGameState(lobbyPlayers, customRules) {
    const rules = Object.assign({}, DEFAULT_RULES, customRules || {});
    const deck = buildDeck();

    const players = lobbyPlayers.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar || '😈',
      isBot: Boolean(p.isBot),
      connected: p.isBot ? true : p.connected !== false,
      hand: [],
      eliminated: false,
      eliminationReason: null,
      calledUno: false,
      unoVulnerable: false,
      timeouts: 0,
    }));

    // Deal 7 cards each
    for (let c = 0; c < 7; c++) {
      for (let i = 0; i < players.length; i++) {
        players[i].hand.push(deck.pop());
      }
    }

    // Pick a clean starting number card (no wild/action starter surprises)
    let starterIdx = deck.findIndex((card) => card.type === CARD_TYPES.NUMBER);
    if (starterIdx === -1) starterIdx = deck.length - 1;
    const starterCard = deck.splice(starterIdx, 1)[0];

    const state = {
      roundNumber: 1,
      phase: 'PLAYING', // PLAYING | CHOOSE_COLOR | CHOOSE_SWAP | ROULETTE_PICK | ROUND_OVER
      rules,
      players,
      drawPile: deck,
      discardPile: [starterCard],
      currentColor: starterCard.color === 'wild' ? COLORS[0] : starterCard.color,
      direction: 1, // 1 = clockwise, -1 = counter-clockwise
      currentPlayerIndex: 0,
      pendingDraw: 0,
      minStackValue: 0,
      pendingActorId: null, // Who is choosing color / swap / roulette color
      drawnThisTurn: false,
      winnerId: null,
      winReason: null,
      peakStack: 0,
      knockoutsCount: 0,
      turnStartedAt: Date.now(),
      logs: [],
      lastEvent: null,
    };

    const first = players[0];
    pushLog(state, `Round started! Starting card is ${starterCard.color.toUpperCase()} ${formatCardLabel(starterCard)}.`, 'system');
    setEventBanner(state, 'NO MERCY!', `${first.name} goes first`, 'info');
    return state;
  }

  function getTopCard(state) {
    return state.discardPile[state.discardPile.length - 1];
  }

  function canPlayCard(state, playerId, card) {
    if (state.phase !== 'PLAYING') return false;
    const currentPlayer = state.players[state.currentPlayerIndex];
    if (!currentPlayer || currentPlayer.id !== playerId || currentPlayer.eliminated) {
      return false;
    }

    // If a draw penalty stack is active, ONLY draw cards of >= minStackValue may be stacked
    if (state.pendingDraw > 0) {
      if (!state.rules.stackingRule) return false;
      return isDrawCard(card) && getDrawValue(card) >= state.minStackValue;
    }

    const top = getTopCard(state);
    if (card.color === 'wild') return true;
    if (card.color === state.currentColor) return true;
    if (card.type === CARD_TYPES.NUMBER && top.type === CARD_TYPES.NUMBER && card.value === top.value) {
      return true;
    }
    if (card.type !== CARD_TYPES.NUMBER && card.type === top.type) {
      return true;
    }
    return false;
  }

  function checkMercyKnockout(state, player) {
    const limit = state.rules.mercyLimit;
    if (!limit || limit <= 0) return false;
    if (player.eliminated) return false;
    if (player.hand.length >= limit) {
      player.eliminated = true;
      state.knockoutsCount = (state.knockoutsCount || 0) + 1;
      player.unoVulnerable = false;
      player.calledUno = false;
      player.eliminationReason = `Reached ${player.hand.length} cards (Mercy Limit: ${limit})`;
      // Return eliminated player's cards into draw pile (shuffled)
      const returned = player.hand.splice(0, player.hand.length);
      state.drawPile = shuffle(state.drawPile.concat(returned));
      pushLog(state, `💀 ${player.name} hit ${limit}+ cards and was KNOCKED OUT!`, 'danger');
      setEventBanner(state, 'MERCY KNOCKOUT!', `${player.name} hit ${limit}+ cards and is OUT!`, 'danger');
      return true;
    }
    return false;
  }

  function checkWinConditions(state) {
    // 1. Anyone with 0 cards (and not eliminated) wins
    for (const p of state.players) {
      if (!p.eliminated && p.hand.length === 0) {
        state.phase = 'ROUND_OVER';
        state.winnerId = p.id;
        state.winReason = 'Emptied their hand!';
        pushLog(state, `🏆 ${p.name} emptied their hand and WINS THE ROUND!`, 'win');
        setEventBanner(state, `${p.name} WINS!`, 'Emptied their hand — Zero Mercy!', 'win');
        return true;
      }
    }

    // 2. Last player standing wins
    const active = getActivePlayers(state);
    if (active.length === 1) {
      const survivor = active[0];
      state.phase = 'ROUND_OVER';
      state.winnerId = survivor.id;
      state.winReason = 'Last player standing (Mercy Rule)!';
      pushLog(state, `🏆 ${survivor.name} is the LAST PLAYER STANDING and WINS!`, 'win');
      setEventBanner(state, `${survivor.name} WINS!`, 'Last survivor standing!', 'win');
      return true;
    }

    return false;
  }

  function advanceTurn(state, steps) {
    const nextIdx = getNextActiveIndex(state, state.currentPlayerIndex, steps);
    state.currentPlayerIndex = nextIdx;
    state.drawnThisTurn = false;
    state.turnStartedAt = Date.now();
  }

  function resolveCardEffectAfterColor(state, player, card, chosenColor) {
    const activeCount = getActivePlayers(state).length;
    if (chosenColor && COLORS.includes(chosenColor)) {
      state.currentColor = chosenColor;
    } else if (card.color !== 'wild') {
      state.currentColor = card.color;
    }

    // Clear UNO vulnerable if player now has != 1 card, or mark vulnerable if 1 card
    updateUnoStateAfterPlay(player);

    // Did this card win immediately?
    if (checkWinConditions(state)) return;

    const pName = player.name;

    switch (card.type) {
      case CARD_TYPES.NUMBER: {
        if (state.rules.sevenZeroRule && card.value === 7 && activeCount >= 2) {
          state.phase = 'CHOOSE_SWAP';
          state.pendingActorId = player.id;
          setEventBanner(state, 'LUCKY 7 SWAP!', `${pName} must pick a player to swap hands with`, 'warn');
          return;
        }
        if (state.rules.sevenZeroRule && card.value === 0 && activeCount >= 2) {
          rotateAllHands(state);
          pushLog(state, `🔄 ${pName} played 0! Everyone passed their hands!`, 'warn');
          setEventBanner(state, 'ZERO ROTATION!', 'Everyone passed their entire hand!', 'warn');
          // Check if anyone got 0 or 25+ somehow (normally unchanged counts, just safety)
          if (checkWinConditions(state)) return;
          advanceTurn(state, 1);
          return;
        }
        advanceTurn(state, 1);
        return;
      }

      case CARD_TYPES.SKIP: {
        const skippedIdx = getNextActiveIndex(state, state.currentPlayerIndex, 1);
        const skipped = state.players[skippedIdx];
        pushLog(state, `🚫 ${pName} skipped ${skipped.name}!`, 'info');
        setEventBanner(state, 'SKIPPED!', `${skipped.name} loses their turn`, 'info');
        advanceTurn(state, 2);
        return;
      }

      case CARD_TYPES.SKIP_EVERYONE: {
        pushLog(state, `⚡ ${pName} played SKIP EVERYONE and goes again!`, 'warn');
        setEventBanner(state, 'SKIP EVERYONE!', `${pName} plays again immediately!`, 'warn');
        // Keep currentPlayerIndex on same player
        state.drawnThisTurn = false;
        state.turnStartedAt = Date.now();
        return;
      }

      case CARD_TYPES.REVERSE: {
        if (activeCount === 2) {
          // Official 2-player rule: Reverse acts like Skip
          pushLog(state, `🔁 ${pName} reversed (acts as Skip in 2P) and goes again!`, 'info');
          setEventBanner(state, 'REVERSE = SKIP!', `${pName} takes another turn!`, 'info');
          state.drawnThisTurn = false;
          state.turnStartedAt = Date.now();
        } else {
          state.direction *= -1;
          pushLog(state, `🔁 ${pName} reversed direction!`, 'info');
          setEventBanner(state, 'REVERSED!', `Play now goes ${state.direction === 1 ? 'Clockwise ↻' : 'Counter-Clockwise ↺'}`, 'info');
          advanceTurn(state, 1);
        }
        return;
      }

      case CARD_TYPES.DISCARD_ALL: {
        const targetColor = card.color;
        const matching = [];
        const remaining = [];
        for (const c of player.hand) {
          if (c.color === targetColor) matching.push(c);
          else remaining.push(c);
        }
        player.hand = remaining;
        // Put extra discarded cards under top Discard All card so Discard All stays visible on top
        const top = state.discardPile.pop();
        state.discardPile.push(...matching, top);
        updateUnoStateAfterPlay(player);

        pushLog(state, `💥 ${pName} played Discard All (${targetColor.toUpperCase()}) and dumped ${matching.length} extra card(s)!`, 'warn');
        setEventBanner(state, 'DISCARD ALL!', `${pName} dumped ${matching.length + 1} ${targetColor.toUpperCase()} cards!`, 'warn');

        if (checkWinConditions(state)) return;
        advanceTurn(state, 1);
        return;
      }

      case CARD_TYPES.DRAW_2:
      case CARD_TYPES.DRAW_4:
      case CARD_TYPES.WILD_DRAW_6:
      case CARD_TYPES.WILD_DRAW_10: {
        const addVal = getDrawValue(card);
        state.pendingDraw += addVal;
        state.peakStack = Math.max(state.peakStack || 0, state.pendingDraw);
        state.minStackValue = addVal;
        const nextIdx = getNextActiveIndex(state, state.currentPlayerIndex, 1);
        const victim = state.players[nextIdx];
        const colorTag = card.color === 'wild' ? ` → ${state.currentColor.toUpperCase()}` : '';
        pushLog(state, `💣 ${pName} played ${formatCardLabel(card)}${colorTag}! Stack is at +${state.pendingDraw} for ${victim.name}!`, 'danger');
        setEventBanner(state, `+${state.pendingDraw} INCOMING!`, `${victim.name} must stack +${addVal} or higher, or draw ${state.pendingDraw}!`, 'danger');
        advanceTurn(state, 1);
        return;
      }

      case CARD_TYPES.WILD_REVERSE_DRAW_4: {
        const addVal = 4;
        state.pendingDraw += addVal;
        state.peakStack = Math.max(state.peakStack || 0, state.pendingDraw);
        state.minStackValue = addVal;
        if (activeCount === 2) {
          // In 2-player, Reverse acts as Skip so opponent gets targeted with +4
          const oppIdx = getNextActiveIndex(state, state.currentPlayerIndex, 1);
          const opp = state.players[oppIdx];
          pushLog(state, `🔁💣 ${pName} played Wild Reverse +4 → ${state.currentColor.toUpperCase()}! ${opp.name} faces +${state.pendingDraw}!`, 'danger');
          setEventBanner(state, `REVERSE +${state.pendingDraw}!`, `${opp.name} must stack +4/+6/+10 or draw ${state.pendingDraw}!`, 'danger');
          advanceTurn(state, 1);
        } else {
          state.direction *= -1;
          const victimIdx = getNextActiveIndex(state, state.currentPlayerIndex, 1);
          const victim = state.players[victimIdx];
          pushLog(state, `🔁💣 ${pName} reversed with +4 → ${state.currentColor.toUpperCase()}! ${victim.name} faces +${state.pendingDraw}!`, 'danger');
          setEventBanner(state, `REVERSED +${state.pendingDraw}!`, `${victim.name} must stack +4/+6/+10 or draw ${state.pendingDraw}!`, 'danger');
          advanceTurn(state, 1);
        }
        return;
      }

      case CARD_TYPES.WILD_ROULETTE: {
        // Next active player chooses a color and draws until they get that color
        const victimIdx = getNextActiveIndex(state, state.currentPlayerIndex, 1);
        const victim = state.players[victimIdx];
        state.currentPlayerIndex = victimIdx;
        state.phase = 'ROULETTE_PICK';
        state.pendingActorId = victim.id;
        state.drawnThisTurn = false;
        state.turnStartedAt = Date.now();
        pushLog(state, `🎰 ${pName} played WILD COLOR ROULETTE! ${victim.name} must pick a color and draw until they hit it!`, 'danger');
        setEventBanner(state, 'COLOR ROULETTE!', `${victim.name}: Pick a color to spin & draw!`, 'danger');
        return;
      }

      default:
        advanceTurn(state, 1);
    }
  }

  function updateUnoStateAfterPlay(player) {
    if (player.hand.length === 1) {
      if (!player.calledUno) {
        player.unoVulnerable = true;
      }
    } else {
      player.calledUno = false;
      player.unoVulnerable = false;
    }
  }

  function rotateAllHands(state) {
    const activeIndices = [];
    for (let i = 0; i < state.players.length; i++) {
      if (!state.players[i].eliminated) activeIndices.push(i);
    }
    if (activeIndices.length < 2) return;

    const handsSnapshot = activeIndices.map((idx) => state.players[idx].hand);
    const len = activeIndices.length;
    for (let i = 0; i < len; i++) {
      // If direction === 1 (CW), player i gives to (i + 1) % len, so player (i+1) receives i's hand
      const receiverPos = state.direction === 1 ? (i + 1) % len : (i - 1 + len) % len;
      const receiverPlayer = state.players[activeIndices[receiverPos]];
      receiverPlayer.hand = handsSnapshot[i];
      receiverPlayer.calledUno = receiverPlayer.hand.length === 1;
      receiverPlayer.unoVulnerable = false;
    }
  }

  // --- Public Action Handlers ---

  function playCard(state, playerId, cardId) {
    if (state.phase !== 'PLAYING') {
      return { ok: false, error: 'Cannot play a card right now.' };
    }
    const playerIdx = getPlayerIndex(state, playerId);
    if (playerIdx !== state.currentPlayerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }
    const player = state.players[playerIdx];
    const cardIdx = player.hand.findIndex((c) => c.id === cardId);
    if (cardIdx === -1) {
      return { ok: false, error: 'Card not in hand.' };
    }
    const card = player.hand[cardIdx];
    if (!canPlayCard(state, playerId, card)) {
      return { ok: false, error: 'Card cannot be played on the current pile.' };
    }

    // Remove card from hand & push to discard
    player.hand.splice(cardIdx, 1);
    state.discardPile.push(card);

    // If this was the player's last card, win immediately (even for Wilds or 7s!)
    if (player.hand.length === 0) {
      if (card.color !== 'wild') state.currentColor = card.color;
      updateUnoStateAfterPlay(player);
      checkWinConditions(state);
      return { ok: true };
    }

    // Wild cards that require the player to pick a color (except Wild Color Roulette, where victim picks)
    if (
      card.color === 'wild' &&
      card.type !== CARD_TYPES.WILD_ROULETTE
    ) {
      state.phase = 'CHOOSE_COLOR';
      state.pendingActorId = player.id;
      updateUnoStateAfterPlay(player);
      setEventBanner(state, 'PICK A COLOR', `${player.name} is choosing the next color...`, 'info');
      return { ok: true };
    }

    if (card.type !== CARD_TYPES.DISCARD_ALL && !isDrawCard(card)) {
      pushLog(state, `${player.name} played ${card.color === 'wild' ? '' : card.color.toUpperCase() + ' '}${formatCardLabel(card)}.`, 'info');
    }

    resolveCardEffectAfterColor(state, player, card, card.color === 'wild' ? null : card.color);
    return { ok: true };
  }

  function chooseColor(state, playerId, color) {
    if (state.phase !== 'CHOOSE_COLOR' || state.pendingActorId !== playerId) {
      return { ok: false, error: 'Not waiting for your color choice.' };
    }
    if (!COLORS.includes(color)) {
      return { ok: false, error: 'Invalid color.' };
    }
    const player = state.players.find((p) => p.id === playerId);
    const topCard = getTopCard(state);
    state.phase = 'PLAYING';
    state.pendingActorId = null;
    resolveCardEffectAfterColor(state, player, topCard, color);
    return { ok: true };
  }

  function chooseSwapTarget(state, playerId, targetId) {
    if (state.phase !== 'CHOOSE_SWAP' || state.pendingActorId !== playerId) {
      return { ok: false, error: 'Not waiting for a hand swap target.' };
    }
    const actor = state.players.find((p) => p.id === playerId);
    const target = state.players.find((p) => p.id === targetId && !p.eliminated && p.id !== playerId);
    if (!actor || !target) {
      return { ok: false, error: 'Invalid swap target.' };
    }

    const tempHand = actor.hand;
    actor.hand = target.hand;
    target.hand = tempHand;

    actor.calledUno = actor.hand.length === 1;
    actor.unoVulnerable = false;
    target.calledUno = target.hand.length === 1;
    target.unoVulnerable = false;

    state.phase = 'PLAYING';
    state.pendingActorId = null;

    pushLog(state, `🤝 ${actor.name} swapped hands with ${target.name}!`, 'warn');
    setEventBanner(state, 'HANDS SWAPPED!', `${actor.name} ⇄ ${target.name}`, 'warn');

    if (checkWinConditions(state)) return { ok: true };
    advanceTurn(state, 1);
    return { ok: true };
  }

  function resolveRouletteColor(state, playerId, chosenColor) {
    if (state.phase !== 'ROULETTE_PICK' || state.pendingActorId !== playerId) {
      return { ok: false, error: 'Not waiting for your roulette color.' };
    }
    if (!COLORS.includes(chosenColor)) {
      return { ok: false, error: 'Invalid color.' };
    }
    const victim = state.players.find((p) => p.id === playerId);
    state.currentColor = chosenColor;
    state.phase = 'PLAYING';
    state.pendingActorId = null;

    const drawnCards = [];
    let safety = 0;
    let knockedOut = false;

    while (safety < 60) {
      safety++;
      const card = drawOneCardFromPile(state);
      victim.hand.push(card);
      drawnCards.push(card);
      victim.calledUno = false;
      victim.unoVulnerable = false;

      if (checkMercyKnockout(state, victim)) {
        knockedOut = true;
        break;
      }
      if (card.color === chosenColor) {
        break;
      }
    }

    if (!knockedOut) {
      pushLog(
        state,
        `🎰 ${victim.name} picked ${chosenColor.toUpperCase()} and drew ${drawnCards.length} card(s)!`,
        'danger'
      );
      setEventBanner(
        state,
        `ROULETTE: +${drawnCards.length} CARDS!`,
        `${victim.name} picked ${chosenColor.toUpperCase()} and drew ${drawnCards.length} card(s)!`,
        'danger'
      );
    }

    if (checkWinConditions(state)) {
      return { ok: true, drawnCount: drawnCards.length };
    }

    advanceTurn(state, 1);
    return { ok: true, drawnCount: drawnCards.length };
  }

  function drawCard(state, playerId) {
    if (state.phase !== 'PLAYING') {
      return { ok: false, error: 'Cannot draw right now.' };
    }
    const playerIdx = getPlayerIndex(state, playerId);
    if (playerIdx !== state.currentPlayerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }
    const player = state.players[playerIdx];

    // Case 1: Taking an active Draw Stack penalty!
    if (state.pendingDraw > 0) {
      const count = state.pendingDraw;
      state.pendingDraw = 0;
      state.minStackValue = 0;

      for (let i = 0; i < count; i++) {
        player.hand.push(drawOneCardFromPile(state));
        player.calledUno = false;
        player.unoVulnerable = false;
        if (checkMercyKnockout(state, player)) {
          break;
        }
      }

      if (!player.eliminated) {
        pushLog(state, `💥 ${player.name} couldn't stack and drew ${count} cards!`, 'danger');
        setEventBanner(state, `TOOK +${count}!`, `${player.name} drew ${count} cards`, 'danger');
      }

      if (checkWinConditions(state)) return { ok: true };
      advanceTurn(state, 1);
      return { ok: true };
    }

    // Case 2: Normal turn draw
    if (!state.rules.drawUntilPlayable && state.drawnThisTurn) {
      return { ok: false, error: 'You already drew a card this turn.' };
    }

    const card = drawOneCardFromPile(state);
    player.hand.push(card);
    player.calledUno = false;
    player.unoVulnerable = false;
    state.drawnThisTurn = true;

    if (checkMercyKnockout(state, player)) {
      if (checkWinConditions(state)) return { ok: true };
      advanceTurn(state, 1);
      return { ok: true, knockedOut: true };
    }

    const playableNow = canPlayCard(state, playerId, card);
    if (!state.rules.drawUntilPlayable) {
      if (!playableNow) {
        pushLog(state, `${player.name} drew 1 card and passed.`, 'info');
        advanceTurn(state, 1);
        return { ok: true, autoPassed: true };
      }
      pushLog(state, `${player.name} drew a playable card!`, 'info');
      return { ok: true, drewPlayable: true };
    }

    // Draw Until Playable: keep drawing one-by-one until playable (user clicks Draw again, or sees it's playable!)
    if (playableNow) {
      pushLog(state, `${player.name} drew until hitting a playable card!`, 'info');
    }
    return { ok: true, drewPlayable: playableNow };
  }

  function drawUntilPlayableAction(state, playerId) {
    if (state.phase !== 'PLAYING') return { ok: false, error: 'Cannot draw right now.' };
    const playerIdx = getPlayerIndex(state, playerId);
    if (playerIdx !== state.currentPlayerIndex) return { ok: false, error: 'Not your turn.' };
    if (state.pendingDraw > 0) return drawCard(state, playerId);
    if (!state.rules.drawUntilPlayable) return drawCard(state, playerId);

    const player = state.players[playerIdx];
    let drew = 0;
    while (drew < 30) {
      const card = drawOneCardFromPile(state);
      player.hand.push(card);
      player.calledUno = false;
      player.unoVulnerable = false;
      state.drawnThisTurn = true;
      drew++;

      if (checkMercyKnockout(state, player)) {
        if (checkWinConditions(state)) return { ok: true, knockedOut: true };
        advanceTurn(state, 1);
        return { ok: true, knockedOut: true };
      }

      if (canPlayCard(state, playerId, card)) {
        pushLog(state, `${player.name} drew ${drew} card(s) to find a playable card!`, 'info');
        return { ok: true, drewPlayable: true, drewCount: drew };
      }
    }
    return { ok: true };
  }

  function passTurn(state, playerId) {
    if (state.phase !== 'PLAYING') return { ok: false, error: 'Invalid phase.' };
    const playerIdx = getPlayerIndex(state, playerId);
    if (playerIdx !== state.currentPlayerIndex) return { ok: false, error: 'Not your turn.' };
    if (state.pendingDraw > 0) return { ok: false, error: 'You must draw the penalty or stack!' };
    if (!state.drawnThisTurn) return { ok: false, error: 'Draw a card first.' };
    if (state.rules.drawUntilPlayable) {
      // Only allow pass if player somehow drew and actually has a playable card and prefers passing?
      // Official rule: once you draw a playable card, you may play it or pass.
      const player = state.players[playerIdx];
      const hasPlayable = player.hand.some((c) => canPlayCard(state, playerId, c));
      if (!hasPlayable) {
        return { ok: false, error: 'Keep drawing until you find a playable card!' };
      }
    }
    const player = state.players[playerIdx];
    pushLog(state, `${player.name} passed their turn.`, 'info');
    advanceTurn(state, 1);
    return { ok: true };
  }

  function callUno(state, playerId) {
    const player = state.players.find((p) => p.id === playerId && !p.eliminated);
    if (!player) return { ok: false, error: 'Player not active.' };
    // Allow calling UNO when holding 1 or 2 cards (pre-calling before playing 2->1!)
    if (player.hand.length > 2) {
      return { ok: false, error: 'You can only call UNO when you have 1 or 2 cards!' };
    }
    if (player.calledUno && !player.unoVulnerable) {
      return { ok: false, error: 'Already called UNO!' };
    }
    player.calledUno = true;
    player.unoVulnerable = false;
    pushLog(state, `🔥 ${player.name} shouted UNO!`, 'warn');
    setEventBanner(state, 'UNO!!', `${player.name} is down to ${player.hand.length} card${player.hand.length === 1 ? '' : 's'}!`, 'warn');
    return { ok: true };
  }

  function catchUno(state, catcherId, targetId) {
    const catcher = state.players.find((p) => p.id === catcherId && !p.eliminated);
    const target = state.players.find((p) => p.id === targetId && !p.eliminated);
    if (!catcher || !target || catcher.id === target.id) {
      return { ok: false, error: 'Invalid catch target.' };
    }
    if (!target.unoVulnerable || target.hand.length !== 1) {
      return { ok: false, error: `${target.name} is not catchable.` };
    }
    target.unoVulnerable = false;
    target.calledUno = false;
    const penalty = state.rules.unoPenalty || 2;
    for (let i = 0; i < penalty; i++) {
      target.hand.push(drawOneCardFromPile(state));
      checkMercyKnockout(state, target);
    }
    pushLog(state, `🚨 ${catcher.name} CAUGHT ${target.name} not saying UNO! (+${penalty} cards)`, 'danger');
    setEventBanner(state, 'CAUGHT!', `${catcher.name} caught ${target.name}! +${penalty} penalty cards!`, 'danger');
    checkWinConditions(state);
    return { ok: true };
  }

  function eliminateDisconnectedPlayer(state, playerId, reason) {
    const idx = getPlayerIndex(state, playerId);
    if (idx === -1) return 0;
    const player = state.players[idx];
    if (player.eliminated) return 0;
    player.eliminated = true;
    player.connected = false;
    player.eliminationReason = reason || 'Left the match';
    const returned = player.hand.splice(0, player.hand.length);
    const returnedCount = returned.length;
    state.drawPile = shuffle(state.drawPile.concat(returned));
    pushLog(
      state,
      `🚪 ${player.name} left the game — ${returnedCount} card(s) returned to the deck.`,
      'warn'
    );
    setEventBanner(
      state,
      `${player.name} LEFT`,
      `${returnedCount} card${returnedCount === 1 ? '' : 's'} returned to the deck`,
      'leave'
    );

    if (checkWinConditions(state)) return returnedCount;

    if (state.pendingActorId === playerId) {
      state.phase = 'PLAYING';
      state.pendingActorId = null;
      if (state.currentPlayerIndex === idx) {
        advanceTurn(state, 1);
      }
    } else if (state.currentPlayerIndex === idx) {
      state.pendingDraw = 0;
      state.minStackValue = 0;
      advanceTurn(state, 1);
    }
    return returnedCount;
  }

  function pickMostCommonColor(hand) {
    const counts = { red: 0, blue: 0, green: 0, yellow: 0 };
    for (const c of hand) {
      if (counts[c.color] !== undefined) counts[c.color]++;
    }
    return COLORS.slice().sort((a, b) => counts[b] - counts[a])[0];
  }

  function handleTurnTimeout(state) {
    if (!state || state.phase === 'ROUND_OVER') return null;

    let actorId = null;
    if (['CHOOSE_COLOR', 'CHOOSE_SWAP', 'ROULETTE_PICK'].includes(state.phase)) {
      actorId = state.pendingActorId;
    } else if (state.phase === 'PLAYING') {
      const curr = state.players[state.currentPlayerIndex];
      actorId = curr ? curr.id : null;
    }
    if (!actorId) return null;

    const actor = state.players.find((p) => p.id === actorId);
    if (!actor || actor.eliminated || actor.isBot) return null;

    const maxStrikes = state.rules.maxTimeouts || 3;
    actor.timeouts = (actor.timeouts || 0) + 1;

    // On 3rd missed turn (0 chances left), remove player and return their cards
    if (actor.timeouts >= maxStrikes) {
      const returnedCount = eliminateDisconnectedPlayer(
        state,
        actor.id,
        `Used all ${maxStrikes} chances (Timeout)`
      );
      pushLog(
        state,
        `⏱💀 ${actor.name} missed ${maxStrikes} turns and is OUT! (${returnedCount} card(s) returned to deck)`,
        'danger'
      );
      setEventBanner(
        state,
        `OUT OF CHANCES (${maxStrikes}/${maxStrikes})`,
        `${actor.name} removed — ${returnedCount} card(s) returned to deck`,
        'leave'
      );
      return {
        playerId: actor.id,
        playerName: actor.name,
        removed: true,
        strikes: actor.timeouts,
        maxStrikes,
        returnedCount,
      };
    }

    const chancesLeft = maxStrikes - actor.timeouts;
    let actionNote = 'auto-played';

    if (state.phase === 'CHOOSE_COLOR') {
      const color = pickMostCommonColor(actor.hand);
      chooseColor(state, actor.id, color);
      actionNote = `picked ${color.toUpperCase()}`;
    } else if (state.phase === 'ROULETTE_PICK') {
      const color = COLORS[Math.floor(Math.random() * COLORS.length)];
      resolveRouletteColor(state, actor.id, color);
      actionNote = `spun ${color.toUpperCase()}`;
    } else if (state.phase === 'CHOOSE_SWAP') {
      const opps = state.players.filter((p) => !p.eliminated && p.id !== actor.id);
      if (opps.length > 0) {
        opps.sort((a, b) => a.hand.length - b.hand.length);
        chooseSwapTarget(state, actor.id, opps[0].id);
        actionNote = `swapped with ${opps[0].name}`;
      }
    } else if (state.phase === 'PLAYING') {
      const playable = actor.hand.filter((c) => canPlayCard(state, actor.id, c));
      if (playable.length > 0) {
        const chosen = playable[Math.floor(Math.random() * playable.length)];
        playCard(state, actor.id, chosen.id);
        actionNote = `threw ${formatCardLabel(chosen)}`;
        // Auto-resolve follow-up modal if timed-out card requires color/swap
        if (state.phase === 'CHOOSE_COLOR' && state.pendingActorId === actor.id) {
          chooseColor(state, actor.id, pickMostCommonColor(actor.hand));
        } else if (state.phase === 'CHOOSE_SWAP' && state.pendingActorId === actor.id) {
          const opps = state.players.filter((p) => !p.eliminated && p.id !== actor.id);
          if (opps.length > 0) {
            opps.sort((a, b) => a.hand.length - b.hand.length);
            chooseSwapTarget(state, actor.id, opps[0].id);
          }
        }
      } else {
        // No playable card: take penalty or draw 1 card and force turn forward
        const hadPenalty = state.pendingDraw > 0;
        drawCard(state, actor.id);
        actionNote = hadPenalty ? 'took draw penalty' : 'drew & passed';
        if (
          state.phase === 'PLAYING' &&
          !actor.eliminated &&
          state.players[state.currentPlayerIndex]?.id === actor.id
        ) {
          const newlyPlayable = actor.hand.find((c) => canPlayCard(state, actor.id, c));
          if (newlyPlayable) {
            playCard(state, actor.id, newlyPlayable.id);
            actionNote = `drew & threw ${formatCardLabel(newlyPlayable)}`;
            if (state.phase === 'CHOOSE_COLOR' && state.pendingActorId === actor.id) {
              chooseColor(state, actor.id, pickMostCommonColor(actor.hand));
            } else if (state.phase === 'CHOOSE_SWAP' && state.pendingActorId === actor.id) {
              const opps = state.players.filter((p) => !p.eliminated && p.id !== actor.id);
              if (opps.length > 0) chooseSwapTarget(state, actor.id, opps[0].id);
            }
          } else {
            advanceTurn(state, 1);
          }
        }
      }
    }

    if (state.phase !== 'ROUND_OVER') {
      pushLog(
        state,
        `⏱ ${actor.name} missed 15s turn (${actor.timeouts}/${maxStrikes}) — ${actionNote} (${chancesLeft} chance${chancesLeft === 1 ? '' : 's'} left).`,
        'warn'
      );
      setEventBanner(
        state,
        `TIMEOUT ${actor.timeouts}/${maxStrikes}`,
        `${actor.name} ${actionNote} • ${chancesLeft} chance${chancesLeft === 1 ? '' : 's'} left`,
        'warn'
      );
    }

    return {
      playerId: actor.id,
      playerName: actor.name,
      removed: false,
      strikes: actor.timeouts,
      maxStrikes,
      chancesLeft,
      actionNote,
    };
  }

  /**
   * Produces a sanitized state view for a specific player (never leaks opponents' hands).
   */
  function getPlayerView(state, viewerId) {
    const viewer = state.players.find((p) => p.id === viewerId);
    const topCard = getTopCard(state);
    const currentPlayer = state.players[state.currentPlayerIndex];

    const playableCardIds = [];
    if (viewer && state.phase === 'PLAYING' && currentPlayer && currentPlayer.id === viewerId) {
      for (const card of viewer.hand) {
        if (canPlayCard(state, viewerId, card)) {
          playableCardIds.push(card.id);
        }
      }
    }

    return {
      roundNumber: state.roundNumber,
      phase: state.phase,
      rules: state.rules,
      currentColor: state.currentColor,
      direction: state.direction,
      currentPlayerId: currentPlayer ? currentPlayer.id : null,
      pendingDraw: state.pendingDraw,
      minStackValue: state.minStackValue,
      pendingActorId: state.pendingActorId,
      drawnThisTurn: state.drawnThisTurn,
      topCard,
      drawPileCount: state.drawPile.length,
      discardPileCount: state.discardPile.length,
      winnerId: state.winnerId,
      winReason: state.winReason,
      peakStack: state.peakStack || 0,
      knockoutsCount: state.knockoutsCount || 0,
      turnStartedAt: state.turnStartedAt,
      logs: state.logs.slice(-20),
      lastEvent: state.lastEvent,
      myHand: viewer ? viewer.hand.slice() : [],
      playableCardIds,
      players: state.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        connected: p.connected,
        cardCount: p.hand.length,
        eliminated: p.eliminated,
        eliminationReason: p.eliminationReason,
        calledUno: p.calledUno,
        unoVulnerable: p.unoVulnerable,
        timeouts: p.timeouts || 0,
      })),
    };
  }

  global.UnoNoMercy = global.UnoNoMercy || {};
  global.UnoNoMercy.Engine = {
    COLORS,
    CARD_TYPES,
    DRAW_VALUES,
    DEFAULT_RULES,
    createGameState,
    canPlayCard,
    playCard,
    chooseColor,
    chooseSwapTarget,
    resolveRouletteColor,
    drawCard,
    drawUntilPlayableAction,
    passTurn,
    callUno,
    catchUno,
    eliminateDisconnectedPlayer,
    handleTurnTimeout,
    getPlayerView,
    formatCardLabel,
    isDrawCard,
    getDrawValue,
  };
})(window);
