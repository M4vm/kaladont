# Kaladont

Multiplayer Serbian word-chain game you host on your own computer.

## Run it

1. Download the repo (Code → Download ZIP) and unzip it, or `git clone` it.
2. Double-click **install.bat**. It checks for Node.js (and offers to install it with winget if it is missing), then installs the game files.
3. Double-click **start.bat** to start the server. Double-click **stop.bat**, or close the server window, to stop it.

Or from a terminal: `npm install` then `npm start`.

The console prints two addresses:

- `http://localhost:47321` (you)
- `http://192.168.x.x:47321` (friends on the same Wi-Fi/LAN)

The first time you run it, Windows Firewall may ask whether to allow Node.js. Allow it on **Private networks**, or LAN friends won't be able to connect.

**Friends outside your home network** need one of these:
- **Tailscale** (easiest): everyone installs it and joins your tailnet, then opens `http://<your-tailscale-ip>:47321`.
- **Port forwarding**: forward TCP port 47321 on your router to this PC, then share `http://<your-public-ip>:47321`.

To use a different port, run `$env:PORT=8080; npm start`.

## Rules (as implemented)

- Each word must start with the **last two letters** of the previous one. `lj`, `nj` and `dž` count as one letter.
- Typing without diacritics (`kuca` = `kuća`) and in Cyrillic both work.
- No repeated words. If you run out of time or give up, you're out and the next player starts a fresh word.
- **Kaladont rule:** a word ending in `nt` knocks out the next player. You can't open a round with one.
- Last player standing wins.

## Lobby settings (host only)

- Time per turn: none, or 15–90 s
- Minimum word length
- Accepted words: Serbian dictionary (+ custom words), custom words only, or anything
- Custom word list
- Kaladont rule on/off
- Slang words on/off (on by default, dictionary mode only): about 400 common slang words from `data/slang.txt`, which you can edit

Words are checked against the `dictionary-sr-latn` Hunspell word list (~250k words, including inflected forms).

Players can type without diacritics: accepted words are shown with their proper spelling (`zaba` → `žaba`, `sesir` → `šešir`, `djak` → `đak`). When both spellings are real words, the more common one wins, using `data/sr_50k.txt` from [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (OpenSubtitles, CC BY-SA 4.0). A word typed as a real word is only changed when the other spelling is at least twice as common, so `kasa` stays `kasa`. Typing the diacritic yourself always wins.

## License

The code is released under the [MIT License](LICENSE). `data/sr_50k.txt` comes from [FrequencyWords](https://github.com/hermitdave/FrequencyWords) and stays under CC BY-SA 4.0. The `dictionary-sr-latn` package installed by npm has its own license.
