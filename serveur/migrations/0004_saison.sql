CREATE TABLE season (month TEXT NOT NULL, segment TEXT NOT NULL, clan TEXT NOT NULL, member TEXT NOT NULL, ms INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (month, segment, clan));
CREATE INDEX season_member ON season (member);
CREATE INDEX season_segment ON season (segment);
CREATE TABLE standings (month TEXT NOT NULL, clan TEXT NOT NULL, name TEXT NOT NULL, tag TEXT NOT NULL, look TEXT NOT NULL, points INTEGER NOT NULL, held INTEGER NOT NULL, riders INTEGER NOT NULL, place INTEGER NOT NULL, PRIMARY KEY (month, clan));
CREATE INDEX standings_place ON standings (month, place);
ALTER TABLE efforts ADD COLUMN clan TEXT;
UPDATE efforts SET clan = (SELECT clan FROM members WHERE members.id = efforts.member);
