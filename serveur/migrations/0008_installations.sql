-- The computers that have the application and whose user agreed to be counted: a number
-- drawn at random (only its print is kept), the version, a place to within some 10 km.
-- Never an Internet address, a name nor a link with an account.
CREATE TABLE installs (id TEXT PRIMARY KEY, version TEXT NOT NULL, country TEXT, region TEXT, town TEXT, lat REAL, lon REAL, created INTEGER NOT NULL, seen INTEGER NOT NULL);
CREATE INDEX installs_seen ON installs (seen);
