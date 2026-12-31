# Resonance

Garsui reaguojančios generatyvios vizualizacijos su sluoksniais, projekciniu mappingu ir **NDI** išvestimi. Windows darbalaukio programa (Electron), kuri pati atsinaujina per internetą.

## Ką moka

**Garso analizė**
- Įvestis: mikrofonas / garso plokštė / **sistemos garsas (ką girdi kompiuteris, Windows loopback)** / audio failas
- Bass / Mid / High / Level juostos su auto-gain (AGC) ir jautrumu
- Ritmo (beat) aptikimas, automatinis BPM, TAP tempo, SYNC

**Sluoksniai (kaip Resolume)**
- Neribotas sluoksnių skaičius, 12 blend režimų (Add, Screen, Multiply, Overlay, Difference, Luma mask…)
- Kiekvienas sluoksnis turi **clipų eilę**: paspaudi clipą ir jis paleidžiamas
- Opacity, pozicija, mastelis, rotacija, Solo, matomumas, dublikavimas
- Šaltiniai: 14 generatorių, **savas GLSL shaderis** (live redaktorius kaip Synesthesia), video, paveikslėliai, kamera / capture plokštė, **NDI įvestis**

**Generatoriai:** Plasma, Tunnel, Kali Fractal, Radial Spectrum, Spectrum Bars, Oscilloscope, Raymarch Blob, Voronoi, Starfield Warp, Retro Grid, Noise Flow, Polygon Rings, Gradient, Beat Strobe

**Efektai (grandinė kiekvienam sluoksniui):** Feedback, Kaleidoscope, Mirror, RGB Shift, Pixelate, Color Adjust, Invert, Edge Detect, Blur, Glow/Bloom, Wave Distort, Posterize, Tile, Luma Key, Chroma Key, Vignette, Zoom Blur

**Node editorius (kaip TouchDesigner / Notch)** – skirtukas **Nodes**
- Vaizdas statomas iš mazgų: **Noise** (5 tipai), **Shape** (apskritimas, kvadratas, daugiakampis, žvaigždė…), **Pattern**, **Gradient**, spalva → **Transform**, **Polar**, **Displace** → **Ramp** (4 savos spalvos), Tint, Levels, Threshold → **Blend**, **Mask** → visi efektai (Feedback, Kaleidoscope…) → **Output**
- Kiekvienas mazgas rodo gyvą peržiūrą
- **Automatizacija:** LFO (greitis per beat'ą arba Hz), **Wander** (atsitiktinis judesys), **Random** (šuoliai per beat'ą), **Audio**, **Beat Envelope**, Math, Smooth, Knob. Mėlyna laida prie bet kurio parametro; automatizacijos greitį galima automatizuoti (laida į LFO Speed)
- **Keli įėjimai:** Blend ir Output mazgai priima iki 8 įėjimų (mygtukas „+ input“ ant mazgo arba Inputs −/+ inspektoriuje)
- Presetai: Noise Lava, Pulse Shapes, Liquid Rings
- Dešinys spragtelėjimas / dvigubas spragtelėjimas – pridėti mazgą; tempk nuo ● – sujungti; spragtelk laidą – ištrinti; Del, Ctrl+D

**Moduliacija:** kiekvienas slankiklis (mygtukas `~`) gali būti valdomas Bass/Mid/High/Level/Beat arba LFO (sine/saw/tri/square/random), sinchronizuotu su BPM.

**MIDI ir klaviatūra:** MIDI MAP / KEY MAP režimai (žr. 0.6.0) arba dešinys pelės klavišas ant slankiklio ar bump'o → pajudink MIDI rankenėlę arba paspausk klavišą (Shift + dešinys = ištrinti).

**Mappingas**
- Slices: kiekvienas paima kompozicijos dalį (input crop) ir uždeda ją ant paviršiaus
- Išvesties lange du režimai: **RESIZE** (kampai tolygiai keičia dydį, Shift = išlaikyti proporcijas) ir **WARP** (kiekvienas taškas lenkiamas atskirai)
- Slice'ų grupės: pažymėk kelis ir spausk Ctrl+G (Ctrl+Shift+G išgrupuoja); grupę galima pervadinti, suskleisti, įjungti ar išjungti, nutempti, o test patterne visa grupė yra vienos spalvos
- 2×2 = perspektyvinis corner-pin, iki 8×8 = išlenktas mesh warp (kupolai, kolonos, lenkti ekranai)
- Soft edge / edge blending su gamma (keli projektoriai), ryškumas
- Test pattern projektoriams derinti: animuotas kaip programos intro, o režime „Every slice" kiekvienas slice turi savo spalvą ir didelį pavadinimą

