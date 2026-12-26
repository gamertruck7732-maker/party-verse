# PARTYVERSE 🎉

A multiplayer 3D party-game platform for the browser: walk around a hub with friends, then compete in a **Party Show** of elimination rounds across five original mini-games until one player takes the crown. Empty spots are filled with bots, so it's fun solo too.

## Website and game

- `/` is the public website (`public/index.html`, `css/site.css`, `js/site.js`): hero, games, modes, FAQ and a live leaderboard.
- `/play` is the game (`public/play.html`). `/play?mode=chaos` preselects a mode, `/play?create=1` opens a private room, and old `/?room=CODE` invite links redirect to `/play?room=CODE`.
- `/api/stats` returns `{ online, rooms }` (the website only shows the count once 8+ people are on).

## City Drive

Free roam for up to an hour (`citydrive`, its own mode). Players can join a running session at any time and drop straight in.

- **The city** (`public/js/levels/citylayout.js`, shared by client and server): 112 × 112 blocks, about 7.5 km across. Every 8th
  road is a wide avenue; a river winds through the south, crossed by the avenues as bridges. 24 London-style districts decide what
  gets built (towers in the City and Docklands, Victorian terraces in the suburbs, shops in Soho and Camden). Street names, house
  numbers, shops, landmarks, 144 Superchargers and A* routing are all derived from fixed numbers, so everyone gets the same city.
- **Rendering** (`public/js/levels/city.js`, textures in `citytex.js`): the city streams in 4 × 4-block chunks around you. Each chunk
  merges its buildings, roads, pavements, trees, lamps and parked cars into one mesh per material. Procedural brick, stucco, Portland
  stone, concrete and glass facades have colour, roughness and normal maps. A physical sky and sun (`world.setCityMode`), haze tied
  to the streaming distance, and ambient occlusion on Ultra. Pedestrians are instanced; traffic (cars, black cabs, vans and red
  buses) keeps left, turns at junctions and waits for you.
- **Life** (`public/js/life.js`): battery range about 9 km (boost and flying use more); charge by parking at a Supercharger or outside
  your home. Press E to get out and walk, or to go into shops, landmarks and workplaces. Your home and address come from your friend
  code. The phone (M) has Maps with search and a tap-to-pin city map, Jobs and Home. Turn-by-turn directions can be spoken.
- **Server** (`server/server.js`): coins and sky rings spawn near players and move when everyone leaves them behind. Jobs (`job`
  message): delivery driver, taxi driver, postal worker. The server picks the stops, checks you reached each one (and weren't faster
  than any car could be), and pays coins. Shop prices (`SHOP_ITEMS`) are checked on the server too (`spend` message).
- **London**: 18 real landmarks (Big Ben, the London Eye, the Shard, Tower Bridge, St Paul's, Buckingham Palace, Trafalgar Square,
  Piccadilly Circus and more) and the River Thames. **The Underground** (`TUBE`, `TUBE_SEQ`, `tubeTrip` in citylayout.js): 36
  stations on 8 colour-coded lines; the planner prefers fewer changes. Walk to a roundel and take the Tube; your car stays put,
  and 🚗 (get in) brings it to the street beside you wherever you are. The tow truck (5 coins) rescues you when the battery is flat.
- **Jobs**: delivery driver, taxi driver, postal worker, bus driver, pizza delivery, barista, tour guide, Supercharger engineer and
  dog walker. On-foot jobs (`foot: true`) are checked on the server.
- **Tutorial**: the first time you play, a coach card walks you through driving, battery, the phone, directions, getting out and
  jobs. Each step waits for you to do it. Replay it from 📱 Home.
- **Controllers** (`pollPad` in `public/js/input.js`, standard mapping): left stick move or steer, right stick look, RT/LT
  accelerate and brake, A jump or boost, B dive or drift, X power or horn, Y get in or out, LB switch car, RB fly, Start phone,
  d-pad emotes. A on the home screen starts a game.
