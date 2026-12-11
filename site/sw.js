// EventSolutions App — service worker.
// The page opens from the saved copy at once; a new version comes with a new
// worker (CACHE changes each release), which saves the new page and the open app
// offers to reload.
// Libraries from the CDN are left to the browser's own cache (going through this
// worker they failed to load on some phones: the vote page stayed on „Kraunama…“).
// Data (Supabase) is never cached here.
const CACHE = 'es-app-v906';
const SHELL = ['./vendor/supabase-2.117.2.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/badge-96.png', './fonts/Barlow-Regular.woff2', './fonts/Barlow-Medium.woff2'];

// Cloudflare Pages redirects /index.html to /: a redirected response can't answer a page load (the browser shows
// ERR_FAILED), so the page is taken from ./ and every saved copy is made a plain (not redirected) response
function plain(res){
  if(!res || !res.redirected) return Promise.resolve(res);
  return res.blob().then(b=>new Response(b, { status:res.status, statusText:res.statusText, headers:res.headers }));
}
function savePage(c){
  return fetch('./', { cache:'reload' }).then(plain).then(res=>{ if(res && res.ok) return c.put('./index.html', res); });
}
// Staged releases (sql/app_release.sql): a new version reaches the Super Admin first. Everyone else keeps the copy
// of the page they have until the Super Admin presses „Išleisti visiems“ – the open app then asks for the new page
// ('refresh-page'). The page tells this worker who is signed in (es-meta → /__meta: { super }).
const META = 'es-meta';
const SB_URL = 'https://yakmikxkcudwloxruhvx.supabase.co', SB_KEY = 'sb_publishable_OYVSooEWr-aPd__NPM8G3g_MQrSAXbI';
const vnum = v=>+((String(v||'').match(/\d+/)||[0])[0]);
function metaGet(){ return caches.open(META).then(c=>c.match('/__meta')).then(r=>r ? r.json() : {}).catch(()=>({})); }
function metaSet(patch){ return caches.open(META).then(c=>c.match('/__meta').then(r=>r ? r.json() : {}).catch(()=>({})).then(m=>c.put('/__meta', new Response(JSON.stringify(Object.assign(m, patch)), { headers:{ 'Content-Type':'application/json' } })))).catch(()=>{}); }
function released(){
  const ctl = new AbortController(), t = setTimeout(()=>ctl.abort(), 6000);
  return fetch(SB_URL+'/rest/v1/app_release?select=version&id=eq.1', { headers:{ apikey:SB_KEY, Authorization:'Bearer '+SB_KEY }, signal:ctl.signal, cache:'no-store' })
    .then(r=>r.ok ? r.json() : null).then(a=>a && a[0] ? a[0].version : null).catch(()=>null).finally(()=>clearTimeout(t));
}
// the page this device already has (from the previous version's cache)
function oldPage(){
  return caches.keys().then(keys=>Promise.all(keys.filter(k=>/^es-app-/.test(k) && k!==CACHE).map(k=>caches.open(k).then(c=>c.match('./index.html'))))).then(l=>l.find(Boolean) || null).catch(()=>null);
}
async function pageFor(c){
  const m = await metaGet();
  if(!m.super){
    const rel = await released();
    if(rel && vnum(rel) < vnum(CACHE)){
      const old = await oldPage();
      if(old){ await c.put('./index.html', await plain(old)); await metaSet({ gated:CACHE }); return; }
    }
  }
  await metaSet({ gated:'' });
  return savePage(c);
}
self.addEventListener('install', e=>{
  e.waitUntil(caches.open(CACHE).then(c=>Promise.all([pageFor(c), c.addAll(SHELL.map(u=>new Request(u, { cache:'reload' })))])).then(()=>self.skipWaiting()));
});
// a release that must not wait for „Atnaujinti“ (a security fix): every open window that gets the new page reloads.
// It names its own version, so the next release (a new CACHE) does not force anything. The reload is asked only AFTER
// the activation: a window's reload is a page load this worker answers, and it answers nothing while still activating –
// waiting for it inside waitUntil locks both (v619: the app stayed black).
const FORCE_FOR = 'es-app-v898';
self.addEventListener('activate', e=>{
  const done = caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE && k!==META).map(k=>caches.delete(k)))).then(()=>self.clients.claim()).catch(()=>{});
  e.waitUntil(done);
  if(FORCE_FOR===CACHE) done.then(()=>new Promise(r=>setTimeout(r, 300))).then(()=>metaGet()).then(m=>m.gated ? null : self.clients.matchAll({ type:'window' }))
    .then(L=>(L||[]).forEach(c=>c.navigate(c.url).catch(()=>{}))).catch(()=>{});
});
// the version was released to everyone (or this is the Super Admin): take the newest page now
self.addEventListener('message', e=>{
  const d = e.data || {};
  if(d.type!=='refresh-page') return;
  e.waitUntil(caches.open(CACHE).then(c=>savePage(c)).then(()=>metaSet({ gated:'' })).then(()=>{ if(e.source) e.source.postMessage({ type:'page-refreshed' }); }).catch(()=>{}));
});
self.addEventListener('fetch', e=>{
  const req = e.request;
  if(req.method!=='GET') return;
  const url = new URL(req.url);
  // an older copy of the page still asks the CDN for the database library (on some phones that request hung
  // and held the start ~15 s): answer it with the same file kept here
  if(url.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/dist/umd/supabase.js'){
    e.respondWith(caches.match('./vendor/supabase-2.117.2.js').then(hit=>hit ? plain(hit) : fetch(req)).catch(()=>fetch(req)));
    return;
  }
  if(url.origin!==self.location.origin) return;           // Supabase, CDN, fonts: straight to the network
  if(/\.(apk|exe|part\d+)$|\/EventSolutions-Setup\.json$/i.test(url.pathname)) return;   // app downloads: never cached (and never stored as index.html)
  // other pages (the voting page …): from the network, the saved copy only offline
  // (the app is only the root: a folder's page, e.g. /slack-emoji/, is another page – it used to open the app instead)
  const root = new URL('./', self.registration.scope).pathname;
  if(req.mode==='navigate' && url.pathname!==root && url.pathname!==root+'index.html' && url.pathname!==root+'chat'){   // /chat = ES Chatas, the same page
    e.respondWith(fetch(req).then(res=>{ if(res.ok && !res.redirected){ const copy = res.clone(); caches.open(CACHE).then(c=>c.put(url.pathname, copy)); } return res; }).catch(()=>caches.match(url.pathname).then(plain)));
    return;
  }
  // a link for guests (a wish, a vote, the screen, a shared page): always the newest page from the network – the saved
  // copy may be an older version that does not know the link yet (it opened the app instead); offline – the saved copy
  if(req.mode==='navigate' && /[?&](linketi|linkejimai|balsuoti|rezultatai|balsavimai|share|svecias|invresp|ttpin|ledp)=/.test(url.search)){
    e.respondWith(fetch(req).catch(()=>caches.match('./index.html').then(plain)));
    return;
  }
  // the app itself: the saved copy opens at once (no waiting for the network, no 1 MB download each start).
  // Each release ships a new worker that saves the new page when it installs; the open app then offers to reload.
  if(req.mode==='navigate'){
    const net = ()=>fetch(req).then(res=>{
      if(res.ok && !res.redirected){ const copy = res.clone(); caches.open(CACHE).then(c=>c.put('./index.html', copy)); }
      return res;
    });
    e.respondWith(caches.match('./index.html').then(saved=>saved && saved.ok ? plain(saved) : net()).catch(()=>net()));
    return;
  }
  e.respondWith(caches.match(req).then(hit=>hit ? plain(hit) : fetch(req).then(res=>{
    if(res.ok && !res.redirected){ const copy = res.clone(); caches.open(CACHE).then(c=>c.put(req, copy)); }
    return res;
  })));
});

