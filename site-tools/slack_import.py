#!/usr/bin/env python3
"""Slack istorija → programos chatas (paleidžia .github/workflows/slack-import.yml, ne žmogaus kompiuteris).

Iš Slack API (SLACK_IMPORT_TOKEN – vartotojo raktas xoxp-… su channels:read, channels:history, users:read,
users:read.email, files:read; neprivaloma: groups:read, groups:history – privatiems kanalams, kuriuose raktas yra):
  * kiekvienas Slack kanalas → programos kanalas tuo pačiu pavadinimu (renginio kanalas – per slack_channels → events.chatId,
    #general/#1general → Bendras chatas, #transportas → #automobiliai, #kuro-sandėlio-kodai-info → #sandėlio-raktas);
    jei tokio nėra – sukuriamas archyvuotas kanalas (randamas paieškoje ir „Naršyti visus kanalus“);
  * žinutės ir gijos su tikra data; autorius – narys pagal el. paštą (arba vardą), kitaip žinutė rodoma su Slack vardu (ext.user);
  * failai → R2 (chat-files/<kanalas>/slack_<id>.<ext>) + maža kopija nuotraukoms (.t.jpg).
Kartojant tęsia: jau įkeltos žinutės (kanalas + Slack ts) ir failai praleidžiami.
Režimas (supabase/slack-import.txt pirma eilutė): dry – tik suskaičiuoja ir parodo planą, run – įkelia.
Antra eilutė (neprivaloma): tik šie kanalai, per kablelį.
"""
import os, re, sys, json, time, uuid, io, html, tempfile, unicodedata
from datetime import datetime, timezone
import requests, psycopg
from PIL import Image, ImageOps

TOKEN = os.environ.get('SLACK_IMPORT_TOKEN', '').strip()
DBURL = os.environ.get('SUPABASE_DB_URL', '')
MODE = (os.environ.get('MODE') or 'dry').strip()
ONLY = [x.strip().lstrip('#').lower() for x in (os.environ.get('ONLY') or '').split(',') if x.strip()]
DEADLINE = time.time() + float(os.environ.get('MAX_MIN', '330')) * 60
ALIAS = {'general': '__general', '1general': '__general', 'bendras': '__general',
         'transportas': 'automobiliai', 'kuro-sandėlio-kodai-info': 'sandėlio-raktas'}
MIRRORED = {'transportas', 'kuro-sandėlio-kodai-info'}   # the app's own notes go there by the bot – not brought back
SKIP_SUB = {'channel_join', 'channel_leave', 'channel_topic', 'channel_purpose', 'channel_name', 'channel_archive',
            'channel_unarchive', 'group_join', 'group_leave', 'group_topic', 'group_purpose', 'group_name', 'group_archive',
            'group_unarchive', 'pinned_item', 'unpinned_item', 'bot_add', 'bot_remove', 'reminder_add', 'huddle_thread',
            'channel_convert_to_private', 'channel_convert_to_public', 'tombstone', 'joiner_notification_for_inviter',
            'sh_room_created', 'sh_room_shared', 'channel_posting_permissions', 'slackbot_response'}

def note(title, msg):
    msg = str(msg).replace('%', '%25').replace('\r', '').replace('\n', '%0A')
    print(f'::notice title={title}::{msg}', flush=True)

def warn(msg):
    print('::warning::' + str(msg).replace('%', '%25').replace('\n', ' '), flush=True)

def die(msg):
    print('::error::' + str(msg).replace('\n', ' '), flush=True); sys.exit(1)

# ---------- Slack ----------
S = requests.Session()
S.headers['Authorization'] = 'Bearer ' + TOKEN

def api(method, **params):
    for attempt in range(8):
        r = S.get('https://slack.com/api/' + method, params=params, timeout=60)
        if r.status_code == 429:
            time.sleep(int(r.headers.get('Retry-After', '5')) + 1); continue
        if r.status_code >= 500:
            time.sleep(3 * (attempt + 1)); continue
        d = r.json()
        if not d.get('ok'):
            if d.get('error') == 'ratelimited':
                time.sleep(5); continue
            raise RuntimeError(f"{method}: {d.get('error')} {d.get('needed', '')}")
        return d
    raise RuntimeError(method + ': per daug bandymų')

def paged(method, key, **params):
    cur = None
    while True:
        d = api(method, limit=200 if method != 'conversations.history' else 999, cursor=cur, **params) if cur else \
            api(method, limit=200 if method != 'conversations.history' else 999, **params)
        yield from d.get(key, [])
        cur = (d.get('response_metadata') or {}).get('next_cursor')
        if not cur:
            break