- **City Drive website** (`citydrive/`, its own Render static site): street-sign logo, and a play page that runs the game inside
  the site after you choose to sign in with PARTYVERSE, create an account or play as a guest (`?go=1&auth=signin|signup`).
- Cars (`public/js/vehicle.js`): Roadster (flies), Sedan, Crossover, Cyber Pickup. EV-inspired shapes, generic names, no logos.
- Controls: W/S drive, A/D steer, Space drift, Shift boost, Q horn, C switch car, F fly, E get in or out, M phone. On foot:
  WASD walk, Shift run, Space jump.

## Modes

| Mode | Games | Extra |
|---|---|---|
| Classic Show | all 11 | |
| Race Rush | races only | final is a race, first across wins |
| Survival Showdown | survival + score | |
| Chaos | all 11 | a random twist each round: low gravity, turbo, mega jump or slippery |

A slim bar at the top of the game fills while it loads, then shows your progress during races.

## Features

- **Real-time multiplayer** over WebSockets: quick-play matchmaking, private rooms with 4-letter codes and shareable invite links (`/?room=CODE`), host migration, late-joiner spectating, chat.
- **Hub world** to roam while waiting: bounce pads, floating sky ring, spinning disc, obby staircase and a sweeper bar.
- **Party Show**: race → mixed rounds → final. Qualifying slots shrink each round until one player is left (up to 5 rounds).
- **8 mini-games**:
  | Game | Type | What happens |
  |---|---|---|
  | 🌀 Spin Gauntlet | Race | Sweeper bars, sliding platforms, spinning discs with pins, bounce pads, side pushers |
  | ☁️ Skyhop | Race | Procedurally generated sky path (new layout every round) with checkpoints |
  | ⬡ Tile Drop | Survival | Hex tiles fall shortly after you touch them, 4 floors deep |
  | 💥 Bumper Brawl | Survival | Shrinking arena with sweeping arms; dive into rivals to knock them off |
  | 🔄 Spin Cycle | Survival | Jump-rope bars that speed up, and a second bar joins in |
  | 🌋 Lava Climb | Survival | Climb three spiral paths up a tower while the lava rises faster and faster |
  | 💣 Bomb Tag | Survival | Carriers pass bombs by touch; when the fuse runs out, carriers explode |
  | 🪙 Coin Rush | Score | Grab coins and gems for 70 s, steal coins with dives; lowest scores are out |
- **Active powers (Q / ⚡)**: everyone can Dash; premium items unlock Sky Leap, Rocket Boost, Hero Dash, Mega Hop, Blink, Float, Sprint, Guardian Shield, Ground Pound, Spin Strike, Shockwave, Lasso and Royal Freeze. Powers that hit other players are validated by the server.
- **Passive abilities** on items (double jump, glide, jetpack, knockback resistance, coin/XP boosters…).
- **Emotes** (keys 1–8 or 😀): wave, dance, cheer, laugh and more, with speech bubbles everyone sees.
- **Daily quests** (3 per day) and **level-up coin rewards** for signed-in players.
- **Effects**: dust, hit sparks, shockwave rings, explosions, confetti, lava embers, plus an elimination feed.
- **Bots** with per-game AI (timed jumps over bars, platform prediction, tile path-finding, brawling), simulated by the room host.
- **Blocky avatars, fully customisable**: 5 body types, 12 faces, 10 hairstyles, 14 hats, 9 shirts, 4 pants styles, back items, glasses and neck items, and 8 colour slots that take any colour. Jointed arms and legs animate for walking, jumping and diving. The winner wears a crown on the podium.
- **Accounts (Appwrite)**: signing in saves your avatar, coins, XP and stats, and unlocks the shop. See *Accounts* below.
- **Controls** for keyboard/mouse and touch (virtual joystick + buttons).

## Typography

