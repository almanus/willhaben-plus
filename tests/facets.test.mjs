// Tests for smart/facets.js — run: node tests/facets.test.mjs [--quiet] [--only=gpu,notebook]
// No dependencies. (a) unit cases for normalisation / false positives,
// (b) contract checks, (c) detectProfile, (d) fixture coverage report + perf budget.
import { createRequire } from 'module';
import { readFileSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const F = require(join(here, '..', 'smart', 'facets.js'));
const args = process.argv.slice(2);
const QUIET = args.includes('--quiet');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) pass++;
  else { fail++; failures.push(name + (detail ? '  →  ' + detail : '')); }
}
const prof = (id) => F.profiles.find((p) => p.id === id);
const L = (title, teaser = '', extra = {}) => Object.assign({ id: 'x', title, teaser, price: 1, isPrivate: true, paylivery: false, categoryIds: [] }, extra);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------------------------------------------------------- *
 * (a) unit cases: [profile, title, teaser, facet, expected]
 *     expected: value | array (exact) | {has: v} (array contains) | {not: v}
 * ---------------------------------------------------------------- */
const CASES = [
  // GPU models: spelling variants collapse to one value
  ['gpu', 'MSI GeForce RTX 3060 Ti Ventus 2X 8GB OC', '', 'gpu_model', ['RTX 3060 Ti']],
  ['gpu', 'rtx3060ti zu verkaufen', '', 'gpu_model', ['RTX 3060 Ti']],
  ['gpu', 'Nvidia 3060 TI', '', 'gpu_model', ['RTX 3060 Ti']],
  ['gpu', 'RTX 3060-TI Gaming', '', 'gpu_model', ['RTX 3060 Ti']],
  ['gpu', 'AMD RADEON RX 6650 XT Speedster', '', 'gpu_model', ['RX 6650 XT']],
  ['gpu', 'Asus rx 6600xt / 16gb ddr4 RAM 3600 MHz', '', 'gpu_model', ['RX 6600 XT']],
  ['gpu', 'Sapphire Nitro+ OC AMD RX9070XT 16GB Vram', '', 'gpu_model', ['RX 9070 XT']],
  ['gpu', 'Rx 6750xt', '', 'gpu_model', ['RX 6750 XT']],
  ['gpu', 'Grafikkarte Geforce 3080 RTX, 10 GB', '', 'gpu_model', ['RTX 3080']],
  ['gpu', 'MSI 1660 super', '', 'gpu_model', ['GTX 1660 Super']],
  ['gpu', 'HP 17" Pavilion Gaming, NVIDIA RTX1650Ti', '', 'gpu_model', ['GTX 1650 Ti']],
  ['gpu', 'Gainward Python 5070', '', 'gpu_model', ['RTX 5070']],
  ['gpu', 'RTX 4070 Ti Super Gaming X', '', 'gpu_model', ['RTX 4070 Ti Super']],
  ['gpu', 'RTX 6070 Ti Founders Edition', '', 'gpu_model', ['RTX 6070 Ti']],            // future model
  ['gpu', 'Intel Arc A770 16GB', '', 'gpu_model', ['Arc A770']],
  ['gpu', 'PNY NVIDIA Quadro P2000 - 5GB GDDR5', '', 'gpu_model', ['Quadro P2000']],
  ['gpu', 'NVIDIA Quadro RTX A3000 - 6 GB GDDR6', '', 'gpu_model', ['RTX A3000']],
  ['gpu', 'Club 3D GeForce 9800GTX Grafikkarte', '', 'gpu_model', ['GeForce 9800 GTX']],
  ['gpu', 'Sapphire Nitro R9 380X 4GB GDDR5', '', 'gpu_model', ['R9 380X']],
  ['gpu', 'Tausche RTX 5070 gegen RTX 4080 Super + Aufzahlung', '', 'gpu_model', ['RTX 5070', 'RTX 4080 Super']],
  ['gpu', 'EXSYS EX-4090 ISA Karte - 4× Serial RS232', '', 'gpu_model', null],             // not a GPU
  ['gpu', 'NVIDIA GeForce RTX 4060 PCIe 4.0, DLSS3', '', 'gpu_model', ['RTX 4060']],      // PCIe 4.0 is no GPU
  // VRAM vs system RAM
  ['gpu', 'MSI GeForce RTX 3060 Ti Ventus 2X 8GB OC', '', 'gpu_vram', '8 GB'],
  ['gpu', 'Asus rx 6600xt / 16gb ddr4 RAM 3600 MHz', '', 'gpu_vram', null],
  ['gpu', 'ASUS ROG STRIX RTX 3080 TI 12G OC', '', 'gpu_vram', '12 GB'],
  ['gpu', 'ASUS Dual GeForce RTX 5060 Ti OC, DUAL-RTX5060TI-O16G', '', 'gpu_vram', '16 GB'],
  ['gpu', 'Galaxy GeForce 6200 AGP 8x 128MB DDR', '', 'gpu_vram', '128 MB'],
  // Artikeltyp
  ['gpu', 'Grafikkarten Halter Stütze RTX3090 RTX4080 RTX4090', '', 'gpu_type', 'Zubehör'],
  ['gpu', 'Gaming PC 3080Ti i9 12900k 32gb Ram', '', 'gpu_type', 'Komplett-PC'],
  ['gpu', 'GTX 960 4gb Gainward Defective für Bastler', '', 'gpu_type', 'Defekt/Bastler'],
  ['gpu', 'MSI RTX 3070 mit Backplate und OVP', '', 'gpu_type', 'Grafikkarte'],
  ['gpu', 'Asus rtx 4060ti oc nur verpackung', '', 'gpu_type', 'Zubehör'],
  ['gpu', 'Nvidia RTX 3080 Founders Edition', '', 'gpu_brand', 'Founders Edition'],
  ['gpu', 'Sapphire Pulse Radeon RX 9070', '', 'gpu_maker', 'AMD'],
  // CPU
  ['cpu', 'Intel Core i7-12700K Prozessor', '', 'cpu_model', ['Core i7-12700K']],
  ['cpu', 'i7 12700k boxed', '', 'cpu_model', ['Core i7-12700K']],
  ['cpu', 'AMD Ryzen 7 5800X3D', '', 'cpu_model', ['Ryzen 7 5800X3D']],
  ['cpu', 'AMD Ryzen 2700X CPU', '', 'cpu_model', ['Ryzen 7 2700X']],
  ['cpu', '5800x3d tray', '', 'cpu_model', ['Ryzen 7 5800X3D']],
  ['cpu', 'Intel XEON E5-2623V4 SR2PJ 2,6 GHZ', '', 'cpu_model', ['Xeon E5-2623 v4']],
  ['cpu', 'Intel Core i5-4570 Prozessor (Sockel 1150 / Haswell)', '', 'cpu_socket', 'LGA1150'],
  ['cpu', 'AMD Ryzen 5 5600X', '', 'cpu_socket', 'AM4'],
  ['cpu', 'AMD Ryzen 7 7800X3D', '', 'cpu_socket', 'AM5'],
  ['cpu', 'Intel i5-13600KF', '', 'cpu_socket', 'LGA1700'],
  ['cpu', 'Intel i5-13600KF', '', 'cpu_gen', 'Intel 13. Gen'],
  ['cpu', 'Intel Q6600 - 4x 2,40 Ghz - 775 Socket', '', 'cpu_socket', 'LGA775'],
  ['cpu', 'Gigabyte GA-970A-UD3 + AMD Phenom II', '', 'cpu_type', 'Bundle (CPU + Board)'],
  ['cpu', 'Siemens Simatic Panel Touch- TP117A', '', 'cpu_type', 'Elektronik/Sonstiges'],
  // RAM
  ['ram', 'G. SKILL RIPJAWS V DDR4-2400 16GB (2x8GB) DIMM', '', 'ram_total', '16 GB'],
  ['ram', 'G. SKILL RIPJAWS V DDR4-2400 16GB (2x8GB) DIMM', '', 'ram_kit', '2× 8 GB'],
  ['ram', 'G. SKILL RIPJAWS V DDR4-2400 16GB (2x8GB) DIMM', '', 'ram_speed', '2400 MHz'],
  ['ram', 'Kingston Fury Beast RGB DDR5 RAM 6000 MT/ s 32gb CL 30-36-36', '', 'ram_speed', '6000 MHz'],
  ['ram', 'Kingston Fury Beast RGB DDR5 RAM 6000 MT/ s 32gb CL 30-36-36', '', 'ram_cl', 'CL30'],
  ['ram', '32GB Ram Samsung 2x16GB DDR4 PC4-2666V', '', 'ram_speed', '2666 MHz'],
  ['ram', 'Samsung 8GB PC3-12800', '', 'ram_speed', '1600 MHz'],
  ['ram', 'Samsung 8GB PC3-12800', '', 'ram_type', 'DDR3'],
  ['ram', 'Ramaxel 16 GB DDR4 2666 MHz SODIMM', '', 'ram_form', 'SO-DIMM (Laptop)'],
  ['ram', 'Kingston 16GB 1Rx4 PC4-2400T-R DDR4 REG ECC', '', 'ram_form', 'Server (ECC/REG)'],
  // Storage
  ['storage', 'Samsung SSD 980 Pro with Heatsink / PCIe 4.0 NVMe M.2 SSD / 1TB / 7000 MB/s', '', 'st_kind', 'SSD (NVMe)'],
  ['storage', 'Samsung SSD 980 Pro with Heatsink / PCIe 4.0 NVMe M.2 SSD / 1TB / 7000 MB/s', '', 'st_capacity', '1 TB'],
  ['storage', 'Samsung SSD 980 Pro with Heatsink / PCIe 4.0 NVMe M.2 SSD / 1TB / 7000 MB/s', '', 'st_iface', 'PCIe 4.0'],
  ['storage', 'Samsung PM1643 1,92TB SSD SAS 12Gb/ s', '', 'st_capacity', '1,92 TB'],
  ['storage', 'RED WD10EFRX 1TB 5400U/ min 64MB SATA III 3.5\' Zoll', '', 'st_kind', 'HDD'],
  ['storage', 'RED WD10EFRX 1TB 5400U/ min 64MB SATA III 3.5\' Zoll', '', 'st_capacity', '1 TB'],
  ['storage', 'Festplatte 1tb', '', 'st_capacity', '1 TB'],
  ['storage', 'Festplatte 1000GB', '', 'st_capacity', '1 TB'],
  ['storage', '2x Seagate Exos X X16 10TB - 33x gestartet / 45791h', '', 'st_hours', 45791],
  // Mainboard / PSU / monitor
  ['mainboard', 'Reserviert! Gigabyte B550M DS3H AM4 Mainboard mATX DDR4', '', 'mb_chipset', 'B550'],
  ['mainboard', 'Reserviert! Gigabyte B550M DS3H AM4 Mainboard mATX DDR4', '', 'mb_form', 'Micro-ATX'],
  ['mainboard', 'ASUS P8H77-M Pro', '', 'mb_chipset', 'H77'],
  ['mainboard', 'MSI Z790 Tomahawk', '', 'mb_socket', 'LGA1700'],
  ['mainboard', 'Arduino UNO R3 Original', '', 'mb_type', 'Mikrocontroller/Elektronik'],
  ['mainboard', 'MSI Z97 Gaming 5 mit CPU i4790k und 16GB DDR3 Ram', '', 'mb_type', 'Bundle (Board + CPU/RAM)'],
  ['psu', 'Corsair RM650 PSU', '', 'psu_watt', '650 W'],
  ['psu', 'Corsair RM650 PSU', '', 'psu_type', 'PC-Netzteil (ATX/SFX)'],
  ['psu', 'DELL 65W original Laptop-Netzteil', '', 'psu_type', 'Laptop-Netzteil/Ladegerät'],
  ['psu', 'Thermaltake Smart RGB 600W ATX Netzteil 80 Plus Gold', '', 'psu_eff', '80+ Gold'],
  ['psu', 'Lenovo ThinkPad USB-C Dock Gen2', '', 'psu_type', 'Dockingstation'],
  ['monitor', 'AOC Gaming Monitor 27 zoll 240Hz', '', 'mon_size', 27],
  ['monitor', 'AOC Gaming Monitor 27 zoll 240Hz', '', 'mon_hz', '240 Hz'],
  ['monitor', 'Dell UltraSharp U2415 - 24,1 Zoll IPS-Monitor - 1920 x 1200', '', 'mon_res', 'WUXGA (1920×1200)'],
  ['monitor', 'Dell UltraSharp U2415 - 24,1 Zoll IPS-Monitor - 1920 x 1200', '', 'mon_panel', 'IPS'],
  ['monitor', 'MSI Optix MAG274QRFDE-QD Standfuß', '', 'mon_type', 'Zubehör'],
  // Notebooks
  ['notebook', 'Apple MacBook Pro 16" M1 Max | 32 GB RAM | 1 TB SSD', '', 'nb_chip', 'Apple M1 Max'],
  ['notebook', 'MacBook Air M2 Pro 2023', '', 'nb_chip', 'Apple M2 Pro'],
  ['notebook', 'Lenovo ThinkPad mit M.2 SSD', '', 'nb_chip', null],                            // M.2 is no Apple chip
  ['notebook', 'Apple MacBook Air M1 (2020) - 8 GB RAM / 256 GB SSD - Akku 92 %', '', 'nb_year', 2020],
  ['notebook', 'Apple MacBook Air M1 (2020) - 8 GB RAM / 256 GB SSD - Akku 92 %', '', 'nb_battery', 92],
  ['notebook', 'Apple MacBook Air M1 (2020) - 8 GB RAM / 256 GB SSD - Akku 92 %', '', 'nb_ram', '8 GB'],
  ['notebook', 'Apple MacBook Air M1 (2020) - 8 GB RAM / 256 GB SSD - Akku 92 %', '', 'nb_ssd', '256 GB'],
  ['notebook', 'MacBook Pro 14 M3 Pro 18/512GB', '', 'nb_ram', '18 GB'],
  ['notebook', 'MacBook Pro 14 M3 Pro 18/512GB', '', 'nb_ssd', '512 GB'],
  ['notebook', 'HP EliteBook 850 G8 / 15" / Intel i7-1185G7 / 256GB SSD / 16 GB RAM', '', 'nb_cpu_gen', 'Intel 11. Gen'],
  ['notebook', 'Lenovo Yoga Pro 9i Aura Edition - Ultra 9 / RTX 5060 / 32 GB RAM', '', 'nb_chip', 'Core Ultra 9'],
  ['notebook', 'HP 17 Zoll Gaming Laptop, i5-10300H, 16GB RAM, NVIDIA RTX1650Ti, 512GB', '', 'nb_gpu', 'GTX 1650 Ti'],
  ['notebook', 'HP 17 Zoll Gaming Laptop, i5-10300H, 16GB RAM', '', 'nb_screen', 17],
  ['notebook', 'Dell Precision 3581 QWERTY / 15"', '', 'nb_keyboard', 'Englisch (QWERTY)'],
  ['notebook', 'SONY Ladegerät für Laptop', '', 'nb_type', 'Zubehör/Ersatzteil'],
  ['notebook', 'Asus ROG Zephyrus G14 Ryzen 9 7940HS', '', 'nb_cpu_model', 'Ryzen 9 7940HS'],
  ['pc', 'Gaming PC | i7-14700F | RTX 3070 Ti | 32GB DDR5 | Win 11', '', 'pc_gpu', ['RTX 3070 Ti']],
  ['pc', 'Gaming PC | i7-14700F | RTX 3070 Ti | 32GB DDR5 | Win 11', '', 'pc_type', 'Gaming-PC'],
  ['pc', 'Gaming PC | i7-14700F | RTX 3070 Ti | 32GB DDR5 | Win 11', '', 'pc_ram', '32 GB'],
  ['pc', 'Mac Mini - M6 Chip', '', 'pc_chip', 'Apple M6'],                                  // future chip
  ['pc', 'HP EliteDesk 800 G4 Tiny / Intel i5-8500', '', 'pc_type', 'Mini-PC'],
  ['pc', 'Gaming Tastatur HE 30', '', 'pc_type', 'Zubehör'],
  // Phones
  ['smartphone', 'Apple IPhone 16Pro MAX / 256 GB / EU', '', 'ph_model', ['iPhone 16 Pro Max']],
  ['smartphone', 'iPhone 19 Pro 512GB', '', 'ph_model', ['iPhone 19 Pro']],                   // future
  ['smartphone', 'iphone13pro 128gb', '', 'ph_model', ['iPhone 13 Pro']],
  ['smartphone', 'iPhone SE 2020 64GB', '', 'ph_model', ['iPhone SE (2. Gen)']],
  ['smartphone', 'Samsung Galaxy S24 Ultra 512GB', '', 'ph_model', ['Galaxy S24 Ultra']],
  ['smartphone', 'Samsung S23+ 256GB', '', 'ph_model', ['Galaxy S23+']],
  ['smartphone', 'Samsung Galaxy Z Fold 5', '', 'ph_model', ['Galaxy Z Fold 5']],
  ['smartphone', 'Google Pixel 9a', '', 'ph_model', ['Pixel 9a']],
  ['smartphone', 'Redmi Note 13 Pro+ 5G', '', 'ph_model', ['Redmi Note 13 Pro+']],
  ['smartphone', 'Samsung Galaxy S24 - 256GB / 8 GB', '', 'ph_storage', '256 GB'],
  ['smartphone', 'Galaxy A55 8/256GB', '', 'ph_storage', '256 GB'],
  ['smartphone', 'IPhone 18 Pro / 100% Batteriekapazität / 256GB', '', 'ph_battery', 100],
  ['smartphone', 'iPhone 14 Pro, Akku 87%, 128GB', '', 'ph_battery', 87],
  ['smartphone', 'iPhone 13 Hülle', '', 'ph_type', 'Zubehör'],
  ['smartphone', 'iPhone 13 mit Hülle und Panzerglas', '', 'ph_type', 'Smartphone'],
  ['smartphone', 'Display für iPhone 12 Pro', '', 'ph_type', 'Ersatzteil'],
  ['smartphone', 'iPhone 17 Pro Max 256GB, Cosmic Orange', '', 'color', 'Orange'],
  ['smartphone', '!!!!BLACK FRIDAY ANGEBOT!!!! iPhone 16 128GB Weiß', '', 'color', 'Weiß'],     // "black" friday is no colour
  ['tablet', 'Apple iPad Air 4. Generation, Wifi+ Cellular, 64GB', '', 'tab_gen', '4. Gen'],
  ['tablet', 'iPad Pro 12.9 6th Generation 256GB', '', 'tab_model', ['iPad Pro 12,9"']],
  ['tablet', 'iPad Air M3 256GB + Magic Keyboard + Apple Pencil', '', 'tab_chip', 'M3'],
  ['tablet', 'iPad Air M3 256GB + Magic Keyboard + Apple Pencil', '', 'tab_type', 'Tablet'],
  ['tablet', 'Samsung Galaxy Tab S9 FE / 256Gb / 8Gb Ram', '', 'tab_model', ['Galaxy Tab S9 FE']],
  ['smartwatch', 'Apple Watch Series 9 45mm GPS + Cellular', '', 'sw_model', ['Apple Watch Series 9']],
  ['smartwatch', 'Apple Watch Series 9 45mm GPS + Cellular', '', 'sw_size', '45 mm'],
  ['smartwatch', 'Apple Watch Ultra 2', '', 'sw_model', ['Apple Watch Ultra 2']],
  ['smartwatch', 'Garmin Fenix 7 Pro Solar', '', 'sw_model', ['Garmin Fenix 7 Pro']],
  ['smartwatch', 'Apple Watch Armband 45mm Leder', '', 'sw_type', 'Zubehör (Armband etc.)'],
  // Consoles / games
  ['console', 'PlayStation 5 Slim Digital Edition + GTA', '', 'con_model', 'PS5 Slim Digital'],
  ['console', 'Ps5 slim', '', 'con_platform', ['PlayStation 5']],
  ['console', 'PS5 Pro mit Disc-Laufwerk', '', 'con_model', 'PS5 Pro Disc'],
  ['console', 'Nintendo Switch Oled Weiss', '', 'con_model', 'Switch OLED'],
  ['console', 'Nintendo Switch 2 Konsole inkl. Spiel Mario Kart NEU', '', 'con_model', 'Switch 2'],
  ['console', 'X-BOX Series S (reserviert)', '', 'con_platform', ['Xbox Series S']],
  ['console', 'Nintendo switch 1 controller', '', 'con_type', 'Controller'],
  ['console', 'PLAYSTATION 4 SLIM 500GB+CONTROLLER+1SPIEL', '', 'con_type', 'Konsole'],
  ['console', 'PLAYSTATION 4 SLIM 500GB+CONTROLLER+1SPIEL', '', 'con_storage', '500 GB'],
  ['console', 'Shadow of the Colossus Playstation 2 Spiel', '', 'con_type', 'Spiel'],
  ['console', 'Wir reparieren alle Ihre Spielkonsolen und Controller.', '', 'con_type', 'Reparatur/Service'],
  ['games', 'FIFA 23 PS4', '', 'game_platform', ['PlayStation 4']],
  ['games', 'FIFA 23 PS4', '', 'game_franchise', ['FIFA / EA FC']],
  ['games', 'Konvolut 15 Switch Spiele', '', 'game_type', 'Sammlung/Konvolut'],
  // Cameras / audio / TV
  ['camera', 'Sony A7 III Body 12.000 Auslösungen', '', 'cam_model', ['Sony A7 III']],
  ['camera', 'Sony A7 III Body 12.000 Auslösungen', '', 'cam_shutter', 12000],
  ['camera', 'Sony A7 III Body 12.000 Auslösungen', '', 'cam_mount', 'Sony E/FE'],
  ['camera', 'Canon EOS R6 Mark II + RF 24-105mm F4 L', '', 'cam_type', 'Kamera + Objektiv'],
  ['camera', 'Canon EOS 5D Mk4', '', 'cam_model', ['Canon EOS 5D Mark IV']],
  ['camera', 'Sigma 18-35mm f/1.8 Art Canon EF', '', 'lens_focal', '18-35 mm'],
  ['camera', 'Sigma 18-35mm f/1.8 Art Canon EF', '', 'lens_aperture', 'f/1,8'],
  ['camera', 'Sigma 18-35mm f/1.8 Art Canon EF', '', 'cam_type', 'Objektiv'],
  ['camera', 'Hoya UV Filter 77mm', '', 'lens_focal', null],                                   // filter thread is no focal length
  ['camera', 'Nikon Z6 II Body', '', 'cam_mount', 'Nikon Z'],
  ['camera', 'Fujifilm X-T4 mit XF 16-80', '', 'cam_sensor', 'APS-C'],
  ['headphones', 'Apple AirPods Pro (2. Generation)', '', 'hp_model', ['AirPods Pro 2']],
  ['headphones', 'Sony WH-1000XM4 schwarz', '', 'hp_type', 'Over-Ear'],
  ['headphones', 'Sony WF-1000XM5', '', 'hp_type', 'True Wireless (In-Ear)'],
  ['headphones', 'Bose QC Ultra Earbuds', '', 'hp_type', 'True Wireless (In-Ear)'],
  ['tv', 'Samsung QE55Q80T QLED 4K', '', 'tv_size', 55],
  ['tv', 'LG OLED65C1 Smart TV', '', 'tv_panel', 'OLED'],
  ['tv', 'Philips 55PUS7303 Ambilight', '', 'tv_size', 55],
  ['tv', 'Fernseher 139 cm Bildschirmdiagonale', '', 'tv_size', 55],
  ['tv', 'Samsung Fernbedienung', '', 'tv_type', 'Zubehör/Ersatzteil'],
  // Bikes / ski
  ['bike', 'Focus Jam² 6.7 29" 625WH Bosch M/42', '', 'bike_frame_cm', 42],
  ['bike', 'Focus Jam² 6.7 29" 625WH Bosch M/42', '', 'bike_frame_size', 'M'],
  ['bike', 'Focus Jam² 6.7 29" 625WH Bosch M/42', '', 'bike_wheel', '29"'],
  ['bike', 'Focus Jam² 6.7 29" 625WH Bosch M/42', '', 'bike_battery', 625],
  ['bike', 'Focus Jam² 6.7 29" 625WH Bosch M/42', '', 'bike_motor', 'Bosch'],
  ['bike', 'Focus Jam² 6.7 29" 625WH Bosch M/42', '', 'bike_ebike', true],
  ['bike', 'Scott Scale 970 Hardtail 27,5 Zoll Rahmen L', '', 'bike_wheel', '27,5"'],
  ['bike', 'Scott Scale 970 Hardtail 27,5 Zoll Rahmen L', '', 'bike_frame_size', 'L'],
  ['bike', 'Specialized Aethos Pro Di2 56cm', '', 'bike_type', 'Rennrad'],
  ['bike', 'Specialized Aethos Pro Di2 56cm', '', 'bike_frame_cm', 56],
  ['bike', 'Kinderfahrrad Kubike 14 zoll', '', 'bike_type', 'Kinderrad'],
  ['bike', 'Rennrad 700c Shimano 105', '', 'bike_groupset', 'Shimano 105'],
  ['bike', 'Rennrad 700c Shimano 105', '', 'bike_ebike', false],
  ['ski', 'Head Raptor 60 Skischuhe Gr. 25.0/25.5', '', 'ski_type', 'Skischuhe'],
  ['ski', 'Kinderschi 120cm', '', 'ski_length', 120],
  ['ski', 'Schi 1,4 m', '', 'ski_length', 140],
  ['ski', 'Skistöcke 110cm', '', 'ski_length', null],
  // Fashion / shoes
  ['fashion', 'Zara Kleid schwarz Gr. M', '', 'fa_size', ['M']],
  ['fashion', 'Zara Kleid schwarz Gr. M', '', 'fa_type', 'Kleid'],
  ['fashion', 'Levi\'s 501 Jeans W32 L34', '', 'fa_size', ['W32/L34']],
  ['fashion', 'Mädchen Jacke Gr. 110/116', '', 'fa_size', ['110', '116']],
  ['fashion', 'Pullover S/M grau', '', 'fa_size', ['S', 'M']],
  ['fashion', 'Dirndl Größe 38', 'Marke: Lena Hoschek, kaum getragen', 'fa_brand', 'Lena Hoschek'],   // pattern fallback
  ['shoes', 'Adidas Samba OG 42 2/3', '', 'shoe_size', ['42 ⅔']],
  ['shoes', 'Nike Air Jordan 1 Retro High OG Gr. 44,5', '', 'shoe_size', ['44,5']],
  ['shoes', 'Nike Air Max 90 Gr. 43', '', 'shoe_size', ['43']],                                 // 90 is a model, not a size
  ['shoes', 'Nike Air Max 90 US 10', '', 'shoe_size', ['US 10']],
  ['shoes', 'New Balance 550 weiß 43', '', 'shoe_model', ['New Balance 550']],
  // LEGO / watches / stroller / instruments / furniture
  ['lego', 'LEGO Star Wars 75192 Millennium Falcon neu OVP versiegelt', '', 'lego_set', ['75192']],
  ['lego', 'LEGO Star Wars 75192 Millennium Falcon neu OVP versiegelt', '', 'lego_sealed', true],
  ['lego', 'Lego Technic 42115 Lamborghini 3.696 Teile', '', 'lego_pieces', 3696],
  ['lego', 'Lego City Polizei 2019', '', 'lego_set', null],                                   // year, not a set
  ['lego', 'Lego Technic 42115 Lamborghini vollständig mit Anleitung', '', 'lego_type', 'Set'],
  ['lego', 'Mould King kompatibel Porsche', '', 'lego_type', 'Fremdmarke/kompatibel'],
  ['watch', 'Rolex Submariner Date 41mm Full Set', '', 'watch_set', ['Full Set']],
  ['watch', 'Seiko 5 Automatik Herrenuhr Edelstahl', '', 'watch_movement', 'Automatik'],
  ['watch', 'Omega Speedmaster Professional Chronograph 42 mm', '', 'watch_size', 42],
  ['stroller', 'Bugaboo Fox 3 Kombikinderwagen mit Babywanne', '', 'kw_model', 'Bugaboo Fox 3'],
  ['stroller', 'Cybex Priam Fußsack', '', 'kw_type', 'Zubehör'],
  ['instrument', 'Fender Stratocaster American Pro Linkshänder', '', 'inst_type', 'E-Gitarre'],
  ['instrument', 'Yamaha C40 Konzertgitarre 3/4', '', 'inst_size', '3/4'],
  ['instrument', 'Yamaha P-125 Digitalpiano 88 Tasten', '', 'inst_keys', '88 Tasten'],
  ['furniture', 'Esstisch Eiche massiv 180x90 cm ausziehbar', '', 'fur_width', 180],
  ['furniture', 'Esstisch Eiche massiv 180x90 cm ausziehbar', '', 'fur_material', { has: 'Eiche' }],
  ['furniture', 'Boxspringbett 180x200 mit Bettkasten', '', 'fur_bed', '180×200'],
  // COMMON facets (any profile)
  ['generic', 'Suche iPhone 13', '', 'ad_type', 'Suche'],
  ['generic', 'Tausche PS5 gegen Xbox', '', 'ad_type', 'Tausch'],
  ['generic', 'iPhone 13 – Tausch möglich', '', 'ad_type', 'Biete'],
  ['generic', 'Wir reparieren alle Ihre Spielkonsolen', '', 'ad_type', 'Dienstleistung'],
  ['generic', 'RTX 3080 defekt', '', 'condition', 'Defekt/Bastler'],
  ['generic', 'RTX 3080 nicht defekt, läuft', '', 'condition', null],
  ['generic', 'iPhone 13 wie neu', '', 'condition', 'Neuwertig'],
  ['generic', 'PS5 neu & OVP', '', 'condition', 'Neu/OVP'],
  ['generic', 'Neupreis 500 Euro, Monitor', 'Gebrauchsspuren vorhanden', 'condition', 'Gebraucht'],
  ['generic', 'Grafikkarte', 'Mit OVP und Rechnung. Versand möglich.', 'extras', ['OVP', 'Rechnung', 'Versand möglich']],
  ['generic', 'Grafikkarte', 'Privatverkauf, keine Garantie und Rücknahme.', 'extras', null],
  ['generic', 'Grafikkarte', 'Noch 2 Jahre Herstellergarantie', 'extras', ['Garantie']],
  ['generic', 'Grafikkarte', 'Kein Versand, nur Abholung', 'extras', null],
  ['generic', 'Monitor VB', '', 'negotiable', true],
  ['generic', 'Monitor', 'Preis ist fix', 'negotiable', false],
  ['generic', 'Monitor', '', 'seller', 'Privat'],
];
for (const [pid, title, teaser, facet, exp] of CASES) {
  const p = prof(pid);
  if (!p) { check(`profile ${pid} exists`, false); continue; }
  const got = F.extract(p, L(title, teaser))[facet];
  let ok;
  if (exp && typeof exp === 'object' && !Array.isArray(exp) && 'has' in exp) ok = Array.isArray(got) && got.includes(exp.has);
  else ok = eq(got === undefined ? '__missing__' : got, exp);
  check(`[${pid}] ${facet} ← "${title}${teaser ? ' | ' + teaser : ''}"`, ok, `got ${JSON.stringify(got)}, want ${JSON.stringify(exp)}`);
}

