# UNO: Show 'Em No Mercy — Online Multiplayer

A zero-backend, browser-based **UNO Show 'Em No Mercy** multiplayer card game you can host for free on **GitHub Pages** and play with friends via **Room Codes** or **One-Click Invite Links**.

## Features
- **Online P2P Multiplayer (2–8 Players):** Powered by WebRTC (PeerJS). Create a room, copy the invite link (`?room=CODE`), and play across devices with zero server setup.
- **Authentic UNO No Mercy Deck & Rules:**
  - **Mercy Rule (25-Card Knockout):** Reach 25+ cards and you're immediately knocked out of the round.
  - **Brutal Stacking:** Stack `+2`, `+4`, `Wild Reverse +4`, `Wild +6`, and `Wild +10` (equal or higher value).
  - **Wild Color Roulette:** Next player chooses a color and draws until they pull that color.
  - **Discard All:** Play it to dump every card of that color in your hand at once.
  - **Skip Everyone:** Skips all other players so you immediately go again.
  - **7-0 Hand Swap:** `7` swaps hands with any chosen opponent; `0` rotates all hands in play direction.
  - **Draw Until Playable** & **UNO! / Catch!** penalties.
- **Solo Practice & AI Bots:** Add AI bots to fill empty seats or practice solo anytime.
- **Customizable Table Rules:** Toggle 7-0, Stacking, Draw Until Playable, Mercy Limit (20 / 25 / 30 / Off), and Turn Timers.
- **Table Chat, Quick Emoji Reactions & Synthesized Audio.**

## Play Locally
Just open `index.html` in any modern browser, or serve the folder over HTTP.

## Host on GitHub Pages
1. Push this repository to GitHub (`main` branch).
2. Go to **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select `main` and `/ (root)`, and click **Save**.
4. Open `https://<your-github-username>.github.io/<repo-name>/` and share rooms with your friends!