The UI uses **San Francisco** on Apple devices (through the system font stack, the only licensed way to use SF on the web) and **Google Sans Flex** everywhere else (SIL Open Font License, self-hosted in `public/fonts`, about 77 KB). The same stack is used for text drawn into the 3D world: name tags, signs and shirts.

## Run it

Requires Node 18+.

```bash
npm install
npm start
# open http://localhost:3000
```

To play with friends on the same Wi-Fi, they open `http://<your-computer's-local-IP>:3000`.
Set a different port with `PORT=8080 npm start`.

### Controls

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Move | WASD / arrow keys | Left joystick |
| Jump | Space | JUMP |
| Dive | Shift or E | DIVE |
| Power | Q | ⚡ button |
| Emote | 1–8 | 😀 button |
| Camera | Drag, or double-click for mouse-look; wheel to zoom | Drag right side |
| Chat | Enter | n/a |
| Switch spectate target | F or click | Tap |

## Accounts (Appwrite)

Guests can play straight away with the free items, and their avatar is saved in the browser. Signed-in players get:

| Benefit | Details |
|---|---|
| 💾 Cloud save | Avatar, coins, XP, owned items and stats follow you to any device |
| 🪙 Coins | +5 per round played, +15 for qualifying, +100 for winning a show, +50 daily login bonus, 150 welcome bonus |
| 🛍️ Shop | 50+ premium items bought with coins |
| ⭐ Levels | XP raises your level, which unlocks exclusive gear (Mohawk at Lv 3, Robo Visor at Lv 5, Wings at Lv 8, Royal Crown at Lv 10…) and shows a level badge on your name tag |
| ✔ Verified tag | A blue tick next to your name in game |
| 🏆 Leaderboard | Global ranking by show wins |

**Security model:** browsers only use Appwrite to sign in. To identify a player, the browser sends the game server a short-lived JWT, which the server verifies with Appwrite. Every write (coins, XP, purchases, avatar) is made by the game server with an API key, after it checks prices, levels and ownership. Profile rows can be read only by their owner, and no player can write them.

### Setup