/* ---------------------------------------------------------------- *
 * (b) contract checks
 * ---------------------------------------------------------------- */
check('profiles is array', Array.isArray(F.profiles) && F.profiles.length >= 25, String(F.profiles.length));
check('generic profile exists', !!prof('generic'));
const pids = new Set();
for (const p of F.profiles) {
  check(`profile ${p.id} unique id`, !pids.has(p.id)); pids.add(p.id);
  check(`profile ${p.id} has label/match/facets`, typeof p.label === 'string' && p.match && Array.isArray(p.facets));
  const fs = F.facetsFor(p);
  const ids = new Set();
  for (const f of fs) {
    check(`${p.id}.${f.id} unique`, !ids.has(f.id)); ids.add(f.id);
    check(`${p.id}.${f.id} shape`, typeof f.label === 'string' && ['enum', 'range', 'bool'].includes(f.type) && typeof f.extract === 'function');
  }
  const prim = p.facets.filter((f) => f.primary).length;
  if (p.id !== 'generic') check(`${p.id} has 2–4 primary facets`, prim >= 1 && prim <= 4, String(prim));
  for (const weird of [{}, { title: null }, { title: 123, teaser: {} }, { text: 'RTX 3080\nVB' }, L('')]) {
    let ok = true;
    try { F.extract(p, weird); } catch (e) { ok = false; }
    check(`${p.id} extract never throws`, ok);
  }
}
check('facetsFor(null) works', Array.isArray(F.facetsFor(null)));
check('extract(p, null) is {}', eq(F.extract(prof('gpu'), null), {}));

