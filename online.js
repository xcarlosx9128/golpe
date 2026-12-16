import {newHand,act,view} from './game.js?v=escaleras-2';
import {connectRelay} from './relay.js?v=marcador-1';

const seatId=i=>'golpe-xcarlosx9128-mesa-personal-v4-'+i;
const ended=()=>Object.assign(Error('La otra persona se desconectó.'),{status:404});
let session;
const scoreKey = 'golpe-marcador-carlos-natie-1';
// Confirmed match score in seat order: Carlos, Natie.
const confirmedScore = [22,24];
function validScore(score) {
  return Array.isArray(score) && score.length === 2 && score.every(n => Number.isSafeInteger(n) && n >= 0);
}
export function savedScore() {
  try {
    const score = JSON.parse(localStorage.getItem(scoreKey));
    if (validScore(score)) return score.map((wins,i) => Math.max(wins,confirmedScore[i]));
  } catch {}
  return confirmedScore.slice();
}
function saveScore(score) {
  if (!validScore(score)) return;
  const value = JSON.stringify(score);
  if (localStorage.getItem(scoreKey) !== value) localStorage.setItem(scoreKey,value);
}
function startHand(s,remoteScore) {
  if (s.game || !validScore(remoteScore)) return;
  const local = savedScore();
  s.game = newHand();
  s.game.score = local.map((n,i)=>Math.max(n,remoteScore[i]));
  saveScore(s.game.score);
  s.rev++;
}

export function watchSeats(update) {
  const last=[0,0], keys=[null,null];
  const relay=connectRelay((msg,from)=>{
    const i=msg.seat;
    if(i!==0 && i!==1) return;
    if(msg.type==='here'){last[i]=Date.now();keys[i]=from;update(i,true);}
    if(msg.type==='bye' && from===keys[i]){last[i]=0;update(i,false);}
  },()=>relay.send({type:'query',nonce:crypto.randomUUID()}));
  const timer=setInterval(()=>{
    last.forEach((ts,i)=>{if(ts && Date.now()-ts>25000){last[i]=0;update(i,false);}});
    relay.send({type:'query',nonce:crypto.randomUUID()});
  },9000);
  return ()=>{clearInterval(timer);relay.close();};
}
export function disconnect() {
  const s=session;
  if(!s) return;
  session=null;
  s.relay?.send({type:'bye',seat:s.seat});
  clearInterval(s.timer);s.relay?.close();s.owner.destroy();s.pending?.reject(ended());
}
function snapshot(s,i){return {rev:s.rev,state:s.game ? view(s.game,i) : null};}
function publish(s,ack) {
  s.latest=snapshot(s,0);
  s.relay.send({type:'state',...snapshot(s,1),ack},s.other);
}
function perform(s,i,path,data) {
  if(!s.game || data.rev!==s.rev) throw Error('La mesa cambió. Revisa tu mano.');
  if(path==='/next' && s.game.result) s.game=newHand(s.game);
  else if(path==='/move') act(s.game,i,data.action,data.id,data.pair);
  else throw Error('Jugada no disponible.');
  if (s.game.result) saveScore(s.game.score);
  s.rev++;
}
function announce(s){s.relay.send({type:'here',seat:s.seat,nonce:crypto.randomUUID()});}
function receive(s,msg,from,privateMessage) {
  if(session!==s) return;
  if(msg.type==='query'){announce(s);return;}
  if(msg.type==='here' && msg.seat===1-s.seat && (!s.other || from===s.other)){
    s.last=Date.now();
    if(!s.other || (s.seat===1 && !s.latest.state)){
      s.other=from;
      s.relay.send({type:'ready',seat:s.seat,score:savedScore()},from);
    }
    return;
  }
  if(msg.type==='bye' && from===s.other){disconnect();return;}
  if(!privateMessage || (s.other && s.other!==from)) return;
  if(msg.type==='ready' && msg.seat===1-s.seat){
    s.other=from;s.last=Date.now();
    if(s.seat===0){
      startHand(s,msg.score);
      if(!s.game) return;
      publish(s);
    } else s.relay.send({type:'sync',rev:s.latest.rev,score:savedScore()},from);
    return;
  }
  if(from!==s.other) return;
  s.last=Date.now();
  if(s.seat===0){
    if(msg.type==='sync'){
      startHand(s,msg.score);
      if(!s.game) return;
      if(msg.rev!==s.rev) publish(s);
    } else if(msg.type==='move'){
      if(s.lastAck===msg.id){publish(s,msg.id);return;}
      try {perform(s,1,msg.path,msg.data);s.lastAck=msg.id;publish(s,msg.id);}
      catch(err){s.relay.send({type:'error',id:msg.id,message:err.message},from);}
    }
  } else if(msg.type==='state' && Number.isInteger(msg.rev) && msg.state){
    if(msg.rev>=s.latest.rev && validScore(msg.state.score)) {
      s.latest={rev:msg.rev,state:msg.state};
      saveScore([msg.state.score[1],msg.state.score[0]]);
    }
    if(msg.ack && msg.ack===s.pending?.id) s.pending.resolve(s.latest);
  } else if(msg.type==='error' && s.pending?.id===msg.id) s.pending.reject(Error(msg.message));
}
export async function claim(seat) {
  disconnect();
  const owner=new Peer(seatId(seat));
  const s={seat,owner,other:null,game:null,rev:0,latest:{rev:0,state:null},last:0};
  session=s;
  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('No se pudo reservar el perfil. Vuelve a intentarlo.')),18000);
      owner.on('open',()=>{clearTimeout(timer);resolve();});
      owner.on('error',err=>{clearTimeout(timer);reject(Error(err.type==='unavailable-id'?'Este perfil está ocupado.':'No se pudo conectar a la mesa.'));});
    });
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('No se pudo conectar al reparto. Vuelve a intentarlo.')),18000);
      s.relay=connectRelay((...args)=>receive(s,...args),()=>{
        clearTimeout(timer);announce(s);s.relay.send({type:'query',nonce:crypto.randomUUID()});resolve();
      });
    });
    s.timer=setInterval(()=>{
      announce(s);
      if(s.seat===1 && s.other) s.relay.send({type:'sync',rev:s.latest.rev,score:savedScore()},s.other);
      if(s.other && Date.now()-s.last>90000) disconnect();
    },5000);
    return {seat};
  } catch(err){disconnect();throw err;}
}
export async function request(path,data) {
  const s=session;
  if(!s || s.owner.destroyed) throw ended();
  if(!data) return s.latest;
  if(s.seat===0){perform(s,0,path,data);publish(s);return s.latest;}
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    const send=()=>s.relay.send({type:'move',id,path,data},s.other);
    const retry=setInterval(send,2500);
    const timeout=setTimeout(()=>s.pending?.reject(Error('No hubo respuesta. Comprueba la conexión.')),15000);
    function finish(){clearTimeout(timeout);clearInterval(retry);s.pending=null;}
    s.pending={id,resolve:v=>{finish();resolve(v);},reject:e=>{finish();reject(e);}};
    send();
  });
}
