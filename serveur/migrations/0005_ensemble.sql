CREATE TABLE meets (id TEXT PRIMARY KEY, route TEXT NOT NULL, host TEXT NOT NULL, clan TEXT, laps INTEGER NOT NULL, at INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX meets_at ON meets (at);
CREATE INDEX meets_route ON meets (route);
CREATE TABLE comers (meet TEXT NOT NULL, member TEXT NOT NULL, PRIMARY KEY (meet, member));
CREATE INDEX comers_member ON comers (member);
CREATE TABLE tickets (id TEXT PRIMARY KEY, meet TEXT NOT NULL, member TEXT NOT NULL, created INTEGER NOT NULL);
