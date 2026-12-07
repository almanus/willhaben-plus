# Willhaben Marktplatz – Kategorien & Facetten-Profile

Crawled 2026-11-28 from `/iad/kaufen-und-verkaufen/marktplatz` (category navigator, ~1 req/s).
Profile ids refer to `WHP.facets.profiles` in `smart/facets.js`. "—" = no profile (generic fallback:
only the COMMON facets). Not covered on purpose: Immobilien, Auto & Motor, Jobs.

Note: listing `categorytreeids` are not always one clean root→leaf path. Cross-listed categories are
concatenated (Tablets: `5824;5828;5834;2691;2772`, Smartwatches: `2409;2650;2653;2691;2771`), so every
id a profile covers is listed in its `match.categoryIds`, and `detectProfile` picks the **deepest**
matching id in `ctx.categoryIds`.

## Top level → 2nd level (→ important 3rd/4th level)

| Id | Kategorie | Profil |
|---|---|---|
| 6941 | Antiquitäten / Kunst (7003 Antike Möbel → furniture) | — |
| 3928 | Baby / Kind | — |
| 3929 | · Kindermode (3930 Bubenmode, 4000 Mädchenmode, 4081 Unisex) | fashion |
| 4168 | · Kinderzimmer (4170 Betten, 4187, 4189, 4192–4194) | furniture |
| 4257 | · Transport (4258 Autokindersitze, 4268 Kinderwägen → 4269–4275) | stroller |
| 3076 | Beauty / Gesundheit / Wellness | — |
| 5007823 | Boote / Yachten / Jetskis | — |
| 387 | Bücher / Filme / Musik | — |
| 5824 | Computer / Software | — |
| 5828 | · Computer / Tablets: 5831 Notebooks, 5829 Netbooks, 5830/5832 Notebook-Hüllen/-Taschen | notebook |
| | · 5833 PCs | pc |
| | · 5834 Tablets, 5835 Tablets-Zubehör, 7202 E-Book-Reader | tablet |
| 5836 | · Drucker / Monitore / Lautsprecher: 5849 Monitore (5850 Flach, 5851 Röhre) | monitor |
| 5867 | · Festplatten / Speicherkarten: 5868 Extern, 5869 Intern, 5870 USB-Sticks, 7117 Speicherkarten | storage |
| 5878 | · PC-Komponenten (parent, broad) + 5879 Akkus, 5881 Gehäuse, 5883 Laufwerke, 5884 Lüfter/Kühlung, 5888–5890 | pccomp |
| | · 5880 CPUs / Prozessoren | cpu |
| | · 5882 Grafikkarten | gpu |
| | · 5885 Mainboards | mainboard |
| | · 5886 Netzteile | psu |
| | · 5887 RAM-Speicher / Arbeitsspeicher | ram |
| | · 5825 Adapter/Kabel, 5852 Eingabegeräte, 5871 Netzwerke, 5891 Software, 5901 USB-Zubehör | — |
| 537 | Dienstleistungen | — |
| 6462 | Freizeit / Instrumente / Kulinarik | — |
| 6540 | · Musikinstrumente / Noten: 6541 Blas-, 6549 Saiten- (6550–6556), 6557 Schlag-, 6566 Tasteninstrumente, 6573, 6579–6581 | instrument |
| 2785 | Games / Konsolen | console (parent) |
| 2786 | · Konsolen: 2787 Nintendo, 2800 Playstation, 2807 Xbox, 2811 Atari, 2812 Sega, 2813 andere | console |
| 2814 / 2823 | · Controller (2815–2822) / Konsolenzubehör (2824–2829) | console |
| 2830 | · Spiele: 2831 PC, 2832 Nintendo, 2845 Playstation, 2852 Xbox, 2856–2858; 2859 Online Gaming | games |
| 3541 | Haus / Garten / Werkstatt | — |
| 6808 | Kameras / TV / Multimedia | — |
| 6809 | · Audio / Hifi: 6813 Kopfhörer | headphones |
| 6875 | · Fernseher: 6876 Zubehör, 6887 LCD, 6888 LED, 6889 Plasma, 6890 Röhre, 6891 Tragbar | tv |
| 6895 | · Kameras / Camcorder: 6896/6897 analog, 6898 Camcorder, 6899 DSLR, 6900 Digital, 5007352 Sofortbild, 5007354 System, 6901 Zubehör (6902–6909, 6907 Objektive) | camera |
| 6142 | KFZ-Zubehör / Motorradteile | — |
| 3275 | Mode / Accessoires: 3276 Damenmode, 3393 Herrenmode, 3474, 3480 Taschen, 3493 Verkleidungen | fashion |
| 3345 / 3444 | · Damenschuhe (3346–3355) / Herrenschuhe (3445–3452, 3450 Sneakers) | shoes |
| 2691 | Smartphones / Telefonie | smartphone (parent) |
| 2722 | · Smartphones / Handys: 2724 Apple (iPhone-Unterkategorien 2725…5017004), 2740 Samsung, 5014402 Google, 7283 Xiaomi, … | smartphone |
| 2750 | · Zubehör Handy (2751 Hüllen, 2763 Ersatzteile, 2757 Headsets → headphones) | smartphone |
| 2771 / 2772 | · Smartwatches / Tablets | smartwatch / tablet |
| 5136 | Spielen / Spielzeug | — |
| 5182 | · Klemmbausteine / Lego / Playmobil: 5183 Duplo, 5191 Lego (5192–5200 Themen), 5201 Playmobil, 5012232 andere | lego |
| 4390 | Sport / Sportgeräte | — |
| 4525 | · Fahrräder / Radsport: 4552 Fahrräder (4553 BMX, 4554 City, 4555 Cruiser, 4556 E-Bikes, 4557 Einräder, 5010050 Gravel, 4558 Kinder, 4559 MTB, 4560 Rennrad, 4561 Singlespeed, 4562 Trekking, 4563 Triathlon) | bike |
| 4674 | · Wintersport: 4708 Schifahren (4709 Schi, 4710 Bindungen, 4711 Schuhe, 4712 Stöcke), 4704 Langlauf, 4714 Schitouren, 4719 Snowboard | ski |
| 4566 / 4478 | · Fitness (4597 Sportuhren → smartwatch), Bergsport (4521 Schuhe → shoes, 4479 Bekleidung → fashion) | (teilweise) |
| 4915 | Tiere / Tierbedarf | — |
| 2409 | Uhren / Schmuck: 2650 Uhren (2651 Armband-, 2652 Kinder-, 2655 Taschen-, 7271–7273 Wand/Stand, 2657 Wecker) | watch |
| | · 2653 Smartwatches, 2654 Sportuhren/Fitnesstracker | smartwatch |
| 5387 | Wohnen / Haushalt / Gastronomie | — |
| | · 5738 Sofas/Sessel (5739–5747), 5751 Tische (5752–5758), 5714 Regale/Kästen (5715–5724), 5725 Schlafzimmer (5726–5737), 5418 Büro (5428–5432), 5686 Küchenmöbel, 5470 Garderobe | furniture |

