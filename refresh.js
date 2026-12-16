'use strict';
/* Refresh once after a connection returns, or when an installed release has finished caching. */
window.startDamaneUpdates = function ({captureView,onReachable,onAvailability}) {
  const fromFile=location.protocol==='file:';
  const workers=!fromFile && window.isSecureContext && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
  const current=window.DAMANE_RELEASE.id;
  let missed=!navigator.onLine, reconnect=false, checking=false, checkAgain=false, reloading=false;
  let pending='', retry=0, lastUpdate=0, registration=null;
  function rememberBuild(value) {
    try {
      const previous=sessionStorage.getItem('yd-reload-build');
      if(value) sessionStorage.setItem('yd-reload-build',value);
      return previous;
    } catch {return null;}
  }
  function register() {
    if(!workers) return Promise.resolve(null);
    if(!registration) registration=workers.register('sw.js',{updateViaCache:'none'}).catch(()=>{registration=null;return null;});
    return registration;
  }
  function activeBuild() {
    const controller=workers?.controller;
    if(!controller) return Promise.resolve(null);
    return new Promise(resolve=>{
      const channel=new MessageChannel();
      const finish=id=>{clearTimeout(timer);channel.port1.close();resolve(id);};
      const timer=setTimeout(()=>finish(null),1000);
      channel.port1.onmessage=e=>finish(e.data);
      try {controller.postMessage('damane-release',[channel.port2]);} catch {finish(null);}
    });
  }
  function apply() {
    clearTimeout(retry);
    if(!pending || reloading || document.hidden || !navigator.onLine) return;
    if(!captureView()) {retry=setTimeout(apply,1000);return;}
    reloading=true;
    rememberBuild(pending);
    location.reload();
  }
  async function check() {
    if(reloading || document.hidden || !navigator.onLine) return;
    if(checking) {checkAgain=true;return;}
    checking=true;
    try {
      let next=current;
      if(!fromFile) {
        const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),4500);
        try {
          const reply=await fetch('release.json',{cache:'no-store',credentials:'omit',signal:controller.signal});
          if(!reply.ok) throw Error();
          const value=await reply.json();
          if(value.app!=='Yarya Damane' || !/^[a-f0-9]{16}$/.test(value.id)) throw Error();
          next=value.id;
        } finally {clearTimeout(timer);}
      }
      reconnect ||= missed;
      if(missed) {missed=false;onReachable();}
      const changed=next!==current;
      if(!changed && !reconnect && !pending) return;
      // One refresh per build also protects plain HTTP hosts using a stale intermediary cache.
      if(changed && !reconnect && rememberBuild()===next && !pending) return;
      if(workers) {
        const reg=await register();
        if(reg && (changed || reconnect) && Date.now()-lastUpdate>3000) {
          lastUpdate=Date.now();
          try {await reg.update();} catch {if(changed)return;}
        }
        if(changed && workers.controller && await activeBuild()!==next) return;
      }
      reconnect=false;pending=next;apply();
    } catch {missed=true;}
    finally {
      checking=false;
      if(checkAgain && !reloading) {checkAgain=false;setTimeout(check,0);}
    }
  }
  workers?.addEventListener('controllerchange',check);
  if(workers) {
    onAvailability('savingOffline');
    register().then(reg=>{
      if(!reg) {onAvailability('offlineHTTPS');return;}
      workers.ready.then(()=>onAvailability('offlineReady'));
    });
  } else onAvailability(fromFile?'offlineReady':'offlineHTTPS');
  window.addEventListener('offline',()=>{missed=true;clearTimeout(retry);});
  window.addEventListener('online',()=>{missed=true;void check();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
  window.addEventListener('pageshow',()=>{void check();});
  setInterval(check,30000);
  void check();
};
