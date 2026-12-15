# Baseplate Runner

Multiplayer third-person game (three.js + a small Node WebSocket server). Run and jump around a huge baseplate while
Nawi, a bot, chases the nearest player. If she touches you, you are back in the menu. Works on desktop and phones.

All files live in one folder (no subfolders). three.js is loaded from the jsDelivr CDN.

## Controls
WASD / arrows = run, Space = jump, mouse = look (click to capture), wheel = zoom.
SPRAY button / F / left click = shoot water (stuns Nawi for 3 s, 1 s cooldown).
Phone: left stick = move, JUMP + SPRAY buttons, pinch = zoom, drag the screen to look.

## Run it
    npm install
    npm start        # http://localhost:8080

On a host that runs Node (e.g. Render): build command `npm install`, start command `npm start`. The server also serves the game.
GitHub Pages alone only shows the game in solo mode (you + Nawi); to use it with a server set `SERVER_URL` in `config.js`
or open the page with `?server=wss://your-server/ws`.

## Free-for-all rounds
- A round starts when 2 players are in (solo mode: 1). Last one standing wins, the next round starts 6 s later.
- Water hit = 50% damage (2 hits = out). A slowly shrinking red zone hurts everyone outside it.
- H = heal (once per round, takes 3 s), G = dance emote, F / click = spray.
- Players who join late or die can spectate (pick a player at the bottom).
