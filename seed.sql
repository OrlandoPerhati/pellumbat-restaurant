-- Starting menu for a fresh database. Run it after the migrations (npm run db:seed:local / :remote).
-- INSERT OR IGNORE: re-running it never overwrites prices or availability that staff changed in the admin.

-- Event menu (food categories). Final dishes and prices are confirmed with each couple or family.
INSERT OR IGNORE INTO menu_items (id, category, subcategory, name, description, price, tags, available, position) VALUES
  ('menu-eventesh',         'small', '', 'Menu për evente',           'Opsione ushqimi për dasma, fejesa, ditëlindje dhe festa familjare. Detajet konfirmohen nga stafi.', 'Sipas kërkesës', 'Evente, Familjare',  1, 1),
  ('antipasta-festive',     'small', '', 'Antipasta festive',         'Pjata të kombinuara për fillimin e darkës, të përshtatura sipas llojit të eventit.',                'Sipas kërkesës', 'Dasma, Fejesa',      1, 2),
  ('pjata-kryesore-eventi', 'mains', '', 'Pjata kryesore për evente', 'Menu kryesore për grupe, dasma dhe festa private. Çmimet finale konfirmohen në takim.',             'Sipas kërkesës', 'Grupe, Me rezervim', 1, 3);

-- Bar menu, grouped by sub-category. Positions 100+ keep the bar after the event menu.

-- Kafeteri
INSERT OR IGNORE INTO menu_items (id, category, subcategory, name, description, price, tags, available, position) VALUES
  ('caj-bustin',      'drinks', 'Kafeteri', 'Çaj bustin',      '', '70 L',  '', 1, 100),
  ('caj-limon',       'drinks', 'Kafeteri', 'Çaj Limon',       '', '70 L',  '', 1, 101),
  ('cokollate',       'drinks', 'Kafeteri', 'Çokollatë',       '', '150 L', '', 1, 102),
  ('decafionato',     'drinks', 'Kafeteri', 'Decafionato',     '', '100 L', '', 1, 103),
  ('kafe',            'drinks', 'Kafeteri', 'Kafe',            '', '60 L',  '', 1, 104),
  ('kafe-kapucino',   'drinks', 'Kafeteri', 'Kafe Kapuçino',   '', '100 L', '', 1, 105),
  ('kafe-late',       'drinks', 'Kafeteri', 'Kafe Late',       '', '160 L', '', 1, 106),
  ('kafe-turke',      'drinks', 'Kafeteri', 'Kafe Turke',      '', '60 L',  '', 1, 107),
  ('kakao',           'drinks', 'Kafeteri', 'Kakao',           '', '150 L', '', 1, 108),
  ('kakao-e-vogel',   'drinks', 'Kafeteri', 'Kakao e vogël',   '', '60 L',  '', 1, 109),
  ('kapucino',        'drinks', 'Kafeteri', 'Kapuçino',        '', '150 L', '', 1, 110),
  ('koreto',          'drinks', 'Kafeteri', 'Koreto',          '', '150 L', '', 1, 111),
  ('makiato',         'drinks', 'Kafeteri', 'Makiato',         '', '70 L',  '', 1, 112),
  ('qumesht',         'drinks', 'Kafeteri', 'Qumësht',         '', '100 L', '', 1, 113),
  ('salep',           'drinks', 'Kafeteri', 'Salep',           '', '150 L', '', 1, 114),
  ('salep-i-vogel',   'drinks', 'Kafeteri', 'Salep i vogël',   '', '60 L',  '', 1, 115),
  ('uje-me-gaz-glin', 'drinks', 'Kafeteri', 'Ujë me gaz Glin', '', '60 L',  '', 1, 116),
  ('uje-vitamin',     'drinks', 'Kafeteri', 'Ujë Vitamin',     '', '130 L', '', 1, 117),
  ('uji-lajthiza',    'drinks', 'Kafeteri', 'Uji Lajthiza',    '', '60 L',  '', 1, 118),
  ('uji-selita',      'drinks', 'Kafeteri', 'Uji Selita',      '', '60 L',  '', 1, 119);