## Profiles and facets (primary = top-row dropdown in the panel)

Every profile also gets the COMMON facets: **Anzeigentyp** (Biete/Suche/Tausch/Dienstleistung),
**Zustand (Text)** (Neu/OVP, Neuwertig, Gebraucht, Defekt/Bastler, read from title first, with negation
handling), **Extras** (OVP, Rechnung, Garantie (ignores "keine Garantie"), Versand möglich),
**Verhandelbar**, **Verkäufer** (Privat/Händler), **PayLivery**.

| Profil | Facetten (**primary**) | Was willhaben selbst filtert |
|---|---|---|
| gpu | **Artikeltyp** (Grafikkarte/Zubehör/Komplett-PC/Laptop/Defekt/Mining-Rig), **Modell** (gruppiert, z.B. "NVIDIA RTX 30"), VRAM, Chiphersteller, Board-Hersteller | nur Zustand |
| cpu | **Artikeltyp**, **Modell**, Serie, Generation, Sockel (Text oder aus Generation abgeleitet), Hersteller, Kühler dabei | nur Zustand |
| ram | **Typ** (DDR2–5), **Kapazität gesamt** (Kits addiert), Module (2× 8 GB), Takt (PC4-xxxx umgerechnet), Bauform (DIMM/SO-DIMM/Server), CL, RGB, Hersteller | nur Zustand |
| storage | **Typ** (NVMe/SATA-SSD/HDD/Karte/Stick/NAS/Zubehör), **Kapazität**, Bauform, Schnittstelle, Drehzahl, Betriebsstunden, Gesundheit, Hersteller | Typ |
| mainboard | **Artikeltyp** (Board/Bundle/Arduino & Co./OEM), **Sockel**, Chipsatz, Formfaktor, RAM-Typ, WLAN, Hersteller | nur Zustand |
| psu | **Artikeltyp** (ATX/Laptop/Dock/USV/Stecker), **Leistung**, 80+, Modular, Formfaktor, Hersteller | nur Zustand |
| pccomp | **Komponente**, GPU, CPU, Sockel, Lüftergröße, RGB, Hersteller | nur Zustand |
| monitor | **Artikeltyp**, **Größe**, **Auflösung**, Hz, Panel, Curved, HDR, höhenverstellbar, Hersteller | Display-Größe |
| notebook | **Artikeltyp**, **Serie** (ThinkPad, MacBook Pro …), **Prozessor** (Core i7, Apple M3 Pro, Ryzen 7 …), Marke, CPU-Generation, CPU-Modell, RAM, SSD, Bildschirm, Grafik, Baujahr, Akku %, Tastatur (QWERTZ/QWERTY), OS, Touch | Marke |
| pc | **Artikeltyp** (Gaming/Office/Mini/Mac/Workstation/Retro…), **Grafikkarte**, **Prozessor**, Generation, CPU-Modell, RAM, Speicher, OS, Marke | Marke |
| smartphone | **Artikeltyp** (Smartphone/Zubehör/Ersatzteil), **Modell** (iPhone 16 Pro Max, Galaxy S24 Ultra …), **Speicher**, Marke, Akku %, Farbe, entsperrt, 5G | Speicher, entsperrt |
| tablet | **Artikeltyp**, **Modell**, Marke, Generation, Chip, Speicher, Bildschirm, Mobilfunk, Zubehör dabei, Akku, Farbe | Marke, Display, Speicher, SIM |
| smartwatch | **Artikeltyp**, **Modell**, **Gehäusegröße**, Marke, Cellular, Akku, Farbe | Marke |
| console | **Artikeltyp** (Konsole/Controller/Zubehör/Spiel/Reparatur), **Plattform**, **Modell** (PS5 Slim Digital, Switch OLED …), Speicher, Lieferumfang | nur Zustand |
| games | **Artikeltyp**, **Plattform**, **Reihe**, Edition, versiegelt, vollständig (CIB) | nur Zustand |
| camera | **Artikeltyp** (Body/Kit/Objektiv/Blitz/…), **Bajonett**, **Brennweite**, Marke, Kameramodell, Objektivart, Lichtstärke, Sensor, Technik, Auslösungen | Marke |
| headphones | **Bauart**, **Marke**, **Modell**, kabellos, ANC, Farbe | Marke, kabellos |
| tv | **Artikeltyp**, **Größe** (auch aus Modellcode QE55…/OLED65… und cm), **Panel**, Auflösung, Smart-TV, 100/120 Hz, Marke | Marke, Display, HD, Internet |
| bike | **Artikeltyp**, **Radtyp**, **E-Bike**, **Rahmengröße** (S–XL), Rahmenhöhe cm, Laufrad, Federung, Motor, Akku Wh, Schaltgruppe, Material, Modelljahr, Rahmenform, Marke | Laufrad, Rahmenhöhe (cm) |
| ski | **Artikeltyp**, **Skilänge**, Schuhgröße (Mondo/EU), Flex, Einsatzbereich, Marke | Schuhgröße, Länge |
| fashion | **Kleidungsart**, **Größe** (Buchstaben, DE, Kinder-cm, W/L), **Marke** (Vokabular + "Marke: X"-Fallback), Für, Farbe, Material | Marke, Größe, Farbe |
| shoes | **Schuhart**, **Schuhgröße** (inkl. ,5 und ⅔; US/UK getrennt), **Marke**, Modell, Für, Farbe | Marke, Größe, Farbe |
| lego | **Artikeltyp** (Set/Minifiguren/Konvolut/Fremdmarke…), **Themenwelt**, **Neu & versiegelt**, Setnummer, vollständig, Anleitung, Teile | nur Zustand |
| watch | **Artikeltyp**, **Marke**, **Uhrwerk**, Gehäuse-Ø, Material, Box & Papiere, Funktionen, Für | Marke, Geschlecht, Anzeige |
| stroller | **Artikeltyp**, **Marke**, Modell, Lieferumfang, Farbe | Marke |
| instrument | **Instrument**, **Marke**, Größe (4/4, 3/4), Saiten, Linkshänder, Tasten | nur Zustand |
| furniture | **Möbelart**, **Breite/Länge**, **Material**, Tiefe, Höhe, Liegefläche, Ausstattung (Schlaffunktion, Selbstabbau …), Marke, Farbe | Material, Bettfunktion, Farbe |
| generic | nur COMMON | – |

