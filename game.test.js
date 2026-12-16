import test from 'node:test';
import assert from 'node:assert/strict';
import { act, closing, deck, newHand, pilePairs, points, run, view } from './public/game.js';

function hand(spec) {
  return spec.split(' ').map((s,id) => s === '*' ? {id,rank:0,suit:'★'} : {id,rank:Number(s.slice(0,-1)),suit:s.at(-1)});
}
test('dos barajas, cuatro comodines y reparto sin duplicar cartas', () => {
  const pack = deck();
  assert.equal(pack.length,108);
  assert.equal(pack.filter(c => !c.rank).length,4);
  for (const first of [0,1]) {
    const g = newHand(null,first);
    assert.deepEqual(g.hands.map(h => h.length), first ? [7,8] : [8,7]);
    assert.equal(new Set([...g.stock,...g.hands.flat()].map(c=>c.id)).size,108);
    assert.equal(g.phase,'discard');
  }
});
test('escaleras del mismo palo que pueden pasar del rey al dos y usar jokers', () => {
  for (const spec of ['1♥ 2♥ 3♥','12♥ 13♥ 1♥','13♥ 1♥ 2♥','3♥ 13♥ 2♥ 1♥','13♥ * 2♥','2♥ * * 5♥']) assert.ok(run(hand(spec)));
  for (const spec of ['13♥ 2♥ 3♥','13♥ 1♠ 2♥','2♥ 2♥ *','2♥ 3♠ 4♥','2♣ * 7♣']) assert.equal(run(hand(spec)),false);
});
test('Natie cierra con Q-K-A-2 y gana el empate a cero por golpear', () => {
  const g = newHand(null,1);
  g.hands = [hand('* 2♥ 3♥ 7♠ 7♦ 7♠ 7♣'), hand('12♦ 13♦ 1♦ * 7♥ 8♥ 2♦')];
  g.phase = 'draw';
  act(g,1,'knock');
  assert.deepEqual(g.result.layouts.map(layout => layout.points), [0,0]);
  assert.equal(g.result.winner,1);
});
test('el cierre usa siete cartas distintas y acomoda los comodines', () => {
  assert.equal(closing(hand('2♥ 3♥ 4♥ 8♠ 9♠ 10♠ 11♠')).points,0);
  assert.equal(closing(hand('2♥ 3♥ 4♥ 8♠ 9♠ 10♠ *')).points,0);
  assert.equal(closing(hand('2♥ * * 8♠ 9♠ 10♠ 13♦')).points,2);
  assert.equal(closing(hand('2♥ 3♥ 4♥ 8♠ 9♠ 10♠ 1♦')).points,14);
  assert.equal(closing(hand('2♥ 3♥ 4♥ 5♥ 9♠ 11♦ 13♣')),null);
  assert.deepEqual(hand('1♥ 11♥ 12♥ 13♥').map(points),[14,11,12,13]);
});
test('el rival puede ganar el golpe con menos puntos y recibe ocho al volver a repartir', () => {
  const g = newHand(null,0);
  g.hands = [hand('2♥ 3♥ 4♥ 8♠ 9♠ 10♠ 13♦ 1♦'),hand('2♣ 3♣ 4♣ 8♦ 9♦ 10♦ 5♠')];
  assert.throws(() => act(g,0,'knock'));
  act(g,0,'discard',7);
  act(g,1,'stock');
  act(g,1,'discard',g.hands[1].at(-1).id);
  act(g,0,'knock');
  assert.equal(g.result.winner,1);
  assert.deepEqual(g.score,[0,1]);
  const next = newHand(g,0);
  assert.equal(next.hands[1].length,8);
});
test('un golpe inválido conserva la mano y las jugadas respetan el turno', () => {
  const g = newHand(null,0);
  g.hands[0] = hand('2♥ 3♥ 4♥ 5♥ 9♠ 11♦ 13♣ 12♦');
  const before = JSON.stringify(g);
  assert.throws(() => act(g,0,'knock',7));
  assert.throws(() => act(g,1,'stock'));
  assert.equal(JSON.stringify(g),before);
  act(g,0,'discard',7);
  act(g,1,'stock');
  assert.equal(g.hands[1].length,8);
  assert.equal(view(g,0).otherCount,8);
  assert.equal(view(g,0).result,null);
});
function discardFixture(spec, top) {
  const g = newHand(null,0);
  g.hands[0] = hand(spec);
  g.phase = 'draw';
  g.discard = [{...hand(top)[0], id: 108}];
  return g;
}
test('solo se puede tomar el descarte con dos cartas libres distintas que formen escalera', () => {
  const g = discardFixture('2♥ 3♥ 5♥ 8♠ 9♠ 10♠ 12♦','4♥');
  const before = JSON.stringify(g);
  for (const pair of [undefined,[0],[0,0],[0,5],[0,99],[0,1,2]]) {
    assert.throws(() => act(g,0,'pile',null,pair));
    assert.equal(JSON.stringify(g),before);
  }
  act(g,0,'pile',null,[1,2]);
  const own = view(g,0), opponent = view(g,1);
  assert.equal(own.hand.length,5);
  assert.equal(opponent.otherCount,5);
  assert.deepEqual(own.melds[0],opponent.melds[1]);
  assert.deepEqual(own.melds[0][0].cards.map(c=>c.rank),[3,4,5]);
  assert.equal(own.melds[0][0].takenId,108);
  assert.equal(own.pile,null);
  assert.throws(()=>act(g,0,'discard',1));
  assert.throws(()=>act(g,0,'knock',108));
  assert.throws(() => act(g,0,'knock'));
  act(g,0,'discard',6);
  act(g,1,'stock');
  act(g,1,'discard',g.hands[1].at(-1).id);
  act(g,0,'knock');
  assert.equal(g.result.layouts[0].points,0);
  assert.ok(g.result.layouts[0].groups.some(group => group.length === 4 && group.some(c => c.id === 108)));
  assert.deepEqual(newHand(g).melds,[[],[]]);
});
test('el joker puede completar el descarte y una escalera fija no se divide al cerrar', () => {
  const g = discardFixture('2♥ * 8♥ 8♠ 9♠ 10♠ 12♦','4♥');
  assert.deepEqual(pilePairs(g.hands[0],g.discard[0]).map(pair=>pair.map(c=>c.id)),[[0,1]]);
  act(g,0,'pile',null,[0,1]);
  assert.deepEqual(view(g,0).melds[0][0].cards.map(c=>c.rank),[2,0,4]);
  const cards = hand('2♥ 3♥ 4♥ 5♥ 6♥ 7♥ 8♥');
  assert.equal(closing(cards).points,0);
  assert.equal(closing(cards,[{cards:cards.slice(2,5)}]),null);
});
test('dos escaleras públicas cuentan con la mano libre y no se reutilizan al robar', () => {
  const g = discardFixture('2♥ 3♥ 8♠ 9♠ 13♦ 5♣ 12♦','4♥');
  act(g,0,'pile',null,[0,1]); act(g,0,'discard',5);
  g.turn = 0; g.phase = 'draw'; g.discard.push({...hand('10♠')[0], id:109});
  act(g,0,'pile',null,[2,3]);
  assert.equal(view(g,0).hand.length,2);
  assert.equal(view(g,1).melds[1].length,2);
  assert.throws(() => act(g,0,'knock'));
  act(g,0,'discard',4);
  act(g,1,'stock');
  act(g,1,'discard',g.hands[1].at(-1).id);
  act(g,0,'knock');
  assert.equal(g.result.layouts[0].points,12);
});

