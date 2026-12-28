-- A segment shared with a clan is a route of its own, from one end to the other: the same
-- rankings, ghosts and rules. kind: 'route' or 'segment' (never given to an older application).
ALTER TABLE routes ADD COLUMN kind TEXT NOT NULL DEFAULT 'route';
