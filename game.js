export const suits = ['♠', '♥', '♣', '♦'];
export const faces = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const face = c => c.rank ? faces[c.rank] + c.suit : 'Joker';
export const points = c => c.rank === 1 ? 14 : c.rank;
export function deck() {
  const cards = [];
  for (let pack = 0; pack < 2; pack++) {
    for (const suit of suits) {
      for (let rank = 1; rank <= 13; rank++) cards.push({id: cards.length, rank, suit});
    }
    for (let j = 0; j < 2; j++) cards.push({id: cards.length, rank: 0, suit: '★'});
  }
  return cards;
}
function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
export function newHand(previous, first = Math.floor(Math.random() * 2)) {
  const stock = shuffle(deck());
  const turn = previous?.result?.winner ?? first;
  const hands = [stock.splice(0, 7), stock.splice(0, 7)];
  hands[turn].push(stock.pop());
  return {number: (previous?.number ?? 0) + 1, score: previous?.score.slice() ?? [0, 0],
    stock, hands, melds: [[], []], discard: [], turn, phase: 'discard', result: null,
    log: [{actor: turn, text: 'recibe 8 cartas y abre la mano.'}]};
}
function combinations(cards, count, start = 0, group = [], result = []) {
  if (group.length === count) result.push(group.slice());
  else for (let i = start; i <= cards.length - count + group.length; i++) {
    group.push(cards[i]);
    combinations(cards, count, i + 1, group, result);
    group.pop();
  }
  return result;
}
function runStart(cards) {
  const natural = cards.filter(c => c.rank);
  if (!natural.length) return 1;
  if (natural.some(c => c.suit !== natural[0].suit)) return null;
  for (const ace of [1, 14]) {
    const values = natural.map(c => c.rank === 1 ? ace : c.rank);
    if (new Set(values).size === values.length && Math.max(...values) - Math.min(...values) < cards.length) {
      return Math.max(1, Math.max(...values) - cards.length + 1);
    }
  }
  return null;
}
export function run(cards) {
  return runStart(cards) !== null;
}
export function sameRank(cards) {
  const natural = cards.filter(c => c.rank);
  return natural.length >= 2 && natural.every(c => c.rank === natural[0].rank);
}
function validGroup(cards) {
  return run(cards) || sameRank(cards);
}
export function describeRun(cards) {
  if (sameRank(cards)) return cards.map(face).join(' · ');
  const start = runStart(cards);
  const suit = cards.find(c => c.rank)?.suit || suits[0];
  return cards.map((_, i) => {
    const rank = (start + i - 1) % 13 + 1;
    const label = faces[rank] + suit;
    return cards.some(c => c.rank === rank) ? label : 'Joker (' + label + ')';
  }).join(' · ');
}
export function orderedRun(cards) {
  if (sameRank(cards)) return cards.slice();
  const start = runStart(cards);
  const jokers = cards.filter(c => !c.rank);
  return cards.map((_, i) => {
    const rank = (start + i - 1) % 13 + 1;
    return cards.find(c => c.rank === rank) ?? jokers.shift();
  });
}
function freeCards(hand, melds) {
  const exposed = new Set(melds.flatMap(m => m.cards.map(c => c.id)));
  return hand.filter(c => !exposed.has(c.id));
}
export function pilePairs(free, top) {
  if (!top) return [];
  return combinations(free, 2).filter(([a,b]) => (a.rank || b.rank) && validGroup([a,b,top]));
}
export function closing(hand, melds = []) {
  if (hand.length !== 7) return null;
  let best = null;
  for (const three of combinations(hand, 3).filter(validGroup)) {
    // A laid run must stay together in either of the two scoring groups.
    if (melds.some(m => {
      const count = three.filter(c => m.cards.some(laid => laid.id === c.id)).length;
      return count > 0 && count < 3;
    })) continue;
    const rest = hand.filter(c => !three.includes(c));
    if (validGroup(rest)) return {groups: [three, rest], left: null, points: 0};
    for (const other of combinations(rest, 3).filter(validGroup)) {
      const left = rest.find(c => !other.includes(c));
      if (!left.rank || melds.some(m => m.cards.some(c => c.id === left.id))) continue;
      if (!best || points(left) < best.points) best = {groups: [three, other], left, points: points(left)};
    }
  }
  return best;
}
export function act(g, player, action, id, pair) {
  if (g.result || player !== g.turn) throw Error('Espera tu turno.');
  const hand = g.hands[player];
  const melds = g.melds?.[player] ?? [];
  const free = freeCards(hand, melds);
  if (action === 'knock') {
    if (g.phase !== 'draw') throw Error('Solo puedes golpear al inicio de tu turno, antes de robar.');
    const layout = closing(hand, melds);
    if (!layout) throw Error('Necesitas dos jugadas para golpear.');
    const other = closing(g.hands[1 - player], g.melds?.[1-player]);
    const winner = !other || layout.points < other.points ? player : layout.points > other.points ? 1 - player : null;
    g.result = {winner, knocker: player, layouts: player === 0 ? [layout, other] : [other, layout]};
    if (winner !== null) g.score[winner]++;
    record(g, player, 'golpea y cierra la mano.');
    return;
  }
  if (g.phase === 'draw') {
    if (!['stock', 'pile'].includes(action)) throw Error('Primero roba una carta.');
    if (action === 'stock' && !g.stock.length && g.discard.length > 1) {
      g.stock = shuffle(g.discard.splice(0, g.discard.length - 1));
    }
    const source = action === 'stock' ? g.stock : g.discard;
    if (!source.length) throw Error('No hay cartas en esa pila.');
    const drawn = source.at(-1);
    if (action === 'pile') {
      const options = pilePairs(free, drawn);
      const chosen = Array.isArray(pair) && pair.length === 2 &&
        options.find(cards => cards.every(c => pair.includes(c.id)));
      if (!chosen) throw Error('Elige dos cartas libres que formen una jugada con el descarte.');
      g.melds ??= [[], []];
      g.melds[player].push({cards: orderedRun([...chosen, drawn]), takenId: drawn.id});
    }
    hand.push(source.pop());
    g.phase = 'discard';
    record(g, player, action === 'stock' ? 'roba del mazo.' : 'toma '+face(drawn)+' y baja '+g.melds[player].at(-1).cards.map(face).join(' · ')+'.');
    return;
  }
  if (action !== 'discard') throw Error('Selecciona una carta para descartar.');
  const index = hand.findIndex(c => c.id === id);
  if (index < 0) throw Error('Selecciona una carta de tu mano.');
  if (!free.some(c => c.id === id)) throw Error('Esa carta ya está fija en la mesa.');
  const card = hand.splice(index, 1)[0];
  g.discard.push(card);
  record(g, player, 'descarta ' + face(card) + '.');
  g.turn = 1 - player;
  g.phase = 'draw';
}
function record(g, actor, text) {
  g.log.unshift({actor, text});
  g.log.length = Math.min(30, g.log.length);
}
function quality(hand, melds) {
  const end = closing(hand, melds);
  if (end) return 10000 - end.points;
  const laidIds = new Set(melds.flatMap(m => m.cards.map(c => c.id)));
  const triples = melds.length ? [hand.filter(c => laidIds.has(c.id))] : combinations(hand, 3).filter(validGroup);
  let best = 0;
  const groups = triples.length ? triples : [[]];
  for (const group of groups) {
    const rest = hand.filter(c => !group.includes(c));
    let value = group.length * 15;
    for (const [a,b] of combinations(rest, 2)) {
      if (!a.rank || !b.rank) value += 5;
      else if (a.suit === b.suit) {
        const diff = Math.abs(a.rank-b.rank);
        if (diff === 1 || diff === 12) value += 4;
        else if (diff === 2 || diff === 11) value += 2;
      }
    }
    best = Math.max(best, value);
  }
  return best;
}
function choice(hand, melds) {
  return freeCards(hand, melds).map(c => ({card: c, value: quality(hand.filter(x => x !== c), melds)})).sort((a,b) => b.value - a.value || points(b.card) - points(a.card))[0];
}
export function bot(g) {
  if (g.turn !== 1 || g.result) return;
  const hand = g.hands[1];
  const melds = g.melds?.[1] ?? [];
  if (g.phase === 'draw') {
    if (closing(hand, melds)) return act(g, 1, 'knock');
    const top = g.discard.at(-1);
    let bestPair, bestValue = quality(hand, melds);
    for (const pair of pilePairs(freeCards(hand, melds), top)) {
      const nextMelds = [...melds, {cards: [...pair, top]}];
      const pick = choice([...hand, top], nextMelds);
      if (pick.value >= bestValue) { bestPair = pair; bestValue = pick.value; }
    }
    act(g, 1, bestPair ? 'pile' : 'stock', undefined, bestPair?.map(c => c.id));
  }
  const pick = choice(hand, g.melds?.[1] ?? []);
  act(g, 1, 'discard', pick.card.id);
}
export function view(g, p) {
  const mine = g.melds?.[p] ?? [], theirs = g.melds?.[1-p] ?? [];
  const result = g.result && {winner: g.result.winner === null ? null : g.result.winner === p ? 'you' : 'them',
    layouts: [g.result.layouts[p], g.result.layouts[1-p]], opponentHand: g.hands[1-p]};
  return {number: g.number, score: [g.score[p], g.score[1-p]], hand: freeCards(g.hands[p], mine), melds: [mine, theirs],
    otherCount: freeCards(g.hands[1-p], theirs).length,
    stockCount: g.stock.length, pile: g.discard.at(-1) ?? null, myTurn: g.turn === p, phase: g.phase, result,
    log: g.log.map(e => ({you: e.actor === p, text: e.text}))};
}
