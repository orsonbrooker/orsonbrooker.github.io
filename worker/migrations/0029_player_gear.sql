-- What a builder player wears (gear for kids baked from 3D, content/gear.json): JSON text, { slot: item id },
-- one item per slot, tidied by the Worker when the player is sent in (parseGear in worker/src/players.ts).
-- NULL when they wear nothing (and for every player sent before gear).
ALTER TABLE players ADD COLUMN gear TEXT;
