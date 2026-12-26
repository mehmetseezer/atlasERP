-- purchase modülü: iade edilecek mal deponun karantinasından çıkar (kalitede reddedilen mal).
ALTER TABLE purchase_returns ADD COLUMN from_quarantine INTEGER NOT NULL DEFAULT 0;
