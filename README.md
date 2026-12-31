# Bharat Battle

**Twelve Indian cities, one live map, and a war that lasts all week.** Pick your city, tap to take land, and win medals every night at 9pm. It runs in the browser, so there is nothing to install.

**[Play it now: bharat-battle.fly.dev](https://bharat-battle.fly.dev)**

![The live map of India, with twelve cities fighting for land](docs/start.jpg)

| Fight in a room with friends | Take land and forts | Win medals every night |
| :---: | :---: | :---: |
| ![A private room where each friend has picked a city](docs/room.jpg) | ![A three-city battle on a phone](docs/match.jpg) | ![The gold medal card for the winning city](docs/medal.jpg) |

![Close view of the border between Jaipur, Delhi and Varanasi](docs/play.jpg)

<sub>Screenshots are from a test game filled with simulated players.</sub>

## How it is built

- **Node.js, WebSockets and canvas.** One dependency (`ws`), no framework and no build step.
- **The server decides everything.** Browsers only send taps. Energy, captures, scores and medals are worked out on the server, so a changed page cannot cheat.
- **Small updates.** Only the tiles that changed are sent, in a compact binary format, at about 1.2 KB a second per player in a very busy battle.
- **Tested under load.** 1,500 simulated players in 145 battles at once, on one computer: nobody was dropped, every map matched the server, and 99% of taps were answered within 17 ms.
- **Survives restarts.** The week-long war is saved every 10 seconds, and players reconnect by themselves.

## Features

- **City vs city:** pick your city and 1 to 5 rivals from 53 cities. Everyone who picks the same cities joins the same 3-minute match.
- **Rooms:** create one under City vs city and send the link. Each friend picks their own city (up to 6 in a room), and the host starts. Someone who arrives during a match with a new city joins the next round. A link works until two hours after everyone has left, or until the server restarts.
- **All India:** the first thing everyone sees. 12 cities on one shared map, in a war from Monday to Sunday. Every night at 9pm India time the top 3 win gold, silver and bronze, worth 3, 2 and 1 points, and level cities share a place. The most points on Sunday at 9pm wins the week, then the map is cleared. A player keeps one city for the day.
- **See who is playing:** a marker with a name walks to each tile it touches, and a short line says who took what. 🙂 is a real person and 🤖 is a bot, always named like "Dosa Bot".
- **The crown:** the real player who takes the most tiles for a city (at least 5) is its King, Queen or Champion, shown on the city's card and on the map. The one with the most of everyone rules all of India, or the match. Bots can't win a crown. In All India the crowns are free again after 9pm, and in a match each round. The nickname is optional, everyone in the battle sees it, and links, phone numbers and the worst words are refused.
- **Last day's winners:** the start screen shows who won the last day of the war, and who wore the crown.
- **Fort prize:** whoever lands the final hit on a fort also gets full energy and a ready Blast.
- **Blast:** take 8 tiles to charge it, then hit a tile and everything around it. It can jump one tile past your land, and the tiles in reach turn gold.
- **Swipe:** drag from a tile you can take to take several in a row. Drag from anywhere else to move the map.
- **Gifts:** ⚡ full energy, 💣 a ready Blast, 🎨 paint for the empty tiles around it. The first city to take the tile gets it.
- **Comeback boost:** a city with less than half the leader's score fills energy twice as fast.
- **Big cities slow down:** in the war, a city holding more than a tenth of the map (`warFair`) fills energy slower as it grows. In a simulation, one player tapping nonstop for six hours, with Blasts and gifts, held about a third of India instead of 99%.
- **Final 45 seconds:** everyone's energy fills twice as fast. In the war it is the hour before 9pm.
- **While you were away:** a returning player hears which city took their land. The last tiles are remembered in their own browser.
- **Today's cities:** a daily ranking of tiles taken by real people. Bots don't count. The war adds to it every 20 seconds, and a match when it ends. The day follows India time.
- **Streak and personal best:** kept in the player's own browser.
- **Your city:** the page asks for the player's location once and picks the closest city. The position stays in the browser. It needs https (or localhost), and anyone can change city.
- **Cheers:** six emoji that float up from your city for everyone in the battle.
- **Sound:** made in the browser (`public/sound.js`), with a mute button. No audio files.

## Play it here

```bash
npm install
npm start
```

Open http://localhost:3040. Friends on the same Wi-Fi can use your computer's network address with `:3040`.

## Rules

- Tap a tile that touches your colour. An empty tile takes 1 tap, an enemy tile shows how many taps it needs.
- Tap your own tiles to strengthen them, up to 5 taps.
- You have 10 energy. One comes back every 2 seconds in a chosen-cities match, and every 5 seconds in All India.
- A tile is 1 point and a fort is 20. The most points at the end wins.
- In the war, bots stand still unless a real person is online and has joined or tapped in the last 5 minutes. A city that has not grown since the start wins no medal.
- While someone plays, the cities touching theirs and the three nearest join in: they take empty land, repair, and attack that person's city. Bots never attack a city with nobody playing, so land that people win stays won overnight.
- Bots, called defenders in the game, play until real people are playing for two different cities in a battle. Then they leave, and they come back when only one city has a real person. Friends on the same side keep them. Someone who hasn't tapped for five minutes doesn't count. In a room, cities the host gave to the computer keep their bots. Bots follow the same rules and are never counted as people.

## Settings

| Name | Default | What it does |
| --- | --- | --- |
| `WAR_DAY_MINUTES` | 1440 | Length of one day of the war. Only change it to test: 1 gives a seven-minute week, and medals no longer fall at 9pm |
| `DUEL_MINUTES` | 3 | Length of a chosen-cities match |
| `DUEL_BOTS` | 6 | Bots per side in a chosen-cities match. Longer battlefields get more |
| `MAX_DUELS` | 300 | Most chosen-cities matches at once |
| `MAX_ROOMS` | 2000 | Most rooms open at once |
| `BOT_SEATS` | 8 | Bots per city in All India until two cities have real people. 0 turns bots off |
| `PORT` | 3040 | Port to listen on |
| `MAX_SOCKETS` | 5000 | Most people connected at once |
| `DATA_DIR` | `data` | Where the All India game is saved, every 10 seconds |

## Check it

```bash
npm test
PEOPLE=1500 DUELS=150 npm run crowd
```

`crowd` sends pretend players to the server on this computer. Do not run it during a real event.

## Put it online (Fly.io, Singapore)

Needs a Fly.io account with a card and the `flyctl` tool. Run these in this folder. Git is not needed.

1. `fly auth login`
2. `fly apps create bharat-battle` (if the name is taken, pick another and change `app` in `fly.toml`)
3. `fly volumes create game_data --region sin --size 1`
4. `fly secrets set STATS_KEY=<a long password you make up>`
5. `fly deploy --ha=false`

The game is then at `https://<name>.fly.dev`, and your numbers are at `/stats?key=<that password>`.
Run it on one machine only, because everyone must share one live map. For a big event, give that machine more power with `fly scale vm`.
Updating restarts the server: All India carries on, but chosen-cities matches start again.

| Name | Default | What it does |
| --- | --- | --- |
| `STATS_KEY` | none | Password for the numbers page. Without it the page is off. It shows visits, players and how many came back the next day |
| `PUBLIC_URL` | worked out | The site's address, if you use your own domain |
| `IP_HEADER` | none | Where the host puts the visitor's address. Set for Fly.io in `fly.toml` |
| `MAX_PER_IP` | 150 | Most connections from one address |

## Before a public launch

- Compare the map outline with the official Survey of India map. This one is a rough shape drawn for a game.
- Someone using many private windows can still play as several people.
- To change the cities or forts, edit the lists at the top of `public/world.js`.