/* ---------------------------------------------------------------- *
 * (c) detectProfile
 * ---------------------------------------------------------------- */
const DETECT = [
  [{ categoryIds: [5824, 5878, 5882] }, 'gpu'],
  [{ categoryIds: [5824, 5878] }, 'pccomp'],
  [{ categoryIds: [5824, 5878], keyword: 'rtx 4070' }, 'gpu'],
  [{ categoryIds: [], categoryNames: ['Computer / Software', 'PC-Komponenten', 'Grafikkarten'] }, 'gpu'],
  [{ categoryIds: [2691, 2771] }, 'smartwatch'],
  [{ categoryIds: [2409, 2650, 2653] }, 'smartwatch'],
  [{ categoryIds: [2409, 2650, 2651] }, 'watch'],
  [{ categoryIds: [4390, 4525, 4552, 4556] }, 'bike'],
  [{ keyword: 'macbook pro m3' }, 'notebook'],
  [{ keyword: 'iphone display' }, 'smartphone'],
  [{ keyword: 'ps5 spiel' }, 'games'],
  [{ keyword: 'ps5' }, 'console'],
  [{ keyword: 'e-bike' }, 'bike'],
  [{ keyword: 'gaming pc 16gb ram' }, 'pc'],
  [{ keyword: 'blumentopf' }, 'generic'],
  [{}, 'generic'],
  [null, 'generic'],
  [{ categoryIds: 'garbage', categoryNames: 7 }, 'generic'],
];
for (const [ctx, want] of DETECT) {
  let got;
  try { got = F.detectProfile(ctx).id; } catch (e) { got = 'THROW ' + e.message; }
  check(`detectProfile(${JSON.stringify(ctx)})`, got === want, `got ${got}, want ${want}`);
}
// majority vote over sample listings
check('detectProfile majority vote', F.detectProfile({ keyword: 'zzz' }, Array.from({ length: 10 }, () => ({ categoryIds: [6808, 6875, 6887] }))).id === 'tv');

