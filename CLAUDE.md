# EventSolutions App – notes for Claude

- The app is one file: `site/index.html` (Cloudflare Pages deploys it from branch `claude/wizardly-cori-j2tuff`).
- **Icons: always Material Symbols (Google) · Outlined · Fill (Apache 2.0)** – package `@material-symbols/svg-400`,
  folder `outlined/`, files `*-fill.svg` (viewBox `0 -960 960 960`). Add a new icon to `SL` as
  `<path fill="currentColor" stroke="none" transform="matrix(.025 0 0 .025 0 24)" d="…"/>` and draw it with `slIcon(key)`.
  Never use emoji or hand-drawn SVG as an icon in the interface; an emoji typed in UI text must have an `EI_MAP` entry
  (it is swapped for the Material icon at runtime).
  A button holding only such a symbol gets `ei-solo` (icon centred); a button with only the letter „ד gets the close icon (`eiScan`).
- **Sistema** (Super Admin page, `renderSystemTab`): the map comes from `site/sys-map.json` – rebuild it at every release with
  `python3 site-tools/sys_build.py site/index.html supabase/functions site/sys-map.json`. Errors are collected by `SYSLOG`
  (table `app_errors`, `supabase/sql/app_errors.sql`); explanations live in `sysExplain`.
- Menu names / icons / order / turned-off pages come from `app_config` key `nav` (`CFG`, `cfgApply`, `supabase/sql/app_config.sql`),
  edited in Sistema → Nustatymai; never hard-code a rename that the Super Admin could set there. Status names / colours and
  free lists (`SYS_LISTS`, key `lists`) are overlaid on the code constants by `listsApply` – a new list goes into `SYS_LISTS`.
- **Konstruktorius** (Sistema → Puslapiai): Super Admin's own pages in `custom_pages` (`supabase/sql/custom_pages.sql`), menu keys
  `cp_<id>`; runtime `cpMount`/`cpDo`, editor `cpEdit` (state `CPE`). „Program functions“ are replayed clicks (`cpPlay`) on button
  ids – the catalog is `pages[k].ui` in `site/sys-map.json`; keep useful buttons' `id`s stable so built pages keep working.
  Model is Figma's: page frames = sub-pages (`subnav` element lists them), popup frames = overlays with `f.ov` (pos incl. `under`,
  outside, dim); every element / frame has `ia` interactions {on → do → anim, dir, ease, ms} run by `cpBind`/`cpRun`/`cpTrans`
  (smart animate matches layers by `k`, kept on frame duplicate / paste to another frame); old single `act` is read by `cpIa`.
  Design uses theme tokens `var:<name>` (`CP_TOK`), text styles `CP_TS`, button kinds, and the program's components `CP_COMPS`
  (`cpk-*` CSS); templates `CP_TPL`; overview `cpEdMap`; help `cpEdHelp`. `cpDo`/`cpPopup` keep their old signatures (used by „Redaguoti puslapius“).
- Super Admin account safety: it works only in a browser where its password was typed (`superTrusted`, localStorage `esSupTrust`,
  else `superLock` full-screen); from another level („Kaip: Tech“) going back / switching asks the password (`superAskPass`, 15 min
  `superFresh`). The header shield button and „Atnaujinimai“ show only in the Super Admin level. A release that must reach open windows
  at once sets `FORCE_FOR` in `site/sw.js` to its own CACHE name (windows reload right after the worker activates – never inside the activate
  waitUntil: that deadlocks, v619 left phones on a black screen; later releases are not forced).
- Sistema → Įjungti / išjungti (`sysOffHtml`, `offPick`): pages = nav off; buttons with an id (top bar, left menu extras, right panel,
  a page's catalog buttons) = `app_config` key `off` {ids:{selector:{t,a}}, apps} hidden by one style sheet (`offApply`, scoped by
  `body[data-tab]`); anything else picked on the page = the page editor's `h` rule. The Super Admin (Super Admin level) sees them dimmed.