## Coverage on real fixtures

`node tests/facets.test.mjs --coverage-md` (200 listings per fixture, fetched 2026-11-28; "kw_*" = keyword search in
"Alle Kategorien"). Values are % of listings with a non-null value. Low numbers for optional attributes
(battery %, shutter count, Wh …) are expected: most ads don't state them.

| Fixture | Profil | Abdeckung je Facette (% Anzeigen mit Wert) |
|---|---|---|
| bike | bike | bike_item 100, bike_type 95, bike_ebike 100, bike_frame_cm 12, bike_frame_size 14, bike_wheel 33, bike_susp 9, bike_motor 5, bike_battery 4, bike_groupset 19, bike_material 25, bike_year 12, bike_gender 11, bike_brand 56, condition 49, extras 9, negotiable 6 |
| camera | camera | cam_type 75, cam_brand 77, cam_model 39, cam_mount 49, lens_focal 31, lens_kind 31, lens_aperture 18, cam_sensor 50, cam_tech 39, cam_shutter 14, condition 56, extras 61, negotiable 4 |
| camera_dslr | camera | cam_type 87, cam_brand 96, cam_model 65, cam_mount 68, lens_focal 40, lens_kind 40, lens_aperture 13, cam_sensor 59, cam_tech 28, cam_shutter 12, condition 47, extras 65, negotiable 3 |
| console | console | con_type 100, con_platform 93, con_model 93, con_storage 20, con_bundle 36, condition 59, extras 62, negotiable 6 |
| cpu | cpu | cpu_type 100, cpu_model 72, cpu_family 80, cpu_gen 57, cpu_socket 66, cpu_brand 81, cpu_cooler 11, condition 38, extras 68, negotiable 5 |
| ebike | bike | bike_item 100, bike_type 56, bike_ebike 100, bike_frame_cm 13, bike_frame_size 28, bike_wheel 14, bike_susp 20, bike_motor 34, bike_battery 28, bike_groupset 15, bike_material 28, bike_year 25, bike_gender 5, bike_brand 71, condition 37, extras 8, negotiable 4 |
| fashion_men | fashion | fa_type 90, fa_size 49, fa_brand 39, fa_gender 100, color 30, fa_material 22, condition 46, extras 68, negotiable 5 |
| fashion_women | fashion | fa_type 91, fa_size 49, fa_brand 34, fa_gender 100, color 29, fa_material 28, condition 35, extras 78, negotiable 2 |
| games | games | game_type 100, game_platform 88, game_franchise 36, game_edition 5, game_sealed 4, game_complete 13, condition 47, extras 86, negotiable 3 |
| gpu | gpu | gpu_type 100, gpu_model 83, gpu_vram 62, gpu_maker 91, gpu_brand 69, condition 48, extras 62, negotiable 6 |
| headphones | headphones | hp_type 49, hp_brand 61, hp_model 35, hp_wireless 62, hp_anc 23, color 26, condition 53, extras 71, negotiable 3 |
| instruments | instrument | inst_type 80, inst_brand 41, inst_size 9, inst_strings 5, inst_lefthand 1, inst_keys 0, condition 50, extras 41, negotiable 3 |
| keys | instrument | inst_type 78, inst_brand 54, inst_size 0, inst_strings 0, inst_lefthand 0, inst_keys 9, condition 44, extras 25, negotiable 2 |
| kw_ebike | bike | bike_item 100, bike_type 44, bike_ebike 100, bike_frame_cm 11, bike_frame_size 14, bike_wheel 9, bike_susp 13, bike_motor 23, bike_battery 17, bike_groupset 7, bike_material 17, bike_year 13, bike_gender 5, bike_brand 36, condition 35, extras 14, negotiable 2 |
| kw_grafikkarte | gpu | gpu_type 100, gpu_model 34, gpu_vram 36, gpu_maker 61, gpu_brand 71, condition 38, extras 64, negotiable 3 |
| kw_iphone | smartphone | ph_type 100, ph_brand 96, ph_model 89, ph_storage 64, ph_battery 20, color 50, ph_unlocked 40, ph_5g 2, condition 80, extras 75, negotiable 2 |
| kw_macbook | notebook | nb_type 100, nb_brand 95, nb_line 92, nb_chip 52, nb_cpu_gen 31, nb_cpu_model 31, nb_ram 50, nb_ssd 42, nb_screen 68, nb_gpu 36, nb_year 60, nb_battery 11, nb_keyboard 7, nb_os 7, nb_touch 5, condition 64, extras 65, negotiable 4 |
| kw_ps5 | console | con_type 100, con_platform 96, con_model 96, con_storage 10, con_bundle 19, condition 51, extras 58, negotiable 4 |
| kw_rtx4070 | gpu | gpu_type 100, gpu_model 86, gpu_vram 33, gpu_maker 87, gpu_brand 68, condition 47, extras 41, negotiable 12 |
| lego | lego | lego_type 100, lego_set 79, lego_theme 77, lego_sealed 17, lego_complete 30, lego_manual 21, lego_pieces 2, condition 30, extras 71, negotiable 2 |
| lenses | camera | cam_type 100, cam_brand 84, cam_model 3, cam_mount 51, lens_focal 68, lens_kind 68, lens_aperture 56, cam_sensor 14, cam_tech 6, cam_shutter 0, condition 53, extras 57, negotiable 5 |
| mainboard | mainboard | mb_type 100, mb_socket 51, mb_chipset 36, mb_form 18, mb_ram 28, mb_wifi 12, mb_brand 69, condition 47, extras 56, negotiable 6 |
| monitor | monitor | mon_type 100, mon_size 69, mon_res 43, mon_hz 26, mon_panel 19, mon_curved 11, mon_hdr 3, mon_height 8, mon_brand 80, condition 49, extras 35, negotiable 4 |
| notebook | notebook | nb_type 100, nb_brand 96, nb_line 85, nb_chip 75, nb_cpu_gen 56, nb_cpu_model 61, nb_ram 76, nb_ssd 72, nb_screen 55, nb_gpu 21, nb_year 14, nb_battery 3, nb_keyboard 8, nb_os 50, nb_touch 14, condition 41, extras 65, negotiable 2 |
| pc | pc | pc_type 100, pc_gpu 32, pc_chip 58, pc_cpu_gen 41, pc_cpu_model 47, pc_ram 58, pc_storage 42, pc_os 26, pc_brand 68, condition 38, extras 40, negotiable 7 |
| pccomp | pccomp | comp_type 100, comp_gpu 12, comp_cpu 13, comp_socket 8, comp_size 4, comp_rgb 3, comp_brand 56, condition 43, extras 74, negotiable 6 |
| psu | psu | psu_type 100, psu_watt 51, psu_eff 6, psu_modular 4, psu_form 9, psu_brand 58, condition 38, extras 51, negotiable 3 |
| ram | ram | ram_type 84, ram_total 95, ram_kit 55, ram_speed 69, ram_form 67, ram_cl 27, ram_rgb 6, ram_brand 76, condition 36, extras 69, negotiable 5 |
| shoes_women | shoes | shoe_type 75, shoe_size 65, shoe_brand 51, shoe_model 5, shoe_gender 100, color 40, condition 61, extras 76, negotiable 8 |
| ski | ski | ski_type 86, ski_length 35, ski_boot 31, ski_flex 5, ski_kind 55, ski_brand 81, condition 50, extras 42, negotiable 2 |
| smartphone | smartphone | ph_type 100, ph_brand 97, ph_model 89, ph_storage 77, ph_battery 13, color 39, ph_unlocked 52, ph_5g 13, condition 85, extras 73, negotiable 4 |
| smartphone_samsung | smartphone | ph_type 100, ph_brand 100, ph_model 94, ph_storage 77, ph_battery 1, color 43, ph_unlocked 46, ph_5g 36, condition 85, extras 74, negotiable 3 |
| smartwatch | smartwatch | sw_type 100, sw_brand 83, sw_model 67, sw_size 51, sw_cellular 31, sw_battery 8, color 44, condition 61, extras 74, negotiable 5 |
| sneakers | shoes | shoe_type 62, shoe_size 62, shoe_brand 81, shoe_model 37, shoe_gender 100, color 38, condition 67, extras 70, negotiable 5 |
| sofas | furniture | fur_type 99, fur_width 28, fur_depth 25, fur_height 10, fur_bed 3, fur_material 44, fur_features 44, fur_brand 18, color 23, condition 42, extras 4, negotiable 5 |
| storage | storage | st_kind 97, st_capacity 94, st_form 55, st_iface 56, st_rpm 13, st_hours 3, st_health 1, st_brand 83, condition 43, extras 58, negotiable 5 |
| storage_ext | storage | st_kind 87, st_capacity 76, st_form 74, st_iface 49, st_rpm 1, st_hours 10, st_health 1, st_brand 65, condition 39, extras 65, negotiable 6 |
| stroller | stroller | kw_type 100, kw_brand 48, kw_model 22, kw_parts 47, color 19, condition 44, extras 36, negotiable 3 |
| tables | furniture | fur_type 98, fur_width 53, fur_depth 43, fur_height 25, fur_bed 0, fur_material 58, fur_features 20, fur_brand 11, color 23, condition 38, extras 3, negotiable 5 |
| tablet | tablet | tab_type 100, tab_brand 73, tab_model 77, tab_gen 28, tab_chip 11, tab_storage 58, tab_screen 37, tab_cellular 44, tab_bundle 46, tab_battery 3, color 36, condition 67, extras 69, negotiable 5 |
| tv | tv | tv_type 100, tv_size 47, tv_panel 21, tv_res 23, tv_smart 19, tv_hz 1, tv_brand 57, condition 46, extras 39, negotiable 2 |
| watches | watch | watch_type 100, watch_brand 56, watch_movement 41, watch_size 10, watch_material 28, watch_set 24, watch_complications 14, watch_gender 33, condition 49, extras 61, negotiable 7 |
