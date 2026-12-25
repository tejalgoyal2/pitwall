"""Where each circuit is, and how much of the place around it the model shows."""

# key: (OpenF1 short name, session whose location feed gives the lap, lat, lon)
SITES = {
    "austin": ("Austin", 11396, 30.1328, -97.6411),
    "singapore": ("Singapore", 11388, 1.2895, 103.8600),
    "sepang": ("Kuala Lumpur", 11731, 2.7608, 101.7382),
    "baku": ("Baku", 11377, 40.3700, 49.8440),
    "madrid": ("Madring", 11369, 40.4680, -3.6150),
    "monza": ("Monza", 11361, 45.6220, 9.2880),
    "zandvoort": ("Zandvoort", 11353, 52.3888, 4.5409),
    "hungaroring": ("Hungaroring", 11342, 47.5830, 19.2506),
    "spa": ("Spa-Francorchamps", 11334, 50.4340, 5.9700),
    "silverstone": ("Silverstone", 11326, 52.0720, -1.0160),
    "spielberg": ("Spielberg", 11315, 47.2210, 14.7640),
    "catalunya": ("Catalunya", 11307, 41.5700, 2.2590),
    "monaco": ("Monte Carlo", 11299, 43.7360, 7.4215),
    "montreal": ("Montreal", 11291, 45.5050, -73.5260),
    "miami": ("Miami", 11280, 25.9581, -80.2389),
    "suzuka": ("Suzuka", 11253, 34.8445, 136.5339),
    "shanghai": ("Shanghai", 11245, 31.3389, 121.2197),
    "melbourne": ("Melbourne", 11234, -37.8470, 144.9700),
    "yas": ("Yas Marina Circuit", 9839, 24.4700, 54.6040),
    "lusail": ("Lusail", 9850, 25.4880, 51.4530),
    "vegas": ("Las Vegas", 9858, 36.1155, -115.1660),
    "interlagos": ("Interlagos", 9869, -23.7020, -46.6985),
    "mexico": ("Mexico City", 9877, 19.4030, -99.0900),
    "imola": ("Imola", 9987, 44.3420, 11.7120),
    "jeddah": ("Jeddah", 10022, 21.6380, 39.1045),
    "sakhir": ("Sakhir", 10014, 26.0325, 50.5120),
}

