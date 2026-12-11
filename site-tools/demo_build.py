#!/usr/bin/env python3
"""Parodomoji versija (/demo): site/demo.html = the real app (site/index.html) with
 * site-tools/demo/boot.js first in <head>: a made-up database in the browser, separate storage, no service worker;
 * its own CSP (connect-src without Supabase) – a second lock: the demo cannot reach the real database at all;
 * an invented warehouse catalog instead of the real one (inv-data), noindex, no install manifest.
Run at every release BEFORE sec_build.py (it hashes demo.html's scripts too):
  python3 site-tools/demo_build.py site/index.html site/demo.html"""
import json, re, sys, os
src, out = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()
boot = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'demo', 'boot.js'), encoding='utf-8').read()

# ---- an invented catalog (names are generic types, quantities made up)
CAT = {
  'apsvietimas': [('Wash','LED Wash 19x15W',24,9.5,350), ('Wash','LED Wash 7x40W',16,6.2,300), ('Spot','Spot 300 LED',12,21,450), ('Spot','Profile 600 LED',6,32,800),
                  ('Beam','Beam 230',16,15,280), ('Beam','Mini Beam 100',20,4.2,120), ('Led Par','LED Par 18x10W',48,3.1,180), ('Led Par','LED Par IP 12x12W',32,4.8,160),
                  ('Led Bar','LED Bar 8x15W',30,3.6,110), ('Blinder','Blinder 2x100W',12,5,200), ('Strobe','LED Strobe 1000',10,8.4,600), ('Dūmai','Hazer 1500',4,12,1500),
                  ('Dūmai','Dūmų mašina 1200',4,9,1200), ('Valdymas','Šviesų pultas 4 universai',2,18,150), ('Valdymas','DMX splitter 8',6,2.1,20), ('Sekimas','Sekimo prožektorius 1200',2,28,1200)],
  'garsas': [('Main PA','Line array modulis 2x10"',16,38,0), ('Main PA','Sub 2x18"',8,92,0), ('Main PA','Stiprintuvas 4x3000W',6,14,1500), ('Monitoriai','Monitorius 12"',12,19,500),
             ('Monitoriai','Monitorius 15"',8,26,700), ('Pultai','Skaitmeninis pultas 48 kan.',2,24,200), ('Pultai','Stage box 32/16',3,12,60), ('Mikrofonai','Vokalinis mikrofonas',24,0.3,0),
             ('Mikrofonai','Instrumentinis mikrofonas',20,0.3,0), ('Mikrofonai','Radijo mikrofonas (rankinis)',12,1.2,10), ('Mikrofonai','Radijo mikrofonas (galvos)',8,1,10), ('DI','DI dėžutė',16,0.8,0),
             ('Stovai','Mikrofono stovas',40,2.5,0), ('Stovai','Kolonėlės stovas',16,4,0), ('In-ear','In-ear siųstuvas',8,2.2,20)],
  'video': [('LED ekranas','LED ekranas 2.9mm (kabinetas 50x50)',120,7.5,90), ('LED ekranas','LED ekranas 3.9mm lauko (kabinetas)',80,8.5,110), ('Procesoriai','Video procesorius 4K',3,6,60),
            ('Procesoriai','Ekrano valdiklis',6,3,40), ('Projektoriai','Projektorius 10 000 lm',4,22,900), ('Projektoriai','Projektorius 6 000 lm',6,12,500), ('Ekranai','Projekcinis ekranas 4x3 m',4,30,0),
            ('Ekranai','TV 65"',8,25,200), ('Kameros','PTZ kamera',4,3,30), ('Perjungikliai','Video miksertis 8 įėjimų',2,5,40), ('Kompiuteriai','Prezentacinis kompiuteris',4,3,150)],
  'santvaros': [('Truss','Truss 30x30 2 m',40,12,0), ('Truss','Truss 30x30 1 m',30,7,0), ('Truss','Truss 30x30 0,5 m',20,4,0), ('Truss','Kampas 90° 30x30',12,5,0), ('Pagrindai','Truss pagrindas',16,15,0),
                ('Keltuvai','Grandininis keltuvas 1 t',8,30,1500), ('Keltuvai','Keltuvo valdiklis 8 kan.',2,14,100), ('Stovai','Pakeliamas stovas 5 m',8,38,0), ('Stovai','Gravity stovas',30,4,0)],
  'kabeliai': [('DMX','DMX kabelis 10 m',60,0.6,0), ('DMX','DMX kabelis 3 m',80,0.3,0), ('Maitinimas','Powercon kabelis 5 m',60,0.9,0), ('Maitinimas','Šuko prailgintuvas 10 m',40,1.2,0),
               ('Maitinimas','CEE 32A kabelis 10 m',16,4.5,0), ('Garsas','XLR kabelis 10 m',80,0.6,0), ('Garsas','XLR kabelis 5 m',60,0.4,0), ('Garsas','Speakon kabelis 10 m',40,1,0),
               ('Video','HDMI kabelis 10 m',20,0.5,0), ('Video','SDI kabelis 50 m',10,2.5,0), ('Tinklas','CAT6 kabelis 50 m',16,2,0)],
  'pakylos': [('Pakylos','Scenos pakyla 2x1 m',40,32,0), ('Pakylos','Pakylos kojos 40 cm (4 vnt.)',40,4,0), ('Laiptai','Scenos laiptai',4,20,0), ('Turėklai','Turėklas 2 m',12,6,0)],
  'elektrifikacija': [('Skirstymas','Skirstymo dėžė 63A',4,22,0), ('Skirstymas','Skirstymo dėžė 32A',8,12,0), ('Generatoriai','Generatorius 60 kVA',1,1200,0), ('Maitinimas','UPS 3 kVA',4,28,0)],
  'kita': [('Įrankiai','Įrankių dėžė',6,12,0), ('Įrankiai','Kopėčios 3 m',4,9,0), ('Dėžės','Kabelių dėžė',20,15,0), ('Priedai','Juosta (gaffer)',30,0.3,0)],
}
items, nid, code = [], 1001, 100
for g, rows in CAT.items():
    for folder, name, qty, kg, pw in rows:
        L, W, H = (50, 50, 10) if 'kabinetas' in name else (60, 40, 40) if kg > 10 else (30, 25, 25)
        items.append({ 'id':nid, 'name':name, 'code':str(code), 'folder':folder, 'group':g, 'L':float(L), 'W':float(W), 'H':float(H), 'weight':float(kg), 'qty':qty,
                       'power':float(pw), 'isTruss':g=='santvaros' and folder=='Truss', 'orientationLocked':False, 'stackable':True, 'stackExceptionTruss':False, 'fragile':g=='video' })
        nid += 1; code += 7

