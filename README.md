# Ping

A first-person sonar horror game for the browser. You pilot a small salvage submarine through pitch-black flooded caves. Your sonar paints the world in glowing dots, and tells everything else down there where you are.

Play it at https://ping.conlin.io.

## Play it locally

The game uses JavaScript modules and a worker, so it needs a web server rather than opening `index.html` directly.

```bash
npm start
```

Then open http://localhost:8123.

## Put it on your own site

Ping is static files with no build step, no dependencies, no server code and no outside requests. Upload `index.html`, `style.css` and the `js` folder to any folder on any host. All paths are relative, so a subfolder such as `/ping/` works. Serve it over HTTPS and make sure `.js` files are sent as JavaScript, which nearly every host does already. The `test` and `deploy` folders, `package.json` and this file are not needed on the server.

Progress and settings are kept in each player's own browser. Nothing is collected.

The copy at ping.conlin.io runs on Cloudflare; [deploy/README.md](deploy/README.md) says how to update it.

## Controls

| Action | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Look | Mouse or arrow keys | Right stick |
| Move | W A S D | Left stick |
| Rise and sink | Space and C | A and B |
| Soft or loud ping | Tap or hold left mouse, or F | Right trigger |
| Run silent | Hold Shift | Left trigger |
| Throw decoy | Right mouse or Q | Right bumper |
| Cockpit or outside view | V | Y |
| Pause | Esc or P | Start |

Touch controls appear on phones and tablets.

## How the code is laid out

- `js/world.js` bakes each cave into a distance field, and handles rays, collision and pathfinding.
- `js/cast.js` and `js/caster.js` turn pings into dots on a background thread.
- `js/sim.js` is the game: submarine, hearing, creatures and goals. It has no graphics, so tests can play it.
- `js/wren.js` is the submarine seen from outside: her shape, the camera that follows her and the sparks where she touches rock.
- `js/levels.js` holds the six dives and the endless generator. Start here to change the game.
- `js/models.js` has the shipwrecks, bones, ruins and creatures.
- `js/render.js`, `js/audio.js`, `js/ui.js` and `js/input.js` are picture, sound, menus and controls. `js/main.js` connects them.

## Tests

Use Node 24 or another current long-term version; Node 23.5 sometimes hangs after a test has finished. `npm test` checks the geometry and has a robot play every dive several times. The robot knows the map, so it proves that dives can be finished, not that they feel right.