# How each model is framed. look: compass bearing the camera faces; margin: metres
# of land kept beyond the lap [left, right, near, far]; wid: ribbon width in model
# units; stands: where a temporary circuit builds its grandstands (share of the lap
# from, to, depth and height in metres; the side is whichever has room); marks: landmarks we model ourselves (lat, lon, radius to clear, bearing).
FRAME = {
    "monaco": {"look": 318, "margin": (300, 330, 330, 300), "wid": 1.2, "half": 5.5, "soft": 12, "floors": (4, 9), "yachts": .2, "marks": {"casino": (43.73912, 7.42815, 42, 318)}, "stands": [(-.035, .03, 9, 8), (.045, .062, 9, 8), (.70, .735, 9, 9), (.765, .79, 9, 8), (.80, .825, 9, 8), (.90, .925, 9, 8)]},
    "baku": {"look": 335, "margin": (430, 170, 400, 330), "wid": 1.4, "half": 6.5, "soft": 40, "floors": (3, 6), "sea": -28.0, "marks": {"flame": (40.35946, 49.82662, 120, 30, (445, 45)), "maiden": (40.36614, 49.83723, 13, 107)}, "stands": [(-.028, .022, 16, 14), (.034, .046, 15, 11), (.06, .085, 14, 10), (.115, .14, 14, 10), (.17, .185, 14, 10), (.93, .955, 14, 10)]},
    "singapore": {"look": 186, "margin": (240, 300, 200, 760), "wid": 1.35, "half": 6.5, "soft": 45, "floors": (3, 7), "marks": {"flyer": (1.28941, 103.86312, 78, 54), "lotus": (1.28618, 103.85926, 40, 0), "duriana": (1.28995, 103.85530, 38, 20), "durianb": (1.28915, 103.85505, 38, 75), "trees": (1.28194, 103.86393, 0, 0)}, "stands": [(-.03, .03, 15, 14), (.05, .066, 14, 12), (.075, .09, 14, 10), (.27, .29, 14, 10), (.40, .42, 14, 10), (.46, .50, 14, 12), (.52, .545, 14, 11), (.70, .72, 14, 10), (.90, .93, 14, 11)]},
    "vegas": {"look": 270, "margin": (300, 420, 260, 420), "wid": 1.4, "half": 7.5, "soft": 45, "floors": (2, 5), "marks": {"sphere": (36.12124, -115.1621, 90, 0), "roller": (36.11754, -115.16816, 60, 0), "eiffel": (36.11243, -115.17216, 45, 101), "fountain": (36.11313, -115.17360, 0, 90)}, "stands": [(-.03, .02, 18, 15), (.035, .05, 16, 13), (.06, .085, 16, 13), (.235, .265, 16, 13), (.28, .30, 16, 12), (.52, .55, 15, 11), (.585, .615, 15, 11), (.76, .78, 16, 12), (.92, .945, 16, 12)]},
    "spa": {"look": 90, "margin": (300, 260, 320, 320), "wid": 1.45, "pitspan": (-420, 330)},
    "silverstone": {"look": 90, "margin": (260, 260, 260, 260), "wid": 1.5},
    "monza": {"look": 270, "margin": (260, 260, 260, 260), "wid": 1.5},
    "suzuka": {"look": 0, "margin": (260, 260, 260, 260), "wid": 1.4, "marks": {"wheel": (34.846, 136.53886, 22, 143)}},
    "yas": {"look": 270, "margin": (260, 260, 260, 260), "wid": 1.45, "marks": {"yashotel": (24.46735, 54.60612, 0, 0)}},
    "interlagos": {"look": 90, "margin": (420, 420, 260, 260), "wid": 1.45},
    "zandvoort": {"look": 0, "pitside": 1, "margin": (420, 260, 220, 220), "wid": 1.6},
    "spielberg": {"look": 0, "margin": (260, 260, 220, 380), "wid": 1.5, "marks": {"bull": (47.2232459, 14.7611031, 0, 20)}},
    "austin": {"look": 0, "margin": (260, 260, 260, 260), "wid": 1.45, "marks": {"cota": (30.134249, -97.6379009, 14, 300)}},
    "sakhir": {"look": 270, "margin": (260, 260, 260, 260), "wid": 1.5, "marks": {"sakhir": (26.0307, 50.5117, 20, 0)}},
    "montreal": {"look": 270, "margin": (260, 260, 420, 420), "wid": 1.4, "marks": {"biosphere": (45.51406, -73.53135, 42, 0)}},
    "melbourne": {"look": 270, "margin": (260, 260, 260, 320), "wid": 1.45, "soft": 30},
    "miami": {"look": 0, "margin": (260, 260, 300, 300), "wid": 1.5, "soft": 45, "marks": {"hardrock": (25.95796, -80.23886, 135, 0)}, "stands": [(-.028, .022, 15, 13), (.035, .055, 15, 12), (.12, .14, 14, 10), (.33, .36, 14, 10), (.55, .575, 14, 10), (.80, .83, 15, 12), (.86, .875, 14, 10)]},
    "mexico": {"look": 0, "margin": (260, 260, 260, 260), "wid": 1.5, "soft": 30},
    "jeddah": {"look": 90, "margin": (200, 200, 420, 420), "wid": 1.3, "soft": 30, "stands": [(-.03, .02, 18, 15), (.035, .05, 16, 12), (.075, .10, 16, 12), (.46, .485, 16, 12), (.86, .89, 16, 12), (.95, .965, 16, 13)]},
    "catalunya": {"look": 315, "margin": (260, 260, 280, 280), "wid": 1.45},
    "hungaroring": {"look": 255, "margin": (300, 300, 240, 240), "wid": 1.45},
    "madrid": {"look": 240, "margin": (280, 280, 260, 300), "wid": 1.4, "soft": 30},
    "lusail": {"look": 270, "margin": (260, 260, 260, 260), "wid": 1.5, "soft": 30},
}
