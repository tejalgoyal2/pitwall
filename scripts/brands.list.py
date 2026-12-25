# Read by brands.py.  name: (layers, ink on a car, background on a board)
# si9/si13/si16 = Simple Icons, gil = gilbarbara/logos, wm = Wikimedia Commons text logos, text() = set in a close typeface.
W, K, KK = "#ffffff", "#101113", "#0b0b0c"
RED, NAVY = "#e2001a", "#0b1f49"
have = lambda f: os.path.exists(f"{SRC}/wm/{f}.svg")
def first(f, other, colors=None, **k): return wm(f, colors, **k) if have(f) else other()
MONO = {"*": None}
def sub(ls, test): return [(ls[0][0], Path(*[seg for s in ls[0][1].as_subpaths() if test(Path(s).bbox()) for seg in Path(s)]))]
def tint(ls, c): return [(c, *l[1:]) for l in ls]
def at(ls, h, x, y): return move(fit(ls, h), Matrix(1, 0, 0, 1, x, y))
def d(s, c=None, eo=False): return [(c, Path(s), eo)]
hexa = lambda r, a0=0: poly(*[(r * math.cos(a0 + k * math.pi / 3), r * math.sin(a0 + k * math.pi / 3)) for k in range(6)])

def helios():
    """The bp sunburst: four rings of petals, green to white."""
    out = []
    for r, c, off in ((1, "#009b3a", 0), (.80, "#7fc31c", .5), (.60, "#ffe600", 0), (.40, "#ffffff", .5)):
        for i in range(18):
            a, w = 2 * math.pi * (i + off) / 18, math.pi / 18 * 1.12; pt = lambda k, q: f"{r * k * math.cos(q):.4f} {r * k * math.sin(q):.4f}"
            out.append((c, Path(f"M0 0L{pt(.62, a - w)}Q{pt(.86, a - w * .7)} {pt(1, a)}Q{pt(.86, a + w * .7)} {pt(.62, a + w)}Z")))
    return out
def rays(n, r0, r1, w0, w1, twist=0):
    p = Path(); P2 = lambda r, a: (r * math.cos(a), r * math.sin(a))
    for i in range(n): a = 2 * math.pi * i / n; b = a + twist; p.extend(poly(P2(r0, a - w0), P2(r1, b - w1), P2(r1, b + w1), P2(r0, a + w0)))
    return [(None, p)]
def microsoft(): return [(c, poly((x, y), (x + 1, y), (x + 1, y + 1), (x, y + 1))) for c, x, y in (("#f25022", 0, 0), ("#7fba00", 1.1, 0), ("#00a4ef", 0, 1.1), ("#ffb900", 1.1, 1.1))]
def pecten():
    """Shell's scallop, drawn as a red shell, a yellow shell inside it and seven red ribs."""
    shell = lambda s: Path(f"M{-1.0*s} {.08-.0*s}C{-1.0*s} {-.56*s} {-.55*s} {-.98*s} 0 {-.98*s}C{.55*s} {-.98*s} {1.0*s} {-.56*s} {1.0*s} .08C{1.0*s} {.30*s} {.93*s} {.47*s} {.84*s} {.62*s}L{.52*s} {.73*s}L{.46*s} {.94*s}H{-.46*s}L{-.52*s} {.73*s}L{-.84*s} {.62*s}C{-.93*s} {.47*s} {-1.0*s} {.30*s} {-1.0*s} .08Z")
    ribs = [("#dd1d21", poly((.30 * math.sin(a) - .016, .80), (.80 * math.sin(a) - .040 * math.cos(a), .02 - .78 * math.cos(a)), (.80 * math.sin(a) + .040 * math.cos(a), .02 - .78 * math.cos(a)), (.30 * math.sin(a) + .016, .80))) for a in (-1.18, -.78, -.39, 0, .39, .78, 1.18)]
    return [("#dd1d21", shell(1)), ("#fbce07", shell(.875))] + ribs
def mobil(): return [(("#e1251b" if i == 1 else None), *l[1:]) for i, l in enumerate(sorted(wm("Mobil_logo", "own"), key=lambda l: l[1].bbox()[0]))]
def shield(): return [("#ffd800", Path("M0 0H1.5V1.35C1.5 1.75 1.05 1.95 .75 2.1C.45 1.95 0 1.75 0 1.35Z"))] + at(tint(si("ferrari"), K), 1.5, .35, .26)
def bull(): return sub(si("redbull"), lambda b: b[2] < 18.2 and not (b[0] > 11.5 and b[1] > 15.4) and not (b[0] > 11.9 and b[3] < 9.5))
def knock(ls, holes, keep):
    """Several filled shapes and the shapes cut out of them, as one even-odd path."""
    return [(None, Path(*[seg for i, (_, p, *_r) in enumerate(ls) if i in holes or i in keep for seg in p]), True)]
def clip_path(f):
    """Some logos hide the outline in a clipPath under a gradient."""
    s = open(f"{SRC}/wm/{f}.svg").read(); s = s[s.index("<clipPath"):s.index("</clipPath>")]
    return [(None, Path(q)) for q in re.findall(r'[\s"]d="([^"]+)"', s)]
def castrol():
    """One ink, with the red swoosh of the roundel left open."""
    q = wm("Castrol_logo_2023", "own"); return [(None, Path(*[g for i in (2, 3) for g in q[i][1]])), (None, q[4][1])]