m = re.search(r'(<script id="inv-data" type="application/json">)(.*?)(</script>)', s, re.S)
assert m, 'inv-data not found'
s = s[:m.start(2)] + json.dumps(items, ensure_ascii=False) + s[m.end(2):]

# ---- the offer footers and other text: no real people, phones, bank accounts in the demo
def swap_const(name, val):
    global s
    mm = re.search(r"const " + name + r" = '(?:[^'\\]|\\.)*';", s)
    assert mm, name
    s = s[:mm.start()] + "const " + name + " = " + json.dumps(val, ensure_ascii=False) + ";" + s[mm.end():]
swap_const('OFFER_DEFAULT_LEFT', 'Pagarbiai,\n*Event solutions\nDemo Vartotojas\nMob.: +370 600 00000\nEl. paštas: demo@pavyzdys.lt')
swap_const('OFFER_DEFAULT_RIGHT', '*UAB „Pavyzdys“ (parodomoji versija)\nPavyzdžio g. 1, Vilnius\nĮmonės kodas 000000000\nPVM kodas LT000000000\nA/s LT00 0000 0000 0000 0000')
for real, fake in [('jonas.grincinaitis@gmail.com', 'demo@pavyzdys.lt'), ('+37065832196', '+370 600 00000'), ('LT594010043500169533', 'LT000000000000000000'),
                   ('Jonas Grinčinaitis', 'Demo Vartotojas'), ('rokas@esmail.lt', 'vardas@esmail.lt')]:
    s = s.replace(real, fake)
for bad in ['grincinaitis', '65832196', '4010043500169533']:
    assert bad not in s.lower(), bad

# ---- every app script stops if the demo could not separate its storage (it would sign the real app out)
def guard(mm):
    attrs, body = mm.group(1), mm.group(2)
    if 'src=' in attrs or 'application/json' in attrs or not body.strip(): return mm.group(0)
    return '<script' + attrs + '>if(window.__ES_DEMO_FAIL)throw new Error("demo");' + body + '</script>'
s = re.sub(r'<script([^>]*)>(.*?)</script>', guard, s, flags=re.S)

# ---- head: the demo's own lock (CSP: no Supabase), noindex, no install, the boot script first
demo_csp = ("default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; connect-src 'self' blob: data: https://cdn.jsdelivr.net https://api.open-meteo.com; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob:; frame-src 'self' blob: data:; worker-src 'self' blob: https://cdn.jsdelivr.net; object-src 'none'; base-uri 'self'; form-action 'none'")
hm = re.search(r'<head>\s*(<meta charset="[^"]*">)', s[:5000], re.I)
assert hm, 'no <head><meta charset>'
inject = ('\n<meta content="' + demo_csp + '" http-equiv="Content-Security-Policy">'
          '\n<meta name="robots" content="noindex, nofollow">'
          '\n<script>' + boot + '</script>')
s = s[:hm.end()] + inject + s[hm.end():]
s = re.sub(r'<link rel="manifest"[^>]*>', '', s)
s = re.sub(r'<title>[^<]*</title>', '<title>EventSolutions – parodomoji versija</title>', s, count=1)
open(out, 'w', encoding='utf-8').write(s)
print('demo:', out, len(items), 'netikrų daiktų')