1. Create a project at [cloud.appwrite.io](https://cloud.appwrite.io) (or self-host). Email/Password auth is on by default.
2. **Add a Web platform** (Overview → Add platform → Web) for every hostname players use: `localhost` for testing and your real domain once deployed. Without this, the browser can't reach Appwrite.
3. **Create an API key** (Overview → Integrations → API keys) with these scopes: `users.read`, `databases.read`, `databases.write`, `tables.read`, `tables.write`, `rows.read`, `rows.write`, `columns.read`, `columns.write`, `indexes.read`, `indexes.write`.
4. `cp .env.example .env` and fill in `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID` and `APPWRITE_API_KEY`.
5. `npm run setup:appwrite` creates the `partyverse` database and the `profiles` table with its columns and leaderboard index. It's safe to re-run.
6. `npm start`. The console should say `accounts: Appwrite enabled`.

On your host, set the same three variables as environment variables instead of using `.env`. Keep the API key on the server only: it never goes to browsers.

## Deploying online

### Render (recommended)

The repo includes `render.yaml`. In Render, choose **New → Blueprint**, pick this repo, paste your `APPWRITE_API_KEY` when asked, and deploy. Then add the service's hostname (e.g. `partyverse.onrender.com`) as a **Web platform** in Appwrite so sign-in works on the live site. Free instances sleep after ~15 minutes idle and take ~30 s to wake.

### Other hosts

The server is a single long-running Node process (HTTP + WebSocket on the same port), so host it somewhere that supports persistent WebSocket servers, for example **Render** (Web Service), **Railway**, **Fly.io** or any VPS. Use `npm install` as the build command and `npm start` as the start command; the platform's `PORT` variable is picked up automatically. A health check lives at `/healthz`.

Static-only hosts (Netlify, GitHub Pages) can't run the WebSocket server on their own.

## Project structure

```
server/
  server.js        HTTP static server, WebSocket rooms, matchmaking, show/round state machine
  games.js         Game catalogue and round planning (which game, how many qualify)
  accounts.js      Appwrite: JWT verification, profiles, rewards, shop purchases, leaderboard
public/
  index.html       UI shell (menu, lobby, HUD, intro/results/podium overlays, touch controls)
  css/style.css
  js/
    main.js        Client controller: modes, networking glue, bots, spectating, HUD
    net.js         WebSocket client with server-clock sync
    physics.js     Character controller (capsule vs boxes/cylinders, moving platforms, knockback, dives)
    character.js   Blocky avatar builder (body types, faces, hair, hats, outfits, accessories) + limb animation
    catalog.js     Shared item catalogue, prices, level unlocks, avatar validation, rewards (used by server + browser)
    editor.js      Avatar editor panel and shop
    auth.js        Appwrite sign-in / sign-up in the browser
    world.js       Renderer, sky, lights, camera rig
    input.js       Keyboard, mouse orbit and touch controls
    audio.js       Synthesised sound effects (no audio files)
    levels/
      kit.js       Level base class + helpers (colliders, movers, arches, bar timing)
      hub.js, gauntlet.js, skyhop.js, tiledrop.js, bumper.js, spin.js, podium.js
      index.js     Level registry + game descriptions
  vendor/appwrite.js  Bundled Appwrite web SDK (rebuild with npm run build:vendor)
tools/
  setup-appwrite.mjs Creates the Appwrite database/table: npm run setup:appwrite
  simulate.mjs     Headless bot simulation for balancing: node tools/simulate.mjs spin 10 90
```

## How the netcode works

- Each client simulates its own character and sends its position ~15×/s; the server relays everyone's state.
- Obstacles are deterministic: every client builds the level from the same seed and animates it from the shared server clock, so moving platforms line up for everyone.
- The server is authoritative for game flow: round timers, finish order, eliminations, which tiles fall and when, and the winner.
- Bots are simulated by the room host's browser and handed over automatically if the host leaves.

## Adding a new game

1. Create `public/js/levels/mygame.js` extending `Level` from `kit.js`. Build colliders with `this.box()` / `this.cyl()` (flags: `bounce`, `push`, `conveyor`), animate them in `this.movers`, and implement `spawn(i, n)`, `botThink(bot, t, ctx)`, plus `isFinished()` / `respawnPoint()` for races.
2. Register it in `levels/index.js` (`LEVELS` and `INFO`).
3. Add it to `GAMES` in `server/games.js` (type, duration, whether it can be a final), and to the playlist `<select>` in `index.html`.

### More City Drive features
- **Find people:** 📱 Maps → 👥 People lists everyone in your session, friends first. Pick one for directions that follow them as they move. In the friends panel, 🧭 does the same.
- **Job tutorials:** the first shift in each job walks you through how it works. Replay from 📱 Jobs → 🎓 How this job works.
- **Self-driving:** set a destination, then press 🤖 or P. Cars drive at their top speed (boosting on long straights), keep left, brake for corners, traffic and people, and park at the end. If the battery won't reach, the car stops at the nearest Supercharger, parks in a bay, charges just enough, then carries on. The Roadster flies when it's quicker (long trips, river detours, or boxed in) and lands on the spot. Steer or brake to take over.
- **Flying directions:** while the Roadster is in the air, directions point straight at the destination ("as the crow flies") instead of road turns, and tell you when you're above it.
- **Go inside buildings:** walk up to a shop, café, pub, supermarket, clothes shop, car showroom, job centre, arcade, cinema, your home or a big landmark and press E. You walk into a furnished room built for that place (`public/js/interior.js`): order at the counter, browse shelves, pay at the till, pick a car on the showroom floor, rest in your bed or watch TV at home. Walk back to the door to go out.
- **Self-driving obstacle avoidance:** on the road it scans along the route it's about to drive (not just straight ahead) for traffic, other players, pedestrians, parked cars and street furniture. It matches the speed of the car in front, slows near people, goes round anything stopped in the other lane when that's clear (waiting for oncoming traffic), and backs up if it's wedged. In the air it scans ahead for towers and spires and climbs over them in time, slowing down if it needs more height. Over the destination it drops to the street in about a second. A flat battery mid-flight means a glide down, not a fall onto a roof; nearly flat, it lands on the street below. Stuck on a roof or boxed in, the Roadster takes off again.
- **Ride with friends:** walk up to a friend's car while they're in it and press E to get in as a passenger. You ride along (and can look around) until you press E again, or they get out. 📱 Car → *Who can get in*: Friends (default), Ask me (anyone else has to ask, and the driver gets an Allow / No card), or Locked. Drivers can ask passengers to get out. Requests go through the server's `car` message, only within your session.
- **Car cameras:** front, rear and both side cameras drawn live into small views (📱 Car → Show all four cameras). The rear camera comes on by itself when you reverse.
- **Sentry Mode:** your parked car watches while you're away. If someone walks or drives right up to it, a car brushes past, or someone tries to open it while it's locked, it saves a still from the camera facing them. The stills are listed in 📱 Car, and you get a summary when you get back in.
- **Interactive interiors:** sit on chairs, sofas, bar stools, benches and cinema seats (move to stand up); push chairs around; automatic sliding doors (a hinged door at home); a light switch by every door; staff say hello. Cafés have a coffee machine that steams; supermarkets have fridges that open; pick things off shelves into a basket and pay at the till; the TV at home has a live channel; the cinema plays a film; arcade machines are playable; the clothes-shop mirror opens the outfit editor; cook in your kitchen; lie down in bed. Indoors gets studio reflections (glossy floors, glass, metal) and pendant lights, plus a shadow-casting ceiling light on Ultra.
- **Bag:** everything you buy goes in 📱 Bag. Eat or drink food for a run boost when you like; keep things like the kite, teddy and map.
- **Watch your car from your phone:** 📱 Car → *Your car, live* shows all four cameras when you're away from it, however far.
- **Self-driving charging:** at a Supercharger it now waits until the battery is 100% before setting off.
- **Summon your car:** far from your car, pressing E (or 🚗) makes it drive itself to the street next to you (the Roadster flies when that's quicker). A pop-up shows its live front and rear cameras, its speed, the distance and the ETA, and it follows you if you move. Stop the car any time.
- **Send your car somewhere:** when you're out of it, tap anywhere on the 📱 Maps map to drop a pin (or search a place) and tap 🚗 Send car, or use 📱 Car → Send it home / Send it to charge / Bring it to me. It drives (or flies) there on its own with the live camera pop-up, and parks. At a Supercharger it pulls into a bay and charges while you're away (parked cars now charge at Superchargers and at your home charger).
- **Remote driving:** 📱 Car → 🎮 Drive it remotely (or 🎮 Take over on the summon pop-up). The car's camera fills your screen (chase, front or rear) and you drive it with an on-screen joystick, WASD or a controller while you stay where you are. Capped at 25 mph, with horn and stop buttons; stopping parks it where it is.
- **Everyone's cars are shared:** your car is sent to everyone in your session even when you're out of it (parked, sent somewhere, summoned or driven remotely), so other players see it, bump into it, and self-driving avoids it. Friends can get into it while it drives itself or you drive it remotely, and ride along: send your car to a friend, they hop in, and it brings them to you.
- **Navigation, maps-app style:** a green next-turn card with an SVG arrow, the street and its A-road number, a "Then…" strip for the turn after, a yellow strip for speed cameras ahead, and a bottom bar with minutes (green, amber or red for traffic), distance, arrival time and traffic lights on the way. Spoken directions are staged by distance ("In 500 metres, turn left onto Baker Street, the A41", "Turn left, then turn right", "Turn left now"), warn about speed cameras and speeding, and use a British voice. Directions stay on screen while you drive remotely, with a Maps button.
- **Rules of the road:** avenues are A-roads (40 mph), ring roads 50, side streets 30, 20 beside parks; a UK limit sign sits by the speedometer, which turns red when you're over. 355 yellow speed cameras on the A-roads and traffic lights at A-road junctions (in real time, the same for every player). Traffic and self-driving stop at red and keep to the limits (self-driving can be switched to flat out in 📱 Car).
- **Police:** speeding past a camera or going through a red light brings a police car with flashing blue lights and a two-tone siren. Pull over and stop for a fine (more if you didn't stop straight away); get away and the fine is posted to you. No coins means points on your licence.
- **More buildings to go into:** every office tower (897 of them) has a named company with a reception lobby, security gates and lifts up to an open-plan floor with desks, screens, a glass meeting room, a kitchen and skyline windows; every block of flats (2,113) has an entrance hall with letterboxes, a concierge, stairs and a noticeboard.
- **Friends' houses:** your home address is shared with your session. Walk up to a friend's front door and knock; they get a "Let them in?" card. Inside, you're in the same house (same furniture) and can see each other.
- **Office work** — get a job as an office worker at a company tower: check in, take the lift, sit at a free desk and do tasks on the computer (emails, reports, bug fixes, client calls, logos, meetings). Your manager checks each one before you're paid.
- **New lobby** — the room lobby is now a City Drive plaza: a glass showroom with a car on a turntable, Superchargers, a London bus and phone box, a container climb to a rooftop billboard, and a skyline all round. Rooms made from City Drive start set to City Drive.
- **Tour on the homepage** — the City Drive tour video plays on the PARTYVERSE homepage and the City Drive site, with chapter buttons to jump to each feature.

## City Drive on the real map
- **The real London, out to Reading.** The city is built from OpenStreetMap vector tiles (served free by OpenFreeMap), streamed in as you move:
  real streets with their names and road numbers, buildings at their real heights, parks, the Thames, shops, pubs, cafés, house numbers and charging points.
  - `public/js/real/geo.js` metres from Trafalgar Square; `mvt.js` a small tile decoder; `tiledata.js` turns a tile into roads, buildings, areas and places;
    `tilemesh.js` builds the 3D city (in a worker, `tileworker.js`); `realmap.js` joins tiles into one road network with A* routes and turn-by-turn steps;
    `compat.js` answers the game's questions (places, homes, kerbs, traffic lights, speed cameras, Tube, search, jobs); `maprender.js` draws the phone map and minimap;
    `world.js` is the one shared map (workers in the browser, direct fetches on the server); `levels/realcity.js` is the City Drive level.
  - `public/data/gazetteer.json` is baked once: towns, suburbs and stations from London to Reading, landmarks pinned to the map, and a pool of real addresses for homes.
- Real Tesla Superchargers charge fast; other public chargers charge at about half the speed. Battery range is about 27 km.
- Long trips are planned on the main-roads map (zoom 12), so you don't download every street on the way.
- Traffic follows the real roads, keeps left, keeps to the limits and stops at red lights at real junctions.
- Jobs pick real places on the server: real cafés, post offices, parcel lockers, pubs and house numbers.

## City Drive runs on its own website
- `citydrive/` is a full copy of the game (built with `npm run build:citydrive`; run it after changing the game). It signs in with the same
  PARTYVERSE Appwrite accounts directly from the browser (the site is a Web platform in Appwrite).
- It connects to the PARTYVERSE server for multiplayer. If that server can't be reached (asleep, suspended, offline) it switches to
  **solo mode**: the same game code (`public/js/core/servercore.js`) runs inside the page (`core/localserver.js`), with progress saved on the device
  (`core/localaccounts.js`); a signed-in player's first solo game starts from their real PARTYVERSE profile.
- `server/server.js` is now just static files and WebSockets; the game rules live in `public/js/core/servercore.js`, shared by both.