// Pranešimai (push). Kai programos langas yra priekyje (aktyvus), pranešimą
// jis parodo pats (perduodame jam) – sistemos pranešimo nekartojame. Kitais
// atvejais (langas fone, kitame monitoriuje, uždarytas) – visada sistemos
// pranešimas. iPhone reikalauja kiekvieną push parodyti, tad ten rodome visada.
const IOS = /iPhone|iPad|iPod/.test(self.navigator.userAgent||'');
// the small icon in the phone's status bar must be a white silhouette on transparent (otherwise a white square);
// on a phone the notification shows only the app icon, no big picture on the right
const PHONE = /android|iphone|ipad|ipod/i.test(self.navigator.userAgent || '');
const NOTE_ICONS = PHONE ? { badge: 'icons/badge-96.png' } : { icon: 'icons/icon-192.png', badge: 'icons/badge-96.png' };
self.addEventListener('push', e=>{
  let d = {};
  try{ d = e.data ? e.data.json() : {}; }catch(_){ d = {body: e.data ? e.data.text() : ''}; }
  const title = d.title || 'EventSolutions App';
  e.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(list=>{
    const front = list.filter(c=>c.focused && c.visibilityState==='visible');
    if(d.kind!=='dial' && !IOS && front.length){ front.forEach(c=>c.postMessage({ type:'push-in', d })); return; }
    const call = d.kind==='call' && d.call_id;
    // „skambinti šiam žmogui“ iš kompiuterio: rodoma net programai esant atidarytai
    if(d.kind==='dial') return self.registration.showNotification(title, {
      body: d.body || '', tag: 'dial', renotify: true, requireInteraction: true,
      ...NOTE_ICONS, vibrate: [300, 150, 300],
      data: {url: d.url || './', kind: 'dial'}, actions: [{action: 'dial', title: '📞 Skambinti'}]
    });
    return self.registration.showNotification(title, Object.assign({
      // iPhone has no „renotify“: a notice with the same tag (the same chat) replaced the last one silently – the locked
      // phone showed only the first message; there every message gets its own notice
      body: d.body || '', tag: IOS && d.kind!=='call' ? (d.tag || 'es') + '-' + Date.now() : (d.tag || 'es'), renotify: true,
      ...NOTE_ICONS,
      data: {url: d.url || './', kind: d.kind || '', meet: d.meet || '', call: d.call_id || ''}
    }, call ? {
      // vaizdo skambutis: skamba, kol atsakysi (Priimti -> iškart Google Meet)
      requireInteraction: true, vibrate: [400, 200, 400, 200, 400, 200, 400],
      actions: [{action: 'accept', title: '✅ Priimti'}, {action: 'decline', title: '❌ Atmesti'}]
    } : {}));
  }));
});
self.addEventListener('notificationclick', e=>{
  e.notification.close();
  const nd = e.notification.data || {};
  if(nd.kind==='call' && nd.call && (e.action==='accept' || e.action==='decline')){
    const status = e.action==='accept' ? 'accepted' : 'declined';
    e.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(list=>{
      const c = list.find(x=>x.url.startsWith(self.registration.scope));
      if(status==='declined'){ if(c) c.postMessage({type:'call-answer', call:nd.call, status}); return; }
      // Google Meet: straight into the meeting
      if(/^https:\/\/meet\.google\.com\//.test(nd.meet)){ if(c) c.postMessage({type:'call-answer', call:nd.call, status}); return self.clients.openWindow(nd.meet); }
      // Daily: the call opens inside the app
      if(c){ c.postMessage({type:'call-join', call:nd.call}); return c.focus(); }
      return self.clients.openWindow(new URL('./?call='+encodeURIComponent(nd.call)+'&join=1', self.registration.scope).href);
    }));
    return;
  }
  if(nd.kind==='dial'){
    // the app opens with a big „Skambinti“ button (one tap starts the call)
    const u = new URL(nd.url || './', self.registration.scope), phone = u.searchParams.get('dial'), who = u.searchParams.get('who') || '';
    e.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(list=>{
      const c = list.find(x=>x.url.startsWith(self.registration.scope));
      if(c){ c.postMessage({type:'dial', phone, who}); return c.focus(); }
      return self.clients.openWindow(u.href);
    }));
    return;
  }
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  const sp = new URL(url).searchParams, chat = sp.get('chat'), thread = sp.get('thread'), meeting = sp.get('meeting'), call = sp.get('call');
  e.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(list=>{
    // a chat notification goes to the ES Chatas window (/chat) when one is open
    const c = (chat && list.find(x=>new URL(x.url).pathname===new URL('./chat', self.registration.scope).pathname)) || list.find(x=>x.url.startsWith(self.registration.scope));
    if(c){ if(chat) c.postMessage({type:'open-chat', chat, thread}); if(meeting) c.postMessage({type:'open-meeting', id:meeting}); if(call) c.postMessage({type:'open-call', call});
      if(['task','gear','event','invoice','feedback','leave','admin','tracker','mail'].some(k=>sp.get(k))) c.postMessage({type:'open-url', url});
      return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