def norm(s):
    return re.sub(r'\s+', '-', str(s or '').strip().lstrip('#').lower())

# ---------- text ----------
def convert(text, users, chans):
    t = text or ''
    t = re.sub(r'<@([UW][A-Z0-9]+)(?:\|[^>]*)?>', lambda m: '@' + (users.get(m.group(1), {}).get('name') or 'narys'), t)
    t = re.sub(r'<#([CG][A-Z0-9]+)\|([^>]*)>', lambda m: '#' + (m.group(2) or chans.get(m.group(1), 'kanalas')), t)
    t = re.sub(r'<#([CG][A-Z0-9]+)>', lambda m: '#' + chans.get(m.group(1), 'kanalas'), t)
    t = re.sub(r'<!(here|channel|everyone)(?:\|[^>]*)?>', r'@\1', t)
    t = re.sub(r'<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>', lambda m: m.group(1) or '@grupė', t)
    t = re.sub(r'<!date\^\d+\^[^|>]*\|([^>]*)>', r'\1', t)
    t = re.sub(r'<(https?://[^|>]+)\|([^>]+)>', lambda m: m.group(2) if m.group(2) == m.group(1) else f'{m.group(2)} ({m.group(1)})', t)
    t = re.sub(r'<(mailto:)?([^|>]+)\|([^>]+)>', r'\3', t)
    t = re.sub(r'<(https?://[^>]+)>', r'\1', t)
    return html.unescape(t)

# ---------- files ----------
# through the app's own files function (service_role key): the same R2 place and rules as files sent in the chat
FN = 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/files'
SVC = os.environ.get('SUPABASE_SERVICE_ROLE_KEY', '').strip()
F = requests.Session()
F.headers.update({'Authorization': 'Bearer ' + SVC, 'apikey': SVC, 'Content-Type': 'application/json'})

def fcall(body):
    last = None
    for attempt in range(5):
        try:
            r = F.post(FN, data=json.dumps(body), timeout=60)
        except Exception as e:
            last = e; time.sleep(2 * (attempt + 1)); continue
        try:
            d = r.json()
        except Exception:
            d = {}
        if r.status_code >= 500 or r.status_code == 429:
            last = RuntimeError(f'failų funkcija {r.status_code}'); time.sleep(2 * (attempt + 1)); continue
        if not r.ok or d.get('error'):
            raise RuntimeError(f"failų funkcija: {d.get('error') or r.status_code}")
        return d
    raise last or RuntimeError('failų funkcija neatsako')

def r2_has(path):
    return bool((fcall({'action': 'urls', 'bucket': 'chat-files', 'paths': [path]}).get('urls') or {}).get(path))

def r2_put(path, src, ctype):
    d = fcall({'action': 'put', 'bucket': 'chat-files', 'path': path, 'type': ctype})
    for attempt in range(4):
        try:
            src.seek(0)
            r = requests.put(d['url'], data=src, headers={'Content-Type': d.get('type') or ctype}, timeout=3600)
            if r.ok:
                return
            raise RuntimeError(f'R2 {r.status_code}')
        except Exception:
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))
            d = fcall({'action': 'put', 'bucket': 'chat-files', 'path': path, 'type': ctype})

PROG = []
IMG = re.compile(r'^image/(jpeg|png|webp|bmp|gif)$', re.I)

