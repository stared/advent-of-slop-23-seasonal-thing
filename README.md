# Seasonal thing

Day 23 of [Advent of AI Slop](https://advent-of-slop.quesma.com), December 2026.

**[Open it](https://stared.github.io/advent-of-slop-23-seasonal-thing/)**, in the dark, with sound.

Rooms under the ice. Something in there is thawing. There are no words in it and nothing is explained,
here neither.

Click, then the mouse looks and WASD or the arrows walk. On a phone the left thumb walks and the right one looks.

The light is path traced, live: each path leaves what is seen in a random direction, meets up to two more surfaces, and
at each asks a lamp or the window whether it can be seen from there. One pixel in six is asked per frame; the rest is
memory, which follows the visitor, and a filter that keeps to edges. The haze in the distance is not traced.

Each room is its own space. A ray that goes through a door goes on in the next room, and so does the visitor, so the plan
does not have to add up, and what is behind a door is only settled while nobody looks. Ice is an amount in each small
cell of a block: sun, lamps, water and the gaze take it away where they reach it, and what nothing holds up falls.

## Sources

No pictures, models or recordings: everything seen is a distance field in one WebGL2 shader, everything heard is
synthesised with Web Audio. The melody is "Stille Nacht" by F. X. Gruber (1818, public domain), as far as anyone
remembers it.

In the spirit of SOMA, Amnesia, The Thing, Solaris, Stalker, The Vanishing of Ethan Carter and Lem's Memoirs Found
in a Bathtub. Their trailers were watched for pacing, light and colour; nothing from them is used.

## How it was made

Claude Opus 5.6 in Claude Code, in about an hour, from a short brief. Other agents, with no part in the making,
reviewed screenshots between rounds. Tokens used, reviewers
included: about 139 thousand written, 594 thousand read, and 7.1 million read again from cache. That is without the
later rework of the controls, the rooms and the light, after the first person to walk in got stuck.

## Running it

```sh
pnpm install
pnpm dev
pnpm build
```