- Existing pages are edited in place (Super Admin → „Redaguoti puslapius“ or Sistema → Puslapiai → Esami programos puslapiai):
  rules in `STATE.uiLayout.ed[scope]` keyed by the element's name (`edTextKey`) – t name, i icon, o order, f fold, h hidden,
  s look, a click (`edRunAct`), n inserted elements (`edIns`). Renaming a button's text in code breaks its rules – keep names.
- Nightly backups: `.github/workflows/backup.yml` (DB pg_dump + Storage + R2, encrypted with `BACKUP_PASSWORD`, to the hosting via
  rclone SFTP/FTP and 7 days as a GitHub artifact); result in `app_config` key `backup`; restore steps in `docs/ATKURIMAS.md`.
- From 2026-10-30 Supabase no longer grants Data API access to NEW public tables: every new `create table` in `supabase/sql/*.sql`
  must carry its own `grant … to authenticated` (and `to service_role` when a server function or the backup touches it; `anon`
  only when the table is read before sign-in). Backups keep the grants (`pg_dump` without `--no-privileges`).
- Įrankiai (`tools` tab, warehouse group) → LED skaičiuoklė (`ledCalc`, `ledPorts`): 650 000 px per NovaStar Gigabit port at 60 Hz / 8 bit,
  scaled by 60/fps and halved at 10/12 bit. Devices/cabinets defaults `LED_DEVICES` / `LED_PANELS`; Super Admin overrides in
  `app_config` key `led_db` (`check:true` = figure to verify against the datasheet).
  Port load = rectangle around the port's cabinets for every device (SmartLCT shows 5 diagonal cabinets as 5×5), only UNICO Free Topology (`free:true`) counts the cabinets;
  low latency cap = (1 − Y/H) × 650 000; Ethernet backup Split / Sequential halves usable ports; 3D side-by-side halves capacity.
  Įrankiai is a launcher of tool apps (`TOOL_APPS`, `toolOpen`); the LED tool is a SmartLCT-like editor (`LP` project in localStorage
  `ledProj`, `lpDraw`, `lpWire`, `lpPattern`, `lpTotals`): free pixel canvas, several cabinet types, ports wired by hand or by pattern.
  Only verified processors are built in (`LED_DEVICES`: h16, vx1000, vx1000pro, mctrl4k) and no cabinets (`LED_PANELS = []`): users add
  their own (`ledPanelForm`, `ledDevForm`, a PDF read by `ledDevPdf` → `ledParseSpec`), saved for everyone (`led_db`, Super Admin) or in
  this browser (`ledMyPanels` / `ledMyDevices`); a project keeps a copy of its cabinets in `LP.customs`. Wiring by hand never jumps to the
  next port – the overload shows red (`lpOverFrom`, `lpHud`); Esc or the same port again ends drawing (`lpWireEnd`); patterns do move on. Quick calculation (m² or W×H → ports): `ledQuickCalc`.
