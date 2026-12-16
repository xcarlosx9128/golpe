const online = location.hostname.endsWith('.github.io') ? await import('./online.js') : null;
import { faces, suits, face, newHand, act, bot, view, closing, describeRun, orderedRun, sameRank, pilePairs } from './game.js';

const $ = id => document.getElementById(id);
const icons = {
  users:'<path d="M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m15-6a4 4 0 0 1 3 4v2M16 4a4 4 0 0 1 0 8"/><circle cx="9" cy="8" r="4"/>',
  user:'<circle cx="12" cy="8" r="3.6"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  trophy:'<path d="M7 3h10v6a5 5 0 0 1-10 0zm0 2H3v2a4 4 0 0 0 5 4m9-6h4v2a4 4 0 0 1-5 4m-4 3v5m-4 2h8m-7-2h6"/>',
  history:'<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v6l4 2"/>',
  hand:'<rect x="5" y="5" width="11" height="15" rx="2" transform="rotate(-14 10 12)"/><rect x="9" y="3" width="11" height="16" rx="2" fill="#e9eee4"/><path d="m14.5 8 2 3-2 3-2-3z"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>', x:'<path d="m5 5 14 14M19 5 5 19"/>'
};
document.querySelectorAll('[data-icon]').forEach(el => {
  el.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+icons[el.dataset.icon]+'</svg>';
});
function read(key, storage) {
  try { return JSON.parse(storage.getItem(key)); } catch { return null; }
}
let practice = read('golpe-practice-v1', localStorage) || newHand();
let room = read('golpe-room-v1', sessionStorage);
let state = room ? null : view(practice, 0);
let rev = -1, selected = null, busy = false, pollTimer, botTimer, noticeTimer, dialogType = '';
let drawnId = null;
const profiles = ['Carlos','Natie'];
let seat = room?.seat ?? null;
const rival = () => room && profiles[1-seat] ? profiles[1-seat] : 'La Casa';
function portrait(index) {
  return '<img class="portrait portrait-'+index+'" src="./'+profiles[index].toLowerCase()+'.jpeg" alt="">';
}
function chooseProfile(code = '') {
  show('profiles','<h2>¿Quién va a jugar?</h2><div class="profile-options">'+profiles.map((name,i) =>
    '<button data-seat="'+i+'">'+portrait(i)+'<strong>'+name+'</strong><small>'+['Jugador 1','Jugadora 2'][i]+'</small></button>').join('')+'</div>');
  document.querySelectorAll('[data-seat]').forEach(el => el.onclick = () => {
    seat = Number(el.dataset.seat);
    render();
    friends(code);
  });
}
function notify(message) {
  $('notice').textContent = message;
  $('notice').classList.add('show');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => $('notice').classList.remove('show'), 3300);
}
function show(type, html) {
  dialogType = type;
  $('dialog-content').innerHTML = html;
  if (!$('dialog').open) $('dialog').showModal();
}
function close() { $('dialog').close(); }
$('close-dialog').onclick = close;
$('dialog').onclick = e => { if (e.target === $('dialog')) close(); };
$('dialog').onclose = () => { if (!$('dialog').open) dialogType = ''; };
const pips = {
  2:[[1,1],[2,5]],3:[[1,1],[0,3],[2,5]],4:[[1,1],[2,1],[1,5],[2,5]],
  5:[[1,1],[2,1],[0,3],[1,5],[2,5]],6:[[1,1],[2,1],[1,3],[2,3],[1,5],[2,5]],
  7:[[1,1],[2,1],[0,2],[1,3],[2,3],[1,5],[2,5]],8:[[1,1],[2,1],[0,2],[1,3],[2,3],[0,4],[1,5],[2,5]],
  9:[[1,1],[2,1],[1,2],[2,2],[0,3],[1,4],[2,4],[1,5],[2,5]],
  10:[[1,1],[2,1],[1,2],[2,2],[1,3],[2,3],[1,4],[2,4],[1,5],[2,5]]
};
function styleCard(el, c) {
  el.className = 'playing' + (['♥','♦'].includes(c.suit) ? ' red' : '') + (!c.rank ? ' joker' : '');
  const corner = c.rank ? faces[c.rank]+'<small>'+c.suit+'</small>' : 'JOKER';
  const center = pips[c.rank] ? '<span class="pips">'+pips[c.rank].map(([x,y]) => '<i style="grid-column:'+(x || '1 / 3')+';grid-row:'+y+'">'+c.suit+'</i>').join('')+'</span>' :
    '<span class="face-symbol">'+(c.rank > 10 ? '♛' : c.suit)+(c.rank > 10 ? '<small>'+c.suit+'</small>' : '')+'</span>';
  el.innerHTML = '<span class="corner">'+corner+'</span>'+center+'<span class="corner end">'+corner+'</span>';
}
function button(parent, label, fn, primary = false, disabled = false) {
  const el = document.createElement('button');
  el.className = primary ? 'primary' : 'secondary';
  el.textContent = label;
  el.disabled = disabled;
  el.onclick = fn;
  parent.append(el);
  return el;
}
function renderMelds(container, melds, owner) {
  container.replaceChildren();
  for (const meld of melds) {
    const group = document.createElement('div');
    group.className = 'laid-run';
    const label = document.createElement('strong');
    label.textContent = owner;
    group.append(label);
    for (const c of meld.cards) {
      const card = document.createElement('span');
      card.className = 'laid-card'+(['♦','♥'].includes(c.suit) ? ' red' : '');
      const taken = meld.takenId === c.id;
      card.textContent = face(c);
      card.setAttribute('aria-label',face(c)+(taken ? ', tomada del descarte' : ''));
      if (taken) {
        const mark = document.createElement('small');
        mark.textContent = 'Descarte';
        card.append(mark);
      }
      group.append(card);
    }
    container.append(group);
  }
}
function choosePile() {
  const options = pilePairs(state.hand, state.pile);
  if (!options.length) return;
  if (options.length === 1) return move('pile', options[0].map(c => c.id));
  show('pair','<h2>Elige tu jugada</h2><p>Vas a tomar '+face(state.pile)+'. Elige las dos cartas que quedarán en la mesa con ella.</p><div id="pair-options"></div>');
  for (const option of options) {
    const cards = orderedRun([...option, state.pile]);
    button($('pair-options'),(sameRank(cards) ? 'Trío' : 'Escalera')+' · '+cards.map(face).join(' · '),() => {
      close();
      move('pile',option.map(c => c.id));
    });
  }
}
function render() {
  const s = state;
  $('mode').textContent = room ? 'Sala '+room.code : 'Modo práctica';
  $('table-name').textContent = room ? 'MESA PRIVADA' : 'MESA DE PRÁCTICA';
  $('rival').textContent = $('their-name').textContent = rival();
  $('friends').lastChild.textContent = room ? ' Mi sala' : ' Jugar con amigos';
  $('hand-number').textContent = 'MANO '+String(s?.number ?? 1).padStart(2,'0');
  $('my-name').textContent = profiles[seat] || 'Tú';
  $('hand-label').textContent = profiles[seat] ? 'Tu mano · '+profiles[seat] : 'Tu mano';
  $('my-avatar').innerHTML = profiles[seat] ? portrait(seat) : '';
  $('their-avatar').innerHTML = room && profiles[seat] ? portrait(1-seat) : '';
  $('my-score').textContent = String(s?.score[0] ?? 0).padStart(2,'0');
  $('their-score').textContent = String(s?.score[1] ?? 0).padStart(2,'0');
  const count = s?.otherCount ?? 0;
  $('backs').innerHTML = Array.from({length:count},(_,i) => {
    const offset = i-(count-1)/2;
    return '<i class="card-back small-back" style="--rot:'+offset*4+'deg;--y:'+offset*offset*.5+'px"></i>';
  }).join('');
  $('stock-label').textContent = s ? 'Mazo · '+s.stockCount : 'Mazo';
  const mayDraw = s?.myTurn && s.phase === 'draw' && !s.result && !busy;
  const canTake = mayDraw && pilePairs(s.hand,s.pile).length > 0;
  $('stock').disabled = !mayDraw;
  $('pile').disabled = !canTake;
  $('pile').title = canTake ? 'Tomar el descarte y bajar una jugada' : 'Necesitas dos cartas libres que formen un trío o una escalera.';
  if (s?.pile) styleCard($('pile'),s.pile);
  else { $('pile').className = 'empty'; $('pile').textContent = '+'; }
  $('pile').setAttribute('aria-label', s?.pile ? 'Tomar '+face(s.pile)+' del descarte' : 'Descarte vacío');
  renderMelds($('my-melds'),s?.melds?.[0] ?? [],'Tu jugada');
  renderMelds($('their-melds'),s?.melds?.[1] ?? [],'Jugada de '+rival());
  const cards = [...(s?.hand ?? [])].sort((a,b) => suits.indexOf(a.suit)-suits.indexOf(b.suit) || a.rank-b.rank);
  $('cards').replaceChildren();
  cards.forEach((c,i) => {
    const el = document.createElement('button');
    styleCard(el,c);
    const offset = i-(cards.length-1)/2;
    el.style.setProperty('--y',offset*offset*.85+'px');
    el.style.setProperty('--rot',offset*2.8+'deg');
    el.style.setProperty('--z',i+1);
    el.setAttribute('aria-label',face(c));
    el.setAttribute('aria-pressed',String(c.id === selected));
    el.classList.toggle('selected', c.id === selected); el.classList.toggle('just-drawn', c.id === drawnId);
    el.disabled = busy || !s.myTurn || s.phase !== 'discard' || !!s.result;
    el.onclick = () => {
      if (selected === c.id) return move('discard');
      selected = c.id;
      render();
      $('cards').children[i]?.focus({preventScroll:true});
    };
    $('cards').append(el);
  });
  const actions = $('actions');
  actions.replaceChildren();
  let turn, hint;
  if (!s) {
    turn = 'Esperando al rival'; hint = 'Comparte el código de tu mesa.';
    button(actions,'Ver sala',friends,true);
  } else if (s.result) {
    turn = resultTitle(s.result); hint = 'Mano '+s.number+' finalizada.';
    button(actions,'Ver cierre',showResult);
    button(actions,'Repartir',nextHand,true,busy);
  } else if (!s.myTurn) {
    turn = 'Turno de '+rival(); hint = 'Espera su descarte.';
  } else if (s.phase === 'draw') {
    turn = 'Tu turno'; hint = canTake ? 'Roba del mazo o baja una jugada con el descarte.' : 'Roba del mazo. El descarte requiere un trío o una escalera.';
    const melds = s.melds?.[0] ?? [];
    if (closing([...s.hand, ...melds.flatMap(m => m.cards)], melds)) {
      hint = 'Ya tienes dos jugadas. Puedes golpear antes de robar.';
      if (!busy) button(actions,'Golpear',() => move('knock'),true).classList.add('knock-button');
    }
    button(actions,'Robar del mazo',() => move('stock'),true,busy);
  } else {
    turn = 'Tu turno'; hint = selected === null ? 'Pulsa dos veces una carta para descartarla.' : 'Pulsa de nuevo '+face(s.hand.find(c => c.id === selected))+' para descartarla.';
    button(actions,'Descartar',() => move('discard'),true,selected === null || busy);
  }
  $('turn').textContent = turn; $('hint').textContent = hint;
  $('activity').replaceChildren();
  for (const e of s?.log.slice(0,6) ?? []) {
    const li = document.createElement('li');
    const verbs = {recibe:'Recibiste',roba:'Robaste',toma:'Tomaste',descarta:'Descartaste',golpea:'Golpeaste'};
    li.textContent = e.you ? e.text.replace(/^\w+/, w => verbs[w] || w).replace(' y abre',' y abriste').replace(' y cierra',' y cerraste').replace(' y baja',' y bajaste') : rival()+' '+e.text;
    $('activity').append(li);
  }
}
function trackDraw(next) {
  if (!next?.myTurn || next.phase !== 'discard' || next.result) drawnId = null;
  else if (state?.myTurn && state.phase === 'draw') drawnId = next.hand.find(c => !state.hand.some(old => old.id === c.id))?.id ?? null;
}
function refreshPractice() {
  const next = view(practice,0); trackDraw(next); state = next;
  localStorage.setItem('golpe-practice-v1',JSON.stringify(practice));
  render();
  clearTimeout(botTimer);
  if (!state.myTurn && !state.result) botTimer = setTimeout(() => {
    if (room) return;
    bot(practice); selected = null; refreshPractice();
    if (state.result) showResult();
  }, 950);
}
async function api(path, method = 'GET', data, key) {
  if (online) {
    if (path === '/api/rooms' || path.endsWith('/join')) return online.openRoom(path.split('/')[3],data.seat);
    return online.request(path.slice(roomPath().length),data);
  }
  const res = await fetch(path, {method, headers:{'Content-Type':'application/json', ...(key ? {Authorization:'Bearer '+key} : {})}, body:data === undefined ? undefined : JSON.stringify(data)});
  const value = await res.json();
  if (!res.ok) throw Object.assign(Error(value.error || 'No se pudo conectar.'), {status:res.status});
  return value;
}
function roomPath() { return '/api/rooms/'+room.code; }
function accept(data) {
  if (data.rev <= rev) return;
  const waiting = !state;
  const ended = state?.result;
  trackDraw(data.state); rev = data.rev; state = data.state; selected = null;
  if (dialogType === 'pair') close();
  render();
  if (waiting && state && dialogType === 'friends') close();
  if (!ended && state?.result) showResult();
  if (ended && !state?.result && dialogType === 'result') close();
}
async function poll() {
  clearTimeout(pollTimer);
  const current = room;
  if (!current) return;
  try {
    const data = await api(roomPath(),'GET',undefined,current.key);
    if (room === current) accept(data);
  } catch (err) {
    if (room !== current) return;
    if ([403,404].includes(err.status)) { leave(); notify('La sala ha caducado. Volviste a la práctica.'); return; }
    $('hint').textContent = 'Reconectando con la sala…';
  }
  if (room === current) pollTimer = setTimeout(poll,1100);
}
async function changeRoom(path, data) {
  const current = room;
  busy = true; render();
  try {
    const result = await api(roomPath()+path,'POST',{...data,rev},current.key);
    if (room === current) accept(result);
  } catch (err) { notify(err.message); }
  finally { busy = false; render(); }
}
async function move(action, pair) {
  if (busy) return;
  if (room) return changeRoom('/move',{action,id:selected,pair});
  try {
    act(practice,0,action,selected,pair); selected = null;
    refreshPractice();
    if (state.result) showResult();
  } catch (err) { notify(err.message); }
}
function nextHand() {
  if ($('dialog').open) close();
  if (room) return changeRoom('/next',{});
  practice = newHand(practice); selected = null; refreshPractice();
}
function resultTitle(result) {
  return result.winner === null ? 'Mano empatada' : result.winner === 'you' ? 'Ganaste la mano' : rival()+' gana la mano';
}
function showResult() {
  if (!state?.result) return;
  const r = state.result;
  const lines = r.layouts.map((layout,i) => {
    const who = i ? rival() : profiles[seat] || 'Tú';
    if (!layout) return '<div class="result-line"><strong>'+who+'</strong><p>Sin dos jugadas · '+(i ? r.opponentHand : [...state.hand,...(state.melds?.[0] ?? []).flatMap(m => m.cards)]).map(face).join(' ')+'</p></div>';
    return '<div class="result-line"><strong>'+who+' · '+layout.points+' puntos</strong><p>'+layout.groups.map(describeRun).join('<br>')+'</p><p>'+(layout.left ? 'Sobra '+face(layout.left) : 'Siete cartas combinadas')+'</p></div>';
  }).join('');
  show('result','<h2>'+resultTitle(r)+'</h2>'+lines+'<button id="next" class="primary wide">Siguiente mano</button>');
  $('next').onclick = nextHand;
}
function rules() {
  show('rules','<h2>Reglas de Golpe</h2><p>Dos jugadores, dos barajas de 52 cartas y cuatro jokers.</p><ol><li><b>Reparte 7 y 8.</b> En la primera mano, el azar decide quién recibe 8. Después, las recibe quien ganó. Quien tiene 8 empieza descartando.</li><li><b>Roba y descarta.</b> Roba del mazo y pulsa dos veces la misma carta libre para descartarla. La primera pulsación la selecciona y la segunda la envía al descarte.</li><li><b>Toma el descarte rival.</b> Puedes tomarlo si formas un trío o una escalera de tres con dos cartas libres de tu mano. Pueden ser dos cartas naturales, o una natural y un joker. Si hay varias parejas válidas, elige una. Las tres cartas quedan boca arriba para ambos jugadores y puedes completar la jugada con una cuarta al cerrar.</li><li><b>Arma tus jugadas.</b> Puedes juntar cartas del mismo valor, incluso del mismo palo si son de barajas distintas. Para una escalera, usa cartas consecutivas del mismo palo. El as puede ir antes del 2 o después del rey. Los jokers sustituyen cartas y puedes combinar varios en una escalera.</li><li><b>Golpea.</b> Al inicio de tu turno, antes de robar, pulsa Golpear. Cuentan las jugadas en mesa y en mano. Si robas del mazo o del descarte, descarta y espera a tu siguiente turno. Necesitas una jugada de 3 y otra de 4, o dos jugadas de 3. El juego acomoda tus jokers y elige el cierre con menos puntos.</li><li><b>Compara las manos.</b> El rival muestra sus 7 cartas. Si solo uno tiene dos jugadas, gana. Si ambos las tienen, gana quien sume menos puntos. Una mano completa vale 0. Si sobra una carta, cuenta su valor: 2–10, J = 11, Q = 12, K = 13 y A = 14. En empate nadie suma y se sortea el próximo reparto.</li></ol><button class="primary wide" id="understood">Volver a la mesa</button>');
  $('understood').onclick = close;
}
function leave() {
  online?.disconnect();
  clearTimeout(pollTimer); room = null; rev = -1; selected = null;
  sessionStorage.removeItem('golpe-room-v1');
  history.replaceState(null,'',location.pathname);
  if ($('dialog').open) close();
  refreshPractice();
}
function friends(code = '') {
  if (room) {
    show('friends','<h2>Mesa privada</h2><p>'+(!state ? 'Comparte este código para que otra persona se siente a la mesa.' : 'Estás jugando en una sala de dos personas.')+'</p><div class="room-code">'+room.code+'</div><button id="copy" class="primary wide">Copiar enlace de la sala</button><button id="leave" class="secondary wide">Volver a practicar</button>');
    $('copy').onclick = async () => {
      const url = new URL(room.invite || location.pathname,location.href); url.searchParams.set('sala',room.code);
      try { await navigator.clipboard.writeText(url.href); $('copy').textContent = 'Enlace copiado'; }
      catch { const input = document.createElement('input'); input.value = url.href; input.readOnly = true; input.style.width = '100%'; $('copy').replaceWith(input); input.select(); }
    };
    $('leave').onclick = leave;
    return;
  }
  show('friends','<h2>Jugar con amigos</h2><p>Crea una mesa para dos y comparte el código con tu rival.</p><button id="create" class="primary wide">Crear sala</button><hr><form id="join"><label for="code">Código de la sala</label><div class="input-row"><input id="code" maxlength="6" required pattern="[a-zA-Z2-9]{6}" autocomplete="off" placeholder="ABC234"><button class="secondary">Unirme</button></div></form><p class="dialog-error" id="error" role="alert"></p>');
  if (!profiles[seat]) return chooseProfile(code);
  const change = document.createElement('button');
  change.className = 'secondary wide';
  change.textContent = profiles[seat]+' · Cambiar perfil';
  change.onclick = () => chooseProfile($('code').value);
  $('dialog-content').prepend(change);
  if (typeof code === 'string') $('code').value = code;
  $('create').onclick = () => enter();
  $('join').onsubmit = e => { e.preventDefault(); enter($('code').value.trim().toUpperCase()); };
}
async function enter(code) {
  const form = $('dialog-content');
  form.querySelectorAll('button').forEach(b => b.disabled = true);
  try {
    room = await api('/api/rooms'+(code ? '/'+code+'/join' : ''),'POST',{seat});
    sessionStorage.setItem('golpe-room-v1',JSON.stringify(room));
    clearTimeout(botTimer); state = null; rev = -1; selected = null;
    history.replaceState(null,'','?sala='+room.code); render(); friends(); poll();
  } catch (err) {
    if ($('error')) $('error').textContent = err.message;
    form.querySelectorAll('button').forEach(b => b.disabled = false);
  }
}
$('stock').onclick = () => move('stock');
$('pile').onclick = choosePile;
document.querySelectorAll('.rules-open').forEach(el => el.onclick = rules);
$('friends').onclick = () => friends();
const invited = new URLSearchParams(location.search).get('sala')?.toUpperCase();
if (invited && invited !== room?.code && /^[A-Z2-9]{6}$/.test(invited)) {
  room = null; refreshPractice(); chooseProfile(invited);
} else if (room) {
  render(); friends(); poll();
} else { refreshPractice(); chooseProfile(); }
