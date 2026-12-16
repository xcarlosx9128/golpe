import {newHand, act, view} from './game.js';

const seatId = i => 'golpe-xcarlosx9128-mesa-personal-v2-'+i;
let owner, channel, mySeat, game, revision, latest, pending, retry;
const ended = () => Object.assign(Error('Se perdió la conexión con la mesa.'),{status:404});

// Keep a lightweight connection to each occupied seat while the selector is visible.
export function watchSeats(update) {
  let observer, stopped = false, timer;
  const links = new Map();
  function probe() {
    if (!observer?.open) return;
    for (const i of [0,1]) {
      if (links.has(i)) continue;
      const link = observer.connect(seatId(i),{metadata:{presence:true}});
      links.set(i,link);
      setTimeout(()=>{if (!stopped && links.get(i)===link && !link.open) {links.delete(i);link.close();update(i,false);}},5500);
      link.on('open',()=>{if (!stopped) update(i,true);});
      link.on('close',()=>{if (!stopped && links.get(i) === link) {links.delete(i);update(i,false);}});
    }
  }
  function start() {
    observer = new Peer();
    observer.on('open',probe);
    observer.on('error',err=>{
      if (err.type === 'peer-unavailable') {
        for (const [i,link] of links) if (err.message.includes(seatId(i)) && !link.open) {
          links.delete(i); link.close(); if (!stopped) update(i,false);
        }
      }
    });
  }
  start();
  timer = setInterval(()=>{
    if (observer.destroyed || observer.disconnected) { observer.destroy();links.clear();start(); }
    else probe();
  },2000);
  return ()=>{stopped=true;clearInterval(timer);observer.destroy();};
}
export function disconnect() {
  clearInterval(retry);
  const old=owner;
  owner=null;channel=null;old?.destroy();
  pending?.reject(ended());pending=null;
}
function snapshot(i) {return {rev:revision,state:game ? view(game,i) : null};}
function publish() {latest=snapshot(0);channel.send(snapshot(1));}
function perform(i,path,data) {
  if (!game || data.rev!==revision) throw Error('La mesa cambió. Revisa tu mano.');
  if (path==='/next' && game.result) game=newHand(game);
  else if(path==='/move') act(game,i,data.action,data.id,data.pair);
  else throw Error('Jugada no disponible.');
  revision++;publish();
}
export async function claim(seat) {
  disconnect();
  mySeat=seat;game=null;revision=0;latest={rev:0,state:null};
  const instance=new Peer(seatId(seat));
  owner=instance;
  function wire(link) {
    channel=link;
    setTimeout(()=>{if(owner===instance && channel===link && !link.open){channel=null;link.close();}},6500);
    link.on('open',()=>{
      if (owner===instance && seat===0) {game=newHand();revision++;publish();}
    });
    link.on('close',()=>{
      if (owner!==instance || channel!==link) return;
      channel=null;
      if(game || latest.state) disconnect();
    });
    link.on('error',()=>link.close());
    link.on('data',msg=>{
      if(owner!==instance || !msg || typeof msg!=='object') return;
      if(seat===0) {
        try {perform(1,msg.path,msg.data);} catch(err){link.send({error:err.message});}
      } else if (!/[<>&]/.test(JSON.stringify(msg))) {
        if(msg.error) pending?.reject(Error(msg.error));
        else if(Number.isInteger(msg.rev) && msg.state){latest=msg;pending?.resolve(msg);}
        pending=null;
      }
    });
  }
  function findCarlos() {
    if(owner===instance && instance.open && !channel) wire(instance.connect(seatId(0),{reliable:true}));
  }
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('No se pudo conectar. Vuelve a tocar tu perfil.')),20000);
    instance.on('open',()=>{
      clearTimeout(timeout);resolve();
      if(seat===1){findCarlos();retry=setInterval(findCarlos,1800);}
    });
    instance.on('error',err=>{
      if(err.type==='peer-unavailable' && seat===1 && !channel?.open){channel?.close();channel=null;return;}
      clearTimeout(timeout);
      reject(Error(err.type==='unavailable-id'?'Este perfil está ocupado.':'No se pudo conectar a la mesa.'));
    });
    instance.on('connection',link=>{
      if(link.metadata?.presence) return;
      if(seat===0 && link.peer===seatId(1) && !channel) wire(link);
      else link.close();
    });
  }).catch(err=>{disconnect();throw err;});
  return {seat};
}
export async function request(path,data) {
  if(!owner || owner.destroyed) throw ended();
  if(!data) return latest;
  if(!channel?.open) throw ended();
  if(mySeat===0){perform(0,path,data);return latest;}
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending=null;reject(ended());},12000);
    pending={resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}};
    channel.send({path,data});
  });
}
