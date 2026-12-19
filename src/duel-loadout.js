// A duel's loadout: which of the spell book's spells a wizard takes into a duel, and on which key.
//
// The left button (Vermilion) and Shift (the dash) are every wizard's. The rest are slots, each a key: Q, E, 1, 2 and
// the right button, and on a pad the buttons those have always been. The Ward is in the pool with the rest: as made
// it is on the right button, and the Great Shield may take its place there (the two change places, as any two do). A loadout fills them from the pool. A spell
// that is drawn (the Cleave, the Constellation) is taken up by its key and drawn with the left button, as it always
// was; any other is held or pressed on its key. With no choice made, the loadout is the kit as it was made: Zeus's
// Spear on Q, the Chains on E, the Cleave on 1, the Constellation on 2.
//
// Kept on this device (localStorage), and told to the other player as a match begins (duel.js, `say`), so that each
// page has the other's spells to draw and to judge.

/** The keys a loadout fills, in the order the picker and the bar show them. `code`: the key that calls it; `pad`: the
 *  pad's button (pads.js), and which of the pad's duel buttons that is (input.js `duel`). */
export const SLOTS = [
  { slot: 'q', key: 'Q', code: 'KeyQ', pad: 'north', padIs: 'spear' },
  { slot: 'e', key: 'E', code: 'KeyE', pad: 'l1', padIs: 'gaze' },
  { slot: '1', key: '1', code: 'Digit1', pad: '◀', padIs: 'cleave' },
  { slot: '2', key: '2', code: 'Digit2', pad: '▲', padIs: 'con' },
  // (the right button: `mouse` is which of the mouse's buttons; `word`, how the controls say it)
  { slot: 'r', key: 'R', mouse: 2, word: 'the right button', row: 'Right button', pad: 'l2', padIs: 'ward' },
];
/** The kit as it was made, slot by slot. */
export const MADE = ['spear', 'chains', 'cleave', 'con', 'ward'];
/** Every spell a loadout may hold, in the order the picker shows them. `k`: what the duel calls it (a key of a wizard's
 *  `wait` and `wants`); `stat`: what the room counts it as (duel.js SPELLS); `drawn`: taken up and drawn with the left
 *  button; `art`: its medallion, public/ui/<art>.webp; `c`: its colour; `how`: how it is cast, in a few words. */
export const POOL = [
  { k: 'spear', name: "Zeus's Spear", stat: 'spear', art: 'smite', c: '#3a9cff', how: 'Hold to leap and grow it, let go to throw' },
  { k: 'chains', name: 'Chains', stat: 'chains', art: 'chains', c: '#ffd27a', how: 'Press with your look on him' },
  { k: 'cleave', name: 'Cleave', stat: 'cleave', art: '9', c: '#fff1c9', drawn: true, how: 'Take up, then draw a line across him' },
  { k: 'con', name: 'Constellation', stat: 'constellation', art: 'constellation', c: '#c9a8ff', drawn: true, how: 'Take up, then write circles; let go to fire' },
  { k: 'gaze', name: 'Gaze', stat: 'gaze', art: 'gaze', c: '#ff3d3d', how: 'Hold: eyes open where you look, and weigh him down' },
  { k: 'shield', name: 'Great Shield', stat: 'shield', art: 'shield', c: '#ffc45a', how: 'Hold: caps of gold glass take what comes; let go to throw them back' },
  { k: 'earth', name: 'Earth', stat: 'earth', art: 'dragons', c: '#d9933f', how: 'Hold and look over the ground; let go, and dragons go after him' },
  { k: 'ward', name: 'Ward', stat: null, art: 'ward', c: '#7fd8ff', how: 'Hold: stops what comes; raised as fire strikes, sends it back' },
  { k: 'singularity', name: 'Singularity', stat: 'singularity', art: '6', c: '#a06bff', how: 'Hold: a hole opens where you look and pulls him in; let go and it bursts' },
  { k: 'blue', name: 'Blue', stat: 'blue', art: 'lodestar', c: '#3aa8ff', ult: true, how: 'Hold and lead the star into him; let go and it bursts. A long wait after' },
  // (Merefield's three: duel-more.js, merefield.js)
  { k: 'verdict', name: 'Black Verdict', stat: 'verdict', art: 'red', c: '#ff3d8b', how: 'Press where you look: it strikes a moment later' },
  { k: 'doomfall', name: 'Doomfall', stat: 'doomfall', art: 'nadir', c: '#b77bff', how: 'Press to mark where you look: something falls there soon after' },
  { k: 'void', name: 'Infinite Void', stat: 'void', art: 'purple', c: '#7f9bff', ult: true, how: 'Press: a domain opens round you; whoever is in it all but stops. A long wait after' },
  // (Classic's, brought into the Arena: the duel's own code for them (duel.js), on a key of their own. The fireball is
  // its own key's, never the left button's, which stays Vermilion's: held, it grows; let go, or tapped, it is thrown.
  // `wait`: the name of its wait, where that is not its own)
  { k: 'fire', name: 'Fireball', stat: 'fire', art: '1', c: '#ff9a3c', classic: true, wait: 'bolt', how: 'Hold to grow it, let go to throw' },
  { k: 'blast', name: 'Explosion', stat: 'blast', art: '5', c: '#ff6a2a', classic: true, how: 'Press: circles gather where you look, then it goes off' },
  { k: 'frost', name: 'Frost', stat: 'frost', art: '2', c: '#9fe6ff', classic: true, how: 'Hold to pour it where you look' },
  { k: 'wall', name: 'Wall', stat: null, art: 'wall', c: '#f0bd62', classic: true, how: 'Press: a wall of stone rises before you' },
];
export const POOLED = POOL.map((s) => s.k);
export const DRAWN = new Set(POOL.filter((s) => s.drawn).map((s) => s.k));
export const spellOf = (k) => POOL.find((s) => s.k === k) ?? null;

