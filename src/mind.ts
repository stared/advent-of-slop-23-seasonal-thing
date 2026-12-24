// What the page makes of whoever is looking. Nothing here is ever shown or said.

export type Mind = {
  longing: number; // stays with what it finds
  dread: number; // looks away, looks behind, shuts its eyes
  unrest: number; // cannot rest on anything
  stillness: number; // rests on nothing in particular
  seen: number; // how much has been looked at, in all
  visits: number;
  winters: number; // how many times it has frozen again
  ice: number; // what was looked at the longest before it did: a tree 0, a house 1, a dog 2, a door 3, somebody 4, nothing 5
  beside: number; // and what one stayed near: a chair 1, a bed 2, a table 3
  places: number; // how many have sat down at the table, of nine
};

export type Moment = {
  dt: number;
  speed: number; // of the gaze, radians per second
  on: boolean; // looking at the thing
  flinch: boolean; // was looking at it, and is suddenly not
  behind: boolean;
  shut: boolean;
  steady: number; // seconds since the gaze last moved
};

const key = 'seasonal-thing';
export const clamp = (x: number, low = 0, high = 1): number => Math.min(high, Math.max(low, x));

export const remember = (): Mind => {
  const fresh: Mind = { longing: 0.1, dread: 0.1, unrest: 0.1, stillness: 0.1, seen: 0, visits: 0, winters: 0, ice: 4, beside: 1, places: 0 };
  // Storage may be switched off; then every visit is the first.
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Mind>;
    for (const name of Object.keys(fresh) as (keyof Mind)[]) {
      const value = kept[name];
      if (typeof value === 'number' && Number.isFinite(value)) fresh[name] = value;
    }
  } catch {}
  fresh.seen *= 0.5;
  return fresh;
};

// How many sit at the table by now. When the water is high they are all there, if one has ever come by
export const seated = (mind: Mind, thaw: number): number => (thaw > 0.7 && mind.places > 0 ? 9 : mind.places);

export const keep = (mind: Mind): void => {
  try {
    localStorage.setItem(key, JSON.stringify(mind));
  } catch {}
};

export const dwell = (mind: Mind, now: Moment): void => {
  const { dt } = now;
  const toward = (name: 'longing' | 'dread' | 'unrest' | 'stillness', goal: number, seconds: number): void => {
    mind[name] += (goal - mind[name]) * (1 - Math.exp(-dt / seconds));
  };
  if (now.shut) {
    toward('dread', 1, 8);
    toward('unrest', 0, 30);
    return;
  }
  // Who swings about all the time does not flinch, and who stares at a door is not looking over the shoulder
  if (now.flinch) mind.dread = clamp(mind.dread + 0.12 * (1 - mind.unrest) ** 2);
  if (now.behind && now.steady < 2.5 && now.speed < 2) toward('dread', 1, 12);
  else toward('dread', 0, 90);
  if (now.speed > 1.1) toward('unrest', 1, 15);
  else toward('unrest', 0, 40);
  if (now.on && now.speed < 0.5) {
    toward('longing', 1, 26);
    toward('dread', 0, 120);
  } else if (now.steady > 2.5 && !now.behind) {
    toward('stillness', 1, 30);
    toward('unrest', 0, 25);
  } else toward('stillness', 0, 80);
  if (!now.on) toward('longing', 0, 160);
  if (now.on) mind.seen = clamp(mind.seen + dt / 70);
};
