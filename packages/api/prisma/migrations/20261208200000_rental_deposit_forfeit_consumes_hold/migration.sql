-- Reprise : une retenue définitive (FORFEIT) solde désormais d'abord la part
-- mise en retenue (HOLD). Les dépôts mouvementés avant ce correctif gardent un
-- held_amount figé au-dessus de ce qui est réellement bloqué, ce qui bloque le
-- remboursement du solde. On rejoue les mouvements dans l'ordre pour recalculer
-- held_amount : HOLD +, RELEASE -, FORFEIT - min(montant, bloqué).
-- Seuls les dépôts ayant au moins un FORFEIT et une part bloquée sont relus.
DO $$
DECLARE
  dep RECORD;
  mv RECORD;
  bloque NUMERIC(12, 2);
BEGIN
  FOR dep IN
    SELECT d.id
    FROM rental_security_deposits d
    WHERE d.held_amount > 0
      AND EXISTS (
        SELECT 1 FROM rental_deposit_movements m
        WHERE m.deposit_id = d.id AND m.type = 'FORFEIT'
      )
  LOOP
    bloque := 0;
    FOR mv IN
      SELECT m.type, m.amount
      FROM rental_deposit_movements m
      WHERE m.deposit_id = dep.id
      ORDER BY m.created_at, m.id
    LOOP
      IF mv.type = 'HOLD' THEN
        bloque := bloque + mv.amount;
      ELSIF mv.type = 'RELEASE' THEN
        bloque := GREATEST(0, bloque - mv.amount);
      ELSIF mv.type = 'FORFEIT' THEN
        bloque := GREATEST(0, bloque - LEAST(mv.amount, bloque));
      END IF;
    END LOOP;
    UPDATE rental_security_deposits SET held_amount = bloque WHERE id = dep.id AND held_amount <> bloque;
  END LOOP;
END $$;