test('el rey descartado permite elegir entre J-Q-K y tres reyes de dos barajas', () => {
  for (const pair of [[0,1],[2,3]]) {
    const g = discardFixture('11♠ 12♠ 13♣ 13♠ 4♠ 10♠ 4♦','13♠');
    const options = pilePairs(g.hands[0],g.discard[0]);
    assert.ok(options.some(cards => cards.every(c => pair.includes(c.id))));
    act(g,0,'pile',null,pair);
    assert.deepEqual(g.melds[0][0].cards.map(c => c.rank),pair[0] === 0 ? [11,12,13] : [13,13,13]);
  }
  assert.equal(closing(hand('13♣ 13♠ 13♠ 2♦ 3♦ 4♦ 5♦')).points,0);
});

test('en empate gana quien golpea, suma una victoria y abre la próxima mano', () => {
  for (const knocker of [0,1]) {
    for (const extra of ['11♠','13♦']) {
      const g = newHand(null,knocker);
      g.hands = [0,1].map(() => hand('2♥ 3♥ 4♥ 8♠ 9♠ 10♠ '+extra));
      g.phase = 'draw';
      act(g,knocker,'knock');
      assert.equal(g.result.winner,knocker);
      assert.equal(g.score[knocker],1);
      assert.equal(g.score[1-knocker],0);
      assert.equal(newHand(g).turn,knocker);
    }
  }
});