def put_file(cid, f, stats):
    """Slack file → R2; returns the attachment or None"""
    fid = f['id']; name = f.get('name') or f.get('title') or fid
    ext = (re.search(r'\.([A-Za-z0-9]{1,10})$', name) or [None, None])[1]
    path = f'{cid}/slack_{fid}' + ('.' + ext.lower() if ext else '')
    mime = f.get('mimetype') or 'application/octet-stream'
    att = {'type': 'file', 'path': path, 'name': name[:200], 'size': f.get('size') or 0, 'mime': mime}
    thumb_path = path + '.t.jpg'
    want_thumb = bool(IMG.match(mime)) and not mime.endswith('gif')
    if r2_has(path):
        stats['files_had'] += 1
        if want_thumb and r2_has(thumb_path):
            att['thumb'] = thumb_path
        return att
    url = f.get('url_private_download') or f.get('url_private')
    if not url:
        return None
    with tempfile.NamedTemporaryFile(delete=True) as tmp:
        for attempt in range(4):
            try:
                with S.get(url, stream=True, timeout=300) as r:
                    if r.status_code == 429:
                        time.sleep(int(r.headers.get('Retry-After', '5')) + 1); continue
                    r.raise_for_status()
                    if 'text/html' in r.headers.get('Content-Type', '') and not mime.startswith('text/html'):
                        raise RuntimeError('Slack grąžino puslapį vietoj failo (raktui trūksta files:read?)')
                    tmp.seek(0); tmp.truncate()
                    for chunk in r.iter_content(1 << 20):
                        tmp.write(chunk)
                break
            except RuntimeError:
                raise
            except Exception as e:
                if attempt == 3:
                    raise
                time.sleep(3 * (attempt + 1))
        tmp.flush(); size = tmp.tell(); tmp.seek(0)
        with open(tmp.name, 'rb') as fh:
            r2_put(path, fh, mime)
        stats['files'] += 1; stats['bytes'] += size; att['size'] = size or att['size']
        if stats['files'] % 25 == 0 and PROG: PROG[0]()
        if want_thumb:
            try:
                im = Image.open(tmp.name); im = ImageOps.exif_transpose(im); im.thumbnail((800, 800))
                if im.mode not in ('RGB', 'L'):
                    bg = Image.new('RGB', im.size, (255, 255, 255)); bg.paste(im, mask=im.convert('RGBA').split()[-1]); im = bg
                buf = io.BytesIO(); im.convert('RGB').save(buf, 'JPEG', quality=80); buf.seek(0)
                r2_put(thumb_path, buf, 'image/jpeg')
                att['thumb'] = thumb_path
            except Exception:
                pass
    return att

