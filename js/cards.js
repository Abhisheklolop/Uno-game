/**
 * UNO Show 'Em No Mercy — Authentic Black-Bordered Card Renderer (SVG + CSS)
 * Matches the real physical UNO Show 'Em No Mercy card aesthetic.
 */
(function (global) {
  'use strict';

  function getPipLabel(card, CARD_TYPES) {
    switch (card.type) {
      case CARD_TYPES.NUMBER:
        return String(card.value);
      case CARD_TYPES.SKIP:
        return '⊘';
      case CARD_TYPES.REVERSE:
        return '⇄';
      case CARD_TYPES.SKIP_EVERYONE:
        return '⊘⊘';
      case CARD_TYPES.DISCARD_ALL:
        return 'ALL';
      case CARD_TYPES.DRAW_2:
        return '+2';
      case CARD_TYPES.DRAW_4:
        return '+4';
      case CARD_TYPES.WILD_REVERSE_DRAW_4:
        return '⇄+4';
      case CARD_TYPES.WILD_ROULETTE:
        return '★';
      case CARD_TYPES.WILD_DRAW_6:
        return '+6';
      case CARD_TYPES.WILD_DRAW_10:
        return '+10';
      default:
        return '?';
    }
  }

  function svgSkip() {
    return `
      <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="21" fill="none" stroke="#0b0b0f" stroke-width="11"/>
        <line x1="17" y1="47" x2="47" y2="17" stroke="#0b0b0f" stroke-width="11" stroke-linecap="round"/>
        <circle cx="32" cy="32" r="21" fill="none" stroke="#ffffff" stroke-width="6.5"/>
        <line x1="17" y1="47" x2="47" y2="17" stroke="#ffffff" stroke-width="6.5" stroke-linecap="round"/>
      </svg>`;
  }

  function svgSkipEveryone() {
    return `
      <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="25" fill="none" stroke="#0b0b0f" stroke-width="5" stroke-dasharray="7 5"/>
        <circle cx="32" cy="32" r="25" fill="none" stroke="#fde047" stroke-width="2.5" stroke-dasharray="7 5"/>
        <circle cx="32" cy="32" r="16" fill="none" stroke="#0b0b0f" stroke-width="9"/>
        <line x1="21" y1="43" x2="43" y2="21" stroke="#0b0b0f" stroke-width="9" stroke-linecap="round"/>
        <circle cx="32" cy="32" r="16" fill="none" stroke="#ffffff" stroke-width="5.5"/>
        <line x1="21" y1="43" x2="43" y2="21" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round"/>
      </svg>`;
  }

  function svgReverse() {
    return `
      <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
        <g stroke="#0b0b0f" stroke-width="3.2" stroke-linejoin="round" fill="#ffffff">
          <path d="M16 26 C18 14, 34 10, 44 17 L48 12 L52 27 L37 25 L41 21 C34 16, 23 19, 22 28 Z"/>
          <path d="M48 38 C46 50, 30 54, 20 47 L16 52 L12 37 L27 39 L23 43 C30 48, 41 45, 42 36 Z"/>
        </g>
      </svg>`;
  }

  function svgDiscardAll() {
    return `
      <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
        <g stroke="#0b0b0f" stroke-width="2.5">
          <rect x="14" y="16" width="20" height="28" rx="4" transform="rotate(-14 24 30)" fill="#e2e8f0"/>
          <rect x="22" y="13" width="20" height="28" rx="4" transform="rotate(-2 32 27)" fill="#f8fafc"/>
          <rect x="30" y="15" width="20" height="28" rx="4" transform="rotate(12 40 29)" fill="#ffffff"/>
        </g>
        <path d="M32 34 L32 54 M24 47 L32 56 L40 47" fill="none" stroke="#0b0b0f" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M32 34 L32 54 M24 47 L32 56 L40 47" fill="none" stroke="#fde047" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }

  function svgDrawStack(count, wildColors) {
    const fills = wildColors
      ? ['#ef233c', '#2563eb', '#16a34a', '#eab308']
      : ['#ffffff', '#f8fafc', '#e2e8f0', '#cbd5e1'];

    if (count === 2) {
      return `
        <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
          <rect x="16" y="18" width="22" height="31" rx="4.5" transform="rotate(-10 27 33)" fill="${fills[1]}" stroke="#0b0b0f" stroke-width="3"/>
          <rect x="26" y="14" width="22" height="31" rx="4.5" transform="rotate(10 37 29)" fill="${fills[0]}" stroke="#0b0b0f" stroke-width="3"/>
        </svg>`;
    }

    if (count === 4) {
      return `
        <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
          <rect x="11" y="21" width="18" height="26" rx="4" transform="rotate(-14 20 34)" fill="${fills[0]}" stroke="#0b0b0f" stroke-width="2.6"/>
          <rect x="19" y="16" width="18" height="26" rx="4" transform="rotate(-4 28 29)" fill="${fills[1]}" stroke="#0b0b0f" stroke-width="2.6"/>
          <rect x="27" y="16" width="18" height="26" rx="4" transform="rotate(6 36 29)" fill="${fills[2]}" stroke="#0b0b0f" stroke-width="2.6"/>
          <rect x="34" y="20" width="18" height="26" rx="4" transform="rotate(15 43 33)" fill="${fills[3]}" stroke="#0b0b0f" stroke-width="2.6"/>
        </svg>`;
    }

    // +6 or +10 brutal cluster
    return `
      <svg class="uno-svg" viewBox="0 0 72 64" aria-hidden="true">
        <rect x="8"  y="22" width="16" height="24" rx="3.5" transform="rotate(-18 16 34)" fill="#ef233c" stroke="#0b0b0f" stroke-width="2.4"/>
        <rect x="18" y="15" width="16" height="24" rx="3.5" transform="rotate(-7 26 27)"  fill="#2563eb" stroke="#0b0b0f" stroke-width="2.4"/>
        <rect x="28" y="12" width="16" height="24" rx="3.5" transform="rotate(2 36 24)"   fill="#16a34a" stroke="#0b0b0f" stroke-width="2.4"/>
        <rect x="38" y="15" width="16" height="24" rx="3.5" transform="rotate(11 46 27)"  fill="#eab308" stroke="#0b0b0f" stroke-width="2.4"/>
        <rect x="46" y="22" width="16" height="24" rx="3.5" transform="rotate(20 54 34)"  fill="#ef233c" stroke="#0b0b0f" stroke-width="2.4"/>
        <text x="36" y="57" text-anchor="middle" font-family="Outfit, sans-serif" font-weight="900" font-size="22" fill="#ffffff" stroke="#0b0b0f" stroke-width="5" paint-order="stroke">+${count}</text>
      </svg>`;
  }

  function svgRoulette() {
    return `
      <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="34" r="21" fill="#0b0b0f" stroke="#ffffff" stroke-width="2.5"/>
        <path d="M32 34 L32 14 A20 20 0 0 1 52 34 Z" fill="#ef233c" stroke="#0b0b0f" stroke-width="2"/>
        <path d="M32 34 L52 34 A20 20 0 0 1 32 54 Z" fill="#2563eb" stroke="#0b0b0f" stroke-width="2"/>
        <path d="M32 34 L32 54 A20 20 0 0 1 12 34 Z" fill="#eab308" stroke="#0b0b0f" stroke-width="2"/>
        <path d="M32 34 L12 34 A20 20 0 0 1 32 14 Z" fill="#16a34a" stroke="#0b0b0f" stroke-width="2"/>
        <circle cx="32" cy="34" r="7" fill="#0b0b0f" stroke="#ffffff" stroke-width="2"/>
        <polygon points="32,6 27,15 37,15" fill="#facc15" stroke="#0b0b0f" stroke-width="2"/>
      </svg>`;
  }

  function svgWildReverse4() {
    return `
      <svg class="uno-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M32 30 L32 10 A20 20 0 0 1 52 30 Z" fill="#ef233c"/>
        <path d="M32 30 L52 30 A20 20 0 0 1 32 50 Z" fill="#2563eb"/>
        <path d="M32 30 L32 50 A20 20 0 0 1 12 30 Z" fill="#eab308"/>
        <path d="M32 30 L12 30 A20 20 0 0 1 32 10 Z" fill="#16a34a"/>
        <circle cx="32" cy="30" r="20" fill="none" stroke="#ffffff" stroke-width="2.5"/>
        <g stroke="#0b0b0f" stroke-width="2.2" fill="#ffffff">
          <path d="M21 26 C23 19, 34 17, 40 21 L43 18 L45 27 L36 26 L38 23 C33 20, 26 22, 25 27 Z"/>
          <path d="M43 34 C41 41, 30 43, 24 39 L21 42 L19 33 L28 34 L26 37 C31 40, 38 38, 39 33 Z"/>
        </g>
        <text x="32" y="59" text-anchor="middle" font-family="Outfit, sans-serif" font-weight="900" font-size="16" fill="#ffffff" stroke="#0b0b0f" stroke-width="4" paint-order="stroke">REV +4</text>
      </svg>`;
  }

  function getCardCenterHtml(card, CARD_TYPES) {
    switch (card.type) {
      case CARD_TYPES.NUMBER: {
        const underline = card.value === 6 || card.value === 9 ? ' underline' : '';
        const badge =
          card.value === 7
            ? '<span class="card-tag-pill">⇄ SWAP</span>'
            : card.value === 0
            ? '<span class="card-tag-pill">↻ PASS</span>'
            : '';
        return `<span class="uno-numeral${underline}">${card.value}</span>${badge}`;
      }
      case CARD_TYPES.SKIP:
        return `${svgSkip()}<span class="card-tag-pill">SKIP</span>`;
      case CARD_TYPES.REVERSE:
        return `${svgReverse()}<span class="card-tag-pill">REVERSE</span>`;
      case CARD_TYPES.SKIP_EVERYONE:
        return `${svgSkipEveryone()}<span class="card-tag-pill">SKIP ALL</span>`;
      case CARD_TYPES.DISCARD_ALL:
        return `${svgDiscardAll()}<span class="card-tag-pill">DISCARD ALL</span>`;
      case CARD_TYPES.DRAW_2:
        return `${svgDrawStack(2, false)}<span class="card-tag-pill">DRAW +2</span>`;
      case CARD_TYPES.DRAW_4:
        return `${svgDrawStack(4, false)}<span class="card-tag-pill">DRAW +4</span>`;
      case CARD_TYPES.WILD_REVERSE_DRAW_4:
        return svgWildReverse4();
      case CARD_TYPES.WILD_ROULETTE:
        return `${svgRoulette()}<span class="card-tag-pill">ROULETTE</span>`;
      case CARD_TYPES.WILD_DRAW_6:
        return `${svgDrawStack(6, true)}<span class="card-tag-pill">NO MERCY</span>`;
      case CARD_TYPES.WILD_DRAW_10:
        return `${svgDrawStack(10, true)}<span class="card-tag-pill">BRUTAL</span>`;
      default:
        return '?';
    }
  }

  function createCardElement(card, isMyTurn, isPlayable) {
    const { CARD_TYPES } = global.UnoNoMercy.Engine;
    const el = document.createElement('div');
    el.className = `uno-card color-${card.color}`;
    if (card.color === 'wild') el.classList.add('is-wild');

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

    const pipText = getPipLabel(card, CARD_TYPES);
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
    center.innerHTML = getCardCenterHtml(card, CARD_TYPES);
    face.appendChild(center);

    el.appendChild(face);
    return el;
  }

  function getShowcaseCards() {
    const { CARD_TYPES } = global.UnoNoMercy.Engine;
    return [
      {
        card: { id: 'sc_10', color: 'wild', type: CARD_TYPES.WILD_DRAW_10, value: null },
        title: 'Wild Draw +10',
        desc: 'Choose any color and slam +10 onto the draw stack. Stackable only with another +10!',
      },
      {
        card: { id: 'sc_6', color: 'wild', type: CARD_TYPES.WILD_DRAW_6, value: null },
        title: 'Wild Draw +6',
        desc: 'Choose any color and add +6 to the penalty stack. Stack with +6 or +10.',
      },
      {
        card: { id: 'sc_roulette', color: 'wild', type: CARD_TYPES.WILD_ROULETTE, value: null },
        title: 'Wild Color Roulette',
        desc: 'Next player picks a color and keeps drawing cards until they draw that exact color!',
      },
      {
        card: { id: 'sc_rev4', color: 'wild', type: CARD_TYPES.WILD_REVERSE_DRAW_4, value: null },
        title: 'Wild Reverse +4',
        desc: 'Reverses play direction, picks the active color, and adds +4 to the draw stack.',
      },
      {
        card: { id: 'sc_dall', color: 'red', type: CARD_TYPES.DISCARD_ALL, value: null },
        title: 'Discard All',
        desc: 'Play it and dump EVERY card in your hand matching that color all at once!',
      },
      {
        card: { id: 'sc_skipall', color: 'blue', type: CARD_TYPES.SKIP_EVERYONE, value: null },
        title: 'Skip Everyone',
        desc: 'Skips the entire table — you immediately take another turn!',
      },
      {
        card: { id: 'sc_d4', color: 'green', type: CARD_TYPES.DRAW_4, value: null },
        title: 'Colored Draw +4',
        desc: 'Adds +4 to the stack without changing color. Only +4, Reverse +4, +6, or +10 can stack.',
      },
      {
        card: { id: 'sc_7', color: 'yellow', type: CARD_TYPES.NUMBER, value: 7 },
        title: '7 Swap / 0 Pass',
        desc: 'Play a 7 to swap hands with any opponent; play a 0 to rotate everyone’s hands!',
      },
    ];
  }

  global.UnoNoMercy = global.UnoNoMercy || {};
  global.UnoNoMercy.Cards = {
    createCardElement,
    getShowcaseCards,
  };
})(window);