def sf_shield():
    return [("#101113", Path("M-.03 .05Q.75 -.13 1.53 .05C1.56 1.1 1.33 1.68 .75 2.10C.17 1.68 -.06 1.1 -.03 .05Z")), ("#ffd800", Path("M0 .30Q.75 .13 1.5 .30C1.5 1.15 1.27 1.65 .75 2.05C.23 1.65 0 1.15 0 .30Z"))] + [(c, Path(f"M0 {y}Q.75 {y - .17} 1.5 {y}V{y + .07}Q.75 {y - .10} 0 {y + .07}Z")) for c, y in (("#009246", .07), ("#ffffff", .14), ("#d9001b", .21))] + at(tint(si("ferrari"), K), 1.22, .36, .32) + at(tint(text("S", "Playball"), K), .22, .47, 1.55) + at(tint(text("F", "Playball"), K), .22, .83, 1.55)
def bulls():
    b = fit(bull(), 1, 0); w = bbox(b)[2]
    return [("#ffc906", disc(w + .10, .47, .60))] + tint(b, "#db0a29") + tint(move(b, Matrix(-1, 0, 0, 1, 2 * w + .20, 0)), "#db0a29")
def rb():
    b = at(bull(), .64, 0, .50)
    return at(text("R", "Squada"), .74, .16, 0) + at(text("B", "Squada"), .74, .70, 0) + tint(b, "bg") + b
def haas():
    """Italic block letters with the bar of the H running far out to the left."""
    A = lambda x: poly((x, 7.5), (x + 3.7, 0), (x + 6.5, 0), (x + 6.5, 7.5), (x + 4.2, 7.5), (x + 4.2, 6.1), (x + 3.05, 6.1), (x + 2.4, 7.5)) + poly((x + 4.2, 4.4), (x + 3.0, 4.4), (x + 4.2, 2.0))
    S_ = [(.8, 0), (6.6, 0), (6.6, 1.8), (2.5, 1.8), (2.3, 2.0), (2.3, 2.6), (2.5, 2.8), (5.8, 2.8), (6.6, 3.6), (6.6, 6.7), (5.8, 7.5), (0, 7.5), (0, 5.7), (4.1, 5.7), (4.3, 5.5), (4.3, 4.9), (4.1, 4.7), (.8, 4.7), (0, 3.9), (0, .8)]
    H_ = poly((-7.5, 2.9), (0, 2.9), (0, 0), (2.3, 0), (2.3, 2.9), (4.2, 2.9), (4.2, 0), (6.5, 0), (6.5, 7.5), (4.2, 7.5), (4.2, 4.7), (2.3, 4.7), (2.3, 7.5), (0, 7.5), (0, 4.7), (-7.5, 4.7))
    return [(None, mul(q, Matrix(1, 0, -.38, 1, 0, 0)), True) for q in (H_, A(6.9), A(13.8), poly(*[(x + 21.0, y) for x, y in S_]))]
def speedmark(): return sub(si("mclaren"), lambda b: b[0] > 18.6)
def eight(t, **k): return text(t, "Montserrat", k.pop("track", 0), wght=k.pop("wght", 700), **k)
arch = lambda t, wd=100, wt=700, tr=0, sk=0: text(t, "Archivo", tr, sk, wght=wt, wdth=wd)
archi = lambda t, wd=100, wt=700, tr=0: text(t, "ArchivoI", tr, wght=wt, wdth=wd)
fig = lambda t, wt=600, tr=-10: text(t, "Figtree", tr, wght=wt)
out_ = lambda t, wt=500, tr=-10: text(t, "Outfit", tr, wght=wt)
box = lambda w, h, t: d(f"M0 0H{w}V{h}H0ZM{t} {t}V{h - t}H{w - t}V{t}Z", None, True)