-- Freskuese
INSERT OR IGNORE INTO menu_items (id, category, subcategory, name, description, price, tags, available, position) VALUES
  ('bitter',                       'drinks', 'Freskuese', 'Bitter',             '', '80 L',  '', 1, 120),
  ('bravo',                        'drinks', 'Freskuese', 'Bravo',              '', '150 L', '', 1, 121),
  ('caj-i-ftohte',                 'drinks', 'Freskuese', 'Çaj i ftohtë',       '', '150 L', '', 1, 122),
  ('coca-cola',                    'drinks', 'Freskuese', 'Coca-Cola',          '', '150 L', '', 1, 123),
  ('dhalle',                       'drinks', 'Freskuese', 'Dhallë',             '', '60 L',  '', 1, 124),
  ('fanta',                        'drinks', 'Freskuese', 'Fanta',              '', '150 L', '', 1, 125),
  ('freskuese',                    'drinks', 'Freskuese', 'Freskuese',          '', '150 L', '', 1, 126),
  ('glina-tonik',                  'drinks', 'Freskuese', 'Glina Tonik',        '', '150 L', '', 1, 127),
  ('glina-vitamin',                'drinks', 'Freskuese', 'Glina Vitamin',      '', '130 L', '', 1, 128),
  ('golden-eagle',                 'drinks', 'Freskuese', 'Golden Eagle',       '', '150 L', '', 1, 129),
  ('heineken-pa-alkool-freskuese', 'drinks', 'Freskuese', 'Heineken pa alkool', '', '250 L', '', 1, 130),
  ('ivi-kanace',                   'drinks', 'Freskuese', 'Ivi kanaçe',         '', '150 L', '', 1, 131),
  ('lemon-soda',                   'drinks', 'Freskuese', 'Lemon Soda',         '', '150 L', '', 1, 132),
  ('leng-i-shtrydhur',             'drinks', 'Freskuese', 'Lëng i shtrydhur',   '', '180 L', '', 1, 133),
  ('nescafe-kanace',               'drinks', 'Freskuese', 'Nescafé kanaçe',     '', '200 L', '', 1, 134),
  ('orange-soda',                  'drinks', 'Freskuese', 'Orange Soda',        '', '150 L', '', 1, 135),
  ('pepsi-033',                    'drinks', 'Freskuese', 'Pepsi 0.33',         '', '150 L', '', 1, 136),
  ('red-bull',                     'drinks', 'Freskuese', 'Red Bull',           '', '250 L', '', 1, 137),
  ('schweppes',                    'drinks', 'Freskuese', 'Schweppes',          '', '150 L', '', 1, 138);

-- Birrë
INSERT OR IGNORE INTO menu_items (id, category, subcategory, name, description, price, tags, available, position) VALUES
  ('amstel',                   'drinks', 'Birrë', 'Amstel',                   '', '150 L', '', 1, 140),
  ('bavaria-pa-alkool-kanace', 'drinks', 'Birrë', 'Bavaria pa alkool kanaçe', '', '150 L', '', 1, 141),
  ('bavaria-pa-alkool-shishe', 'drinks', 'Birrë', 'Bavaria pa alkool shishe', '', '150 L', '', 1, 142),
  ('corona',                   'drinks', 'Birrë', 'Corona',                   '', '250 L', '', 1, 143),
  ('elbar',                    'drinks', 'Birrë', 'Elbar',                    '', '130 L', '', 1, 144),
  ('elbar-kanace',             'drinks', 'Birrë', 'Elbar kanaçe',             '', '150 L', '', 1, 145),
  ('heineken',                 'drinks', 'Birrë', 'Heineken',                 '', '250 L', '', 1, 146),
  ('heineken-pa-alkool-birre', 'drinks', 'Birrë', 'Heineken pa alkool',       '', '250 L', '', 1, 147),
  ('kaon',                     'drinks', 'Birrë', 'Kaon',                     '', '120 L', '', 1, 148),
  ('kriko-birre-madhe',        'drinks', 'Birrë', 'Kriko Birrë e Madhe',      '', '130 L', '', 1, 149),
  ('kriko-e-vogel',            'drinks', 'Birrë', 'Kriko e vogël',            '', '70 L',  '', 1, 150),
  ('kuqalashe',                'drinks', 'Birrë', 'Kuqalashe',                '', '130 L', '', 1, 151),
  ('norga',                    'drinks', 'Birrë', 'Norga',                    '', '120 L', '', 1, 152),
  ('peja',                     'drinks', 'Birrë', 'Peja',                     '', '120 L', '', 1, 153),
  ('peja-kanace',              'drinks', 'Birrë', 'Peja kanaçe',              '', '130 L', '', 1, 154),
  ('peroni',                   'drinks', 'Birrë', 'Peroni',                   '', '150 L', '', 1, 155),
  ('peroni-kanace',            'drinks', 'Birrë', 'Peroni kanaçe',            '', '150 L', '', 1, 156),
  ('tuborg',                   'drinks', 'Birrë', 'Tuborg',                   '', '150 L', '', 1, 157);

-- Pije Vendi
INSERT OR IGNORE INTO menu_items (id, category, subcategory, name, description, price, tags, available, position) VALUES
  ('fernet-skenderbeu', 'drinks', 'Pije Vendi', 'Fernet Skënderbeu', '', '90 L',  '', 1, 160),
  ('fernet-vendi',      'drinks', 'Pije Vendi', 'Fernet Vendi',      '', '80 L',  '', 1, 161),
  ('konjak-redon',      'drinks', 'Pije Vendi', 'Konjak Redon',      '', '80 L',  '', 1, 162),
  ('konjak-skenderbeu', 'drinks', 'Pije Vendi', 'Konjak Skënderbeu', '', '90 L',  '', 1, 163),
  ('konjak-martini',    'drinks', 'Pije Vendi', 'Konjak & Martini',  '', '200 L', '', 1, 164),
  ('ponc',              'drinks', 'Pije Vendi', 'Ponç',              '', '80 L',  '', 1, 165),
  ('raki-kumbulle',     'drinks', 'Pije Vendi', 'Raki kumbulle',     '', '70 L',  '', 1, 166),
  ('raki-manaferre',    'drinks', 'Pije Vendi', 'Raki manaferre',    '', '150 L', '', 1, 167),
  ('raki-rrushi',       'drinks', 'Pije Vendi', 'Raki rrushi',       '', '70 L',  '', 1, 168),
  ('raki-thane',        'drinks', 'Pije Vendi', 'Raki thane',        '', '100 L', '', 1, 169);
