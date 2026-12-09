import { subscribeAuthStateChanges } from './auth-lifecycle';

/** Coalesce return events. Auth invalidation is immediate and gets a fresh read after an older one. */
export function watchAccountRefresh(refresh: () => Promise<void>, invalidate: () => void): () => void {
  let active=true,running=false,again=false;
  const read=async()=>{
    if(running)return;
    running=true;
    try{await refresh();}finally{running=false;if(active&&again){again=false;void read();}}
  };
  const returned=()=>{if(document.visibilityState==='visible')void read();};
  const unsubscribe=subscribeAuthStateChanges(()=>{invalidate();if(running)again=true;else void read();});
  window.addEventListener('focus',returned);document.addEventListener('visibilitychange',returned);
  return()=>{active=false;unsubscribe();window.removeEventListener('focus',returned);document.removeEventListener('visibilitychange',returned);};
}