S = {
    # ---- the series and its partners
    "Pirelli": (lambda: knock(wm("Pirelli_logo_full_Italy_1997_"), (3, 5), (1, 2, 4, 6, 7, 8, 9)), "#d9001b", "#ffdd00"),
    "P Zero": (lambda: text("P ZERO", "SairaI", 10, 0, 1.05, wght=800, wdth=112), W, KK),
    "F1": (lambda: si("f1"), W, "#e10600"),
    "FIA": (lambda: [ring(0, 0, 1, .07), ring(0, 0, .82, .03)] + at(eight("FIA", wght=800, track=-20), .56, -.57, -.28), W, "#00305e"),
    "DHL": (lambda: si("dhl"), "#d40511", "#ffcc00"),
    "AWS": (lambda: gil("aws", {"#ff9900": "#ff9900", "*": None}), W, "#232f3e"),
    "Lenovo": (lambda: si("lenovo"), "#e1251b", W),
    "Qatar Airways": (lambda: row((text("QATAR", "Marcellus", 40), .62, .05), (si("qatarairways"), 1.1, 0), (text("AIRWAYS", "Marcellus", 40), .40, .16), gap=.18), "#5c0632", W),
    "Aramco": (lambda: text("aramco", "Comfortaa", -45, 0, 1.12, wght=700), W, "#0080c6"),
    "Crypto.com": (lambda: row(([(None, hexa(1, math.pi / 6)), ("#03316c", hexa(.70, math.pi / 6)), (None, hexa(.38, math.pi / 6))], 1.2, 0), (fig("crypto.com"), .70, .02)), W, "#03316c"),
    "MSC Cruises": (lambda: row((rays(16, .62, 1, .10, .015) + [ring(0, 0, .66, .06)] + at(text("msc", "Outfit", -40, wght=700), .30, -.36, -.18), 1.5, 0), (text("MSC", "Unna", 10), .80, 0), gap=.22), W, NAVY),
    "Heineken": (lambda: wm("Heineken_Logo", {"#e8412a": RED, "#ff2b00": RED, "#e30613": RED, "#e43122": RED, "*": None}), W, "#00702e"),
    "Salesforce": (lambda: gil("salesforce", "own"), W, W),
    "Louis Vuitton": (lambda: row((wm("Louis_Vuitton_logo_and_wordmark", keep=range(0, 1)), 1.0, 0), (wm("Louis_Vuitton_logo_and_wordmark", keep=range(1, 12)), .34, 0), gap=.3), "#f4efe6", "#3a2418"),
    "LVMH": (lambda: text("LVMH", "Cinzel", 60, wght=600), W, K), "Cinturato": (lambda: text("CINTURATO", "SairaI", 10, 0, 1.05, wght=800, wdth=112), W, KK),
    "TAG Heuer": (lambda: wm("TAG_Heuer_logo", "own"), W, KK), "Tag wordmark": (lambda: arch("TAG HEUER", 112, 700, 10), W, KK),
    "Moet": (lambda: wm("Mo_t_Chandon_logo", keep=[1]), "#e4c987", "#13211a"),
    "Santander": (lambda: wm("Banco_Santander_Logotipo"), W, "#ec0000"),
    "American Express": (lambda: si("americanexpress"), "#006fcf", W),
    "Pepsi": (lambda: first("Pepsi_2023", lambda: eight("PEPSI", wght=900, track=-20), "own"), W, "#0a4fd0"),
    "Gatorade": (lambda: archi("GATORADE", 92, 900, -10), "#ff6a13", KK),
    "KitKat": (lambda: archi("KitKat", 88, 900, -20), W, "#d3091f"),
    "Allwyn": (lambda: eight("allwyn", wght=900, track=-55), W, "#0c5a5e"),
    "Globant": (lambda: row((text("Globant", "Manrope", -10, wght=700), 1, 0), (d("M0 0L.55 .32L0 .64Z"), .42, -.1), gap=.1), K, "#bfd732"),
    "Paramount+": (lambda: first("Paramount+_logo", lambda: text("Paramount+", "Playball"), MONO), W, "#0064ff"),
    "Rolex": (lambda: text("ROLEX", "EBG", 70, wght=600), "#c9a45a", "#0b5a34"),
    "Puma": (lambda: si("puma"), W, K),
    # ---- Ferrari
    "Ferrari": (lambda: si("ferrari"), K, "#ffd800"), "Ferrari shield": (shield, K, "#b8001a"), "SF shield": (sf_shield, K, "#b8001a"), "Scuderia Ferrari": (lambda: text("Scuderia Ferrari", "Marcellus", 0), W, "#b8001a"),
    "HP": (lambda: si("hp"), "#1746d4", W), "HP badge": (lambda: [(W, disc(12, 12, 11.7))] + tint(si("hp"), "#1746d4"), W, "#1746d4"),
    "Shell": (pecten, W, W), "Shell V-Power": (lambda: row((pecten(), 1.0, 0), (eight("V-Power", track=-20), .62, .02), gap=.10), W, "#dd1d21"), "V-Power": (lambda: eight("V-Power", track=-20), W, "#dd1d21"),
    "UniCredit": (lambda: wm("Unicredit_logo", {"#000000": None, "#000": None, "#1d1d1b": None, "#010202": None, "#231f20": None, "*": "#e2001a", "#ffffff": W}), W, K),
    "CEVA": (lambda: stack((text("CEVA", "Comfortaa", -30, 0, 1.2, wght=700), 1), (eight("LOGISTICS", track=160), .28), gap=.24), W, "#c4122f"),
    "IBM": (lambda: gil("ibm", MONO), W, KK), "ZYN": (lambda: text("ZYN", "Kumbh", -20, wght=900), K, W), "DXC": (lambda: wm("DXC_Logo_2025"), W, KK),
    "Richard Mille": (lambda: text("RICHARD MILLE", "Orbitron", 0, wght=700), W, K),
    "Ray-Ban": (lambda: sub(wm("Ray_Ban_logo"), lambda b: b[2] - b[0] < 700), "#ffffff", "#e2231a"),
    "BingX": (lambda: arch("BingX", 125, 800, -10), W, "#1b3fe0"), "WHOOP": (lambda: wm("WHOOP_Logo_Black", drop=[5]), W, K), "Genesys": (lambda: text("GENESYS", "Manrope", 0, wght=800), W, "#ff4f1f"),
    "Peroni": (lambda: stack((text("PERONI", "Cinzel", 10, wght=800), 1), (text("NASTRO AZZURRO", "Cinzel", 90, wght=700), .28), (text("0.0%", "Playfair", 0, wght=700), .60), gap=.20), W, "#0a2a66"),
    "Ambipar": (lambda: row((eight("ambipar", track=-20), 1, 0), (box(1, 1, .14), .42, -.1), gap=.06), W, "#0e7a3f"),
    "Bitdefender": (lambda: fig("Bitdefender"), W, "#d9001b"), "ZCG": (lambda: text("ZCG", "Michroma"), K, W), "OMR": (lambda: text("OMR", "Black", -30), W, K),
    # ---- McLaren
    "McLaren": (lambda: si("mclaren"), "#ff8000", K), "Speedmark": (speedmark, "#ff8000", K),
    "Mastercard": (lambda: [("#eb001b", disc(0, 0, 1)), ("#f79e1b", disc(1.24, 0, 1)), ("#ff5f00", Path("M.62-.785A1 1 0 0 1 .62 .785A1 1 0 0 1 .62-.785Z"))], W, K),
    "OKX": (lambda: si("okx"), W, "#000000"),
    "Gemini star": (lambda: tint(si("googlegemini"), "#4a86f7"), W, K), "Gemini": (lambda: row((tint(si("googlegemini"), "#4a86f7"), 1.5, 0), (out_("Gemini", 400), 1, 0), gap=.3), W, "#111418"),
    "Google": (lambda: out_("Google", 500, -30), W, "#1f1f1f"), "Chrome": (lambda: gil("chrome", "own"), W, W), "Android": (lambda: si("android"), "#3ddc84", "#0b1f14"),
    "Dell": (lambda: first("Dell_logo_2016", lambda: sub(si("dell"), lambda b: b[2] - b[0] < 15)), K, W), "Dell Technologies": (lambda: first("Dell_Technologies_logo", lambda: stack((sub(si("dell"), lambda b: b[2] - b[0] < 15), 1), (out_("Technologies", 400), .62), gap=.16)), K, W),
    "Cisco": (lambda: si("cisco"), K, "#049fd9"), "Velo": (lambda: text("VELO", "Montserrat", 60, 0, 1.1, wght=600), K, "#12b5d6"),
    "DP World": (lambda: row(([(c, l[1]) for c, l in zip(("#19b27c", None, "#e5254f"), [wm("DP_World_2021_logo", keep=[i])[0] for i in (0, 1, 9)])], 1.3, 0), (wm("DP_World_2021_logo", MONO, keep=range(2, 9)), .60, 0), gap=.25), W, "#1e1450"),
    "Dropbox": (lambda: row((si("dropbox"), 1, 0), (out_("Dropbox", 600), .95, .06), gap=.2), K, "#0061ff"), "Groq": (lambda: gil("groq", MONO), W, "#f43e01"), "Workday": (lambda: wm("Workday_2024_logo", {"#fc5b05": "#fc5b05", "*": None}), K, "#f8f8f8"),
    "Okta": (lambda: gil("okta", MONO), W, K), "Iron Mountain": (lambda: row((d("M0 1L.55 0L1.1 1H.8L.55 .52L.3 1Z"), 1.0, 0), (eight("IRON MOUNTAIN"), .8, .1), gap=.2), W, "#0a4d8c"), "Hilton": (lambda: si("hilton"), K, W),
    "Deloitte": (lambda: first("Logo_of_Deloitte", lambda: text("Deloitte.", "Manrope", -20, wght=800), {"#86bc25": "#86bc25", "#86bc24": "#86bc25", "*": None}), K, W), "Webex": (lambda: out_("webex", 600), K, W), "Rubrik": (lambda: row((rays(8, .30, 1, .30, .13) , 1.1, 0), (out_("rubrik"), 1, 0), gap=.2), K, "#e8f3f2"),
    "DeWalt": (lambda: wm("DeWalt_Logo", MONO, keep=[3, 4, 5, 6, 7, 8]), K, "#febd17"), "Jack Daniels": (lambda: text("JACK DANIEL'S", "Rye", 10), W, K),
    "Oneflight": (lambda: row((arch("ONE", 118, 800, -10), 1, 0), (archi("flight", 110, 300, -10), 1.26, .02), gap=.03), K, "#ff8000"), "Arrow": (lambda: arch("ARROW", 125, 700, 60), W, K), "FxPro": (lambda: arch("FxPro", 110, 600), W, "#d9001b"), "Hedera": (lambda: out_("Hedera"), W, K), "Freshworks": (lambda: fig("freshworks"), W, K), "New Money App": (lambda: out_("The New Money App"), K, W),
    # ---- Mercedes
    "Mercedes": (lambda: si("mercedes", 9), W, K), "AMG": (lambda: si("amg"), K, W),
    "Petronas drop": (lambda: wm("PETRONAS_logo", keep=[0, 1]), "#00d2be", K), "Petronas": (lambda: wm("PETRONAS_logo", MONO, keep=range(2, 10)), W, "#00a19b"), "Syntium": (lambda: text("Syntium", "PoppinsXI", -30), W, "#00a19b"), "Primax": (lambda: text("PRIMAX", "PoppinsXI"), W, K),
    "Microsoft": (lambda: row((microsoft(), 1.05, 0), (fig("Microsoft", 500), .90, .02), gap=.28), W, "#3b3b3d"), "CrowdStrike": (lambda: wm("CrowdStrike_logo", MONO), W, KK), "AMD": (lambda: gil("amd", MONO), W, KK),
    "Solera": (lambda: row((d("M.5 0H.85L.35 .5H0ZM.6 .5H.95L.45 1H.1Z"), 1, 0), (text("SOLERA", "Exo2", 20, 0, 1.2, wght=800), 1, 0), (d("M.5 0H.85L.35 .5H0ZM.6 .5H.95L.45 1H.1Z"), 1, 0), gap=.1), W, "#0a3d7c"),
    "TeamViewer": (lambda: row((si("teamviewer"), 1.2, 0), (fig("TeamViewer"), .95, .02), gap=.22), W, "#0d5cdb"), "Snapdragon": (lambda: row((si("snapdragon"), 1.4, 0), (out_("Snapdragon"), 1.05, .08), gap=.25), W, "#d3101f"),
    "IWC": (lambda: text("IWC", "Libre", -40, wght=700), W, KK), "SAP": (lambda: si("sap"), W, "#0a6ed1"), "INEOS": (lambda: wm("INEOS_logo", MONO), W, "#0a1b5c"), "Signify": (lambda: clip_path("Signify_logo"), W, KK), "Einhell": (lambda: wm("Einhell_Germany_logo", MONO, keep=range(2, 9)), W, "#d9001b"),
    "WhatsApp": (lambda: si("whatsapp"), W, "#25d366"), "Nu": (lambda: si("nubank"), W, "#820ad1"), "Akkodis": (lambda: text("AKKODIS", "Audiowide", 10), W, "#001f33"), "UBS": (lambda: arch("UBS", 115, 800), W, "#ec0016"), "G42": (lambda: text("G42", "Audiowide", -20), W, K), "Adidas": (lambda: si("adidas"), W, K),
    # ---- Red Bull, Racing Bulls
    "Red Bull": (lambda: wm("Logo_of_Red_bull", MONO), "#db0a29", W), "Red word": (lambda: sub(wm("Logo_of_Red_bull", MONO), lambda b: b[2] < 300), "#db0a29", W), "Bull word": (lambda: sub(wm("Logo_of_Red_bull", MONO), lambda b: b[0] > 300), "#db0a29", W), "Bull": (bull, "#db0a29", "#ffc906"), "Oracle": (lambda: gil("oracle", MONO), W, "#c74634"), "Mobil": (mobil, W, "#0b3b8c"),
    "Mobil 1": (lambda: row((mobil(), 1, 0), (box(1, 1, .085) + at(arch("1", 100, 600), .6, .37, .2), 1, 0), gap=.2), W, "#0b3b8c"), "Ford": (lambda: si("ford"), W, "#133a7c"), "Racing": (lambda: arch("RACING", 125, 700, 30), W, "#133a7c"), "Rokt": (lambda: arch("ROKT", 95, 800, -20), W, K), "Visa": (lambda: si("visa"), W, "#1a1f71"),
    "AT&T": (lambda: wm("AT_T_logo_2016", MONO), W, "#00a8e0"), "Siemens": (lambda: si("siemens"), W, "#009999"),
    "Hard Rock": (lambda: wm("Hard_Rock_Cafe_Logo", "own"), W, "#1a1412"), "Hard Rock white": (lambda: [(None, *l[1:]) for l in wm("Hard_Rock_Cafe_Logo", "own", keep=[1, 27, 28, 29, 30, 31, 32, 33, 34])], W, K), "1Password": (lambda: row((si("1password"), 1.1, 0), (fig("1Password"), .9, 0), gap=.22), W, "#1a55e8"), "Carlyle": (lambda: text("CARLYLE", "EBG", 60, wght=500), W, "#0b2341"), "Clear": (lambda: text("CLEAR", "Libre", 0, wght=400), W, K), "Hexagon": (lambda: row((wm("Hexagon_logo", "own", keep=range(14, 23)), 1.5, 0), (wm("Hexagon_logo", keep=range(0, 13, 2)), .72, 0), gap=.3), W, K), "Gate": (lambda: text("Gate", "Urbanist", -10, wght=700), W, "#1b52f5"), "Neat": (lambda: out_("neat."), W, K),
    "Cash App": (lambda: row(([("#00d632", *si("cashapp")[0][1:])], 1.3, 0), (fig("Cash App"), .92, .06), gap=.3), K, W), "HUGO": (lambda: eight("HUGO", wght=800, track=20), RED, W), "Tudor": (lambda: text("TUDOR", "Unna", 40), K, W), "Tudor shield": (lambda: d("M0 0L.5 .12L1 0V.7C1 1.05 .75 1.2 .5 1.32C.25 1.2 0 1.05 0 .7ZM.16 .18V.68C.16 .92 .34 1.04 .5 1.13C.66 1.04 .84 .92 .84 .68V.18L.5 .27ZM.42 .36H.58V.92L.5 .98L.42 .92ZM.26 .36H.74V.46H.26Z", None, True), RED, W),
    "Octave": (lambda: eight("OCTAVE", track=20, wght=500), W, K), "Yugo": (lambda: [(None, disc(0, 0, 1))] + at(tint(out_("yugo", 700), K), .50, -.66, -.22), W, K), "Dynatrace": (lambda: fig("dynatrace"), K, "#1496ff"), "Neft": (lambda: box(3.4, 1, .08) + at(arch("NEFT", 115, 800, 60), .5, .5, .25), K, W), "Hahnair": (lambda: out_("hahnair"), W, "#0b2a5c"), "RB": (rb, W, "#1634b9"), "Bulls": (bulls, "#db0a29", NAVY), "Racing wide": (lambda: arch("RACING", 125, 300, 420), W, NAVY),
    # ---- Aston Martin
    "Aston Martin": (lambda: si("astonmartin"), W, "#00594f"), "Aston wordmark": (lambda: first("Aston_Martin_wordmark", lambda: text("ASTON MARTIN", "Tenor", 40)), W, "#00594f"), "Honda": (lambda: wm("Honda", keep=[2, 3, 4, 5, 6]), W, "#d9001b"), "Honda H": (lambda: si("honda"), W, "#d9001b"), "Powered by": (lambda: text("Powered by", "Michroma"), W, K),
    "Valvoline": (lambda: row(([("#e1261c", poly((0, 0), (.42, 0), (.98, 1), (.60, 1))), ("#2f7de1", poly((1.10, 0), (1.52, 0), (1.06, 1), (.80, .56)))], 1, 0), (archi("Valvoline", 92, 900, -20), .95, -.02), gap=.14), W, "#003da5"),
    "Maaden": (lambda: stack((d("M0 1V.55A.55 .55 0 0 1 1 .25L1.55 1H1.28L.82 .40A.33 .33 0 0 0 .22 .55V1ZM2 1V.55A.55 .55 0 0 0 1 .25L1.14 .44A.33 .33 0 0 1 1.78 .55V1Z"), .85), (eight("MAADEN", track=40, wght=500), .8), gap=.2), W, "#0b3b35"), "CoreWeave": (lambda: gil("coreweave", MONO), W, K), "Cognizant": (lambda: wm("Cognizant_logo_2022", keep=[0]), W, "#000048"),
    "Coinbase": (lambda: first("Coinbase", lambda: out_("coinbase", 700), MONO), W, "#0052ff"), "ServiceNow": (lambda: wm("ServiceNow_logo", MONO), W, "#032d42"), "Boss": (lambda: eight("BOSS", track=40, wght=800), W, K), "Pepperstone": (lambda: row(([(None, disc(0, 0, 1))], 1.05, 0), (out_("pepperstone", 600), .92, .06), gap=.2), W, "#0b3b8c"), "Breitling": (lambda: arch("BREITLING", 100, 600, 60), W, K), "Cognition": (lambda: fig("Cognition"), W, K),
    "Celsius": (lambda: row((d("M1 .28A.72 .72 0 1 0 1 1.32L.80 1.06A.40 .40 0 1 1 .80 .54Z"), 1, 0), (text("CELSIUS", "Jost", 20, wght=800), .74, 0), gap=.12), W, "#d9001b"), "Live Fit Go": (lambda: text("LIVE.FIT.GO.", "Jost", 0, wght=800), W, K), "Glenfiddich": (lambda: text("GLENFIDDICH", "Tenor", 60), W, "#0d3b2e"), "Arm": (lambda: gil("arm", MONO), W, "#0091bd"), "NetApp": (lambda: row((si("netapp"), .9, 0), (fig("NetApp"), .9, .06), gap=.25), W, "#0067c5"), "Xerox": (lambda: wm("Xerox_logo", MONO), W, "#d9001b"), "NexGen": (lambda: text("NexGen", "Exo2", 0, wght=700), W, K), "Coinpayments": (lambda: eight("COINPAYMENTS", track=10, wght=600), W, K),
    "Proforce": (lambda: row((eight("PRO", wght=900), 1, 0), (eight("FORCE+", wght=300), 1, 0), gap=.03), W, "#0b3b35"), "Circle8": (lambda: fig("Circle8"), W, K), "HRC": (lambda: text("HRC", "ChakraI"), W, K), "JCB": (lambda: archi("JCB", 125, 900, -30), K, "#ffb500"), "UKG": (lambda: arch("UKG", 100, 800), W, K), "Atlas Air": (lambda: archi("ATLAS AIR", 115, 900), W, K), "Eight Sleep": (lambda: arch("EIGHT SLEEP", 115, 700, 20), W, K),
    # ---- Williams
    "Williams": (lambda: d("M0 0H27V39L46 8Q51 0 60 0H80V39L98 14H88L99 0H142L87 71Q81 79 73 79H53V44L26 79H0Z"), W, "#0a2bd0"), "Atlassian mark": (lambda: gil("atlassian", MONO), W, "#1868db"), "Atlassian": (lambda: arch("ATLASSIAN", 100, 800, 20), W, "#1868db"),
    "Komatsu": (lambda: wm("Komatsu_company_logos", MONO) if have("Komatsu_company_logos") else [], "#140a9a", W), "Barclays": (lambda: row((si("barclays"), 1.3, 0), (text("BARCLAYS", "Libre", 0, wght=700), .74, .04), gap=.24), W, "#00aeef"),
    "Kraken": (lambda: row((d("M0 1V.62A.62 .62 0 0 1 1.24 .62V1H1.02V.66A.10 .10 0 0 0 .82 .66V1H.72V.66A.10 .10 0 0 0 .52 .66V1H.42V.66A.10 .10 0 0 0 .22 .66V1Z"), .82, .08), (text("kraken", "Rubik", -10, wght=700), 1, 0), gap=.14), W, "#7132f5"), "Claude": (lambda: gil("claude", {"#d97757": "#d97757", "*": None}), W, K), "Duracell": (lambda: wm("Duracell_logo", MONO), W, K), "Gulf": (lambda: wm("Gulf_Oil_logo", "own"), W, "#0b2f77"),
    "Keeper": (lambda: row((tint(si("keeper"), "#ffb700"), 1.25, 0), (eight("KEEPER", track=20), .8, 0), gap=.25), W, K), "Betway": (lambda: eight("betway", wght=800, track=-30), W, KK), "Jackpot City": (lambda: eight("JACKPOT CITY", wght=600, track=10), W, "#3a1470"), "Stephens": (lambda: text("Stephens", "EBG", -10, wght=500), W, "#0b2341"), "Brillio": (lambda: out_("brillio", 700), W, "#1a3fe0"),
    "Wilkinson": (lambda: stack((arch("WILKINSON", 100, 800), 1), (arch("SWORD", 100, 700, 10), .72), gap=.2), W, "#0b2f77"), "BNY": (lambda: wm("BNY_logo_2024", {"#2b9cae": "#5cd3e0", "*": None}), W, "#04243c"), "VAST": (lambda: eight("VAST", track=60, wght=600), W, K), "Airia": (lambda: out_("airia"), W, K), "Estrella": (lambda: stack((text("Estrella", "Alfa"), 1), (text("Galicia", "Alfa"), 1), gap=.18), W, K),
    # ---- Audi
    "Audi": (lambda: si("audi"), "#f50537", K), "Revolut": (lambda: first("Revolut", lambda: text("Revolut", "Urbanist", -10, wght=700)), K, W), "Revolut R": (lambda: si("revolut"), K, W), "bp": (helios, W, W), "bp word": (lambda: row((helios(), 1.6, 0), (fig("bp", 500), 1, .1), gap=.2), "#22d34a", "#064f22"), "Castrol": (castrol, K, W), "Castrol colour": (lambda: wm("Castrol_logo_2023", "own"), W, W),
    "Nexo": (lambda: text("NEXO", "Montserrat", 60, 0, 1.2, wght=600), K, "#dfe7ff"), "NinjaOne": (lambda: text("ninjaOne", "Nunito", -20, wght=900), W, "#0a2540"), "Visit Qatar": (lambda: stack((text("visit", "Tenor", 60), .82), (text("QATAR", "Tenor", 10), .92), gap=.18), W, "#6a1836"), "Gillette": (lambda: wm("Gillette_logo", MONO), K, W), "Hyatt": (lambda: text("WORLD OF HYATT", "Tenor", 60), K, W), "Libertex": (lambda: out_("Libertex", 600), K, "#ff5a1f"),
    # ---- Cadillac
    "Cadillac": (lambda: si("cadillac"), W, K), "Cadillac script": (lambda: text("Cadillac", "Playball", -10, 6, 1.15), W, K), "Cadillac wordmark": (lambda: arch("CADILLAC", 125, 600, 60), W, K), "TWG": (lambda: text("TWG", "Bodoni", -40, wght=800, opsz=28), W, K),
    "TWG AI": (lambda: row((text("TWG", "Bodoni", -60, wght=800, opsz=28), .82, .06), (d("M.55 0H1.55L2.1 .72L1.05 2.05L0 .72ZM.64 .20L.27 .70L1.05 1.70L1.83 .70L1.46 .20Z", None, True) + at(text("AI", "SairaI", -10, wght=800), .58, .72, .36), 1.05, 0), gap=.08), W, K), "IFS": (lambda: row((rays(22, .42, 1, .085, .06, .75), 1.35, 0), (arch("IFS", 100, 700, -10), 1, 0), gap=.2), W, "#6b2fd0"),
    "Core Scientific": (lambda: wm("Core_Scientific_logo", MONO), W, K), "Claro": (lambda: wm("Claro", MONO, keep=[3]), W, "#da291c"), "Jim Beam": (lambda: text("JIM BEAM", "Rye", 0), W, K), "GM": (lambda: si("generalmotors"), W, "#0b5cff"),
    "Tommy": (lambda: [("#0b1f49", poly((0, 0), (1.8, 0), (1.8, 1), (0, 1))), (W, poly((0, .2), (.9, .2), (.9, .8), (0, .8))), ("#d9001b", poly((.9, .2), (1.8, .2), (1.8, .8), (.9, .8)))], W, W), "Tenneco": (lambda: arch("TENNECO", 112, 700), K, W), "Gainbridge": (lambda: arch("GAINBRIDGE", 100, 600, 20), K, W),
    # ---- Haas
    "Haas": (haas, K, W),
    "Haas emblem": (lambda: [ring(0, 0, 1, .18)] + d("M-1.22 .10H-.36L.02 -.58H.30L-.32 .56H-.60L-.49 .36H-1.36ZM.62 -.58H.92L.28 .56H0L.20 .20H-.02L.10 -.02Q.14 -.10 .24 -.10H.36Z"), "#e6002b", W), "TGR": (lambda: text("TG", "SairaI", 0, 0, 1.18, wght=800, wdth=125)[0:1] + tint(move(text("R", "SairaI", 0, 0, 1.18, wght=800, wdth=125), Matrix(1, 0, 0, 1, text("TG", "SairaI", 0, 0, 1.18, wght=800, wdth=125)[0][1].bbox()[2] + 40, 0)), "#e6002b"), K, W), "Haas F1 Team": (lambda: arch("HAAS F1 TEAM", 125, 600, 20), K, W),
    "Formula One Team": (lambda: arch("FORMULA ONE TEAM", 125, 600, 60), W, K), "Formula 1 Team": (lambda: arch("FORMULA 1 TEAM", 125, 600, 60), W, K), "Williams wordmark": (lambda: arch("WILLIAMS", 112, 800, 20), W, "#0a2bd0"), "F1 Team": (lambda: arch("F1 TEAM", 112, 500, 20), W, K), "Racing Bulls": (lambda: arch("RACING BULLS", 112, 800, 20), W, "#1634b9"), "Audi Revolut": (lambda: arch("Audi Revolut F1 Team", 112, 500, 0), W, K), "MASTERCARD": (lambda: out_("mastercard", 500, 0), W, K),
    "GR": (lambda: [(K, Path("M30.5 0H62L55.5 9H33C27 9 21.5 13 17.5 20C14.8 25 15.5 28 20.5 28H28L31.5 22.5H25L30.5 14H50L35.5 37H10C-1 37-2.5 28.5 3.5 18C10.5 6 19 0 30.5 0Z")), ("#e6002b", Path("M66 0H92C101 0 103.5 5 99 12.5C96 17.5 92 20.5 86.5 22L93 37H75L67.5 18.5H72.5C77.5 18.5 81.5 16.5 83.5 13C85 10.3 84 9 80.5 9H75.5L58 37H42.5Z"))], K, W),
    "Ruckus": (lambda: arch("RUCKUS", 112, 800), W, "#ff6a13"), "FIX": (lambda: stack((arch("FIX", 105, 800, -10), 1), (archi("NETWORK", 100, 500), .34), gap=.16), K, W), "Orion180": (lambda: row((text("ORION", "Orbitron", 0, wght=800), 1, 0), (tint(text("180", "Orbitron", 0, wght=800), "#e6002b"), 1, 0), gap=.05), K, W), "Insurance": (lambda: eight("INSURANCE", track=200, wght=500), K, W),
    "Playn Go": (lambda: row((tint(archi("PLAY'n", 95, 800), W), .7, 0), (tint(archi("GO", 110, 900), "#ff3b1f"), 1, 0), gap=.08), W, "#0a6ed1"), "Singha": (lambda: text("SINGHA", "Cinzel", 20, wght=800), K, W), "Mphasis": (lambda: fig("Mphasis"), W, NAVY), "Zoomex": (lambda: arch("ZOOMEX", 115, 800, -10), W, K), "NIC": (lambda: text("NIC", "SairaI", 0, wght=700, wdth=120), K, W), "Toyota": (lambda: si("toyota"), W, "#e6002b"),
    "GR Racing": (lambda: wm("Toyota_Gazoo_Racing_logo", {"#090909": None, "#000000": None, "#ff0000": "#e6002b", "*": "#ffffff"}, drop=[2]), K, W), "US flag": (lambda: [(W, poly((0, 0), (1.9, 0), (1.9, 1), (0, 1)))] + [("#b22234", poly((0, i / 6.5), (1.9, i / 6.5), (1.9, (i + .5) / 6.5), (0, (i + .5) / 6.5))) for i in range(7)] + [("#3c3b6e", poly((0, 0), (.76, 0), (.76, .54), (0, .54)))], K, W),
    # ---- Alpine
    "Alpine A": (lambda: wm("Alpine_F1_Team_Logo", keep=[0]), W, "#0a3b8c"), "Alpine wordmark": (lambda: wm("Alpine_F1_Team_Logo", MONO, keep=[9, 10, 11, 12, 13, 14]), W, "#0a3b8c"), "BWT": (lambda: tint([l for l in wm("BWT_Logo_2024", "own") if l[1].bbox()[0] > 120], None), "#ff5fb0", NAVY), "BWT drop": (lambda: tint([l for l in wm("BWT_Logo_2024", "own") if l[1].bbox()[0] < 120], None), "#ff5fb0", W),
    "Eni": (lambda: text("eni", "Comfortaa", -30, wght=600), W, "#ffd200"), "Avature": (lambda: row((d("M.5 0L1 1L.5 .74L0 1Z"), 1, -.06), (out_("avature", 500, 20), .72, .06), gap=.2), W, NAVY), "Moser": (lambda: text("MOSER.WATCH", "Playfair", 0, wght=700), W, K), "Castore": (lambda: d("M0 0L1 1.15L1.35 .55L1.7 1.15L2.7 0L1.9 1.9L1.35 1.1L.8 1.9Z"), W, K), "Modo": (lambda: stack((arch("MODO", 100, 800, 10), 1), (arch("CASINO", 100, 700), .84), gap=.2), W, K), "IndraMind": (lambda: out_("IndraMind", 400, 0), W, "#0b3b5c"), "Delphi": (lambda: arch("Delphi", 100, 700, -20), W, K), "Businessolver": (lambda: out_("businessolver"), K, W), "Mission": (lambda: arch("MISSION", 125, 800), W, K), "Trak Racer": (lambda: arch("TRAK RACER", 100, 800), W, K), "ADA": (lambda: text("ADA", "Cinzel", 0, wght=500), W, K),
    # ---- grids of earlier seasons, for the replays
    "Kick": (lambda: text("KICK", "Black"), KK, "#53fc18"), "Stake": (lambda: text("Stake", "Lobster"), W, "#0f212e"), "Alfa Romeo": (lambda: text("Alfa Romeo", "Playball"), W, "#8f1d2c"), "AlphaTauri": (lambda: eight("ALPHATAURI", track=40, wght=600), W, "#16283f"), "Orlen": (lambda: arch("ORLEN", 120, 700), W, RED),
}
# race numbers, one set of digits per style
DIGITS = {"italic": lambda c: text(c, "SairaI", 0, wght=800, wdth=115), "wide": lambda c: arch(c, 118, 800), "round": lambda c: text(c, "Urbanist", 0, wght=700), "block": lambda c: text(c, "Squada", 0, 0, 1.25), "fast": lambda c: archi(c, 112, 900), "square": lambda c: text(c, "Orbitron", 0, wght=800), "plain": lambda c: arch(c, 92, 800)}
for s_, f_ in DIGITS.items():
    for c_ in "0123456789": S[f"#{s_}{c_}"] = ((lambda f_=f_, c_=c_: f_(c_)), W, K)
L = {}
for n, (f, fg, bg) in S.items():
    try:
        ls = [l for l in f() if len(l[1])]
        if ls: L[n] = (ls, fg, bg)
        else: print("empty", n)
    except Exception as e: print("!!", n, repr(e)[:140])
