/* EventSolutions – PARODOMOJI VERSIJA (/demo). Built into site/demo.html by site-tools/demo_build.py.
   The page runs the real app, but:
   * it never reaches the real database: every Supabase request (REST, auth, storage, functions, realtime) is answered here
     from a made-up database kept in this browser; the page's own CSP (connect-src) blocks Supabase as a second lock;
   * it never touches the real app's data in this browser: localStorage / sessionStorage / caches / BroadcastChannel are
     separate (prefix „esDemo:“) and no service worker is registered;
   * all data are invented (people, clients, events, items). „Atstatyti“ starts again from the same invented data. */
(function(){
  'use strict';
  var REF = 'yakmikxkcudwloxruhvx', SBH = REF + '.supabase.co', ME = 'd0000000-0000-4000-8000-000000000001', NS = 'esDemo:', SEED_V = 6;
  window.__ES_DEMO = true;

  /* ---------- 1. storage: a separate namespace ---------- */
  function mkStore(real, ns){
    var mem = {};
    function keys(){
      var out = [], seen = {};
      try{ for(var i = 0; real && i < real.length; i++){ var k = real.key(i); if(k && k.indexOf(ns) === 0){ out.push(k.slice(ns.length)); seen[k.slice(ns.length)] = 1; } } }catch(e){}
      Object.keys(mem).forEach(function(k){ if(!seen[k]) out.push(k); });
      return out;
    }
    var api = {
      getItem: function(k){ k = String(k); try{ var v = real ? real.getItem(ns + k) : null; if(v != null) return v; }catch(e){} return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function(k, v){ k = String(k); v = String(v); mem[k] = v; try{ if(real) real.setItem(ns + k, v); }catch(e){} },
      removeItem: function(k){ k = String(k); delete mem[k]; try{ if(real) real.removeItem(ns + k); }catch(e){} },
      clear: function(){ keys().forEach(function(k){ api.removeItem(k); }); },
      key: function(i){ var a = keys(); return i < a.length ? a[i] : null; }
    };
    return new Proxy(api, {
      get: function(t, p){ if(p === 'length') return keys().length; if(p in t) return t[p]; if(typeof p === 'string') return t.getItem(p); return undefined; },
      set: function(t, p, v){ t.setItem(p, v); return true; },
      has: function(t, p){ return p in t || t.getItem(p) != null; },
      deleteProperty: function(t, p){ t.removeItem(p); return true; },
      ownKeys: function(){ return keys(); },
      getOwnPropertyDescriptor: function(t, p){ var v = t.getItem(p); return v == null ? undefined : { value:v, enumerable:true, configurable:true, writable:true }; }
    });
  }
  var realLS = null, realSS = null;
  try{ realLS = window.localStorage; }catch(e){}
  try{ realSS = window.sessionStorage; }catch(e){}
  var LS = mkStore(realLS, NS), SS = mkStore(realSS, NS);
  var ok = true;
  try{ Object.defineProperty(window, 'localStorage', { value:LS, configurable:true, writable:false }); }catch(e){ ok = false; }
  try{ Object.defineProperty(window, 'sessionStorage', { value:SS, configurable:true, writable:false }); }catch(e){ ok = false; }
  if(window.localStorage !== LS || window.sessionStorage !== SS) ok = false;
  // without the separate storage the demo would write over the real app's sign-in in this browser: stop the app
  window.__ES_DEMO_FAIL = !ok;
  if(!ok){ document.addEventListener('DOMContentLoaded', function(){ document.body.innerHTML = '<div style="font:16px sans-serif;padding:40px;text-align:center">Ši naršyklė parodomosios versijos nepalaiko. Atidaryk ją kita naršykle (Chrome, Safari, Firefox).</div>'; }); return; }

  // caches (the page keeps a few things there): in memory only
  var memCaches = {};
  function mkCache(){ var m = {}; return {
    match: function(r){ var k = typeof r === 'string' ? r : r.url; return Promise.resolve(m[k] ? m[k].clone() : undefined); },
    put: function(r, res){ m[typeof r === 'string' ? r : r.url] = res; return Promise.resolve(); },
    delete: function(r){ var k = typeof r === 'string' ? r : r.url, had = !!m[k]; delete m[k]; return Promise.resolve(had); },
    keys: function(){ return Promise.resolve(Object.keys(m).map(function(k){ return new Request(k); })); },
    add: function(){ return Promise.resolve(); }, addAll: function(){ return Promise.resolve(); }
  }; }
  try{ Object.defineProperty(window, 'caches', { configurable:true, value:{
    open: function(n){ return Promise.resolve(memCaches[n] || (memCaches[n] = mkCache())); },
    match: function(r){ return Promise.all(Object.keys(memCaches).map(function(n){ return memCaches[n].match(r); })).then(function(a){ return a.filter(Boolean)[0]; }); },
    keys: function(){ return Promise.resolve(Object.keys(memCaches)); },
    has: function(n){ return Promise.resolve(!!memCaches[n]); },
    delete: function(n){ var h = !!memCaches[n]; delete memCaches[n]; return Promise.resolve(h); }
  } }); }catch(e){}
  // other tabs of the real app must not hear this one
  if(window.BroadcastChannel){ var BC = window.BroadcastChannel; window.BroadcastChannel = function(name){ return new BC(NS + name); }; window.BroadcastChannel.prototype = BC.prototype; }
  // no service worker: the real app's worker (and its release state) stays untouched
  var never = new Promise(function(){});
  try{ Object.defineProperty(navigator, 'serviceWorker', { configurable:true, value:{
    register: function(){ return never; }, ready: never, controller: null,
    getRegistration: function(){ return Promise.resolve(undefined); }, getRegistrations: function(){ return Promise.resolve([]); },
    addEventListener: function(){}, removeEventListener: function(){}, startMessages: function(){}
  } }); }catch(e){}

  /* ---------- 2. who is signed in: the demo user (Super Admin level – everything is visible) ---------- */
  var b64 = function(o){ return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  var exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  var USER = { id:ME, aud:'authenticated', role:'authenticated', email:'demo@pavyzdys.lt', app_metadata:{ provider:'email' }, user_metadata:{}, created_at:'2025-01-10T08:00:00Z' };
  var SESSION = { access_token: b64({ alg:'HS256', typ:'JWT' }) + '.' + b64({ sub:ME, exp:exp, role:'authenticated', aud:'authenticated' }) + '.demo', refresh_token:'demo', token_type:'bearer', expires_in:30 * 86400, expires_at:exp, user:USER };
  var PROF = { id:ME, email:'demo@pavyzdys.lt', full_name:'Demo Vartotojas', first_name:'Demo', last_name:'Vartotojas', role:'admin', level:'super', phone:'+370 600 00000', notify_prefs:{}, profile_done:true, position:'Projektų vadovas', created_at:'2025-01-10T08:00:00Z', approved_at:'2025-01-10T08:00:00Z' };
  LS.setItem('sb-' + REF + '-auth-token', JSON.stringify(SESSION));
  if(!LS.getItem('es-acc-cache')) LS.setItem('es-acc-cache', JSON.stringify({ id:ME, prof:PROF, rows:[] }));
  LS.setItem('esSupTrust', ME); if(!LS.getItem('es-cl-seen')) LS.setItem('es-cl-seen', '9999'); SS.setItem('esSupOk', String(Date.now())); SS.setItem('esLvlSess', '1');

  /* ---------- 3. the made-up database ---------- */
  var DB = null, saveT = 0;
  function nowIso(){ return new Date().toISOString(); }
  function dayIso(off, h, m){ var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + off); if(h != null) d.setHours(h, m || 0); return d; }
  function ymd(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function hm(d){ return ymd(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  var seq = 0; function uid(p){ seq++; return (p || 'd') + Date.now().toString(36) + seq.toString(36) + Math.random().toString(36).slice(2, 6); }
  function rnd(seed){ var s = seed; return function(){ s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
  function dbSave(){ clearTimeout(saveT); saveT = setTimeout(function(){ try{ LS.setItem('__demoDB', JSON.stringify(DB)); }catch(e){} }, 300); }
  function T(name){ if(!DB) dbLoad(); return DB.t[name] || (DB.t[name] = []); }
  function dbLoad(){
    try{ var j = JSON.parse(LS.getItem('__demoDB') || 'null'); if(j && j.v === SEED_V && j.t){ DB = j; return; } }catch(e){}
    DB = { v:SEED_V, t:{} }; seed(); dbSave();
  }

  var PEOPLE = [['Jonas','Petraitis','pm'], ['Rūta','Kazlauskienė','office'], ['Tomas','Jankauskas','tech'], ['Lukas','Paulauskas','tech'], ['Greta','Stankevičiūtė','office'],
    ['Mantas','Vasiliauskas','tech'], ['Paulius','Žukauskas','tech'], ['Ieva','Butkutė','pm'], ['Darius','Urbonas','driver'], ['Karolis','Navickas','tech'], ['Austėja','Mockutė','office']];
  var CLIENTS = ['UAB „Pavyzdys“', 'UAB „Šiaurės renginiai“', 'MB „Garso namai“', 'VšĮ „Miesto šventės“', 'UAB „Konferencijų centras Demo“', 'UAB „Žalias festivalis“', 'AB „Pramogų arena“', 'UAB „Vestuvių studija“'];
  var VENUES = ['Arena „Demo“', 'Konferencijų centras „Šiaurė“', 'Parko estrada', 'Senamiesčio aikštė', 'Viešbutis „Pavyzdys“, salė A', 'Festivalio laukas', 'Kultūros centras „Ąžuolas“', 'Pajūrio scena'];
  var EVENTS = ['Vasaros koncertas', 'Įmonės kalėdinis vakarėlis', 'Konferencija „Ateities technologijos“', 'Miesto šventė', 'Mados šou', 'Apdovanojimų vakaras', 'Festivalis „Žalias“',
    'Produkto pristatymas', 'Vestuvės', 'Teatro spektaklis', 'Sporto renginys', 'Labdaros koncertas', 'Džiazo vakaras', 'Parodos atidarymas', 'Seminaras', 'Naujųjų metų koncertas', 'Krepšinio šventė', 'Kino premjera'];
  var ARTISTS = ['Grupė „Šviesuoliai“', 'DJ Pavyzdys', 'Styginių kvartetas', 'Vedėjas + DJ', 'Choras „Aidas“', '', '', 'Grupė „Vėjas“'];
  function personName(i){ var p = PEOPLE[i % PEOPLE.length]; return p[0] + ' ' + p[1]; }

  function seed(){
    var R = rnd(7), pick = function(a){ return a[Math.floor(R() * a.length)]; };
    var items = []; try{ items = JSON.parse(document.getElementById('inv-data').textContent); }catch(e){}
    var byGroup = {}; items.forEach(function(it){ (byGroup[it.group] = byGroup[it.group] || []).push(it); });
    // people
    T('profiles').push(PROF);
    PEOPLE.forEach(function(p, i){
      T('profiles').push({ id:'d0000000-0000-4000-8000-0000000001' + String(i + 10), email:p[0].toLowerCase().replace(/[^a-z]/g, '') + '@pavyzdys.lt', full_name:p[0] + ' ' + p[1], first_name:p[0], last_name:p[1],
        role:p[2] === 'driver' ? 'tech' : p[2], level:p[2] === 'pm' ? 'admin' : p[2] === 'office' ? 'office' : 'tech', phone:'+370 6' + String(10000000 + Math.floor(R() * 8999999)).slice(0, 7), notify_prefs:{}, profile_done:true, position:{ pm:'Projektų vadovas', office:'Ofisas', tech:'Technikas', driver:'Vairuotojas' }[p[2]],
        created_at:'2025-02-0' + (1 + i % 9) + 'T09:00:00Z', approved_at:'2025-02-0' + (1 + i % 9) + 'T10:00:00Z' });
    });
    T('consents').push({ id:1, user_id:ME, accepted_at:nowIso(), doc_version:(typeof CONSENT_VER !== 'undefined' ? CONSENT_VER : '') });
    // one-time inventory clean-ups were already done (otherwise they open their windows)
    ['inv_sync_once', 'inv_fix_case'].forEach(function(a, i){ T('stk_log').push({ id:i + 1, action:a, sheet:'', name:'', from_v:'', to_v:'0', reason:'demo', at:nowIso(), by_name:'Demo' }); });
    // clients
    CLIENTS.forEach(function(n, i){ T('clients').push({ id:'cl' + i, data:{ name:n, contact:personName(i + 3).split(' ')[0] + ' ' + ['Vaitkus','Rimkus','Bielskis','Sabaliauskas'][i % 4], email:'info' + i + '@pavyzdys.lt', phone:'+370 5 2' + (100000 + i * 1234), address:'Pavyzdžio g. ' + (i + 1) + ', Vilnius', code:'30' + (1000000 + i * 777), vat:'LT1' + (10000000 + i * 4321) }, updated_at:nowIso() }); });
    // people archive (Žmonės)
    var GR = ['Šviesa','Garsas','Video','Crew','Elektra','Vairuotojai'];
    for(var c = 0; c < 18; c++) T('contacts').push({ id:'pp' + c, data:{ id:'pp' + c, name:['Andrius','Vytautas','Simona','Edgaras','Laura','Marius','Rokas','Deividas','Eglė','Justas','Agnė','Saulius','Vilius','Indrė','Gintaras','Monika','Erikas','Neringa'][c] + ' ' + ['Kairys','Balčiūnas','Jurkutė','Mažeika','Lukšaitė','Tamošiūnas','Adomaitis','Grigas','Rutkauskaitė','Valys','Pocienė','Kiela','Banys','Žilytė','Bružas','Šimkutė','Laurinaitis','Daukšienė'][c],
      phone:'+370 6' + (2000000 + c * 13331), groups:[GR[c % GR.length]], note:'Pavyzdinis kontaktas', city:['Vilnius','Kaunas','Klaipėda'][c % 3] }, updated_at:nowIso() });
    // events (Renginiai) – from three weeks ago to two months ahead
    var team = PEOPLE.map(function(p){ return p[0] + ' ' + p[1]; });
    for(var e = 0; e < 26; e++){
      var off = -21 + Math.floor(e * 3.2), d = dayIso(off), len = R() < 0.3 ? 1 : 0, st = off < 0 ? 'conf' : R() < 0.6 ? 'conf' : R() < 0.85 ? 'unconf' : 'cancel';
      var crew = ['Montavimas','Garsas','Šviesa','Video','Vairuotojai'].map(function(t, k){ var n = 1 + Math.floor(R() * 3); var en = [];
        for(var j = 0; j < n; j++) en.push({ pos:t === 'Montavimas' ? 'Montuotojas' : t, person:R() < 0.85 ? pick(team) : '', status:pick(['gali','gali','gali','siulomas','rezervuotas','']) });
        return { id:uid('g'), title:t, note:'', entries:en }; });
      T('events').push({ id:'ev' + e, data:{ id:'ev' + e, kind:'event', date:ymd(d), dateEnd:len ? ymd(dayIso(off + 1)) : '', status:st, name:EVENTS[e % EVENTS.length] + (e >= EVENTS.length ? ' II' : ''),
        artist:pick(ARTISTS), needs:[], location:VENUES[e % VENUES.length], organizer:CLIENTS[e % CLIENTS.length], manager:team[e % 2 ? 0 : 7], projectId:null, autoChat:false,
        times:[{ label:'Montažas', time:'08:00' }, { label:'Renginio pradžia', time:'19:00' }, { label:'Demontažas', time:'23:30' }], crew:crew, logistics:[], notes:'Pavyzdinis renginys – duomenys netikri.', createdAt:nowIso() } });
    }
    for(var w = 0; w < 6; w++){ var wd = dayIso(-4 + w * 5); T('events').push({ id:'wk' + w, data:{ id:'wk' + w, kind:'work', date:ymd(wd), title:'Sandėlio darbai', time:'09:00', crew:[{ id:uid('g'), title:'Žmonės', note:'', entries:[{ pos:'', person:pick(team), status:'' }, { pos:'', person:pick(team), status:'' }] }], logistics:[], notes:'Įrangos patikra ir rūšiavimas', createdAt:nowIso() } }); }
    // warehouse projects (Projektai) with equipment from the made-up catalog
    var SUBS = [['Šviesa','#F2A93B','apsvietimas',['Prietaisai','Valdymas','Truss']], ['Garsas','#4E9BC9','garsas',['Main PA','Monitoriai','Mikrofonai']], ['Video','#8062D4','video',['LED ekranas','Procesoriai']]];
    var STS = ['confirmed','confirmed','pending','draft','inquiry','prepped','returned','confirmed'];
    for(var pIx = 0; pIx < 8; pIx++){
      var po = -10 + pIx * 7, a = dayIso(po, 8), b = dayIso(po + 1 + (pIx % 2), 23), st2 = STS[pIx];
      var data = { name:EVENTS[(pIx * 3) % EVENTS.length], type:pIx === 6 ? 'Nuoma' : 'Renginys', number:'P-2026-' + String(101 + pIx), manager:team[pIx % 2 ? 0 : 7], color:pick(['#4E9BC9','#F35E7D','#50AD97','#F2A93B']), extRef:'', tags:[], notes:'Pavyzdinis projektas.',
        client:{ id:'cl' + (pIx % CLIENTS.length), name:CLIENTS[pIx % CLIENTS.length], contact:'', email:'', phone:'' }, location:{ name:VENUES[pIx % VENUES.length], address:'Pavyzdžio g. ' + (pIx + 3) + ', Vilnius' },
        subs:[], times:[], groups:[], costs:[{ id:uid('npc'), sub:null, name:'Transportas', qty:2, price:120 }], vat:21, log:[{ at:nowIso(), by:'Demo Vartotojas', t:'Projektas sukurtas' }], createdByName:'Demo Vartotojas', createdAt:nowIso() };
      data.times.push({ id:uid('npt'), sub:null, name:'Montažas', from:hm(a), to:hm(dayIso(po, 18)), def:true, internal:true });
      data.times.push({ id:uid('npt'), sub:null, name:'Renginys', from:hm(dayIso(po, 18)), to:hm(dayIso(po + 1 + (pIx % 2), 22)), def:true, internal:true });
      data.times.push({ id:uid('npt'), sub:null, name:'Demontažas', from:hm(dayIso(po + 1 + (pIx % 2), 22)), to:hm(b), def:true, internal:true });
      SUBS.forEach(function(S, si){ if(pIx === 6 && si) return;
        var s = { id:uid('nps'), name:S[0], color:S[1], status:st2, coef:1, disc:0 }; data.subs.push(s);
        var pool = byGroup[S[2]] || [];
        S[3].forEach(function(gn, gi){ var g = { id:uid('npg'), sub:s.id, name:gn, time:'', items:[] };
          for(var k = 0; k < 3 + Math.floor(R() * 3) && pool.length; k++){ var it = pool[(pIx * 5 + gi * 3 + k * 2) % pool.length]; if(g.items.some(function(r){ return r.item === it.id; })) continue;
            g.items.push({ id:uid('npi'), item:it.id, qty:Math.max(1, Math.min(it.qty, 1 + Math.floor(R() * 8))), remark:'' }); }
          data.groups.push(g); });
      });
      T('rp_projects').push({ id:'rp' + pIx, name:data.name, status:st2, date_from:a.toISOString(), date_to:b.toISOString(), is_template:false, data:data, created_by:ME, created_at:nowIso(), updated_at:nowIso(), updated_by:'Demo Vartotojas' });
    }
    // offers (Pasiūlymai)
    for(var o = 0; o < 9; o++){
      var secs = [['GARSAS','#83DACB','garsas'], ['ŠVIESOS','#F27DA0','apsvietimas'], ['VAIZDAS','#7DB9D7','video'], ['APTARNAVIMAS','#000000','']].map(function(S, si){
        var rows = []; var pool = byGroup[S[2]] || [];
        if(S[2]) for(var k = 0; k < 4 && pool.length; k++){ var it = pool[(o * 4 + k * 3 + si) % pool.length]; rows.push({ id:uid('or'), name:it.name, qty:1 + Math.floor(R() * 6), price:[15, 25, 35, 45, 60, 80][Math.floor(R() * 6)], coef:1, unit:'vnt.' }); }
        else rows.push({ id:uid('or'), name:'Techninis personalas', qty:4, price:180, coef:1, unit:'žm.' }, { id:uid('or'), name:'Transportas', qty:1, price:150, coef:1, unit:'' });
        return { id:uid('os'), title:S[0], color:S[1], discount:si === 0 && o % 3 === 0 ? 10 : 0, rows:rows }; });
      var od = ymd(dayIso(-30 + o * 6)), tot = 0; secs.forEach(function(s){ s.rows.forEach(function(r){ tot += r.qty * r.price; }); });
      T('offers').push({ id:'of' + o, title:EVENTS[(o * 2 + 1) % EVENTS.length], client:CLIENTS[o % CLIENTS.length], offer_date:od, status:['sent','accepted','draft','sent','accepted','rejected','draft','sent','accepted'][o],
        data:{ client:CLIENTS[o % CLIENTS.length], contact:'', project:EVENTS[(o * 2 + 1) % EVENTS.length], location:VENUES[o % VENUES.length], date:od, preparedBy:'Demo', createdByName:'Demo Vartotojas', brand:'es', sections:secs, vat:21, footerLeft:'', footerRight:'', plannerNotes:'', clientEmail:'' },
        total:Math.round(tot * 1.21 * 100) / 100, job_id:null, created_by:ME, updated_by:ME, created_at:od + 'T10:00:00Z', updated_at:od + 'T10:00:00Z' });
    }
    // tasks
    ['Patikrinti LED ekrano kabinetus', 'Užsakyti juostą (gaffer)', 'Paruošti projektą „Miesto šventė“', 'Sutvarkyti kabelių lentyną', 'Išsiųsti pasiūlymą klientui', 'Pakeisti lempas prožektoriuose', 'Suderinti transportą penktadieniui'].forEach(function(t, i){
      T('tasks').push({ id:i + 1, title:t, note:'', due_at:dayIso(i - 2, 12).toISOString(), created_by:ME, assignees:[i % 2 ? ME : T('profiles')[1 + i % 5].id], lead:ME, remind:false, done:i === 1, sent:false, created_at:nowIso(), updated_at:nowIso() }); });
    // gear issues (Pažeista)
    var lt = byGroup.apsvietimas || [], gt = byGroup.garsas || [];
    [[lt[2], 'damage', 'broken', 'open', 'Neveikia ventiliatorius'], [gt[3], 'damage', 'damaged', 'open', 'Įskilęs korpusas'], [lt[5], 'lost', '', 'open', 'Negrįžo po renginio'], [gt[1], 'damage', 'broken', 'resolved', 'Pakeistas maitinimo blokas']].forEach(function(x, i){
      if(!x[0]) return; T('gear_issues').push({ id:'gi' + i, kind:x[1], item_id:String(x[0].id), item_name:x[0].name, qty:1, state:x[2], status:x[3], description:x[4], place:'Sandėlis', noticed_at:dayIso(-3 - i * 4).toISOString(), event_name:EVENTS[i],
        photos:[], assignee:null, members:[], task_id:null, created_by:ME, created_by_name:'Demo Vartotojas', created_at:dayIso(-3 - i * 4).toISOString(), resolved_at:x[3] === 'resolved' ? nowIso() : null, resolved_by_name:x[3] === 'resolved' ? 'Tomas Jankauskas' : null, resolution:x[3] === 'resolved' ? 'Sutaisyta' : null, updated_at:nowIso() }); });
    // inventory (Inventorizacija): two sections, a finished count a month ago
    var SH = [['Šviesa','apsvietimas'], ['Garsas','garsas'], ['Video','video'], ['Kabeliai','kabeliai'], ['Santvaros','santvaros']];
    SH.forEach(function(S, si){ T('stk_sheets').push({ name:S[0], sort:si });
      var counts = {}; (byGroup[S[1]] || []).forEach(function(it, k){ var id = 's' + si + '-' + k; T('stk_items').push({ id:id, sheet:S[0], section:S[0] + ' / ' + (it.folder || 'Kita'), name:it.name, qty:it.qty, qty_text:'', comment:'', extra:{}, color:'', item_id:String(it.id), archived:false, sort:k, parent_id:null });
        counts[id] = it.qty - (k % 7 === 3 ? 1 : 0); });
      T('stk_sessions').push({ id:'ss' + si, sheet:S[0], date:ymd(dayIso(-30 - si)), label:'Inventorizacija ' + ymd(dayIso(-30 - si)), status:'done', counts:counts, notes:{}, sort:0 }); });
    // chat: #bendras, a few channels, a direct chat, a thread
    var P = T('profiles'), CV = function(id, kind, title, topic, priv, members, ago){
      T('conversations').push({ id:id, kind:kind, title:title, topic:topic || '', is_private:!!priv, archived_at:null, created_by:ME, created_at:dayIso(-30).toISOString(), last_message_at:dayIso(ago, 9).toISOString() });
      (members || P.map(function(x){ return x.id; })).forEach(function(u){ T('conversation_members').push({ conversation_id:id, user_id:u, joined_at:dayIso(-30).toISOString(), last_read_at:dayIso(-1).toISOString() }); }); };
    var cG = 'c0000000-0000-4000-8000-000000000001', cS = 'c0000000-0000-4000-8000-000000000002', cE = 'c0000000-0000-4000-8000-000000000003', cD = 'c0000000-0000-4000-8000-000000000004', cA = 'c0000000-0000-4000-8000-000000000005';
    CV(cG, 'general', 'bendras', 'Visa komanda', false, null, 0);
    CV(cS, 'channel', 'sandelis', 'Įranga, krovimas, inventorizacija', false, null, 0);
    CV(cE, 'channel', 'miesto-svente', 'Miesto šventė – komanda ir laikai', false, P.slice(0, 4).map(function(x){ return x.id; }), -1);
    CV(cA, 'channel', 'automobiliai', 'Automobilių problemos ir pranešimai', true, P.slice(0, 3).map(function(x){ return x.id; }), -2);
    CV(cD, 'direct', null, '', true, [ME, P[1].id], 0);
    var MSG = function(id, cid, who, t, day, h, parent){ T('messages').push({ id:id, conversation_id:cid, sender_id:who, body:t, attachments:[], created_at:dayIso(day, h).toISOString(), deleted_at:null, parent_id:parent || null, also_channel:false, edited_at:null, pinned_at:null }); };
    ['Labas rytas! Šiandien 9:00 kraunam įrangą Miesto šventei.', 'Prožektoriai jau sudėti į dėžes 👍', 'Kas vairuoja furgoną?', 'Aš, išvažiuojam 10:30.', 'Nepamirškit radijo mikrofonų baterijų.'].forEach(function(t, i){
      MSG('d0000000-0000-4000-8000-0000000001' + (10 + i), cG, P[i % 4].id, t, -1 + (i > 2 ? 1 : 0), 8 + i); });
    MSG('d0000000-0000-4000-8000-000000000201', cS, P[2].id, '*Svarbu:* PulseBar dėžės grįžo, 2 vnt. reikia patikrinti.', 0, 8);
    MSG('d0000000-0000-4000-8000-000000000202', cS, ME, 'Ačiū, pažiūrėsiu po pietų.', 0, 9, 'd0000000-0000-4000-8000-000000000201');
    MSG('d0000000-0000-4000-8000-000000000203', cS, P[2].id, 'Super, jos ant antros lentynos.', 0, 9, 'd0000000-0000-4000-8000-000000000201');
    MSG('d0000000-0000-4000-8000-000000000301', cE, P[1].id, 'Montažas nuo 7:00, scena turi būti paruošta iki 15:00.', -1, 10);
    MSG('d0000000-0000-4000-8000-000000000401', cD, P[1].id, 'Ar gali rytoj paimti raktus iš ofiso?', 0, 9);
    MSG('d0000000-0000-4000-8000-000000000501', cA, P[0].id, 'Furgonas 1: dega padangų slėgio lemputė.', -2, 9);
    // invoices
    [['UAB „Kuro tiekėjas“', 312.4], ['UAB „Kabelių centras“', 845.0], ['MB „Juostos ir priedai“', 96.8], ['UAB „Nuomos partneris“', 1500]].forEach(function(x, i){
      T('invoices').push({ id:'inv' + i, created_at:dayIso(-6 + i).toISOString(), created_by:ME, kind:'in', supplier:x[0], number:'PVZ-' + (1001 + i), amount:x[1], invoice_date:ymd(dayIso(-8 + i)), due_date:ymd(dayIso(10 + i)), note:'', files:[], status:['pending','approved','pending','paid'][i], decision_note:'', decision_by:null, decision_at:null, remind_at:null, reminded_at:null, sent:false, responses:[], uploader_seen:true }); });
    // shared app state: vehicles (Transportas) and settings
    var veh = function(id, name, plate, L, W, H, kg, ins, insp){ return { id:id, templateKey:'custom', name:name, plate:plate, L:L, W:W, H:H, floorW:W, archH:0, archXStart:0, archXEnd:0, roofTaperFromFrac:0, roofTaperWidth:0, maxWeight:kg,
      docs:{ insurance:ymd(dayIso(ins)), inspection:ymd(dayIso(insp)), roadPermit:'' }, reminder:{ leadDays:14, frequencyDays:7, emails:'' }, active:true }; };
    T('app_state').push({ key:'vehicles', data:[ veh('veh1', 'Furgonas 1', 'DEM 001', 420, 180, 190, 1200, 120, 9), veh('veh2', 'Sunkvežimis', 'DEM 002', 720, 245, 250, 6000, 40, 200), veh('veh3', 'Furgonas 2', 'DEM 003', 340, 170, 180, 900, 300, 60) ], updated_at:nowIso() });
  }

  /* ---------- 4. a tiny PostgREST ---------- */
  function getPath(row, col){
    var m = String(col).split(/->>|->/), v = row;
    for(var i = 0; i < m.length; i++){ if(v == null) return undefined; v = v[m[i].replace(/^"|"$/g, '')]; }
    return v;
  }
  function likeRe(p, ci){ return new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*') + '$', ci ? 'i' : ''); }
  function parseList(s){ s = s.replace(/^\(|\)$/g, ''); var out = [], cur = '', q = false; for(var i = 0; i < s.length; i++){ var ch = s[i]; if(ch === '"'){ q = !q; continue; } if(ch === ',' && !q){ out.push(cur); cur = ''; continue; } cur += ch; } out.push(cur); return out.filter(function(x){ return x !== ''; }); }
  function cmp(a, b){ var na = parseFloat(a), nb = parseFloat(b); if(!isNaN(na) && !isNaN(nb) && /^-?[\d.]+$/.test(String(a)) && /^-?[\d.]+$/.test(String(b))) return na - nb; return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0; }
  function test(row, col, expr){
    var neg = false; if(expr.indexOf('not.') === 0){ neg = true; expr = expr.slice(4); }
    var i = expr.indexOf('.'), op = expr.slice(0, i), val = expr.slice(i + 1), v = getPath(row, col), r;
    switch(op){
      case 'eq': r = v != null && String(typeof v === 'object' ? JSON.stringify(v) : v) === val; break;
      case 'neq': r = v == null || String(v) !== val; break;
      case 'gt': r = v != null && cmp(v, val) > 0; break;
      case 'gte': r = v != null && cmp(v, val) >= 0; break;
      case 'lt': r = v != null && cmp(v, val) < 0; break;
      case 'lte': r = v != null && cmp(v, val) <= 0; break;
      case 'like': r = v != null && likeRe(val, false).test(String(v)); break;
      case 'ilike': r = v != null && likeRe(val, true).test(String(v)); break;
      case 'is': r = val === 'null' ? v == null : val === 'true' ? v === true : val === 'false' ? v === false : true; break;
      case 'in': var L = parseList(val); r = v != null && L.indexOf(String(v)) >= 0; break;
      case 'cs': try{ var want = val.charAt(0) === '{' && val.charAt(1) !== '"' && val.indexOf(':') < 0 ? parseList(val.replace(/^\{|\}$/g, '')) : JSON.parse(val);
        r = Array.isArray(want) ? Array.isArray(v) && want.every(function(x){ return v.map(String).indexOf(String(x)) >= 0; }) : v && Object.keys(want).every(function(k){ return JSON.stringify(v[k]) === JSON.stringify(want[k]); }); }catch(e){ r = true; } break;
      case 'ov': var L2 = parseList(val.replace(/^\{|\}$/g, '')); r = Array.isArray(v) && v.some(function(x){ return L2.indexOf(String(x)) >= 0; }); break;
      case 'fts': case 'plfts': case 'wfts': r = v != null && String(v).toLowerCase().indexOf(val.toLowerCase()) >= 0; break;
      default: r = true;
    }
    return neg ? !r : r;
  }
  function testOr(row, s, and){
    var parts = parseList(s);
    var res = parts.map(function(p){
      var m = /^(and|or)\((.*)\)$/.exec(p); if(m) return testOr(row, m[2], m[1] === 'and');
      var i = p.indexOf('.'); return test(row, p.slice(0, i), p.slice(i + 1));
    });
    return and ? res.every(Boolean) : res.some(Boolean);
  }
  var SKIP = { select:1, order:1, limit:1, offset:1, on_conflict:1, columns:1 };
  function filterRows(rows, sp){
    var f = [];
    sp.forEach(function(v, k){ if(SKIP[k]) return; f.push([k, v]); });
    return rows.filter(function(r){ return f.every(function(x){ if(x[0] === 'or') return testOr(r, x[1], false); if(x[0] === 'and') return testOr(r, x[1], true); return test(r, x[0], x[1]); }); });
  }
  function orderRows(rows, ord){
    if(!ord) return rows;
    var keys = ord.split(',').map(function(o){ var p = o.split('.'); return { c:p[0], desc:p.indexOf('desc') > 0, nf:p.indexOf('nullsfirst') > 0 }; });
    return rows.slice().sort(function(a, b){ for(var i = 0; i < keys.length; i++){ var k = keys[i], x = getPath(a, k.c), y = getPath(b, k.c);
      if(x == null && y == null) continue; if(x == null) return k.nf ? -1 : 1; if(y == null) return k.nf ? 1 : -1;
      var c = cmp(x, y); if(c) return k.desc ? -c : c; } return 0; });
  }
  function isNumTable(rows){ return rows.length && typeof rows[0].id === 'number'; }
  function newId(name){ var rows = T(name); if(isNumTable(rows)) return rows.reduce(function(m, r){ return Math.max(m, +r.id || 0); }, 0) + 1;
    return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function(){ return (Math.random() * 16 | 0).toString(16); }); }
  function json(body, status, extra){ var h = { 'content-type':'application/json; charset=utf-8' }; for(var k in (extra || {})) h[k] = extra[k];
    return new Response(body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body)), { status:status || 200, headers:h }); }
  function respondRows(rows, hdr, method, total){
    var one = /vnd\.pgrst\.object/.test(hdr.accept || ''), pref = hdr.prefer || '', extra = {};
    if(/count=/.test(pref)) extra['content-range'] = (rows.length ? '0-' + (rows.length - 1) : '*') + '/' + (total != null ? total : rows.length);
    if(method === 'HEAD') return new Response(null, { status:200, headers:extra });
    if(method !== 'GET' && !/return=representation/.test(pref)) return new Response(null, { status:method === 'POST' ? 201 : 204, headers:extra });
    if(one){ if(rows.length !== 1) return json({ code:'PGRST116', details:'The result contains ' + rows.length + ' rows', hint:null, message:'JSON object requested, multiple (or no) rows returned' }, 406); return json(rows[0], 200, extra); }
    return json(rows, 200, extra);
  }
  /* chat RPCs (the same answers as supabase/sql/chat_*.sql, from the demo tables) */
  function isMem(cid, u){ return T('conversation_members').some(function(m){ return m.conversation_id === cid && m.user_id === u; }); }
  function convSees(c){ return c.kind === 'general' || (c.kind === 'channel' && !c.is_private) || isMem(c.id, ME); }
  function addMem(cid, ids){ (ids || []).forEach(function(u){ if(!isMem(cid, u)) T('conversation_members').push({ conversation_id:cid, user_id:u, joined_at:nowIso(), last_read_at:nowIso() }); }); }
  function newConv(kind, title, topic, priv, ids){ var id = newId('conversations'); T('conversations').push({ id:id, kind:kind, title:title, topic:topic || '', is_private:!!priv, archived_at:null, created_by:ME, created_at:nowIso(), last_message_at:nowIso() }); addMem(id, [ME].concat(ids || [])); dbSave(); return id; }
  function rpc(name, a){
    var C = T('conversations'), M = T('messages');
    if(name === 'chat_overview') return json(C.filter(function(c){ return convSees(c) && (c.kind === 'general' || isMem(c.id, ME)); }).map(function(c){
      var top = M.filter(function(x){ return x.conversation_id === c.id && !x.deleted_at && (!x.parent_id || x.also_channel); }).sort(function(x, y){ return x.created_at < y.created_at ? 1 : -1; });
      var me = T('conversation_members').find(function(m){ return m.conversation_id === c.id && m.user_id === ME; }), lr = me ? me.last_read_at : new Date(Date.now() - 7 * 864e5).toISOString(), lm = top[0];
      return { id:c.id, kind:c.kind, title:c.title, last_message_at:c.last_message_at, members:T('conversation_members').filter(function(m){ return m.conversation_id === c.id; }).map(function(m){ return m.user_id; }),
        last_body:lm ? lm.body : null, last_sender:lm ? lm.sender_id : null, last_attachments:lm ? (lm.attachments || []).length : 0, unread:top.filter(function(x){ return x.sender_id !== ME && x.created_at > lr; }).length,
        created_by:c.created_by, last_att_kind:lm && (lm.attachments || [])[0] ? lm.attachments[0].type : null, topic:c.topic || '', is_private:!!c.is_private, archived_at:c.archived_at || null }; })
      .sort(function(x, y){ return (y.kind === 'general') - (x.kind === 'general') || (x.last_message_at < y.last_message_at ? 1 : -1); }));
    if(name === 'chat_channels_browse') return json(C.filter(function(c){ return /^(general|channel|group)$/.test(c.kind) && convSees(c); }).map(function(c){
      return { id:c.id, kind:c.kind, title:c.title, topic:c.topic || '', is_private:!!c.is_private, archived_at:c.archived_at || null, created_by:c.created_by, members:T('conversation_members').filter(function(m){ return m.conversation_id === c.id; }).length, joined:c.kind === 'general' || isMem(c.id, ME), last_message_at:c.last_message_at }; }));
    if(name === 'chat_read'){ T('conversation_members').forEach(function(m){ if(m.conversation_id === a.cid && m.user_id === ME) m.last_read_at = nowIso(); }); dbSave(); return json(null); }
    if(name === 'chat_direct'){ var d = C.find(function(c){ return c.kind === 'direct' && isMem(c.id, ME) && isMem(c.id, a.other); }); return json(d ? d.id : newConv('direct', null, '', true, [a.other])); }
    if(name === 'chat_group') return json(newConv('group', a.title || '', '', true, a.member_ids));
    if(name === 'chat_channel_create') return json(newConv('channel', a.p_name, a.p_topic, a.p_private, a.member_ids));
    if(name === 'chat_group_add'){ addMem(a.cid, a.member_ids); dbSave(); return json(null); }
    if(name === 'chat_channel_archive'){ C.forEach(function(c){ if(c.id === a.cid) c.archived_at = a.p_archive ? nowIso() : null; }); dbSave(); return json(null); }
    if(name === 'chat_group_delete'){ DB.t.conversations = C.filter(function(c){ return c.id !== a.cid; }); dbSave(); return json(null); }
    if(name === 'chat_pin'){ M.forEach(function(x){ if(x.id === a.p_mid) x.pinned_at = a.p_on ? nowIso() : null; }); dbSave(); return json(null); }
    if(name === 'chat_activity' || name === 'chat_files') return json([]);
    if(name === 'chat_channel_manage'){ var cc = C.find(function(c){ return c.id === a.cid; }); if(!cc) return json({ message:'Kanalas nerastas.' }, 400);
      var act = a.p_action, out = 'ok';
      if(act === 'archive') cc.archived_at = nowIso(); if(act === 'unarchive') cc.archived_at = null;
      if(act === 'lock') cc.is_private = true; if(act === 'unlock') cc.is_private = false;
      if(act === 'rename'){ out = String(a.p_value || '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60); if(!out) return json({ message:'Įrašyk kanalo pavadinimą.' }, 400); cc.title = out; }
      if(act === 'delete') DB.t.conversations = C.filter(function(c){ return c.id !== a.cid; });
      dbSave(); return json(JSON.stringify(out)); }
    return json(null);
  }
  function rest(method, url, hdr, body){
    var path = url.pathname.replace(/^\/rest\/v1\//, ''), sp = url.searchParams;
    if(path.indexOf('rpc/') === 0){ var a0 = null; try{ a0 = body ? JSON.parse(body) : {}; }catch(e){ a0 = {}; } return rpc(path.slice(4), a0 || {}); }
    var rows = T(path);
    if(method === 'GET' || method === 'HEAD'){
      var out = orderRows(filterRows(rows, sp), sp.get('order')), total = out.length, off = +sp.get('offset') || 0, lim = sp.get('limit');
      var rg = /^(\d+)-(\d+)$/.exec(hdr.range || ''); if(rg && !sp.get('offset')){ off = +rg[1]; lim = +rg[2] - +rg[1] + 1; }
      out = out.slice(off, lim != null ? off + +lim : undefined);
      return respondRows(out, hdr, method, total);
    }
    var data = null; try{ data = body ? JSON.parse(body) : null; }catch(e){}
    if(method === 'POST'){
      var list = Array.isArray(data) ? data : data ? [data] : [], pref = hdr.prefer || '', up = /resolution=(merge|ignore)-duplicates/.exec(pref), done = [];
      var keyCols = (sp.get('on_conflict') || '').split(',').filter(Boolean);
      list.forEach(function(r){
        r = JSON.parse(JSON.stringify(r));
        var kc = keyCols.length ? keyCols : (r.id != null ? ['id'] : r.key != null ? ['key'] : []);
        var ex = up && kc.length ? rows.find(function(x){ return kc.every(function(c){ return String(x[c]) === String(r[c]); }); }) : null;
        if(ex){ if(up[1] === 'merge') Object.assign(ex, r); done.push(ex); return; }
        if(r.id == null && path !== 'app_state' && path !== 'conversation_members') r.id = newId(path);
        if(r.created_at == null) r.created_at = nowIso();
        rows.push(r); done.push(r);
      });
      dbSave(); return respondRows(done, hdr, method);
    }
    var hit = filterRows(rows, sp);
    if(method === 'PATCH'){ hit.forEach(function(r){ Object.assign(r, data || {}); }); dbSave(); return respondRows(hit, hdr, method); }
    if(method === 'DELETE'){ DB.t[path] = rows.filter(function(r){ return hit.indexOf(r) < 0; }); dbSave(); return respondRows(hit, hdr, method); }
    return json(null);
  }

  /* ---------- 5. every request to Supabase is answered here ---------- */
  function answer(method, url, hdr, body){
    var p = url.pathname;
    if(p.indexOf('/rest/v1/') === 0) return rest(method, url, hdr, body);
    if(p.indexOf('/auth/v1/') === 0){
      if(/\/user$/.test(p)) return json(USER);
      if(/\/token$/.test(p)) return json(SESSION);
      if(/\/logout$/.test(p)) return new Response(null, { status:204 });
      return json({});
    }
    if(p.indexOf('/storage/v1/') === 0){
      if(/\/object\/list\//.test(p)) return json([]);
      if(/\/object\/sign\//.test(p)) return json({ signedURL:'/icons/icon-512.png', signedUrls:[] });
      if(method === 'POST' || method === 'PUT') return json({ Key:p.replace(/^\/storage\/v1\/object\//, ''), Id:uid('f') });
      return json({ statusCode:'404', error:'not_found', message:'Parodomojoje versijoje failų nėra' }, 404);
    }
    if(p.indexOf('/functions/v1/') === 0){
      if(/ai-chat/.test(p)) return new Response('Parodomojoje versijoje AI asistentas neatsako – tikroje programoje čia būtų atsakymas.', { status:200, headers:{ 'content-type':'text/plain; charset=utf-8' } });
      return json({ ok:true, demo:true, items:[], list:[] });
    }
    return json({});
  }
  function headersObj(h){ var o = {}; try{ new Headers(h || {}).forEach(function(v, k){ o[k.toLowerCase()] = v; }); }catch(e){} return o; }
  var realFetch = window.fetch.bind(window);
  window.fetch = function(input, init){
    var u; try{ u = new URL(typeof input === 'string' ? input : input && input.url ? input.url : String(input), location.href); }catch(e){ return realFetch(input, init); }
    if(u.hostname.indexOf('supabase.co') < 0 && u.hostname.indexOf('supabase.in') < 0) return realFetch(input, init);
    init = init || {};
    var method = String(init.method || (input && input.method) || 'GET').toUpperCase(), hdr = headersObj(init.headers || (input && input.headers));
    var bodyP = init.body != null ? (typeof init.body === 'string' ? Promise.resolve(init.body) : Promise.resolve(null)) : (input && typeof input.text === 'function' && method !== 'GET' ? input.clone().text() : Promise.resolve(null));
    return bodyP.then(function(body){ return new Promise(function(res){ setTimeout(function(){ try{ res(answer(method, u, hdr, body)); }catch(e){ console.warn('[demo]', e); res(json({ message:String(e) }, 500)); } }, 25); }); });
  };
  // uploads by XHR (a signed URL): pretend they went through
  var XO = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(m, url){ try{ var h = new URL(url, location.href).hostname; if(h !== location.hostname){ arguments[1] = 'data:text/plain,demo'; arguments[0] = 'GET'; } }catch(e){} return XO.apply(this, arguments); };
  // realtime: a socket that never connects (nothing live in the demo)
  var RWS = window.WebSocket;
  function FakeWS(url){ this.url = url; this.readyState = 0; this.protocol = ''; this.extensions = ''; this.bufferedAmount = 0; this.binaryType = 'blob'; }
  FakeWS.prototype.send = function(){}; FakeWS.prototype.close = function(){ this.readyState = 3; var s = this; setTimeout(function(){ if(s.onclose) s.onclose({ code:1000, reason:'' }); }, 0); };
  FakeWS.prototype.addEventListener = function(){}; FakeWS.prototype.removeEventListener = function(){};
  FakeWS.CONNECTING = 0; FakeWS.OPEN = 1; FakeWS.CLOSING = 2; FakeWS.CLOSED = 3;
  window.WebSocket = function(url, prot){ if(/supabase\.(co|in)/.test(String(url))) return new FakeWS(url); return new RWS(url, prot); };
  window.WebSocket.prototype = RWS.prototype; ['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(function(k){ window.WebSocket[k] = RWS[k]; });
  // push / notifications are not asked
  try{ if(window.Notification) Object.defineProperty(window.Notification, 'requestPermission', { configurable:true, value:function(){ return Promise.resolve('denied'); } }); }catch(e){}

  /* ---------- 6. the „DEMO“ badge: what this is, start again ---------- */
  window.esDemoReset = function(){ LS.clear(); SS.clear(); location.reload(); };
  document.addEventListener('DOMContentLoaded', function(){
    var b = document.createElement('div');
    b.id = 'esDemoBadge';
    b.setAttribute('style', 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(10px + env(safe-area-inset-bottom));z-index:2147483000;display:flex;gap:8px;align-items:center;'
      + 'background:#F2A93B;color:#1b1b1b;font:600 12.5px/1.2 system-ui,sans-serif;padding:7px 8px 7px 14px;border-radius:999px;box-shadow:0 4px 18px rgba(0,0,0,.35);max-width:calc(100vw - 20px);');
    var st = document.createElement('style');
    st.textContent = '@media (min-width:701px){#esDemoBadge{left:76px!important;transform:none!important}}#esDemoBadge .s{display:none}body[data-tab="chat"] #esDemoBadge .l{display:none}body[data-tab="chat"] #esDemoBadge .s{display:inline}@media (max-width:700px){#esDemoBadge{left:auto!important;right:8px;transform:none!important;bottom:calc(72px + env(safe-area-inset-bottom))!important;padding:5px 5px 5px 10px!important}#esDemoBadge .l{display:none}#esDemoBadge .s{display:inline}body[data-tab="chat"] #esDemoBadge{bottom:calc(160px + env(safe-area-inset-bottom))!important}}';
    document.head.appendChild(st);
    b.innerHTML = '<span class="l">PARODOMOJI VERSIJA · visi duomenys netikri</span><span class="s">DEMO</span><button type="button" style="border:0;border-radius:999px;background:#1b1b1b;color:#fff;font:600 12px system-ui,sans-serif;padding:5px 10px;cursor:pointer">Atstatyti</button>';
    b.querySelector('button').onclick = function(){ if(confirm('Ištrinti tavo pakeitimus ir pradėti iš naujo?')) window.esDemoReset(); };
    document.body.appendChild(b);
  });
})();