/* ---------------------------------------------------------------- *
 * (d) fixtures: coverage + top values + perf
 * ---------------------------------------------------------------- */
const FIX = join(here, 'fixtures');
const EXPECT = {   // fixture -> profile detectProfile must choose
  gpu: 'gpu', cpu: 'cpu', ram: 'ram', mainboard: 'mainboard', psu: 'psu', storage: 'storage', storage_ext: 'storage', pccomp: 'pccomp', monitor: 'monitor',
  notebook: 'notebook', pc: 'pc', tablet: 'tablet', smartphone: 'smartphone', smartphone_samsung: 'smartphone', smartwatch: 'smartwatch',
  console: 'console', games: 'games', camera: 'camera', camera_dslr: 'camera', lenses: 'camera', headphones: 'headphones', tv: 'tv',
  bike: 'bike', ebike: 'bike', ski: 'ski', fashion_women: 'fashion', fashion_men: 'fashion', shoes_women: 'shoes', sneakers: 'shoes',
  lego: 'lego', watches: 'watch', stroller: 'stroller', instruments: 'instrument', keys: 'instrument', sofas: 'furniture', tables: 'furniture',
  kw_grafikkarte: 'gpu', kw_macbook: 'notebook', kw_iphone: 'smartphone', kw_ps5: 'console', kw_rtx4070: 'gpu', kw_ebike: 'bike',
};
const files = readdirSync(FIX).filter((f) => f.endsWith('.json')).sort();
let totalMs = 0, totalListings = 0;
const coverage = {};
for (const file of files) {
  const name = file.replace(/\.json$/, '');
  const fx = JSON.parse(readFileSync(join(FIX, file), 'utf8'));
  const m = fx.meta;
  const ctx = { categoryIds: m.leafCategoryId ? [m.leafCategoryId] : [], categoryNames: m.categoryNames || [], keyword: m.keyword || '' };
  const p = F.detectProfile(ctx, fx.listings);
  if (EXPECT[name]) check(`fixture ${name} → profile ${EXPECT[name]}`, p.id === EXPECT[name], `got ${p.id}`);
  if (ONLY.length && !ONLY.includes(p.id) && !ONLY.includes(name)) continue;
  const facets = F.facetsFor(p);
  const t0 = process.hrtime.bigint();
  const rows = fx.listings.map((l) => F.extract(p, Object.assign({}, l, { text: l.title + '\n' + l.teaser })));
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  totalMs += ms; totalListings += rows.length;
  const cov = {};
  if (!QUIET) console.log(`\n=== ${name}  (profile ${p.id}, ${rows.length} listings, ${(ms / rows.length).toFixed(3)} ms/listing)`);
  for (const f of facets) {
    const vals = rows.map((r) => r[f.id]);
    const nn = vals.filter((v) => v != null);
    cov[f.id] = Math.round((nn.length / rows.length) * 100);
    // type checks on real data
    for (const v of nn) {
      const okType = f.type === 'range' ? typeof v === 'number' && isFinite(v)
        : f.type === 'bool' ? typeof v === 'boolean'
          : f.multi ? Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string' && s.length > 0)
            : typeof v === 'string' && v.length > 0;
      if (!okType) { check(`${name}.${f.id} value type`, false, JSON.stringify(v)); break; }
    }
    if (QUIET) continue;
    const counts = new Map();
    for (const v of nn) for (const x of (Array.isArray(v) ? v : [v])) counts.set(String(x), (counts.get(String(x)) || 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, c]) => `${k} (${c})`).join(', ');
    console.log(`  ${String(cov[f.id]).padStart(3)}%  ${f.id.padEnd(18)} ${top}`);
  }
  coverage[name] = { profile: p.id, cov };
}
const perListing = totalMs / Math.max(1, totalListings);
check(`perf: < 1 ms per listing (got ${perListing.toFixed(3)} ms)`, perListing < 1);
// a few coverage floors on real data (guards against regressions)
const FLOORS = [['gpu', 'gpu_model', 70], ['gpu', 'gpu_type', 100], ['notebook', 'nb_chip', 50], ['smartphone', 'ph_model', 60], ['console', 'con_platform', 70],
  ['bike', 'bike_type', 60], ['sneakers', 'shoe_size', 40], ['lego', 'lego_theme', 30], ['ram', 'ram_type', 60], ['psu', 'psu_type', 100]];
for (const [fx, facet, min] of FLOORS) if (coverage[fx]) check(`coverage ${fx}.${facet} ≥ ${min}%`, coverage[fx].cov[facet] >= min, `${coverage[fx].cov[facet]}%`);

console.log(`\nperf: ${totalListings} listings in ${totalMs.toFixed(0)} ms → ${perListing.toFixed(3)} ms/listing (all facets of the profile)`);
if (args.includes('--coverage-md')) {
  console.log('\n| Fixture | Profil | Abdeckung je Facette (% Anzeigen mit Wert) |\n|---|---|---|');
  for (const [k, v] of Object.entries(coverage)) console.log(`| ${k} | ${v.profile} | ${Object.entries(v.cov).filter(([id]) => !['ad_type', 'seller', 'paylivery'].includes(id)).map(([id, c]) => `${id} ${c}`).join(', ')} |`);
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('\nFAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