# ---------- main ----------
def main():
    if not TOKEN: die('Nėra GitHub paslapties SLACK_IMPORT_TOKEN (žr. slack-import.yml viršų).')
    if not DBURL: die('Nėra SUPABASE_DB_URL.')
    who = api('auth.test')
    note('Slack', f"Raktas veikia: workspace {who.get('team')}")
    users = {}
    for u in paged('users.list', 'members'):
        p = u.get('profile') or {}
        users[u['id']] = {'name': p.get('real_name') or p.get('display_name') or u.get('real_name') or u.get('name') or u['id'],
                          'email': (p.get('email') or '').lower(), 'bot': bool(u.get('is_bot'))}
    chans_all = []
    try:
        chans_all = list(paged('conversations.list', 'channels', types='public_channel,private_channel', exclude_archived='false'))
    except RuntimeError as e:
        warn(f'Privačių kanalų nepavyko ({e}) – tik vieši'); chans_all = list(paged('conversations.list', 'channels', types='public_channel', exclude_archived='false'))
    chan_names = {c['id']: c.get('name') for c in chans_all}
    if ONLY:
        chans_all = [c for c in chans_all if c.get('name', '').lower() in ONLY]

    db = psycopg.connect(DBURL, autocommit=True)
    q = lambda sql, *a: db.execute(sql, a).fetchall()
    profs = q("select id, lower(coalesce(email,'')), lower(trim(coalesce(nullif(trim(coalesce(first_name,'')||' '||coalesce(last_name,'')),''), full_name, ''))), level from public.profiles")
    by_mail = {e: i for i, e, n, l in profs if e}
    by_name = {n: i for i, e, n, l in profs if n}
    fallback = next((i for i, e, n, l in profs if l == 'super'), profs[0][0] if profs else None)
    def member_of(uid):
        u = users.get(uid) or {}
        return by_mail.get(u.get('email')) or by_name.get((u.get('name') or '').lower())
    convs = q("select id, kind, title, archived_at from public.conversations where kind in ('general','channel')")
    general = next((i for i, k, t, a in convs if k == 'general'), None)
    by_title = {}
    for i, k, t, a in convs:
        if k == 'channel':
            by_title.setdefault(norm(t), (i, a))
    ev_chat = dict(q("select s.channel_id, e.data->>'chatId' from public.slack_channels s join public.events e on e.id::text = s.event_id::text where coalesce(e.data->>'chatId','') <> '' and s.channel_id is not null"))
    ev_ids = {r[0] for r in q("select id::text from public.conversations")}

    def target(c):
        nm = norm(c.get('name'))
        if c['id'] in ev_chat and ev_chat[c['id']] in ev_ids:
            return ev_chat[c['id']], 'renginio kanalas'
        a = ALIAS.get(nm)
        if a == '__general' and general:
            return str(general), 'Bendras chatas'
        hit = by_title.get(norm(a or nm))
        if hit:
            return str(hit[0]), 'esamas' + (' (archyvuotas)' if hit[1] else '')
        return None, 'naujas archyvuotas'

    stats = {'msgs': 0, 'msgs_had': 0, 'files': 0, 'files_had': 0, 'bytes': 0, 'errors': 0, 'skipped_bots': 0}
    plan, total_files, total_bytes, total_msgs = [], 0, 0, [0]
    if not SVC: die('Nėra SUPABASE_SERVICE_ROLE_KEY.')
    try:
        fcall({'action': 'urls', 'bucket': 'chat-files', 'paths': [str(general) + '/__slack_check']})
        note('Failai', 'Failų funkcija pasiekiama – failai bus įkelti į programos saugyklą')
    except Exception as e:
        die(f'Failų funkcija nepasiekiama: {e}')
    prev = {}
    try:
        r = q("select value from public.app_config where key = 'slack_import'")
        prev = (r[0][0] if r else {}) or {}
    except Exception:
        pass
    run_url = f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{os.environ.get('GITHUB_REPOSITORY', '')}/actions/runs/{os.environ.get('GITHUB_RUN_ID', '')}"
    started = datetime.now(timezone.utc).isoformat()
    plan_tot = {k: prev.get(k) for k in ('plan_msgs', 'plan_files', 'plan_bytes', 'plan_chans')} if MODE == 'run' else {}
    done_chans = [0]
    def progress(state, chan=''):
        v = dict(stats, state=state, chan=chan, mode=MODE, at=datetime.now(timezone.utc).isoformat(), started=started, run=run_url,
                 chans_done=done_chans[0], **{k: x for k, x in plan_tot.items() if x is not None})
        db.execute("insert into public.app_config (key, value, updated_at, updated_name) values ('slack_import', %s, now(), 'Slack importas') "
                   "on conflict (key) do update set value = excluded.value, updated_at = now(), updated_name = excluded.updated_name", (json.dumps(v),))

    PROG.append(lambda: progress('vyksta', cur_chan[0]))
    cur_chan = ['']
    progress('vyksta' if MODE == 'run' else 'skaičiuojama')
    for c in sorted(chans_all, key=lambda x: x.get('created') or 0):
        if time.time() > DEADLINE:
            warn('Baigėsi laikas – paleisk dar kartą, tęs nuo čia'); progress('sustabdyta (laikas)'); break
        name = c.get('name') or c['id']; cur_chan[0] = name
        cid, how = target(c)
        try:
            msgs = []
            for m in paged('conversations.history', 'messages', channel=c['id']):
                msgs.append(m)
                if m.get('reply_count') and m.get('thread_ts') == m.get('ts'):
                    for r in paged('conversations.replies', 'messages', channel=c['id'], ts=m['ts']):
                        if r.get('ts') != m.get('ts'):
                            msgs.append(r)
        except RuntimeError as e:
            warn(f'#{name}: {e}'); stats['errors'] += 1; continue
        keep = []
        for m in msgs:
            sub = m.get('subtype')
            if sub in SKIP_SUB:
                continue
            if norm(name) in MIRRORED and (m.get('bot_id') or sub == 'bot_message'):
                stats['skipped_bots'] += 1; continue
            if not (m.get('text') or m.get('files') or m.get('attachments')):
                continue
            keep.append(m)
        keep.sort(key=lambda m: float(m['ts']))
        files = [f for m in keep for f in (m.get('files') or []) if f.get('mode') not in ('tombstone', 'hidden_by_limit', 'external')]
        fsz = sum(f.get('size') or 0 for f in files)
        total_files += len(files); total_bytes += fsz
        plan.append(f"#{name} → {how}: {len(keep)} žin., {len(files)} f. ({fsz / 1e9:.2f} GB)")
        total_msgs[0] += len(keep)
        if MODE != 'run' or not keep:
            done_chans[0] += 1
            if MODE != 'run':
                plan_tot.update(plan_msgs=total_msgs[0], plan_files=total_files, plan_bytes=total_bytes, plan_chans=len(chans_all))
                progress('skaičiuojama', name)
            continue
        progress('vyksta', name)
        if not cid:
            row = q("insert into public.conversations (kind, title, topic, is_private, archived_at, created_by, last_message_at) "
                    "values ('channel', %s, %s, %s, now(), %s, %s) returning id",
                    name, ((c.get('topic') or {}).get('value') or (c.get('purpose') or {}).get('value') or '')[:500],
                    bool(c.get('is_private')), fallback, datetime.fromtimestamp(float(keep[-1]['ts']), timezone.utc))
            cid = str(row[0][0])
            if c.get('is_private'):
                try:
                    for uid in paged('conversations.members', 'members', channel=c['id']):
                        mid = member_of(uid)
                        if mid:
                            db.execute("insert into public.conversation_members (conversation_id, user_id) values (%s, %s) on conflict do nothing", (cid, mid))
                except RuntimeError as e:
                    warn(f'#{name} nariai: {e}')
        had = dict(q("select ext->>'ts', id from public.messages where conversation_id = %s and ext is not null", cid))
        ts2id = {k: str(v) for k, v in had.items()}
        batch, newest = [], None
        def flush():
            if not batch:
                return
            with db.transaction():
                db.execute("select set_config('es.import', '1', true)")
                with db.cursor() as cur:
                    cur.executemany("insert into public.messages (id, conversation_id, sender_id, body, attachments, created_at, parent_id, also_channel, ext) "
                                    "values (%s, %s, %s, %s, %s::jsonb, %s, %s, %s, %s::jsonb) on conflict (conversation_id, (ext->>'ts')) where ext is not null do nothing", batch)
            batch.clear()
        for m in keep:
            if m['ts'] in ts2id:
                stats['msgs_had'] += 1; continue
            uid = m.get('user') or m.get('bot_id') or ''
            u = users.get(m.get('user')) or {}
            mid = member_of(m.get('user')) if m.get('user') else None
            uname = u.get('name') or (m.get('bot_profile') or {}).get('name') or m.get('username') or 'Slack'
            body = convert(m.get('text'), users, chan_names)
            for a in (m.get('attachments') or []):   # link previews / bot cards: their text
                extra = a.get('title') or a.get('fallback') or ''
                if a.get('title_link') and a['title_link'] not in body:
                    extra = (extra + ' ' + a['title_link']).strip()
                if extra and extra not in body:
                    body = (body + '\n' + convert(extra, users, chan_names)).strip()
            atts = []
            for f in (m.get('files') or []):
                if f.get('mode') == 'external' and f.get('url_private'):
                    body = (body + '\n' + (f.get('title') or '') + ' ' + f['url_private']).strip(); continue
                if f.get('mode') in ('tombstone', 'hidden_by_limit'):
                    continue
                try:
                    a = put_file(cid, f, stats)
                    if a: atts.append(a)
                except Exception as e:
                    stats['errors'] += 1; warn(f"#{name} failas {f.get('name')}: {e}")
            if not body and not atts:
                continue
            new_id = str(uuid.uuid4()); ts2id[m['ts']] = new_id
            parent = None
            if m.get('thread_ts') and m.get('thread_ts') != m['ts']:
                parent = ts2id.get(m['thread_ts'])
            created = datetime.fromtimestamp(float(m['ts']), timezone.utc)
            ext = {'src': 'slack', 'ts': m['ts'], 'uid': uid, 'user': uname, 'm': bool(mid)}
            batch.append((new_id, cid, mid or fallback, body[:20000], json.dumps(atts), created, parent,
                          bool(parent) and m.get('subtype') == 'thread_broadcast', json.dumps(ext, ensure_ascii=False)))
            stats['msgs'] += 1
            if not parent:
                newest = created
            if len(batch) >= 200:
                flush(); progress('vyksta', name)
            if time.time() > DEADLINE:
                break
        flush()
        if newest:
            db.execute("update public.conversations set last_message_at = greatest(coalesce(last_message_at, %s), %s) where id = %s", (newest, newest, cid))
        done_chans[0] += 1
        progress('vyksta', name)
    print('\n'.join(plan), flush=True)
    kinds = {}
    for l in plan:
        if ': 0 žin.' in l: kinds['tušti (nekeliami)'] = kinds.get('tušti (nekeliami)', 0) + 1; continue
        k = l.split(' → ', 1)[-1].split(':', 1)[0]; k = 'esamas' if k.startswith('esamas') else k
        kinds[k] = kinds.get(k, 0) + 1
    note('Kanalai', ', '.join(f'{k}: {v}' for k, v in kinds.items()))
    note('Į esamus', '\n'.join(l for l in plan if ': 0 žin.' not in l and ('esamas' in l or 'Bendras' in l or 'renginio' in l))[:6000] or '—')
    note('Iš viso', f"kanalų {len(plan)}, failų {total_files} ({total_bytes / 1e9:.1f} GB)")
    if MODE != 'run':
        plan_tot.update(plan_msgs=total_msgs[0], plan_files=total_files, plan_bytes=total_bytes, plan_chans=len(chans_all))
        progress('planas paruoštas')
    if MODE == 'run':
        progress('baigta' if time.time() <= DEADLINE else 'sustabdyta (laikas)')
        note('Įkelta', f"žinučių {stats['msgs']} (jau buvo {stats['msgs_had']}), failų {stats['files']} ({stats['bytes'] / 1e9:.1f} GB, jau buvo {stats['files_had']}), "
                       f"praleista robotų kopijų {stats['skipped_bots']}, klaidų {stats['errors']}")

if __name__ == '__main__':
    main()
