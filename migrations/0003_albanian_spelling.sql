-- Albanian spelling (ë, ç) for the three event-menu rows of the original seed.
-- Each field changes only while it still holds the original text, so edits made in the admin are kept.

UPDATE menu_items SET name = 'Menu për evente'
  WHERE id = 'menu-eventesh' AND name = 'Menu per evente';
UPDATE menu_items SET description = 'Opsione ushqimi për dasma, fejesa, ditëlindje dhe festa familjare. Detajet konfirmohen nga stafi.'
  WHERE id = 'menu-eventesh' AND description = 'Opsione ushqimi per dasma, fejesa, ditelindje dhe festa familjare. Detajet konfirmohen nga stafi.';
UPDATE menu_items SET description = 'Pjata të kombinuara për fillimin e darkës, të përshtatura sipas llojit të eventit.'
  WHERE id = 'antipasta-festive' AND description = 'Pjata te kombinuara per fillimin e darkes, te pershtatura sipas llojit te eventit.';
UPDATE menu_items SET name = 'Pjata kryesore për evente'
  WHERE id = 'pjata-kryesore-eventi' AND name = 'Pjata kryesore per evente';
UPDATE menu_items SET description = 'Menu kryesore për grupe, dasma dhe festa private. Çmimet finale konfirmohen në takim.'
  WHERE id = 'pjata-kryesore-eventi' AND description = 'Menu kryesore per grupe, dasma dhe festa private. Cmimet finale shtohen sapo te jene gati.';
UPDATE menu_items SET price = 'Sipas kërkesës'
  WHERE id IN ('menu-eventesh', 'antipasta-festive', 'pjata-kryesore-eventi') AND price = 'Sipas kerkeses';
