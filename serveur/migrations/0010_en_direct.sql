CREATE TABLE lives (member TEXT PRIMARY KEY, clan TEXT NOT NULL, name TEXT NOT NULL, points TEXT NOT NULL, look TEXT NOT NULL, since INTEGER NOT NULL, seen INTEGER NOT NULL);
CREATE INDEX lives_clan ON lives (clan, seen);
