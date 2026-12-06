/**
 * UNO Show 'Em No Mercy — Smart AI Bot Decision Maker
 */
(function (global) {
  'use strict';

  function pickBestColor(hand) {
    const counts = { red: 0, blue: 0, green: 0, yellow: 0 };
    for (const c of hand) {
      if (counts[c.color] !== undefined) {
        counts[c.color]++;
      }
    }
    let best = 'red';
    let bestCount = -1;
    for (const color of Object.keys(counts)) {
      if (counts[color] > bestCount) {
        bestCount = counts[color];
        best = color;
      }
    }
    return best;
  }

  function pickSwapTarget(state, botId) {
    const opponents = state.players.filter((p) => !p.eliminated && p.id !== botId);
    if (opponents.length === 0) return null;
    // Pick the opponent with the FEWEST cards!
    opponents.sort((a, b) => a.hand.length - b.hand.length);
    return opponents[0].id;
  }

  function chooseBotAction(state, botId) {
    const Engine = global.UnoNoMercy.Engine;
    const { CARD_TYPES } = Engine;
    const bot = state.players.find((p) => p.id === botId);
    if (!bot || bot.eliminated) return null;

    if (state.phase === 'CHOOSE_COLOR' && state.pendingActorId === botId) {
      return { type: 'CHOOSE_COLOR', color: pickBestColor(bot.hand) };
    }

    if (state.phase === 'CHOOSE_SWAP' && state.pendingActorId === botId) {
      const targetId = pickSwapTarget(state, botId);
      if (targetId) return { type: 'CHOOSE_SWAP', targetId };
    }

    if (state.phase === 'ROULETTE_PICK' && state.pendingActorId === botId) {
      // Pick the color bot has the LEAST of? Wait: roulette draws from deck until that color appears,
      // so picking a color with plenty in the deck (not in bot's hand) is actually smarter—or random!
      const counts = { red: 0, blue: 0, green: 0, yellow: 0 };
      for (const c of bot.hand) {
        if (counts[c.color] !== undefined) counts[c.color]++;
      }
      const colors = ['red', 'blue', 'green', 'yellow'].sort((a, b) => counts[a] - counts[b]);
      return { type: 'ROULETTE_PICK', color: colors[0] };
    }

    if (state.phase !== 'PLAYING') return null;
    const current = state.players[state.currentPlayerIndex];
    if (!current || current.id !== botId) return null;

    // Opportunity to catch someone who forgot UNO
    const catchable = state.players.find(
      (p) => !p.eliminated && p.id !== botId && p.unoVulnerable && p.hand.length === 1
    );
    if (catchable && Math.random() < 0.65) {
      return { type: 'CATCH_UNO', targetId: catchable.id };
    }

    const playable = bot.hand.filter((c) => Engine.canPlayCard(state, botId, c));
    if (playable.length === 0) {
      return { type: 'DRAW_CARD' };
    }

    // Score each playable card
    const activePlayers = state.players.filter((p) => !p.eliminated);
    const minOpponentCards = Math.min(
      ...activePlayers.filter((p) => p.id !== botId).map((p) => p.hand.length),
      99
    );
    const maxOpponentCards = Math.max(
      ...activePlayers.filter((p) => p.id !== botId).map((p) => p.hand.length),
      0
    );

    let bestCard = playable[0];
    let bestScore = -999;

    for (const card of playable) {
      let score = 0;

      // Prefer Discard All when holding multiple of that color
      if (card.type === CARD_TYPES.DISCARD_ALL) {
        const sameColorCount = bot.hand.filter((c) => c.color === card.color).length;
        score += sameColorCount * 22;
      }

      // If an opponent is close to winning (1-2 cards), unleash heavy draw/skip cards!
      if (Engine.isDrawCard(card)) {
        const dv = Engine.getDrawValue(card);
        if (state.pendingDraw > 0) {
          score += 50 + dv * 2; // Stack aggressively!
        } else if (minOpponentCards <= 2) {
          score += 40 + dv * 3;
        } else {
          score += dv * 1.5;
        }
      }

      if (card.type === CARD_TYPES.SKIP_EVERYONE) {
        score += 30;
      } else if (card.type === CARD_TYPES.SKIP || card.type === CARD_TYPES.REVERSE) {
        score += minOpponentCards <= 2 ? 28 : 14;
      } else if (card.type === CARD_TYPES.WILD_ROULETTE) {
        score += minOpponentCards <= 3 ? 32 : 12;
      }

      // Lucky 7: great when bot has MORE cards than an opponent, terrible if bot has 2 cards and everyone has 10!
      if (state.rules.sevenZeroRule && card.type === CARD_TYPES.NUMBER && card.value === 7) {
        if (bot.hand.length - minOpponentCards >= 3) {
          score += 35;
        } else if (bot.hand.length <= 2 && minOpponentCards > 3 && bot.hand.length > 1) {
          score -= 40;
        } else {
          score += 6;
        }
      }

      // Avoid saving Wilds too long if holding big hand, save slightly if small hand
      if (card.color === 'wild') {
        score -= 4;
      } else {
        // Prefer playing colors we have more of
        const colorCount = bot.hand.filter((c) => c.color === card.color).length;
        score += colorCount * 2;
      }

      // Small randomness so bots feel lively
      score += Math.random() * 4;

      if (score > bestScore) {
        bestScore = score;
        bestCard = card;
      }
    }

    // Auto-call UNO ~85% of the time when playing down to 1 card
    const shouldCallUno = bot.hand.length === 2 && !bot.calledUno && Math.random() < 0.85;
    return { type: 'PLAY_CARD', cardId: bestCard.id, shouldCallUno };
  }

  global.UnoNoMercy = global.UnoNoMercy || {};
  global.UnoNoMercy.Bot = {
    chooseBotAction,
  };
})(window);