const KEPT = 'small-magic.loadout';
/** A loadout as it may be trusted: one spell to a slot, each from the pool, none twice; what is wrong is the made kit's. */
export function sound(list) {
  const out = [];
  for (let i = 0; i < SLOTS.length; i++) {
    const k = Array.isArray(list) ? list[i] : null;
    out.push(POOLED.includes(k) && !out.includes(k) ? k : null);
  }
  // (a slot left empty, or one that was wrong, takes the first of the made kit not already held)
  for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = [MADE[i], ...MADE, ...POOLED].find((k) => !out.includes(k));
  return out;
}
/** This device's own, or the made kit if it has none. */
export function kept() {
  try { const v = JSON.parse(localStorage.getItem(KEPT) ?? 'null'); if (v) return sound(v); } catch { /* nothing kept */ }
  return [...MADE];
}
export function keep(list) {
  const l = sound(list);
  try { if (l.join() === MADE.join()) localStorage.removeItem(KEPT); else localStorage.setItem(KEPT, JSON.stringify(l)); } catch { /* nowhere to keep it */ }
  return l;
}
/** How it is said to the other player: the spells' names, in slot order. */
export const said = (list) => list.join(',');
export const heard = (s) => sound(String(s ?? '').split(','));

// ---- the keys the slots are on: the player's own, kept on this device ----
// Each slot is called by a key of the keyboard (its `code`, as 'KeyR' or 'Digit1') or a button of the mouse ('Mouse1'
// the wheel, 'Mouse2' the right, 'Mouse3' and 'Mouse4' the side buttons). As made, Q, E, 1, 2 and the right button.
// Those the game has for something else are not to be had: moving, jumping and dashing, the left button
// (Vermilion), and Tab, Esc, P, V, H, M, K, L and T.
const KEYS_KEPT = 'small-magic.keys';
/** The slots' keys as made, in SLOTS' order. */
export const KEYS_MADE = ['KeyQ', 'KeyE', 'Digit1', 'Digit2', 'Mouse2'];
/** A way to have 1 and 2's spells near the hand: on R and F. */
export const KEYS_NEAR = ['KeyQ', 'KeyE', 'KeyR', 'KeyF', 'Mouse2'];
/** What the game has for something else, and so may not call a slot, with why (said as it is refused). */
const TAKEN = {
  KeyW: 'moving', KeyA: 'moving', KeyS: 'moving', KeyD: 'moving', ArrowUp: 'moving', ArrowDown: 'moving', ArrowLeft: 'moving', ArrowRight: 'moving',
  Space: 'jumping', ShiftLeft: 'dashing', ShiftRight: 'dashing', Mouse0: 'Vermilion', Tab: 'the loadout', Escape: 'going back', Enter: 'choosing',
  KeyP: 'pausing', KeyV: 'the view', KeyH: 'the hints', KeyM: 'sound', KeyK: 'the Chains drill', KeyL: 'aim help', KeyT: 'the rival', Backspace: 'going back',
  MetaLeft: 'the system', MetaRight: 'the system', AltLeft: 'the system', AltRight: 'the system', ControlLeft: 'the system', ControlRight: 'the system', CapsLock: 'the system',
};
/** Why a key may not call a slot (null: it may). */
export const takenFor = (code) => TAKEN[code] ?? (/^F\d+$/.test(code) ? 'the browser' : null);
const MOUSE = { Mouse1: 'Wheel', Mouse2: 'Right', Mouse3: 'Back', Mouse4: 'Forward' };
/** A key as its cap says it: Q, 1, Right, Wheel, ; … */
export function keyCap(code) {
  if (MOUSE[code]) return MOUSE[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  return { Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`' }[code] ?? code;
}
/** A key as a line of the controls says it: the mouse's buttons in words. */
export const keyWord = (code) => ({ Mouse1: 'The wheel', Mouse2: 'Right button', Mouse3: 'Back button', Mouse4: 'Forward button' }[code] ?? keyCap(code));
/** Keys as may be trusted: five, each one a slot may have, none twice; what is wrong is made's. */
export function soundKeys(list) {
  const out = [];
  for (let i = 0; i < KEYS_MADE.length; i++) { const c = Array.isArray(list) ? String(list[i] ?? '') : ''; out.push(c && !takenFor(c) && !out.includes(c) && /^(Key[A-Z]|Digit\d|Numpad\d|Mouse[1-4]|[A-Z][a-zA-Z]+)$/.test(c) ? c : null); }
  for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = [KEYS_MADE[i], ...KEYS_MADE, 'KeyR', 'KeyF', 'KeyG', 'KeyC', 'KeyX', 'KeyZ'].find((c) => !out.includes(c));
  return out;
}
/** This device's keys, or as made. */
export function keysKept() {
  try { const v = JSON.parse(localStorage.getItem(KEYS_KEPT) ?? 'null'); if (v) return soundKeys(v); } catch { /* none kept */ }
  return [...KEYS_MADE];
}
export function keepKeys(list) {
  const l = soundKeys(list);
  try { if (l.join() === KEYS_MADE.join()) localStorage.removeItem(KEYS_KEPT); else localStorage.setItem(KEYS_KEPT, JSON.stringify(l)); } catch { /* nowhere to keep them */ }
  return l;
}