**Nauja 0.6.0 versijoje**
- **Naujas išdėstymas:** kairėje sluoksniai, centre peržiūra, apačioje **node faderiai** ir **node bump** mygtukai, dešinėje viršuje **Layer settings**, apačioje **Global effects**
- **Sluoksnis = atskiras šou:** kiekvienas sluoksnis turi iki **8 node'ų** (kiekvienas su savo šaltiniu, klipais ir efektais), savo efektų grandinę, transformaciją ir blend režimą
- **Pixel size:** kiekvienam sluoksniui galima priskirti savo pikselių dydį (pvz. 1920×1080, 1080×1920, 512×512 arba savo). Node'ai renderinami tuo dydžiu ir prie jo prisitaiko, o sluoksnis įtalpinamas į kompoziciją
- **Node faderiai:** kiekvienas node'as turi vertikalų opacity feiderį ir blend režimą (Normal, Add, Screen, Multiply, Overlay, Difference…), M = nutildyti
- **Bump mygtukai (kaip pianino klavišas):** kol laikai, node'as būna 100 %, atleidus užgęsta per nustatytą **release** laiką (0 = iškart). Demo projekte bump'ai yra ant klavišų `A S D F G H J K`
- **Global effects:** efektai visai kompozicijai (visiems sluoksniams), prieš mappingą ir išvestį
- **MIDI MAP / KEY MAP** (viršutinėje juostoje): įjunk režimą, spustelėk bet kurį slankiklį, feiderį, bump'ą, sceną, sluoksnį ar node'ą ir pajudink MIDI rankenėlę / paspausk padą arba klavišą. `Delete` ištrina priskyrimą, `Esc` baigia. Priskyrimai matomi kaip mažos etiketės ir išsaugomi projekte. CC valdo slankiklius tolygiai; nata / klavišas laikomas bump'ui (paspaudus įsijungia, atleidus išsijungia), slankikliui perjungia min ↔ max
- **Naujas intro:** baltas logotipas juodame fone susibuildina skaitmeniniu HUD stiliumi
- **Container (foam / clouds / smoke)** ir **Particle swarm** dabar yra ir Nodes redaktoriuje (paieška „container“ / „swarm“), juos galima jungti su kitais mazgais
- **Audio failas:** play / pause (taip pat `Tarpas`), nutildymas (garsas negirdimas, bet vizualai toliau reaguoja) ir prasukimo juosta su laiku
- **Efektų paieška:** „+ Add effect…“ atidaro sąrašą su paieška (Enter prideda pirmą rastą)
- **Mėgstamiausi:** spustelėk ☆ prie efekto ir jis atsiras viršuje skiltyje „★ Favourites“ (galima pažymėti kiek nori)
- **Efektų presetai:** ☰ ant efekto kortelės → išsaugoti dabartinius nustatymus (su moduliacija), pritaikyti ar ištrinti. Presetai rodomi ir „+ Add effect…“ sąraše po efekto pavadinimu
- **Node presetai:** „☰ Presets“ NODE skiltyje išsaugo visą node'ą (šaltinį, klipus, efektus, blend, feiderį). Galima pakeisti esamą node'ą presetu (bump / MIDI / klavišų priskyrimai lieka) arba pridėti naują per „+ Node“ → „★ Node preset…“
- Presetai ir mėgstamiausi saugomi kompiuteryje ir kartu **įrašomi į projekto failą** (Save). Atidarius projektą kitame kompiuteryje jie pridedami automatiškai
- **Tolygesnis valdymas:** slankiklis nebešoka į paspaudimo vietą, o tempiamas santykinai (visas diapazonas ≈ 3 slankiklio pločiai, Shift = 10× tiksliau). Pelės ratukas keičia 1 % žingsniais (Shift = 0.1 %), o du kartus spustelėjus skaičių galima įvesti tikslią reikšmę. Visi pokyčiai (ir per MIDI) įsibėgėja per ~60 ms, todėl vaizdas nebešokinėja
- **Tolygesnė garso moduliacija:** signalas išlyginamas (greitai pakyla, lėtai nusileidžia per *Smooth* laiką). *Amount* kreivė netiesinė: mažos reikšmės duoda švelnų judesį, 100 % = visas diapazonas
- **Patch feideriai ir bump'ai (Nodes puslapis):** dešinys pelės klavišas ant mazgo → **FADER / BUMP 1–8** (arba laukelis inspektoriuje). Keli mazgai gali būti ant to paties feiderio. Apačioje skirtukas **Patch faders** rodo 8 feiderius ir 8 bump'us, kuriuos galima pervadinti (dvigubas paspaudimas) ir susieti su MIDI / klavišais. Nuleistas feideris išjungia mazgą (ir jo nebeskaičiuoja). Skirtukas **Layer** rodo sluoksnio node'ų mikserį
- **Nodes meniu su kategorijomis:** dešinys paspaudimas rodo kategorijas (Generate, Generators, Transform, Color, Combine, Effects, Animate). Spusteli kategoriją ir renkiesi, arba tiesiog rašai paieškoje
- **Grupės Nodes puslapyje:** Shift + tempimas apibrėžia mazgus (arba Ctrl + spustelėjimas), tada dešinys → **Group** (Ctrl+G). Grupė susitraukia į vieną langelį su mazgų sąrašu, spustelėjus išsiskleidžia (su rėmeliu), paspaudus antraštę vėl susitraukia. Grupę galima tempti, pervadinti, išgrupuoti
- **Garso juostų ribos:** Bass / Mid / High ribas galima tempti tiesiai ant spektro apačioje (dvigubas spustelėjimas = atstatyti) arba įvesti Settings lange. Moduliacijos šaltinis **Custom band (Hz)** leidžia parametrui reaguoti tik į pasirinktą ruožą (greiti mygtukai: Kick, Sub, Bass, Snare, Vocal, Hats)
- **Platesnė garso dinamika:** analizatorius nebekerpa garsios muzikos iki maksimumo, o kiekviena juosta automatiškai ištempiama tarp tyliausio ir garsiausio lygio, todėl reakcija tolygi per visą 0–100 %
- **Aukšta kokybė:** dalelės (Particle Swarm) piešiamos kaip ploni, glotnūs „plaukai“ su minkštais kraštais ir HDR švytėjimu (nebe kvadratiniai taškai); naujas Look (plaukai / švytinčios dulkės / burbulai), Thickness, Brightness, Particle count
- Settings → Render quality: 150 % ir 200 % (supersampling – lygios linijos visuose generatoriuose); Auto nebenuleidžia kokybės žemiau 65 %; sluoksnių maišymas 16-bit, išvestis su dithering (be juostų gradientuose)
- Judėjimo parametrai (pozicija, kampas, rotacija, centras) turi savo **greičio slankiklį** (↻ spin speed / ⇢ move speed) – objektas sukasi / juda pats; greičio parametrai (Orbit speed, Speed, Spin…) keičiami be šuolių
- Particle Swarm ir Chrome Crown: Camera angle + Orbit speed + Camera tilt / height
- Kiekvienam node'ui galima nustatyti savo **pikselių dydį** (NODE MIX → Pixel size: 1920×1080, 1080×1920, ... arba Custom, pvz. 400×900)
- Naujas generatorius **Vortex Grid Tunnel**: neoninis tinklelio tunelis (apvalus ↔ kvadratinis), skrendantys portalų rėmai, žaibai, warp linijos, Fire spalvos per drop
- Naujas efektas **Detail Noise**: triukšmas tik ant sugeneruotų detalių (grain, aštrūs kraštai, banguojančios detalės, išsisklaidymas į dulkes, statika) – juoda lieka švari
- Naujas efektas **Film Grain** (kaip Lightroom): Amount, Size, Roughness, Roundness, Colour grain, Apply to (visur / tik detalės / šešėliai / šviesios vietos), Animation fps, Softness
- Patch faderiai (NODES puslapio 8 faderiai) turi savo **blend režimą** (Normal, Add, Screen, Multiply, Overlay, Difference, …): jų node'ai taip įsimaišo į Output; bump mygtukas naudoja to paties faderio blend
- **Spalvos kaip Resolume:** kiekvienas Hue parametras yra spalvos valdiklis – spalvos langelis, pipetė (paimti spalvą nuo ekrano), PICK (spalvų laukas) / HSB / RGB, paletė (+ prideda spalvą, dešinys klikas – pašalina) ir paletės presetai „P.“
- **„P.“ (presetai) visur:** efektuose, generatoriuose, node'uose, NODES node parametruose, LAYER SETTINGS, NODE MIX, paletėse; presetai įrašomi ir į projekto failą
- Visos sekcijos, efektai ir spalvų valdikliai **išsiskleidžia / susiskleidžia** (▾ / ▸ – paspausk antraštę), būsena įsimenama
- Nauja tema: tamsiai tamsiai pilka ir balta, šriftas **Share Tech** (SIL Open Font License, įdėtas į programą)
- Nauja programos ikona (O raidė: pusė dar „renkasi“ pikseliais, pusė užbaigta), atnaujinimo ekranas – tokia pati HUD logotipo animacija kaip paleidžiant
- Pataisyta: Custom pikselių dydis ir visi pervadinimai (sluoksnio, node'o, faderio, grupės) programoje atidaro įvedimo langą (anksčiau nieko neleido įrašyti)
- NODES puslapyje naujas **Camera / capture** node'as (kategorija Input): web kamera ar capture plokštė, Camera # (kelios kameros), Fit, Mirror, Zoom, pozicija, šviesumas, kontrastas, sodrumas
- Node'ų kategorijos turi savo **spalvas** (Input – raudona, generatoriai – mėlyna / violetinė, efektai – oranžinė, spalvos – geltona, transformacijos – žalsvai mėlyna, sujungimai – rožinė, animacija – žalia) – ir dešinio klavišo meniu, ir node'o langelyje
- Naujas generatorius **Nebula Smoke Star (3D)**: tūrinis dūmų ūkas iš smulkių dalelių, rožinis švytėjimas viduje, 4 spindulių žvaigždės blyksnis, šviesos spinduliai, kamera sukasi aplink
- Naujas generatorius **Fur Storm (3D)**: besisukantis ir morfinantis „kailio“ gniužulas su motion blur plaukų pluoštais, plaukų kuokštais kraštuose, purslais ir pluoštų tinklu fone
- Naujas generatorius **Scratch Lines**: nespalvotos iškraipytos linijos (taškinės, „kopėčių“, plyšusios, su dalelių purslais), brūkšniai, rėmai, žvaigždutės, glitch poslinkiai, inversija ant dropo
- Spalvų rinkiklis (PICK) veikia per visą plotą: galima pasirinkti baltą, pilką ir tamsias spalvas net tiems generatoriams, kurie turi tik Hue parametrą (jiems atsiranda Saturation ir Brightness)
- Ant kiekvieno bump: **♪ ON / OFF** audio react mygtukas. Bump spaudžia muzika: Beat (kiekvienas beat'as), Bass, Mid, High arba Level; release laikas veikia ir čia
- **Efektų knob'ai** tarp feiderių ir bumpų: 16 knob'ų, 4 grupės (LYR 1, LYR 2 = Layer Effects, GLB 1, GLB 2 = Global Effects) ir po 4 puslapius. Virš knob'ų rodoma, pvz., „Layer Effects 1 / Page 1“. Spausk tuščią knob'ą ir pasirink bet kurio layer ar node efekto parametrą (arba „fill →“ – visus efekto parametrus iš eilės). Dešinys klikas: keisti, išvalyti, MIDI / klavišo learn. Knob'o MIDI lieka tas pats, o parametras keičiasi pagal grupę ir puslapį. Grupių ir puslapių mygtukus irgi galima mapinti. ◂ suskleidžia bloką
- Efektams **♪ ON / OFF** audio react: muzika valdo efekto stiprumą (Beat / Bass / Mid / High / Level, depth – kiek nukrenta tarp smūgių, rel – užgesimo laikas)
- Knob'ams **♪** mygtukas: įjungia arba išjungia priskirto parametro audio moduliaciją; dešinys klikas ant ♪ – šaltinis ir kiekis
- Pataisyta: generatorių shaderiai vėl originalūs (Saturation / Brightness taikomas atskiru žingsniu ir tik kai pakeistas). Nebula ir Fur Storm daug lengvesni, turi **Quality** (Fast / Balanced / High; numatyta Fast). Jei vaizdo plokštė „nulūžta“ (WebGL context lost), programa pati persikrauna ir atstato projektą, užuot likusi juoda
- **Shattering Face (3D)** generatorius: 3D low-poly veidas, kuris byra iš vienos pusės – detalės nuskrenda, išnyksta ir jų vietoje atauga naujos. Stiliai: Low-poly, Wireframe, Glowing grid, Voxels. Kamera sukasi 3D erdvėje (orbit, turn, tilt, zoom), reguliuojamas skilimo kiekis, pusė, išsibarstymas, sukimasis, detalių dydis, šviesa, spalva ir audio reakcija
- Composition lange kairėje – **NODES** skydelis: 8 langeliai rodo pasirinkto layerio node patch'o node'us (su gyva peržiūra), apačioje grupių mygtukai (Input, Generate, Generators, Filter, Color, Transform, Combine, Animate), paspaudus langelį viršuje atsidaro to node'o parametrai – galima redaguoti neinant į Nodes puslapį
- Shattering Face perdarytas: dabar tai tikro žmogaus veido kaukė (MediaPipe canonical face model, Apache-2.0) su smulkiais trikampiais, frontalus vaizdas, byra tik vienas kraštas – kaip low-poly veido iliustracijose
- **TIMECODE** puslapis: neribotas dainų skaičius (kiekviena su savo timecode pradžia, detaliu spalvotu waveform'u, savo layeriu ir takeliais). Takeliai: node faderiai, bump mygtukai, efektų on/off ir bet kuris parametras – automatizacija (raktai su linijomis) arba cue blokai (su fade in/out). Redagavimas: vilkti, ištempti/sutraukti (bloko kraštai arba pažymėtų elementų skliaustas liniuotėje), žymėti rėmu, Del, Ctrl+C/X/V/D/A, snap į kadrus/beat'us/taktus
- Timecode šaltiniai: vidinis laikrodis (groja dainą – vizualai reaguoja į ją), LTC (audio timecode iš bet kurio įėjimo, kairys/dešinys kanalas), MIDI timecode (MTC) ir Art-Net timecode per tinklą (grandMA, ChamSys, show control), su offset'u ir pasirenkamu dainos garso sinchronizavimu
- **Digital Face** generatorius: tikra 3D galva iš patvirtinto modelio (pilka low-poly, juodos linijos tarp poligonų), sukama pele, zoom ratuku, auto sukimasis, Reset ir Fullscreen. Fragmentai atskyla nuo pasirinktos zonos ir kaklo, skrenda 3D erdvėje, išblėsta ir ataugina naujus be ciklo siūlių; galima visiškai sustabdyti. Linijų režimai: Static, Audio Pulse, Traveling Paths (šviesos impulsai keliauja briaunomis, šakojasi ir kertasi), Combined. Švytinčios akys savo spalva. Audio: low/mid/high, jautrumas, slenkstis, attack/release, atskirai priskiriama fragmentams, linijoms, spalvai, švytėjimui ir akims. Kokybė: supersampling ir MSAA
- **Parametrų animacija** visiems programos parametrams: mygtukas ▸ prie parametro atidaro (pagal nutylėjimą suskleistą) skydelį – Position juosta su In/Out ribomis ir grojimo galvute, atgal / pauzė / groti, režimai Bounce / Loop / Random / Play once, trukmė sekundėmis arba beat'ais (BPM), −/+, /2, ×2 ir greitis. Išsaugoma projekte
- Parametrų animacijoje **Envelope** (pagal nutylėjimą suskleistas): taškai (Phase / Position), tarp jų 22 kreivės (Linear, Quadratic, Sine, Circular, Exponential, Elastic, Back, Bounce – In/Out/In-Out, Hold); spausti = pridėti tašką, tempti, dvigubas/dešinys spaudimas = ištrinti; P. – paruošti ir savi envelope presetai
- Random režime: **Interval** (kas kiek keičiasi vertė), **Distance** (kiek toli gali peršokti, 0 = bet kur) ir **Glide** (kaip švelniai pereina)
- Audio juostoje **Isolator** rankenėlės BASS / MID / HIGH (kaip DJ pulte, 24 dB/okt. ties 250 Hz ir 2,5 kHz): kairėn – juosta užgesinama (KILL), viduryje 0 dB, dešinėn iki +6 dB. Veikia ir vizualų analizei, ir girdimam failo garsui; dvigubas spaudimas = 0 dB, dešinys = MIDI/klavišo priskyrimas; išsaugoma projekte
- Viršuje prie FPS rodomi PC resursai: CPU, RAM (naudojama / visa) ir GPU apkrova su vaizdo atmintimi (Windows); užvedus pele – kiek naudoja pati Resonance
- Naujas logotipas (pikseliniai pjūviai, nauja O raidė): įžangoje, atnaujinimo ekrane, programos juostoje; nauja programos ikona ir diegimo programos paveikslėliai pagal naują O
- **Show failai (.rshow)**: išsaugoma visa sesija – projektas, presetai, atidarytas skirtukas, pasirinktas sluoksnis, audio įėjimas, FPS riba ir kokybė. Failai laikomi Dokumentai/Resonance/Shows. **Open ▾**: New, Open file, Save, Save as, Shows folder, Autosave (30 s / 1 min / 5 min / išjungta) ir šone **Recent** bei Shows aplanko sąrašas – vienu paspaudimu atidaroma. Viršuje rodomas show pavadinimas (• = neišsaugoti pakeitimai). Ctrl+S, Ctrl+Shift+S, Ctrl+O. Dvigubas paspaudimas ant .rshow failo atidaro jį programoje (jei programa jau atidaryta – tame pačiame lange). Seni .json projektai atsidaro kaip anksčiau
- Isolator nusuktas = vizualai tos juostos nebejaučia visai (BASS/MID/HIGH reikšmės, boso smūgiai, spektras), net su AGC
- Visi patvirtinimai (trinti layerį, node'ą, presetą, dainą, perrašyti, Reset, neišsaugotas show) – programos stiliaus langu, ne Windows lentele; Enter = patvirtinti, Esc = atšaukti
- Slankikliai: paspaudus / tempiant vertė eina ten, kur pelė (įprastai); tikslus reguliavimas – pelės ratukas (Shift = dar tiksliau) arba Shift+tempimas
- Auto kokybė nebešokinėja: jei pakelta raiška netraukia, ji nebebandoma kurį laiką (GPU nebešoka iki 100 % kas kelias sekundes)
- Shattering Face: „Auto rotate“ jungiklis (pagal nutylėjimą galva nesisuka) ir „Break from“: One side / Both sides
- Tuščias show (be layerių) rodo besikartojančią logotipo „surinkimo“ animaciją su pulsuojančiu retro užrašu START GAME; paspaudus pridedamas pirmas layeris su node patch'u ir atsidaro Nodes puslapis
- Nauja programa / New show prasideda tuščia (be demo nodų)
- Paleidus programą visada atsidaro naujas tuščias show su logotipo ciklu ir START GAME (paskutinį darbą atidarysi per Open ▾ → Recent)
- Uždarant langą X mygtuku iššoka programos lentelė: Save & Quit arba Cancel
- Nauji efektai: Trails (blėstančios kopijos, Lighten / Add / Behind, drift, zoom, beat cut), Motion Blur (kadrų kaupimas) ir Aquarelle (akvarelė: tekantys šlapi dažai, spalvų plotai, pigmento kraštai, popieriaus grūdėtumas)
- Pataisyta: atidarius show (ar New) išvestis likdavo juoda
- Muzikos dalių analizė: Kick, Snare / Clap, Hi-hat (smūgiai), Bass line, Melody, Vocals (apytiksliai). Kiekvienas parametras gali reaguoti į pasirinktą dalį (audio šaltinis), Audio node turi jas kaip Band, Beat Envelope gali suveikti nuo kick / snare / hi-hat smūgio; matuokliai apačioje šalia BASS MID HIGH
- Naujas generatorius Liquid Ink: skysčio simuliacija (švytintis dažas, įkaitęs baltas centras, tamsios srovės) su container funkcija (ekrano kraštai, apskritimas, dėžė, rombas; Open plyšys, Drop susprogdina sieną); kick = sprogimas, bosas = stūmimas, snare / clap = tamsios srovės, hi-hat = smulkūs blyksniai
- Nauji generatoriai: Human Silhouette (siluetas su spalvotu kontūru, švytinčiomis akimis, Light up pagal muziką) ir Paper Figures (ranka pieštos figūros ant popieriaus: 8 pozos, pora / trys, stop-motion, spygliuota karūna ir žiedas, noise deformacija, abstrakčios formos, kraštų glitch)
- Nauji efektai: Clone / Crowd (klonų minia eilėmis; per-klono reakcija į muziką: užsidega, keičia spalvą, pulsuoja, užgęsta), Chroma Key, Luma Key (linear), Auto Mask
- Human Body (3D silhouette): tikri 3D modeliai (anatomijos vyras su raumenimis, skeletu, venomis ir nervais; drabužių manekenas; medinis moters ir vyro manekenai) su skaitmeniniu rigu (16 kaulų)
- Pozos (stovėjimas, delnai į šonus, išskėstos / pakeltos rankos, T, rankos ant klubų, sukryžiuotos) ir judesiai: ėjimas, bėgimas, šokis pagal kick, plūduriavimas, mojavimas, rankos aukštyn, šuoliukai, head bang, siūbavimas, robotas pagal ritmą, rankų sukimas
- Stiliai: siluetas su kontūro šviesa, šviečiančios venos (banga nuo širdies pagal kick), cyber plokštės, rentgenas, 3D šešėliai, balta su žvaigždėmis, pikselių byrėjimas; modelį galima sukti
- Paper Figures dabar piešia 3D modelius stop-motion pozose
- Greičio slankikliai (move / spin speed) prie vidurio sustoja tiksliai ties nuliu, tad vaizdas nebeslenka pats; sustabdžius sukimą ar judėjimą, vaizdas sklandžiai grįžta į pradinę padėtį
- 3D kamera: dukart spustelėjus peržiūrą, sukimas, posvyris ir priartinimas grįžta į pradžią
- 3D modelių judesiai natūralesni: sąnariai juda kaip raumenys (įsibėgėja ir nusistovi, rankos ir galva šiek tiek atsilieka), visuose judesiuose yra kvėpavimas ir lengvas svorio perkėlimas, ėjimas ir bėgimas su klubų / pečių pasisukimu ir minkštu kelių lenkimu, šokyje keliai spyruokliuoja į ritmą
- Spalvų parinkiklis (PICK) dabar visur turi kvadratą: kairėn–dešinėn = sodrumas, aukštyn–žemyn = šviesumas, o po juo atskira atspalvio juosta. Galima pasirinkti baltą, pilkas ir tamsias spalvas
- Sodrumas ir šviesumas veikia ir 3D / dalelių generatoriuose (Human Body, Paper Figures, Face, Swarm, Foam...), taip pat node'uose ir efektuose Relief, Laser Lines, Sparks
- Human Body: naujas parametras „Motion speed“ (0–4): judesiai lėtesni / greitesni; ritmo judesiai lieka ant bito (x0.25 … x4), 0 = sustingsta
- Naujas generatorius „Hand of Light“: tikra 3D ranka su dilbiu (3D skenas „Hand-arm“, autorius Diana123456, Sketchfab, licencija CC-BY-4.0) ir iš delno bei pirštų galiukų kylantys šviesos dūmai. Dalelės (262 tūkst.) jungiasi į plonus siūlus ir skraistes, kuriuos neša sūkuriuojanti srovė
- Ranka suriginta: dilbis, riešas, kiekvienas pirštas po 3 sąnarius, nykštys su delnakauliu (17 kaulų, sklandūs svoriai). Judesiai: Alive, Finger wave, Open / close, Spell cast, Claw, Counting, Piano fingers, Clench on kick, Wrist turn, Spread on beat
- Rankos judesiams galima keisti amplitudę („Motion amplitude“), greitį („Motion speed“) ir sklandumą („Smoothness“: nuo staigių iki minkštų, inertiškų judesių)
- Dalelių valdikliai: iš kur kyla, kiekis, kilimas, turbulencija, sūkurių dydis, uodegų ilgis, siūlai, dulkės, pliūpsnis per kick, spalva. Rankos spalvą (atspalvį, sodrumą, šviesumą) galima keisti atskirai; delno švytėjimas, bloom, kampas, pasukimas, dydis, padėtis
- Parametrų animacijos režimas „Loop“ nebešoka staigiai iš galo į pradžią: reikšmė nueina iki Out ir paskutiniame ciklo ketvirtyje sklandžiai grįžta į In. Atspalvis ar kampas per visą skalę tiesiog toliau suka ratą be jokio šuolio
- Kiekvienas efektas (sluoksnio, globalus ir efektų node'ai) turi „Opacity“: kiek efekto uždedama ant nepaliesto vaizdo (0 = efekto nėra, 1 = visas). Galima priskirti rankenėlei, MIDI, animuoti ir valdyti muzika; veikia kartu su efekto reakcija į garsą
- Clone / Crowd: naujas „Clones shown“ (0–72) – kiek klonų rodoma; mažinant jie dingsta, didinant atsiranda fiksuota atsitiktine tvarka (pirma vidiniai, kraštiniai paskutiniai). Jį galima animuoti, priskirti rankenėlei ar MIDI
- Clone / Crowd: „Hide clones with music“ + „Hide on“ (Kick, Tempo beat, Bass, Level, Drop, Random flicker) – dalis klonų dingsta pagal muziką: per kick / bitą kaskart dingsta vis kita grupė, o su Bass / Level / Drop kuo garsiau, tuo daugiau jų dingsta
- Efektai ir generatoriai gali turėti iki 24 parametrų (anksčiau 16)
- Naujas efektas „Contour Scan (glowing outlines)“: šviesios vaizdo vietos gauna plonus žėrinčius „schemos“ kontūrus pagal šviesumo lygius ir raudonus LED taškus prie kraštų; vaizdas pritemdomas, šiltas, švelniai švytintis, su vinjete, RGB poslinkiu ir šleifais. Tinka kamerai ir bet kokiam vaizdui; kontūrų skaičius, spalvos, taškų tinklelis, žėrėjimas, linijų slinkimas, kick blyksnis
- Naujas efektas „Scan Lines (CRT displace)“: vaizdas virsta horizontaliomis (arba vertikaliomis) linijomis, kurias šviesumas iškelia aukštyn (Rutt-Etra stilius). Ryškios vietos storos ir švytinčios, tamsios ploni brūkšneliai. Yra spalva (arba vaizdo spalvos / balta), CRT mirgėjimas, slenkanti juosta, vinjetė, bass stumia linijas, kick blyksi
- Naujas efektas „Liquid Caustics (wet glow)“: vaizdas atrodo lyg apšviestas po vandeniu. Jis teka ir lūžta, ryškiose vietose atsiranda švytintis kaustinis tinklas, kraštai virsta šlapiais švytinčiais apvadais, tamsios vietos nuslopinamos, žalsvai mėlynas atspalvis. Kick paleidžia ribulį, bass pagreitina tekėjimą
- Naujas efektas „Broken Glass (shards)“: vaizdas lyg pro sudaužytą stiklą. Šukės išsiskleidžia nuo smūgio taško (vietą galima keisti), kiekviena šukė truputį pasislinkusi, pasukta ir priartinta. Yra plonų įtrūkimų su šviečiančiais kraštais, spalvų išsiskyrimas, įbrėžimai ir dulkės. Dalis šukių gali iškristi, kick sudrebina, o nauja šukių schema gali atsirasti kiekvieną kick, kas 4 kick arba kiekvieną taktą
- Naujas efektas „Time Echo (delay copies)“: ant vaizdo uždedamos jo kopijos iš praeities (iki 48 kadrų atgal), todėl judančios rankos ir galva palieka vėduoklę savo kopijų. Kopijas galima sujungti penkiais būdais: tamsiausias (šviesiam fonui), šviesiausias (tamsiam fonui), vidurkis (vaiduokliai), krūva (naujausia viršuje) ir skirtumas. Galima keisti kopijų skaičių, tarpą tarp jų, blukimą, atspalvį ir vaivorykštę per kopijas, poslinkį. Muzika gali valdyti kopijų skaičių, tarpą, o per kick kopijos gali sustingti
- Naujas efektas „Blob Track (boxes, lines, stretch)“: vaizde randamos judančios (arba šviesios, tamsios, spalvotos) vietos ir apibrėžiamos kvadratais. Kvadratų viduje vaizdas „sugenda“ (skenavimo glitch, invertas, patamsinimas, kraštai), juos jungia plonos linijos, yra vaivorykštinis kraštų dryžis, kvadratai sujuda pagal kick, o vaizdą galima ištempti dryžiais
- Naujas efektas „Tracking HUD (readouts)“: kontrastingas tamsus kameros vaizdas su sekimo kvadratais, apskritimais, liniuotėmis, jungiančiomis linijomis ir bėgančiais skaičiais prie kiekvieno taikinio. Viską galima nuspalvinti, kvadratai šokteli pagal muziką
- Naujas efektas „Stipple Poster (layout)“: vaizdas paverčiamas taškiniu (stipple) piešiniu ir įdedamas į plakato maketą: rėmelis, pasuktas pavadinimas šone, liniuotės, šachmatų juosta, taikiklis, brūkšninis kodas, keturkampės žvaigždės ir tekstinis blokas su bėgančiu laiko kodu
- Efektai gali turėti teksto laukus: „Stipple Poster“ nustatymuose galima įrašyti savo pavadinimą ir tris teksto eilutes (išsaugomi projekte)
- Naujas generatorius „Lichtenberg (branching discharges)“: šakotos elektros išlydžio figūros auga nuo kraštų, centro ar bet kur pagal kick / bitą / drop / laikmatį, blyksteli ir lėtai užgęsta. Galima keisti šakojimą, storį, švytėjimą, spalvą, plotą ir rėmelį
- Naujas generatorius „Pulse Shapes (particles on the beat)“: tūkstančiai raudonų dalelių su pėdsakais sudaro figūras (tuščiaviduris kvadratas, raizginiai, taškuotas kontūras, triukšmingas kamuolys, dvigubas rėmas, išsisklaidymas), figūros keičiasi pagal muziką, yra balti HUD kvadratėliai
- Naujas generatorius „Particle Web (tube trails, plexus)“: 3D blizgančių vamzdelių gijos sukasi aplink kvadratinį rėmą, tarp jų plonos „plexus“ linijos ir dulkės, kamera lėtai plaukia
- Naujas generatorius „Fire Orb (sphere in flames)“: blizgus marmurinis rutulys liepsnų ir dūmų debesyje, aplink švytintis plaukelių žiedas ir burbulai; per drop rutulys gali virsti pelenais
- Naujas generatorius „Chronos (walking man, tearing grid)“: tamsus blizgus 3D žmogus eina į kamerą prieš juodą audinį su baltu tinkleliu ant raudono fono. Audinys banguoja, turi keterų, įtrūkimų ir žydrų dėmių, o pagal muziką plyšta skylėmis; aplink žmogų atsiveria „langas“, kamera lėtai artėja, yra glitch juostos ir grūdėtumas
- Naujas generatorius „Ball Sea (fluid of spheres)“: jūra iš tūkstančių matinių pilkų rutuliukų, kurie banguoja su šešėliais; pagal muziką atrieda lūžtančios bangos su purslais, tarp rutuliukų šviečia mėlyni. Kamera žema, iš šono, lėtai plaukia
- 3D modelių pasirinkimas: visi 3D generatoriai su modeliais dabar turi „Model“ sąrašą su visais programoje esančiais modeliais: vyras (anatomija), vyras (manekenas), moteris (medinis manekenas), vyras (medinis manekenas), galva (Digital Face), veido kaukė ir ranka. Jį turi „Human Body“, „Paper Figures“, „Chronos“, „Shattering Face“ (sudūžta pasirinktas modelis), „Digital Face“ (pasirinktas modelis byra trikampiais), „Hand of Light“ (dūmai kyla nuo pasirinkto modelio) ir „Particle Swarm“ (naujos formos „Model: …“: dalelės sudaro modelio paviršių ir rūksta nuo jo)
- Naujas 3D modelis „Robot (woman)“: baltas robotas su raudonomis detalėmis yra „Model“ sąraše visuose 3D generatoriuose. Programa jam pati sudėjo skeletą, todėl „Human Body“, „Paper Figures“ ir „Chronos“ jis vaikšto, šoka ir juda kaip kiti kūnai. „Human Body“ turi naują išvaizdą „Model colours (robot)“ su roboto spalvomis, o „Shattering Face“ šukės išlaiko modelio spalvas
- Paper Figures: žiedas – naujas skyrius „Ring“: formos (apskritimas, kvadratas, trikampis, šešiakampis, žvaigždė, krumpliaratis, gėlė, dėmė) ir „Random (morphs)“ – atsitiktinė forma, sklandžiai morfinasi į kitą per kick / taktą / 2 taktus / laikmatį; dantys (spygliai, pjūklas, smaigai, blokai, spygliuota viela, bangos, be dantų), jų kiekis ir ilgis, linijos storis, dydis, sukimasis kaip pjūklo diskas (pirmyn / atgal, kick „stumtelėjimas“), deformacija (wobble) ir jos greitis, iki 3 žiedų (vidinis sukasi priešinga kryptimi), kick pulsas
- Composition: PREVIEW ekranas šalia LIVE OUTPUT (įjungiamas / išjungiamas mygtuku „PREVIEW SCREEN“); skirtukas tarp jų tempiamas – vienas didėja, kitas mažėja (dvigubas paspaudimas = po lygiai)
- LIVE / PREVIEW mygtukai viršuje: LIVE – pakeitimai iškart matosi išvestyje; PREVIEW – sluoksniai nukopijuojami ir viskas, ką keiti (nodai, efektai, generatoriai, faderiai), matosi tik preview ekrane. Paspaudus LIVE preview per pasirinktą „transition“ laiką (sekundėmis, 0 = kirpimas) sklandžiai pereina į išvestį; ✕ – atmesti preview pakeitimus. Nodų lange redaguojant preview rodomas mažame žaliame lange
- 8 preview presetai: tuščias mygtukas = išsaugoti tai, ką rodo preview; pilnas = užkrauti į preview; Shift / dešinys klikas = perrašyti; Ctrl+klikas = ištrinti. LIVE, PREVIEW ir presetus galima priskirti MIDI / klaviatūrai; presetai ir neužbaigtas preview darbas išsaugomi projekte
- Pataisyta: nodo aktyvus klipas dabar išsaugomas projekte (anksčiau atidarius visada būdavo pirmas)
- Preview apkrova: „quality“ (100 / 50 / 25 % raiškos) ir „fps“ (pilnas / 30 / 15) šalia transition – numatytai 50 % ir 30 fps; kai preview ekrano nesimato, preview sustoja ir nieko nepiešia; paspaudus LIVE perėjimas visada piešiamas pilna raiška ir pilnu greičiu. Nustatymai išsaugomi kompiuteryje
- Slankikliai: gale atsirado burbuliukas (rankenėlė), už kurio paėmus galima tempti; slankikliai šiek tiek aukštesni ir šviesūs, kad gerai matytųsi; nodų faderiai platesni ir šviesesni
- Slinkties juosta (scrollbar) balta ir platesnė, gerai matosi; tarp jos ir parametrų atsirado tarpas, kad nelimpa
- Layeriai – SEQUENCE režimas (naujuose projektuose įjungtas, senuose – mygtukas „SEQUENCE“): groja tik LIVE layeris, visi kiti sustabdyti (STOP) ir neužima vaizdo plokštės – jų nodai, efektai, simuliacijos nieko neskaičiuoja
- NEXT LAYER ▶ (priskiriamas MIDI / klaviatūrai) arba „⇣ GO“ mygtukas tarp layerių – perėjimas į kitą layerį per jo transition laiką (sekundės prie mygtuko, 0 = kirpimas); pasibaigus perėjimui buvęs layeris sustabdomas ir atlaisvinamas
- ▣ mygtukas prie layerio – maža žemos kokybės preview, kas yra tame layeryje (groja net kai layeris sustabdytas, ~15 fps); išjungus preview sustabdytas layeris vėl atlaisvinamas
- Išjungus SEQUENCE visi layeriai groja sukrauti vienas ant kito, kaip anksčiau
- 3D modelių parametrai: pasirinkus modelį, rodomi tik jam tinkantys parametrai. Human Body / Paper Figures / Chronos su ranka, galva ar veido kauke – naujas skyrius „Model motion“: judesys (sway, nod, float, spin, beat bounce, wave, look around, shake on kick, tilt on beat), stiprumas, greitis, tilt, turn, roll; kūno pozos / judesiai rodomi tik kūnams. Digital Face akys rodomos tik galvai, Hand of Light „Particles from“ – tik rankai
- Generatorių sekcijų antraštės nebesikartoja (Chronos, Paper Figures ring)
- Pataisyta: procentai / sekundės modulation lange ir kituose langeliuose nebeišlenda už rėmo
- Human Body: naujas skyrius „Running rim lights“ – šviesos linijos bėga silueto kraštu: režimai (chase around, rise up, fall down, spiral, out from the middle, random runners, jump on beat), linijų kiekis, ilgis, storis, siaurėjimas priekyje ir gale, uodegos fade, greitis (abiem kryptimis), kick „stumtelėjimas“, blyksnis ant kick, ryškumas, glow, spalva ir spalvų išskaidymas per linijas
- Visi nodai: juoda = permatoma (NODE MIX → „Black background: Transparent“, numatyta); juodos vietos praleidžia apačioje esančius nodus. „Solid black“ grąžina seną elgesį
- Nodes: sujungus node su Output įėjimu 1–8, jam automatiškai priskiriamas to paties numerio fader ir bump
- Nodes: Output įėjimus galima perkelti aukštyn / žemyn (▲▼); kartu persikelia ir node fader bei bump numeris
- Human Body: running lights spalva (taip pat balta) keičia tik pačias bėgančias linijas, nebe visą vaizdą; nauja „Saturation“
- Spalvos: pasirinkus baltą ar pilką spalvą, keičiasi tik tos spalvos elementai, o ne visas vaizdas
- 12 naujų generatorių pagal video (1 dalis): Eye Field, Point Cloud Passage, Overgrown Garden, Glitch Columns, Red Ink Fall, Resonance Sphere, Pathfinder Core, ASCII Glitch, String Creature, Halftone Squares, Blue Circuit Blocks, Red Eye Landscape
- 14 naujų generatorių pagal video (2 dalis): Hand Photo Cards, Blue Ink Bubbles, Skin Collage, Blue Windows, Chromatic Dream, Doodle Eyes, Gradient Capsule, Ember Head, Scope Rings, Liquid Bubbles, Chladni Plate, Red Cross Flow, Hand Painted, Red CRT Star
- 0.6.59: 15 naujų generatorių pagal video (3 dalis): tamsi gėlė, šviesos spinduliai, mėlynos bangų linijos, prizmės juostos, trikampių spiečius, dūmų šokėja, Dream HUD, juodosios skylės eskizas, šviesos lankai, stiklinis žiedas, retro gardelė, žydras tinklas, morfinė kolona, figūrų ratas, alkoholinis rašalas
- 0.6.60: nauji 3D modeliai visiems 3D generatoriams: šokėja ir žmogus (su rigging, galima jų pačių poza „Model's own pose“), kaukolė, kuri išsiskleidžia į kaulus (Explode: slankiklis, kick, bass, level, atsidaro/užsidaro kas N taktų), rožė, akies obuolys, 12 kaukių su spalvomis
- 0.6.60: naujas generatorius „Model Showcase“ (pagal ausinių video): bet kuris 3D modelis ant šviesaus studijos fono, siluetas su šviesos aureole, fokuso šuoliai per kick, trys kortelės, veidrodinė pora, stambus planas, rentgeno / brėžinio išvaizda; vėliau pridėti modeliai atsiranda patys
- 0.6.60: Human Body nauja išvaizda „Nebula smoke“ (figūra iš švytinčių dūmų ir žvaigždžių)
- 0.6.60: Eye Field: akys susiburia kas N taktų, rainelės spalva keičiasi kai akys susiliečia / su kiekvienu susibūrimu / kas taktą (natūralios arba ryškios spalvos)
- 0.6.61: Skin Collage perdarytas: fragmentai dabar iš tikrų 3D modelių (besisukanti ranka + judantis žmogus) su odos šešėliais, iškarpos, ištempti ruožai, tinklelis; galima pasirinkti abu modelius (Model A / B), fragmentų priartinimą ir ištempimą
- Node meniu (dešinys pelės klavišas → Generators): palaikius pelę ant generatoriaus ~1.5 s, iššoka gyva peržiūra
- Efektas, įdėtas ant laido (numestas ant jo arba dešiniu pelės klavišu ant laido), automatiškai įsiterpia į tą grandinę
- Atidarytame grupės rėmelyje pridėti nodes/efektai automatiškai tampa grupės dalimi ir gali būti sujungti grandinėje
- Naujas generatorius „Lidar Street“: tavo gatvės 3D modelis kaip lidar taškų debesis (700k taškų): kamera iš viršaus / gatvės lygyje / orbita, kadrai keičiasi kas N taktų, skenavimo banga ant kick, elektros laidai, skraidančios dalelės; spalvos pilka, raudona/žalia, pagal aukštį arba modelio
- „Smoke Dancer“ dabar naudoja tikrą 3D šokėjos modelį (vietoj 2D figūros), ištirpusį į ūko dūmus su žvaigždėmis
- „Ghost Ring“ figūros dabar tikri 3D modeliai (pasirenkamas modelis, poza, judesys)
- Uždarant programą – mygtukas „Quit without saving“ (išeiti neišsaugojus pakeitimų)
- Kiekvienas node generatorius turi nustatymą „Black background“: „Transparent (alpha)“ – juodas fonas tampa permatomas, matosi tai, kas po juo
- „Ember Head“ dabar tikra 3D galva (taškų tinklelis, žėrintis kraštas, krentančios žarijos)
- „Eye Field“: tikras realistiškas akies obuolio 3D modelis su tekstūromis, akys nebesusiduria (atstumas reguliuojamas), akių spalvos (natūrali / viena spalva / atsitiktinė kiekvienai), fonai (dangus / spalva / juoda / permatomas)
- „Lidar Street“: tikras tekstūruotas gatvės 3D modelis (pastatai, žibintai, medžiai) arba modelis + lidar taškai, arba tik taškai; gatvė begalinė – su posūkiu jungiasi pati su savimi, kamera važiuoja be galo
- Kompozicijos lange (8 langeliai) sugrupuoti node'ai rodomi kaip vienas langelis; paspaudus šone atsidaro grupės sąrašas, paspaudus elementą – jo parametrai
- Advanced Output (Mapping): kiekvienam slice – Flip H / Flip V, pasukimas 90°/180°/270°, kontrastas ir R/G/B (projektorių suderinimui), įvesties poligono kaukė (invert, minkštas kraštas); išvesties kaukės (juodi poligonai virš viso vaizdo, invert, minkštas kraštas). Dvigubas paspaudimas ant krašto – naujas taškas, Delete – ištrinti tašką
- Užsikrovus programai pagroja garsas (išjungiama Settings → App)
- „Point Cloud Passage“ dabar tikras lazeriu nuskenuotas viduramžių vienuolynas (1,5 mln. spalvotų taškų): kamera be galo eina per kambarius, skrenda virš pastato arba sukasi aplink; spalvos (tikros / balta / pagal aukštį / gintarinė), taškai „Solid“ arba švytintys, skenavimo žiedas ant kick
- Naujas generatorius „City Blocks“ (v46): begalinis 3D sci-fi miestas iš tavo modelio – skrydis virš stogų, tarp aukštų, kilimas aukštyn, vaizdas iš aukštai; išvaizdos „Golden haze“, „Night neon“ (miesto šviesos pulsuoja su muzika), „Grey concrete“, „Ink“
- Naujas generatorius „Bust & Masks“ (v51): 3D biustas su spalvotu kontūro švytėjimu, šonuose plaukiojančios kaukės keičiasi kas N taktų, kartais kaukė užslenka ant veido
- Naujas generatorius „Chrome Totem“ (v54): chromuota 3D statula (mąstytojas), atspindinti raudoną / žydrą šviesą, veidrodinė simetrija ir totemas iš sukrautų atspindžių; tinka bet kuris modelis
- Į 3D modelių biblioteką pridėti „Bust“ ir „Seated thinker (chrome statue)“ – juos galima rinktis visuose 3D generatoriuose
- **Vaizdo generatoriai (v45–v58)**: Star Morph (balti grūdėti morfuojantys ženklai ant rožinio fono), Sand Ripple Disc (taškuotas raibuliuojantis diskas 3D), Wet Rock (tamsi blizganti uola), Square Mandala (besisukantys kvadratai su dūmais), Pixel Typography (mėlyna/balta pikselinė tipografija), Fire Frame (degantys stačiakampio kraštai), Skull Macro (kamera arti slenka per 3D kaukolę ir keičia vietą kas N taktų), Black Liquid (juodas blizgus skystis / dodekaedras, keičiasi pagal taktą), Red Kaleidoscope Squares (raudoni kaleidoskopiniai ornamentai pagal taktą), Smoke Rings (mėlyni ugniniai dūmų žiedai), Rainy Landscape (mėlynas lietingas kraštovaizdis su lašais)
- **Mapping: grid ir snapping**: tinklelis ant Input ir Output vaizdų (dydis pikseliais, centro linijos), taškai / slice'ai / kaukės / input crop'ai pritraukiami prie tinklelio ir prie kitų taškų, kraštų bei centro (žydra pagalbinė linija), Alt = be pritraukimo
- **Bust & Masks perdarytas**: kaukės galvos dydžio ir sukasi karuselėje aplink biusto galvą (atsuktos į išorę); pagal taktą karuselė pasisuka ir priekinė kaukė užsideda ant veido (arba nuolatinis sukimasis / stovi); kiekvieną iš 6 kaukių vietų galima pasirinkti atskirai (konkreti kaukė / atsitiktinė / išjungta); bronzos, sidabro, plieno arba originalių spalvų kaukės; švytintis kontūras ir raudona / mėlyna šoninė šviesa; nebėra dublikatų ir nukirptų kaukių
- v0.6.69: tikri realaus laiko varikliai: **Particle Engine** (emiteriai: taškas, fontanas, linija, žiedas, sfera, dėžė, lietus, galaktika, 3D modelio paviršius; jėgos: gravitacija, vėjas, pasipriešinimas, curl turbulencija, sūkurys, atraktorius, grindys; spalva pagal gyvenimą, uodegos), **Fire Engine** (Eulerio skysčių simuliacija su degimu, kuru, dūmais ir juodojo kūno spalva), **Liquid Engine** (FLIP vandens simuliacija: dėžė, stiklinė sfera, smėlio laikrodis; vanduo, rašalas, gyvsidabris, lava, pienas, neonas; pliūpsnis ant kick, siūbavimas nuo boso), **Cube Field** (monochrominiai kubai su tikrais šešėliais: reljefas, bangos, raibuliai, ekvalaizeris, sprogimas ant kick), **Ocean** (Gerstnerio bangos, dangus, putos, saulės atspindžiai; diena, saulėlydis, naktis, audra, mono, neonas)
- v0.6.69: **3D Object Engine**: bet kuriam modeliui (ir savo importuotam) – suskaldymas (Voronoi), sprogimas ant kick, reljefas, ištirpimas, dalelės ant paviršiaus, sekančios dalelės, išvaizdos (šešėliuota, chromas, stiklas, karkasas, modelio spalvos, toon, holograma)
- v0.6.69: savo 3D modelių importas (GLB/glTF, OBJ+MTL, STL, PLY): Settings → 3D models arba „+“ šalia bet kurio Model sąrašo; modelis paruošiamas automatiškai (centruojamas, sumažinamas trikampių kiekis, išsaugomos spalvos) ir atsiranda visuose 3D generatoriuose
- v0.6.70: **Performance** langas (spausk ant fps viršuje): kiek kiekviena kadro dalis (kiekvienas node'as, generatorius, efektas, peržiūros, UI) kainuoja procesoriui (CPU) ir vaizdo plokštei (GPU), lėti kadrai su tuo, kas juose vyko, šešėlių kompiliavimai, naujos simuliacijos, GPU atstatymai; „Copy report“ / „Save report…“ / „Open log folder“; viskas rašoma į žurnalo failą (`%APPDATA%/Resonance/logs/perf-*.log`)
- v0.6.70: mažiau užstrigimų: sunkių generatorių (simuliacijų) šešėliai kompiliuojami fone ir generatorius pradeda veikti, kai jie paruošti, todėl jo paleidimas nebesustabdo programos; peržiūros langas ir sluoksnių miniatiūros kopijuojami rečiau (jos verčia laukti vaizdo plokštės)
- v0.6.70: išskleidžiami sąrašai neberingi: kol sąrašas atidarytas, vaizdas eina ≤ 30 fps, o peržiūros sustoja
- v0.6.70: Node redaktoriuje Output visada turi 8 įėjimus, jungčių taškai didesni, o jų pagavimo plotas platesnis, todėl laidą lengviau nutempti
- v0.6.71: 3D Object Engine – skenavimo linijos su visomis opcijomis: režimai (švytinčios linijos, „Reveal“ – modelis atsiranda už linijos, „Erase“ – išnyksta, „Slice“ – matosi tik juostos, kontūrinės linijos), kryptis (aukštyn, žemyn, į šonus, priekis → galas, įstrižai, iš centro, į centrą), judėjimas (ratu, pirmyn-atgal, vienas perbėgimas ant kiekvieno kick, su bosu, rankiniu būdu), linijų kiekis (1–8), greitis, plotis, minkštumas, uodega, kontūrų tankis, spalva, ar juda su modeliu, ar stovi vietoje
- v0.6.71: 3D Object Engine – **Wire traces**: šviesos impulsai bėga modelio briaunomis: kiekis (iki 600), kelio ilgis, kelių tipas (atsitiktinis, tiesus, grandynas stačiais kampais, kopia aukštyn, žiedai aplink), tinklelio tankis, nauji keliai (seed), greitis ir jo įvairumas, uodegos ilgis, impulsų kiekis kelyje, storis, švytėjimas, ryškumas, ryški galvutė, viso kelio matomumas, spalvos (viena, vaivorykštė pagal kelią, gradientas galvutė → uodega, vaivorykštė kelyje), reakcija į kick (greičio pliūpsnis, naujas impulsas, blyksnis) ir bosą, matomi per modelį
- v0.6.71: nauja išvaizda „Invisible“ – modelio nesimato, lieka tik skenavimo linijos ir traces
- Kompozicijos dydis pikseliais: nustatymuose „Composition size“ → presetai arba „Custom…“ (bet koks plotis × aukštis)
- Atskiras išvesties dydis (Advanced Output): „Output size“ → presetai arba „Custom…“ pikseliais (pvz. 1280 × 1024 projektoriui), mapping'as dirba tame dydyje
- Slice dydis pikseliais: „Input crop“ (kompozicijos px) ir „Output position / size“ (išvesties px) – keičiant X/Y/W/H visa warp forma pasislenka / ištempiama
- Dešinys pelės klavišas ant slice (sąraše arba INPUT / OUTPUT vaizde): Duplicate, Copy, Paste as new slice, Paste settings onto this slice, Rename, Enable/Disable, Delete
- Pataisyta: Fire & Smoke Engine – pakeitus „Simulation detail“ generavimas nebesugriūna
- Animuoti 3D modeliai (pvz. iš Sketchfab): importuojant GLB / glTF / ZIP įkeliamos visos animacijos (skeletas, morph targets), iki 12 klipų; „Animate in place“ – ėjimas / bėgimas lieka kadre
- Sketchfab „glTF“ atsisiuntimą galima rinktis tiesiog kaip .zip failą (su tekstūromis)
- 3D Object Engine: „Animation“ (Still / Play / Speed follows the music / Ping-pong / By hand), „Animation clip“, „Animation speed“, „Animation position“ – animuojasi ir skilimas, dalelės, wire traces
- Particle Engine: dalelės iš animuoto modelio juda kartu su animacija („Model animation speed“)
- Modelio peržiūra: paspaudus „Model“ sąrašą, užvedus pelę ant modelio matosi besisukanti (ir animuota) jo peržiūra, yra paieška ir „+ Import your own model…“
- Importuoti modeliai talpinami pagal didžiausią matmenį (ilgi gyvūnai nebeiškrenta iš kadro)
- Importuojant 3D modelį automatiškai pašalinamas fonas (dangaus / fono sfera, studijos fonas, didžiulės grindys) – anksčiau toks modelis atrodydavo kaip rutulys. Išjungiama varnele „Remove the background“
- Animuoti modeliai 3D Object Engine'e daug greitesni: animacijos poza perduodama vaizdo plokštei tekstūra (~1,4 MB per kadrą vietoje ~12 MB), procesoriaus laikas kadrui sumažėjo apie 4 kartus
- Naujas generatorius **Op-Art Club**: klubinė op-art vizualika (veidrodiniai brūkšniai, ištepti blokai, banguojantis tinklelis, raibuliuojantys žiedai, tekančios linijos, koraliniai blokai, Auto kaita pagal ritmą), 3 spalvų gradientas, grain, spalvų išsiskyrimas, kick kirpimai
- **Look** blokas kiekviename generatoriuje (sluoksnyje ir node'e, pradžioje suskleistas): spalvų režimas (gradientas iš 3 spalvų, duotonas, tonavimas, invertavimas, nespalvotas), atspalvio poslinkis, sotis, kontrastas, ekspozicija, posterizacija, grain, deform, spikes, banga, veidrodis / kaleidoskopas, pikseliavimas, blokų glitch pagal ritmą, juostų poslinkis, RGB split, scanlines, vinjetė, reakcija į garsą. Kol viskas numatyta, nieko nekainuoja
- **Op-Art Club** perdarytas pagal video kadrus: brūkšnių koridorius su veidrodžiu per abi ašis ir mėlynais šoniniais šešėliais, „lęšiai“ su slit-scan blokais (pakartotos juostos, ištempti dryžiai, poslinkiai), plytelių tinklelis su „žvynų“ poslinkiu ir rožinėmis raukšlėmis, minkšti raibuliuojantys žiedai su mozaikos juosta, ilgos tekančios linijos su cyan kraštais ir užpildytomis skiltimis, koraliniai blokai (ištempti dryžiai + dvigubos tamsios juostos). Spalvos paimtos iš video, Auto keičia sceną kas taktą ta pačia tvarka kaip video
- Human Body: naujas skyrius „Falling & clones“ – kritimo animacija (vartymasis, parašiutininkas, vartymasis vietoje) visiems žmogaus modeliams; riguoti modeliai keičia laisvo kritimo pozas ant kick / beat / takto, galūnės plazda vėjyje, nejudantys (rigid) modeliai vartosi visu kūnu
- Human Body: klonai (1–8) – įstrižainės grandinė (arti → toli, skirtingo dydžio), išbarstyti, eilėje, ratu; kiekvienas su sava faze ir poza; kadrų kirpimai stambus planas ↔ bendras planas
- Human Body: nauja išvaizda „Chrome (silver mirror)“ – sidabrinis veidrodinis kūnas su studijos atspindžiais
- Human Body: skyrius „Pixel smear (audio)“ – juostelių streak'ai už figūros (Streaks / Hard pixel sort / Soft melt) su prizmės spalvomis; ilgis reaguoja į kick / bass / level / beat / drop; kryptis prieš kritimą arba pasirinktu kampu
- Visi trigerio parametrai (Kick / Every beat / Every bar / Timer / Drop…) turi „Off“ – pirmą sąraše: Human Body (fall pose, pixel smear, ring morph), Lichtenberg ir kiti sim generatoriai (discharge / tear / wave / auto change), Scratch Lines (cuts), efektų clone reakcijos, slėpimas ir stretch, node'ų Random / Step / Envelope trigeriai; seni projektai išlaiko savo pasirinkimą
- Performance ataskaita tikslesnė: kiekvienas ilgas naršyklės kadras išskaidomas (scriptas ir kieno, stilius / išdėstymas, piešimas, laukimas), pažymima, kai vaizdo plokštė keičia taktą / energijos režimą, prie lėto kadro – ar langas buvo paslėptas / ne aktyvus
- Settings: pavadinimai nebeužlenda už laukų (tvarkingas išdėstymas); naujas skyrius „Audio in / out“ – įvesties pasirinkimas (tas pats kaip audio juostoje), išvesties įrenginio pasirinkimas (kur girdisi failai, timecode dainos) ir „Listen“ – girdėti mikrofoną / line in per išvestį
- Settings → Audio out: pasirinktas įrenginys (pvz. Realtek speakers, kai Windows numatytasis yra VB-Audio Cable) lieka pasirinktas ir neperšoka į System default; pakeitus parodomas patvirtinimas
- Jei programos langas nulūžta (juodas ekranas, dingsta interfeisas), jis pats persikrauna ir atkuria show iš autosave (kas 5 s); nulūžus 3 kartus per minutę – startuoja tuščias. Žurnale (logs/perf-*.log) – lūžimo priežastis, kas minutę – programos atminties naudojimas, „nereaguoja“ įvykiai
- Išskleidžiami sąrašai dabar piešiami pačios programos (ne Windows), todėl atidarius sąrašą peržiūra ir išvestis nebestringa (~0,4 s strigimai)
- Atidarius išskleidžiamą sąrašą vaizdas nebekrenta iki 30 fps (pašalintas senas ribojimas)
- Pastabos Claude'ui: ✦ mygtukas prie kiekvieno bloko (efekto, node'o, generatoriaus skilties, nustatymų) ir viršutinėje juostoje; uždarant programą pastabos nukopijuojamos, išsaugomos į Dokumentai\Resonance\Notes ir atidaromas Claude pokalbis
- Kiekvienas node'as gali klausytis tik savo garso dalies: „Listens to → Only a part of the sound“, tada spektre pele pažymi ruožą (arba Sub / Kick / Bass / Snare / Vocal / Mids / Hats / Air), jautrumas ir smūgio slenkstis (linija ant matuoklio); visa node'o reakcija į muziką ir jo kick'ai seka tik tą ruožą
- 3D Object Engine: skenavimo linija eina tiksliai per modelį (Loop be šuolių), nauji režimai „Build → erase“ ir „Erase → rebuild“ (ciklas), „Bounce“ ir „Bounce, eased“, „Model turning“: Spin / Still (be sukimosi) / Swing
- Pastabų Claude'ui langelis nebeužsidaro, kai persipiešia skydelis; neišsaugotas juodraštis neprarandamas
- Alcohol Ink: pasirenkama, į ką reaguoja pluoštai, ląstelės ir švytėjimas (Bass / Mid / High / Level / Kick), ląstelių judėjimas (siūbuoja, pulsuoja, dreba, sūkuriuoja, stovi), dydis, plyšių švytėjimas
- ASCII Glitch: veidą galima išjungti (Picture: be veido, žiedai, spektro stulpeliai, tunelis, garso banga), baltų linijų kiekis / ilgis / atsiradimas su garsu, glitch'o greitis ir reakcija, iškraipymai (banga, sukimas, RGB split, fisheye, lašėjimas, drebėjimas) su reakcija į garsą
- Ball Sea: grūdėtas kamuoliukų paviršius ir matiškumas, šviečiantys kamuoliukai kaip EQ (per jūros plotį arba nuo priekio į galą) arba daugėja su pasirinktu garsu
- Beat Strobe: Rate (blyksniai per sekundę arba pagal BPM dalis), reakcija į garsą išjungiama, FLASH mygtukas (laikai = šviečia, priskiriamas MIDI / klavišui)
- Black Hole Sketch: disko žiedų skaičius, posvyris, kampas, sukimasis, judėjimas aukštyn-žemyn, tarpai, dviejų spalvų perėjimas, reakcija į garsą; čiurkšlių plotis, spalva, detalės, reakcija; sferos forma (išjungta, radialinis spektras, spygliuota, šešiakampis, dvigubas žiedas) ir brūkšniavimo tankis
- Black Liquid: formos keitimas išjungiamas / rankinis / kas N kick'ų, formų pasirinkimas (lašas, dodekaedras, sfera, kubas, toras, žvaigždė), kūno ir atspindžių spalva
- Blue Circuit Blocks: judėjimas į visas puses arba stovi, blokų dydis keičiasi su garsu, šviečiančios detalės (spalva, kiek jų, kas šviečia) reaguoja į garsą
- „Graphic“: parametro garso moduliacijos lange (~) ir visuose „reacts to“ sąrašuose galima pasirinkti „Graphic: pick on the spectrum…“ – atsiranda gyvas spektras, kuriame pele pažymi, į kurią garso dalį reaguoti (vietoj sudėtingų Hz slankiklių)
- Node'ų redaktorius: kai vienas node'as uždengia kitą, apatinio jungčių taškai nebesimato per viršutinį; pažymėtas (tempiamas) node'as visada viršuje
- Node'ų laidai: paspaudus ant laido jo galas prikimba prie pelės – nutempk ant kito įėjimo (paleidus tuščioje vietoje laidas grįžta atgal)
- Dešinys pelės klavišas ant laido: „Delete wire“, „Go to“ – nušoka į node'ą, iš kurio laidas eina, arba į kurį ateina, ir „Insert a node into this wire…“
- Efektas **Neon Echo (person + neon copies)**: žmogus iškerpamas iš vaizdo ir rodomas šaltai juodai baltas, o už jo lieka jo siluetai – oranžinis, rožinis, paskui mėlyni neono kontūrai, kurie sutrupa. Kopijos gali atsirasti pagal laiką, ritmą arba kick'ą
- Efektas **Background Remove (AI)**: pašalina bet kokį foną be žalio ekrano. Palieka žmogų (AI, greitas arba tikslus režimas), viską, kas juda (kamera turi stovėti vietoje), arba abu. Fonas gali būti permatomas, juodas, spalvotas, išlietas, nespalvotas arba pritemdytas. Veikia be interneto, vaizdas niekur nesiunčiamas
- Pataisyta: video, paveikslėliai, kamera ir NDI, įdėti kaip sluoksnio šaltinis, buvo rodomi aukštyn kojomis
- Efektas „Comic Hits“: žmogus virsta komikso piešiniu, o į ritmą prie rankų sprogsta šukės, kirčiai, žiedai ir spinduliai su spalvos blyksniu (blyksnį galima išjungti)
- Efektas „Block Burst“: žmogaus kūnas virsta 3D kubeliais, o nuo rankų lekia dviejų spalvų kubelių debesys
- Generatorius „Neon Capsules“: švytinčios stiklinės kapsulės, spalvos keičiasi pagal ritmą
- Generatorius „Molten Glitch“: išlydytas skystis, juostos, bangos ir veidrodis su glitch, scenos keičiasi pagal ritmą
- Ištrynus node'ą iš grandinės vidurio, linija lieka: tai, kas buvo prieš jį, sujungiama su tuo, kas buvo po jo
- SEQUENCE: kiekvienas sluoksnis turi savo GO mygtuką, perėjimo laiko slankiklį (0–30 s) ir perėjimo režimą (Crossfade, Screen, Difference…); galima grįžti į bet kurį sluoksnį, net perėjimo viduryje
- Nodes: paspaudus sluoksnį, kuris dar ne eteryje, jo nodes ir vaizdas kampe rodomi neliečiant output; kampo vaizdą galima didinti ir mažinti tempiant kampą
- MIDI / klavišų priskyrimai ir Layer Effects rankenėlės priklauso kiekvienam sluoksniui atskirai, globalūs efektai lieka bendri
- Nauja gyvos muzikos analizė: mažas neuroninis tinklas garso gijoje (nepriklauso nuo FPS) atskiria kick, snare / clap, hi-hat, open hat / cymbal, perkusiją, boso liniją ir natas, sintezatorius / melodiją, vokalą, triukšmą / efektus, kilimą prieš „drop“ ir stereo plotį; tiksliau nustato BPM ir takto vietą. Mokymo įrašų autoriai: TRAINING-CREDITS.md
- Muzikos dalis galima priskirti visur: ♪ prie parametro, bump ir efektų Audio react, „Graphic“ ir „Listens to“ (sąrašas po spektru), Nodes „Audio“ ir „Trigger“. Dešinys pelės klavišas ant KICK, SNR, HAT… apačioje = jautrumas
- Generatorius „Slime Network“: gyvas tinklas, kuris auga iš krašto ar centro, ieško kelio, jungiasi į storėjančias gyslas ir užpildęs vaizdą pradeda iš naujo; greitis reaguoja į garsą, per kick gyslomis nubėga šviesa
- Generatorius „Neon Droplets“: švytintys lašai, kurie susilieja, atsiveria į žiedus ir ratu keičia spalvas pagal ritmą; šonuose šviesos juostos, 5 išdėstymai, reakcija į garsą
- Slime Network: atskiros šakos po nustatyto laiko (A branch lives for) nunyksta, o vietoj jų nesustodamos auga naujos
- Slime Network, 3D figūra iš bibliotekos: tinklas ją sudaro, iš jos išauga, ją apteka arba atauga iš šonų ir ją padengia; veikia ir su animuotais modeliais
- Generatorius „Dot Cloth“: šviečiančių taškų audinys su raukšlėmis, kurį bosas suplėšo, o pro skyles matosi antras sluoksnis
- Spalvos: kiekviena spalva keičia tik savo detales, net kai ji balta ar pilka; mygtukas ◉ prie spalvos trumpam sumirksi tai, ką ji dažo
- „Mac“ versija kompiuteriams su M procesoriais (Resonance-Mac-….dmg). Pirmą kartą atidarant: System Settings → Privacy & Security → Open Anyway. Atnaujinimą programa pasiūlo atsisiųsti, pati neįsidiegia
- Nustatymuose skiltis UPDATES: ką pridėjo, pagerino ir pataisė kiekvienas atnaujinimas
- Composition lange virš gyvo vaizdo galima pasirinkti, ką rodyti: COMPOSITION (visas miksas prieš mapping), INPUT (kurią dalį ima kiekvienas mapping slice) arba OUTPUT (galutinis vaizdas). Projektorius ir NDI visada gauna OUTPUT
- „Advanced Output“ puslapis (buvęs Mapping): kairėje ekranų, slices ir kaukių medis (tempiant keičiama tvarka), viduryje „Input Selection“ / „Output Transformation“ / „Both“, priartinimas ratuku, HAND, Undo / Redo (Ctrl+Z / Ctrl+Y), tinklelis, dešinėje pasirinkto ekrano, slice ar kaukės nustatymai. „Presets“ išsaugo visą išvesties schemą, „Input guide“ po slices padeda scenos planą
- Iki 8 ekranų: kiekvienas turi savo dydį, slices, kaukes, spalvas, projektorių ar langą ir atskirą NDI išvestį
- Efektas „Slice Tracer“: šviesa bėga slices kraštais, 13 judėjimo būdų (visi vienodai, banga, kiekvienas atskirai, atsitiktinai, po vieną, veidrodžiu, gyvatė per visus slices…), tempas pagal muziką arba laisvas
- Efektai „Slice Chase“ ir „Slice Bump“: slices užsidega pagal muziką, raštą arba nupieštą „Step grid“; slice mygtukus galima priskirti MIDI / klavišams. Efektas „Water Reflection“: ežeras, šlapia gatvė, lietus, banguotas stiklas. Visi dedami ant node, sluoksnio, globaliai arba tik ant slices
- Naujas testinis vaizdas: logotipas, pavadinimas, dydis, santykis, laikas, tinklelis ir bėgančios „scan“ linijos; prisitaiko prie bet kokio dydžio ir rodomas visai kompozicijai, kiekvienam slice arba kiekvienam ekranui
- Advanced Output: galima pažymėti kelis slices iš karto (Ctrl / Shift + paspaudimas, rėmelis iš tuščios vietos, Ctrl+A) ir juos kartu tempti, kopijuoti, trinti, keisti nustatymus ar pervadinti (F2). Kopijos vadinasi „Slice 2 (1)“, „Slice 2 (2)“
- Knobai: paspaudus tuščią knobą (arba dešinys klavišas → Assign parameter) paryškėja visi parametrai, paspausk norimą ir jis priskiriamas. Tinka efektai, generatoriai, nodes, sluoksnio ir „master“ parametrai
- Efektų kortelės spalvotos (pradžioje žydros), o slankiklių rankenėlė yra vertikalus brūkšnys
- Settings → Interface colours: atskira spalva mygtukams su slankikliais ir atskira efektų kortelėms
- Settings → Window drawing (tik Windows): kitas lango piešimo būdas, jei vaizdas stringa, nors fps aukštas
- NODE SLICES: node galima įdėti į vieną slice, tą patį vaizdą į kelis slice arba vieną vaizdą per visą slice grupę
- Pakeitus kompozicijos dydį į kitą formą (pvz. iš 1920×1080 į 512×512) galima pasirinkti: visas vaizdas, ištempti arba perpiešti (Settings → Fit the show)
- Išvesties ekrano dydis nepriklauso nuo kompozicijos: kompozicija gali būti 5000×500, o ekranas 1920×1080, vaizdas išdėliojamas slicais. Slice mygtukai „Right proportions“ ir „1:1 pixels“ padeda jį neištemptą
- Nodes puslapyje ant kiekvieno vaizdo node yra krumpliaratis ⚙: node galima priskirti vienam slice, keliems arba jų grupei. Krumpliaratis ant Output tai pritaiko visam patch
- Generatorius „Micro Colonies“: kristalų kolonijos pro makro objektyvą – išauga iš tamsos, susiduria ir suskilinėja; nauji kadrai pagal ritmą, tikri šešėliai, siaura ryški juosta, kikas ištempia vaizdą spinduliais
- **Living Folds (macro lens)** – pluoštinė oda per makro objektyvą: raukšlės susiveria į taškus, atsiveria nuo boso, šviesa blyksi nuo aukštų dažnių, kas 4 taktus raukšlės persilieja kitur
- **Lit Equations (light and lines)** – 11 scenų iš plonų linijų (stulpai, mazgas, tunelis, gardelė, išlenkta šviesa...), kurias apšviečia keliaujantis šviesos taškas; kampe rodoma scenos formulė (galima išjungti)
- **Wind Fur** – ilgas minkštas kailis iš viršaus: gūsiai pagal ritmą jį praskiria ir priploja, vėjas stiprėja nuo boso
- **Mazgų peržiūra iš karto** – užvedus pelę ant generatoriaus sąraše paveikslėlis pasirodo iškart, o gyvas vaizdas jį pakeičia, kai pasileidžia
- **Micro Colonies** juda sklandžiai (trūkčiojantis „Jumpy film“ dabar išjungtas), nauji kadrai kas 4 taktus
- Settings → Window drawing → **Pop-ups over the window** (tik Windows): jei vaizdas stringa, kai virš programos iššoka kitas langas, programa pati perjungia lango rodymo būdą
- Paaiškinimai paslėpti po „?“ ikonomis: užvedus pelę atsiranda tekstas
- Nustatymų grupės (Soft edge, Transform, Colour ir kt.) atskirtos aiškia linija
- Nustatymų langas su skyriais kairėje: General, Video, Audio, NDI, MIDI, 3D models, Updates
- Senesni projektai atsidaro automatiškai: senas sluoksnis tampa sluoksniu su vienu node'u

**Nauja 0.5.0 versijoje**
- **Container: foam / clouds / smoke**: ~98 tūkst. dalelių konteineryje ekrano dydžio. Jos plaukia triukšmo srove, plinta kaip skystis, atsimuša į kraštus, per beat'ą susispaudžia ir susisluoksniuoja. Stiliai: *Foam* (pūkuotos putos ir vanduo), *Storm clouds* (kamuoliniai audros debesys su vidine šviesa ir žaibų gyslomis), *Smoke*. Galima keisti kiekį, sienų atstumą, srovę, atšokimą, gravitaciją, veidrodį ir spalvas
- **Spark Dust**: atskiras, pilnai redaguojamas fono dalelių generatorius (kiekis, dydis, greitis, uodegos, mirgėjimas, spalvos, judėjimas: į išorę / į vidų / kyla / krenta / plaukioja). Storm presete jis yra atskiras mazgas
- **Lightning**: blyksnio išlaikymas, strobe pakartotiniai smūgiai pagal ritmą, papildomos gijos, dangaus blyksnis, antra spalva (pvz. gelsvai žalia) su tikimybe

**Nauja 0.4.0 versijoje**
- **Generatoriai:** Lightning (žaibai su šakomis, kurie auga ir išsisklaido pagal ritmą), Iridescent blobs, Neon fur, Chrome crown (3D, „sprogsta“ per drop'ą), Chrome liquid, Liquid rings, HUD, **Particle swarm** (131 tūkst. GPU dalelių: tornado, debesis, žiedas, banga)
- **Efektai:** Light rays, Chromatic fringe, Datamosh, Smear, Tritone, Relief, Soft frame, LED grid, Lasers, Sparks, Zoom streak
- **Presetai** (Nodes skiltyje): Storm, Iridescent LED, Ice Totem, Chrome Crown, Neon Creature, Aura, Blood Chrome, Liquid HUD
- **Garso analizė:** *Energy* (lėta energija), *Tone* (aukštų dažnių dalis, spalva šviesėja ir keičiasi pagal garsą), *Drop* (atpažįsta dropą). Visi trys naudojami kaip moduliacijos šaltiniai ir mazgų trigeriai
- **Step sequence** mazgas: per kiekvieną beat'ą perjungia iki 5 reikšmių (pvz. spalvas)
- **Video Cutter:** video klipai kerpami per beat'ą, taktą, kick'ą ar drop'ą (random / kita dalis / stutter)
- **Auto-advance:** sluoksnis pats paleidžia kitą arba atsitiktinį klipą kas N beat'ų arba per drop'ą
- **Greitesnis paleidimas:** be balto ekrano ir užstrigimo; šešėliukai kompiliuojami lygiagrečiai
- **Nauja ikona** iš logotipo O raidės, tamsus ir firminis installeris

**Išvestis**
- **NDI out** (pavadinimas, rezoliucija, FPS nustatymuose), matosi Resolume, OBS, vMix, TouchDesigner…
- Output langas per visą ekraną pasirinktame monitoriuje / projektoriuje
- Scenos (8 slotai) su sklandžiu perėjimu, projektų išsaugojimas / atidarymas, autosave

## Kaip gauti .exe

Installerį GitHub'e sukuria automatinis build'as (`.github/workflows/resonance-release.yml`):

1. GitHub → **Actions** → „Resonance Windows release“ → **Run workflow** → gausi installerį kaip artifact, arba
2. Išleisk versiją: padidink `"version"` faile `resonance/package.json` ir išsiųsk (push). Build'as pats sukuria Release `v<versija>`, iš kurio programa atsinaujina.

## Atnaujinimai

Įdiegta programa paleidžiant ir kas valandą tikrina GitHub Releases. Nauja versija parsisiunčia fone, viršuje atsiranda mygtukas **„Restart to update“**. Paspaudus jį, rodomas tamsus ekranas su logotipu, atnaujinimas įdiegiamas tyliai (be installerio langų), sena versija pakeičiama nauja toje pačioje vietoje, o programa pasileidžia iš naujo. Seni parsiųsti installeriai ištrinami automatiškai. Tau tereikia išleisti naują versiją (žr. aukščiau). Repo turi būti **public**, kad programa matytų release'us.

## Paleidimas kūrimui

```
cd resonance
npm install        # parsisiunčia NDI SDK ir sukompiliuoja NDI modulį
npm start          # paleidžia Electron programą
npm run web        # naršyklės versija be NDI: http://localhost:5173
```

## Greitis

- **Settings → Frame rate limit:** 60 fps (numatyta), 50, 30 arba neribotai. Daugiau kadrų, nei nustatyta, programa niekada nepiešia, todėl vaizdo plokštė ir procesorius dirba tik tiek, kiek reikia.
- Sąsaja (slankikliai, garso grafikas, mazgų redaktorius) atsinaujina ~30 kartų per sekundę, mazgų miniatiūros ~11 kartų; vaizdas ir išvestis lieka pilnu kadrų dažniu.
- Kai programos langas sumažintas ir neįjungtas nei output langas, nei NDI, programa piešia tik ~8 kadrus per sekundę.
- Programa visada prašo **galingosios vaizdo plokštės** (NVIDIA/AMD) nešiojamuose kompiuteriuose.
- **Settings → Render quality:** *Auto* (numatyta) pats sumažina vidinę sluoksnių ir mazgų rezoliuciją, kai kadrai lėtėja, ir vėl ją pakelia, kai atsiranda atsargos. Išvestis (output langas, NDI) lieka pilnos rezoliucijos. Taip pat galima rinktis 100 / 75 / 50 %.
- Settings rodo, ant kokios GPU veikia programa. Jei tai Intel arba software, Windows: *Settings → System → Display → Graphics → Resonance → High performance*.

## Spartieji klavišai

`T` tap tempo · `1–8` scena · `Shift+1–8` išsaugoti sceną · `Ctrl+S` / `Ctrl+O` · `Esc` atšaukti.
Slankiklis: tempk (Shift = tiksliai), dvigubas paspaudimas = reset, dešinys paspaudimas = MIDI / klavišo learn. Klavišai, priskirti KEY MAP režime, turi pirmenybę.

## Struktūra

```
electron/main.js       langai, app:// protokolas, NDI siuntimas/priėmimas, auto-update
electron/preload.js    saugus tiltas tarp UI ir native dalies
src/engine/            WebGL2 varikliukas: audio, sluoksniai, efektai, generatoriai, mappingas, MIDI, projektas
src/ui/                sąsaja: app.js, slankikliai, mapping redaktorius
```

## Planas (kitas etapas)

- 3D scenos (modeliai, kameros, šviesos, dalelės)
- Spout įvestis/išvestis, video BPM sync, OSC
- Maskės mappinge, keli output'ai
