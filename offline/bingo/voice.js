(() => {
  'use strict';
  let sdkPromise, client, track, pending, generation=0, muteAll=false, mic=false, activated=false;
  const muted=new Set(), peers=new Map();
  function sdk(){
    if(window.AgoraRTC)return Promise.resolve(window.AgoraRTC);
    if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
      const tag=document.createElement('script');tag.src='vendor/AgoraRTC_N-4.20.2.js';
      const fail=()=>{clearTimeout(timer);tag.remove();sdkPromise=null;reject(Error('VOICE'));};
      const timer=setTimeout(fail,14000);
      tag.onload=()=>{clearTimeout(timer);window.AgoraRTC?resolve(window.AgoraRTC):fail();};
      tag.onerror=fail;document.head.append(tag);
    });
    return sdkPromise;
  }
  function apply(user) {
    const audio=user.audioTrack;
    if(!audio)return;
    if(muteAll || muted.has(String(user.uid))) audio.stop(); else audio.play();
  }
  async function getToken(channel,uid) {
    if(!window.BingoConfig.voiceTokenEndpoint)return null;
    const url=new URL(window.BingoConfig.voiceTokenEndpoint,location.href);
    url.searchParams.set('channel',channel);url.searchParams.set('uid',uid);
    const res=await fetch(url,{cache:'no-store'});if(!res.ok)throw Error('VOICE');
    const value=await res.json();if(!value.token)throw Error('VOICE');return value.token;
  }
  async function connect(session){
    if(activated)return;
    if(pending)return pending;
    if(!window.isSecureContext)throw Error('HTTPS');
    const version=generation;
    const channel=session.roomId?'Bingo_'+session.roomCode+'_'+session.roomId:session.roomCode;
    const job=(async()=>{
      let next;
      try {
        const rtc=await sdk();
        if(version!==generation)throw Error('CANCELLED');
        next=rtc.createClient({mode:'rtc',codec:'vp8'});client=next;
        next.on('user-published',async(user,type)=>{
          if(type!=='audio')return;
          try{await next.subscribe(user,type);if(version===generation){peers.set(String(user.uid),user);apply(user);}}catch{}
        });
        const remove=user=>peers.delete(String(user.uid));
        next.on('user-unpublished',remove);next.on('user-left',remove);
        next.on('token-privilege-will-expire',async()=>{try{const t=await getToken(channel,session.playerId);if(t && version===generation)await next.renewToken(t);}catch{}});
        const token=await getToken(channel,session.playerId);
        if(version!==generation)throw Error('CANCELLED');
        await next.join(window.BingoConfig.agoraAppId,channel,token,session.playerId);
        if(version!==generation)throw Error('CANCELLED');
        activated=true;
      } catch(e) {
        if(next)await next.leave().catch(()=>{});
        if(version===generation){client=null;activated=false;}
        throw e.message==='CANCELLED'?e:Error('VOICE');
      }
    })();
    pending=job;
    try{await job;}finally{if(pending===job)pending=null;}
  }
  async function toggleMic(session) {
    await connect(session);
    const version=generation;
    if(!track) {
      let local;
      try{
        local=await window.AgoraRTC.createMicrophoneAudioTrack();
        if(version!==generation)throw Error('CANCELLED');
        await client.publish(local);
        if(version!==generation)throw Error('CANCELLED');
        track=local;mic=true;
      }catch(e){local?.stop();local?.close();throw Error(e.message==='CANCELLED'?'CANCELLED':'MIC');}
    } else {await track.setMuted(mic);mic=!mic;}
  }
  function leave(){
    generation++;pending=null;activated=false;mic=false;muteAll=false;muted.clear();peers.clear();
    const local=track,previous=client;track=null;client=null;
    if(local){local.stop();local.close();}
    if(previous){previous.removeAllListeners();previous.leave().catch(()=>{});}
  }
  window.BingoVoice={connect,toggleMic,leave,state:()=>({active:activated,mic,muteAll}),muted:id=>muted.has(id),
    toggleAll(){muteAll=!muteAll;peers.forEach(apply);},
    toggle(id){if(muted.has(id))muted.delete(id);else muted.add(id);const u=peers.get(id);if(u)apply(u);}
  };
})();