- Paieška (`gsSearch`, Ctrl K): people (members, Žmonės contacts, names only in events' crew) open `dzPerson(name)`, items open `dzItem(id)` –
  the dossier (events by crew / manager / driver, calls, gear issues, item works; item free on a day via `dzItemFree` = `grsCalc` logic).
- Gidas (tab `guide`, `renderGuideTab`): hand-written articles in `GUIDE` (group, tab, sections, Q&A, related); buttons and shared-data
  pages come from `site/sys-map.json`; „Klausti AI“ = ai-chat with the best articles as context. The guide shows NO changelog / updates
  and NOTHING of the Super Admin or the Admin page (no Sistema / Admin articles, no Super Admin text, buttons filtered by `GD_SUP_UI`;
  `gdCan` = `canView` minus `GD_NO_TAB`). Every link out of the guide, the search (`gsSearch`: pages by `canView`, header functions by
  `gsBtnOk`) and the dossier cards re-checks the level – a level never reaches a page it may not see.
  **Every release that adds or changes a feature updates its `GUIDE` article / Q&A in the same release** (the user asked for it);
  run `python3 site-tools/guide_check.py site/index.html` at every release – it fails when a menu page has no article.
- The El. paštas page was REMOVED (v632, the user's wish): tab `mail` is in `HIDDEN_TABS`, no rail button, no mailbox sync jobs
  (`supabase/sql/mail_off.sql`: only cron `invoice-inbox` → mail function `{action:"invoice_inbox"}`), mail-in drops letters
  (`MAIL_IN_ON`≠1). What stays: the invoice mailbox (saskaitos@ → Sąskaitos) and SENDING from the member's own mailbox
  (event letter `lm*`, invoices `invSendModal`) – connected in the small `mailSendSetup()` window. Don't bring the mailbox back unasked.
- Running SQL on the live database: write `supabase/sql/<name>.sql`, put `<name>.sql` (+ a `# timestamp` line) into
  `supabase/sql-run.txt` and push – `.github/workflows/sql-run.yml` runs it with the `SUPABASE_DB_URL` secret (session pooler,
  IPv4); the result comes back as a check-run notice (read via `check-runs/<job id>/annotations`). Never send mass deletes
  this way without the user's explicit OK; `supabase/sql/db_check.sql` is a read-only health check (cron jobs, top writers, DB size).
- Renginiai V2 was REMOVED (v855; tab `events2` in `HIDDEN_TABS`). The Chatas (tab `chat`, Slack-like: channels, threads, @mentions,
  pins, saved, activity, files, calls) was removed in v855 too and BROUGHT BACK in v878 at the user's wish. Vehicle QR reports also show in
  Transportas („Nauji pranešimai iš QR“, `vqrNewLoad`). The notes the app writes to the chat channels #automobiliai / #sandėlio-raktas go
  to the chat AND are mirrored to Slack #transportas / #kuro-sandėlio-kodai-info (the user wants both; trigger `messages_slack_mirror`,
  `supabase/sql/slack_mirror.sql` → slack-sync `mirror`, table `slack_mirror`).
  Event channels get EVERY chat member by default (`evChatCrewIds`, warehouse works only their crew; the user's wish, v880); open
  channels of today's / coming events where I am not a member show dimmed in the sidebar (`_peek`, from `chat_channels_browse`).
  Event channels: archived by cron `chat-archive-events` (daily, `chat_archive_past_events(7)`) 7 days after the event unless the event
  has `chatKeep`; Office / Admin manage channels by right-click (`chatChanMenu` → `chat_channel_manage`, `supabase/sql/chat_channel_manage.sql`:
  archive / unarchive (sets chatKeep) / rename (sets chatManual – `chatSyncChannel` no longer renames) / lock / unlock / delete (clears chatId, autoChat false)).
- Bendri kontaktai (tab `contacts`, own home group like Ofisas / Sandėlis; `renderContactsTab`, `SC`, `scEdit`): table `shared_contacts`
  (`supabase/sql/shared_contacts.sql`, `contacts_viewer()` = admin / pm / office / tech – above Freelance); delete = own or Admin / PM / Office.
- **Suggestion lists of typed fields ALWAYS open UNDER the field, never above it** (the user's rule): `data-combo` (`comboPlace`) and
  `input[list]` → `data-dl` (`dlPlace`) both go through `sugBelow(inp, need)` (the room down to the keyboard – the field is NOT lifted,
  the user's wish) and `sugFade` (blurred bottom while more is below, scrolls with a finger). Positions go through `sugY`/`sugX`/`sugH`
  (measured: the app zoom and the iPhone keyboard pan made lists draw ~100 px too high).
  So do `showIsearch`, client / offer-row / crew suggestions, letter recipients (`placeDd`), `addrSuggest`, @mentions. Any new autocomplete must do the same.
- **A new web version is a MUST** (`appUpdMust`: full-screen window, one button „Atnaujinti dabar“, no „Vėliau“); `relCheck` runs right at
  sign-in (`relFirst`), not only after 10 min.
- **Inventorizacija = Įranga** (the user's rule): a linked Įranga item's qty = the Kiekis of its inventory rows from the NEWEST count only (`stkPickRows`: rows of an older section are not added – Gravity Pole SVIESA 2026 vs Konstrukcijos 2023; same-day rows add up; a later hand change of Kiekis counts as newer) (`stkQtyMap`, `stkWhSync`, `stkInvMap`); a case / bag row linked to its device was split off once (`stkCaseFixOnce`, marker `inv_fix_case`);
  „Užbaigti inventorizaciją“ (`stkFinishSession`) writes the counts into Kiekis and Įranga. One-time clean-up `stkInvSyncOnce` (marker
  stk_log `inv_sync_once`): old section „Vaizdas“ archived („Vaizdas NEW“ is the real one), counts applied, rows linked / items made.
  Shared data (`app_state`) is 3-way merged before a push (`sharedMerge`) – a stale device must not overwrite newer quantities.
- **Parodomoji versija** `/demo` (`site/demo.html`, built – never edit it by hand): `python3 site-tools/demo_build.py site/index.html site/demo.html` at EVERY
  release, BEFORE `sec_build.py`, and `site/demo.html` is passed to `sec_build.py` too. `site-tools/demo/boot.js` runs first: a made-up database
  (mini PostgREST over fetch, seed in `seed()`, bump `SEED_V` when the seed changes), separate storage (`esDemo:` prefix – it must never touch the real
  app's sign-in), no service worker, own CSP without Supabase. demo_build swaps the catalog (inv-data) and real contacts (offer footers) for invented ones.
- `allItems()` / `getItem()` are cached for one pass of the code (`_AI`, cleared on `saveState` / `updateItem` / new STATE objects); `grOut` too.
- Chat butler „Naidželas“ (v885, renamed v888; avatar `site/naidzelas.png` used as a CSS mask so it follows the theme; „Nedėti“ hides the card): a file in an event's chat channel gets a card „Kur dėti … renginio Google Drive?“ (`chatDrvCard`, `CHAT_DRV`, buttons `data-drv`)
  → gdrive actions `chat_state` / `chat_file` (channel member or Renginiai editor; file read via the files function / Storage, state in `drive_uploads` with key `chat:<msg id>:<i>`). Only messages after `CHAT_DRV_FROM`.
- Naidželas wishes (v889): `naidMaybe` / `naidShow` (bottom-left popup, max per day in localStorage `naidDay:<me>`), settings `app_config` key `naidzelas` {on,max,chance,phrases} edited in Admin → Naidželas (`naidAdminCard`, Super Admin only via `admSecs`); member opt-out pref `naidOff` (Mano erdvė → Išvaizda).
  Chat gallery: `chatGal` (photos + image files), several files = one message (`chatSendAnyFiles`), PDF first page `chatPdfPreviews`, right-click Drive `chatDrvPut`.
- Chat VIP (v891): each member's own list `notify_prefs.vip` (member ids; `chatVipToggle`, member card `mc_vip`, Mano erdvė → Pranešimai `#ntVip`). A VIP's message notifies past every switch: client `chatNotify(…, vip)`, server push-notify `onMessage` sends `vip` recipients separately (tag `vip-<id>`).
- Naidželas forced notice (v892): `app_config.naidzelas.forced[]` {id,text,secs,size,posD,posM,to:{all|roles|ids},until}; Admin → Naidželas (`naidForcedAdminHtml`), live via broadcast channel `naid` event `f`, else `naidForcedCheck` on load; seen ids in localStorage `naidSeen:<me>`; no close button, ignores the member's opt-out.
- Deleted chat messages (v892): `chatGoneState` – „Žinutė ištrinta“ fades (`sk-gone`), then not rendered; kept only when it has thread replies.
- **DEMO is frozen (the user's wish, v894+)**: never run `demo_build.py`; `site/demo.html` gets NO updates at all. `sec_build.py` still takes
  `site/demo.html` (its script hashes must stay in `_headers`), then `git checkout site/demo.html` so the file itself stays unchanged.
- Chat in its own window (v895): the chat rail button has a hover pop-out (`.rail-pop`, `chatWinBtn`, `chatWinOpen`) opening `/?chatwin=1`;
  `window.name='esChatWin'` + `html.chatwin` hide the rail, header and `#gSide`; in that window `setTab` keeps `chat` and sends other pages
  (on a user click) to `window.opener`.
- Chat photos (v896): a `thumb` (`<path>.t.jpg`, ≤800 px, `chatThumbPut`) is saved next to each new chat photo / image file and drawn in the
  message (`a.thumb||a.path`); the viewer and downloads use `a.path`. The files function signs picture URLs per 6-hour block (`r2ViewUrl`,
  valid 12 h, `response-cache-control`) so the same URL repeats and the browser cache works.
- Slack history import (v897): `.github/workflows/slack-import.yml` → `site-tools/slack_import.py` runs on GitHub (secret `SLACK_IMPORT_TOKEN`,
  user token xoxp-…), triggered by `supabase/slack-import.txt` (line 1 `dry`|`run`, line 2 optional channels). Messages carry `messages.ext`
  {src:'slack', ts, uid, user, m} (unique per channel+ts, `supabase/sql/slack_import.sql`; `set_config('es.import','1')` makes the message
  triggers skip push / Slack mirror / last_message_at). Files → R2 `chat-files/<conv>/slack_<id>`. Progress: app_config `slack_import`,
  shown in Admin → Integracijos → Slack (`slackImpPaint`, Super Admin). Unmatched authors render by `ext.user` like guests (`chatMsgHtml`).
- Chat window (v900): the home Chatas tile also has the pop-out (`.ht-pop` → `chatWinOpen`). The chat window broadcasts `alive` every 2 s
  on BroadcastChannel `es-chatwin` (`closed` on pagehide); while it lives (`chatWinAlive`), `setTab('chat')` in the main window only brings
  that window forward (`chatWinFocus`, passes a newly chosen conversation) and the app stays on its page; closed → chat opens in the app.
  Raising it = `window.open(<its own URL>#w<time>, "esChatWin")` on the click (a fragment change, no reload) – a bare focus() does not lift a
  minimised window. Hidden windows throttle timers, so „alive“ counts 3 min; `closed` (pagehide) or a closed reference ends it at once.
- The chat window lives at `/chat` (`_redirects` `/chat / 200` – to /index.html Pages answers 308 → /; chat mode = the path,
  old `/?chatwin=1` moves to /chat); sw.js serves /chat like the app and sends chat notifications to an open /chat window.
  The separate installable „ES Chatas“ app and its sign-in by code (v902–v903) were REMOVED in v904 (the user changed their mind):
  no chat manifest / icons, no install bar or Parsisiųsti card. Function `app-login` and table `login_codes` stay unused – don't bring it back unasked.
- Išdavimai / Paėmimai in the chat (v906, the user's wish): NO channel of its own per handover any more and NO handover rows in
  Renginiai (`hvLink` makes none; the list filters `handoverId`). One channel `#isdavimai-paemimai` (`EQC_TITLE`, `eqcChannel`)
  in the chat sidebar section „Išdavimai / Paėmimai“ (`eqcIs`: it + the older `isdavimas-*` channels). Each handover / pickup =
  one message (`eqcHeadHv` / `eqcHeadRt`), its changes go into that message's thread (`eqcHv` status/dates diff via `eqcSnap`;
  pickups: the history lines of `rtHistDiff` → `eqcRt`); the record keeps `eqcId` + `eqcMsg`; „💬 Chate“ = `eqcOpen`.
  Its threads send NO notifications (v923, the user's wish): push-notify `eqcThread`, app `eqcIs(c)` in the realtime handler – only an @mention.
- Chat sidebar sections (Kanalai, eqc, evyYYYY, ppl, dm) are reordered by dragging (v907): `chatSecOrdered` + `makeSortable` on `.sk-scroll`
  (items skipped, so only the heading drags), order in pref `chatSecs`; a key missing from the saved order keeps its place after its default predecessor.
- Negrąžinti / trūkstami daiktai + „Dingę daiktai“ (v908): grąžinant išdavimą (`hvReturnModal`, units per `hvRetItems`) or preparing a
  pickup's return (`rtReturnPrep` → `rtMissModal`) the short units make a NEW record in the same list (`kind:'missing'`, `missingOf`;
  parent `missingId`) with `resp` member ids (picker `respWire`), a task for them (`missTask`; later-added people via `missRespChanged`);
  „Grąžinta“ on it → `missResolved` (tasks off, linked lost items → Rasta). Missing handovers need no photos / signatures.
  Tab `lost` (Sandėlis, `renderLostTab`, `LOST`, table `lost_items` – `supabase/sql/lost_items.sql`): seen by who sees Išdavimai or Paėmimai.
- Chat pushes (v909, `onMessage` in push-notify): recipients seen in the app in the last 6 min (`profiles.last_seen`) get the push on
  computers at once (`sendTo(…, "computers")`), on phones (`isMobileSub` by user agent + iPhone app) after `PHONE_WAIT_MS` only if
  `stillUnread` (no `last_read_at` / own message after it) – EdgeRuntime.waitUntil. Others: every device at once.
- Projektai (v910): times are one Rentman-like table `table.npt` (`npTimes`, selection `NP.tSel`, bar shift/copy/delete, dates typed as
  19.12 / 1912 via `npParseDate`); the list has one toolbar `.npl-bar` (period `#npPer`, status `#npStSel`, search, view, Excel, templates).
- Rūšiavimo nuoroda technikui (v911): one link per project (`sort_links`, `supabase/sql/sort_links.sql`, function `sort-guest`, page
  `site/rusiavimas.html`), button „Nuoroda technikui“ (`sortLinkModal`, `sgCan`) in the project head and in Rūšiavimas. Valid until
  `rp_projects.date_to`; the guest can only mark sorted (`rp_sort_guest_set` → `load_state.sorted/sortedTs`, by „Vardas (nuoroda)“).
  Made automatically with the project (trigger, `supabase/sql/sort_links_auto.sql`); the list has a link icon per project (`data-npsl`, `sgQuickCopy`, cache `SGL` filled by action `many`).
  `rp_set_load_state` merges sorted marks per item by `sortedTs` (`rp_load_state_merge`) so writers don't erase each other.
- Projektai tabs (v914): opened projects stay as tabs on top (`npTabsBar`, pref `npTabs`, `npTabAdd` in `npOpen`, `npTabClose`);
  `npRender` draws the list / editor and then the bar. Phones (v913): the right panel strip is hidden, the header bell `#gsdHdr` opens it.
- Paėmimai own links (v916): every rental gets a link on insert (trigger `rentals_link_auto`, `supabase/sql/rental_links_auto.sql`,
  `rental_links.rental_id`); `rentals-guest` action `rlink` / scoped `link()` (only that rental, until status `grazinta`); app „🔗 Nuoroda“
  in the rental view and a link icon on every card (`rtLinkCopy`, cache `RGL` filled by action `rlinks`). Items ticked through a link (`okByName` „… (nuoroda)“) need a warehouse confirmation
  (`whOk/whBy/whAt`, `rtWhHtml`, `data-ria="whok"`, card flag `rtWhWait`).
- Event letter „Kur atvyksta“ (`lmArrHtml`, `lmArrText`): per person `p.arrive[name] = {w:'wh'|'site'|'custom', c:<own text>, t:'HH:MM'}`;
  saved CUSTOM texts are the shared list `STATE.eventOptions.arrOpts` (`lmArrOpts`, select values `c:<text>`, save/remove `arrsave`/`arrdel`).
- Bookingas mark window (`ppMarkPanel`): per day `work_time` (Darbų pradžia) and `mail_note` (the text the person sees, „į laišką“) in
  `contact_calls` (`supabase/sql/people7.sql`); „Kita“ (`placiau`) with mail_note goes to the letter too (`ppKitaMail`). The letters
  (`booking-reminders`: `dayInfo`, `crewRoles`) add the person's crew positions with phase times read from `events` at send time.
- Pop-up windows (v926, the user's wish): a click BESIDE a window never closes it (`POP_BG_SEL` capture blocker – openModal, ui-ask,
  ov-dlg, ms-pop, rt-asg-bd, veh-pop-bd); every window has an X (`modalCloseX`, re-added by `modalFootWatch`; `popAddX` for small dialogs).
  A modal without its own finishing button gets `modalFootSync`'s bottom button: „Uždaryti“ (view only) or „Išsaugoti ir uždaryti“ (has fields;
  blurs the field, then closes). Opt out: `[data-nofoot]` / `.modal-free`. Menus, the search palette and photo viewers still close on a click beside.
- Calendar meetings (v928): push-notify keeps a failed Google Calendar event / Slack message on the meeting (`gcal.err`, `slack.err`,
  `meetingErr`); the card shows it (`calGErr`, `calMtProblems`) and „↻ Pakartoti“ = push-notify `{kind:'meeting', mode:'retry'}` (`meetingRetry`:
  organizer or admin, only the missing gcal / Slack part, no mails). Found 2026-12-17: Google Calendar API was disabled in the Google Cloud project.
- Meetings in chat (v929/v930): Slack allows no private channels here (`restricted_action`) → slack-sync sends a private meeting
  as direct messages (`slack.dm` {slackUser: channel}, `mtTargets`). The app chat: push-notify `meetingChat` – Bendras → #bendras,
  Privatus → its own private chat channel `meet-MM-DD-<tema>` (organizer + invited, `notified.chatCh`; archived on cancel), message
  by the organizer with `<@id>` tags (`notified.chat`); retry posts it when missing.
- Updates are NOT forced (v939, the user's wish): a new web version shows only the top-bar chip „Programa atnaujinta“
  (Perkrauti / Vėliau, `appUpdatePop`); no `appUpdMust` window, no reload by itself (2 h / on coming back). Don't set `FORCE_FOR`
  in `site/sw.js` to a new release unless the user asks for it.
- Back / forward (v948): the app keeps its own page history (`NAV`, `navRecord` in setTab, `navBack` / `navFwd`); back closes
  what is on top first (`navTop`: menu, file viewer, dialog, Escape-closed pops), then a chat conversation / thread (phone), then
  the page before. Edge swipes + the phone's back (one `pushState` step under the app, `popstate`). Mode per device in localStorage
  `esNavGest` (off / ios / android; default by device on touch screens), Mano erdvė → Išvaizda (`navPrefHtml`). An element that
  must keep its own edge touch gets class `es-nogest`.
- Chat → Google Drive (v947/948): Naidželas no longer asks under each file; every message with files in an event channel has a „＋ Į Drive“ line under them
  (`chatDrvPlus`, `.sk-drvp`) and right click (`chatDrvMenu`). Slack's own „Kur dėti?“ question stays (Slack may be dropped soon).
- Chat → Meetai (v951, nav view `meet`): a meeting recorded in the browser (`mnStart` / `mnStop`, state `MREC`, finishing job `MN.fin`).
  Sound is taken by a ScriptProcessor, cut every `MN_CHUNK` (120 s), made into 16 kHz mono WAV (`mnWav`, silence skipped) and sent to
  ai-chat with `kind:"meet"` (audio allowed, long text allowed, `SYSTEM_MEET`); the text is saved after each piece; „Baigti“ → summary
  (`mnFinish`). Table `public.meet_notes` (`supabase/sql/meet_notes.sql`), seen by chat members, changed by its author / admin.
  No sound is stored. `#mnPill` shows a running recording on other pages.
- Sync phone ↔ computer (v955, `SYNC`): besides the realtime channel (`appLive`, now re-made when it drops), `syncNow` reads rows
  changed on the server since `SYNC.since[table]` (server `updated_at`) for events / rentals / handovers – every 30 s while visible,
  on focus / online / reconnect / opening a page – and every 3 min. the id list (deletions). Local edits not saved yet are in
  `SYNC.dirty` (never overwritten; a failed save is retried by `syncRetry`). Never compare devices' clocks (`updatedAt`) to decide
  which copy wins – the server's copy wins unless the local one is dirty.
