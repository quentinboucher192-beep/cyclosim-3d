CREATE TABLE shown (member TEXT NOT NULL, mark TEXT NOT NULL, clan TEXT NOT NULL, day TEXT NOT NULL, stats TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (member, mark));
CREATE INDEX shown_clan ON shown (clan, day);
