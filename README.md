<div align="center">

<img src="favicon.svg" width="88" alt="Study With Meow logo">

# Study With Meow

**A cozy Pomodoro timer with a cat who studies alongside you.**

An aesthetic study timer, calm music, beautiful wallpapers, a little task list, and a kitten you can name.

[**studywithcat.online**](https://studywithcat.online) ·
[Help](https://studywithcat.online/help/) ·
[Privacy](https://studywithcat.online/privacy/)

![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![No framework](https://img.shields.io/badge/framework-none-f5e6dc)
![Deployed on Vercel](https://img.shields.io/badge/deployed%20on-Vercel-000?logo=vercel)

<img src="docs/screenshots/hero.jpg" alt="Study With Meow: the Pomodoro timer on the left and Mochi the cat studying with a pencil and notebook on the right, over a pink sunset lake wallpaper">

</div>

## Features

**The study desk (free)**

- **Pomodoro timer**: focus, short break and long break, with a long break after every four focus sessions. Every length can be set from 1 to 180 minutes.
- **A cat companion**: Mochi studies with you while the timer runs and naps on your breaks. Pat, play ball, stretch together, or give a tiny treat. Rename your kitten to make them yours.
- **Little intentions**: a task list where the current task appears under the countdown.
- **Set the mood**: soft piano, rainfall and brown noise, all generated live with the Web Audio API (no audio files). You can also play your own music file or connect Spotify.
- **Six wallpapers**: Peach hour, Secret garden, Rainy escape, Alpine morning, After-hours library and Coastal blossoms.
- **Focus mode**: hides everything except the timer, the cat and a small music dock.
- **Nothing to sign up for**: tasks, settings, your kitten's name and today's focus total are kept in your browser's `localStorage`.

**My desk (premium plans)**

- Three kittens (Mochi, Luna and Pip) and fitted outfits
- Saved spaces: wallpaper, rhythm and sound together
- A four-layer ambience mixer: rain, café, fireplace and piano
- A study journal with subject history, a daily goal and CSV export
- Private shared study rooms for up to six people, with a shared timer

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/focus-mode.jpg" alt="Focus mode in the After-hours library wallpaper with a 42:08 countdown and the music dock"><br><sub><b>Focus mode</b>: just the timer, your cat and the music dock</sub></td>
    <td width="50%"><img src="docs/screenshots/break.jpg" alt="A short break in the Alpine morning wallpaper, with Mochi napping"><br><sub><b>Break time</b>: Mochi takes a nap too</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/desk-tools.jpg" alt="Three cards: a task list, the sound player, and wallpaper thumbnails"><br><sub><b>Your desk</b>: tasks, sounds and scenery</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/rooms.jpg" alt="The Find your happy place dialog showing six wallpapers"><br><sub><b>Six places to study</b></sub></td>
    <td><img src="docs/screenshots/settings.jpg" alt="The Your study rhythm dialog with focus, short break and long break lengths"><br><sub><b>Your study rhythm</b>: pick your own lengths</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/wardrobe.jpg" alt="The Find your study buddy dialog with three kittens and outfits"><br><sub><b>Find your study buddy</b>: kittens and outfits</sub></td>
    <td><img src="docs/screenshots/mixer.jpg" alt="The Mix your atmosphere dialog with rain, café, fireplace and piano sliders"><br><sub><b>Ambience mixer</b>: layer rain, café, fire and piano</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/reports.jpg" alt="The study journal showing 335 minutes this week and per-subject bars"><br><sub><b>Study journal</b>: weekly minutes, subjects and a daily goal</sub></td>
    <td align="center"><img src="docs/screenshots/mobile.jpg" width="200" alt="Study With Meow on a phone screen"><br><sub><b>Works on phones too</b></sub></td>
  </tr>
</table>

## Getting started

You need [Node.js](https://nodejs.org) 20.12 or newer.

```bash
git clone https://github.com/Kanni7/StudyWithMeow.git
cd StudyWithMeow
npm install
npm run dev
```

`npm run dev` compiles the TypeScript in watch mode, serves the site at <http://localhost:3000>, and opens it in your browser. Set `PORT` to use a different port.

| Command | What it does |
| --- | --- |
| `npm run dev` | Watch-compile `src/` and serve the site locally |
| `npm run build` | Write `js/config.mjs` and compile `src/` into `js/` |
| `npm run typecheck` | Type-check without writing any files |

> On `localhost` the premium features switch to a **Scholar Cat preview**, so you can try every part of the app without an account or payment.

### Spotify (optional)

The Spotify button uses the Authorization Code flow with PKCE, so no client secret is needed. Spotify Premium is required for playback.

1. Create an app at [developer.spotify.com](https://developer.spotify.com/dashboard) and copy its **Client ID**.
2. Add your site's URL as a redirect URI. For local testing, add `http://127.0.0.1:3000/` and open the site at that address, because Spotify does not accept `localhost` redirects.
3. Put the ID in a `.env.local` file in the project root. Git ignores this file.

   ```bash
   SPOTIFY_CLIENT_ID=your32characterclientid
   ```

Without a Client ID the site still works. The Spotify button just says it isn't set up yet.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> | Start or pause the timer |
| <kbd>F</kbd> | Turn focus mode on or off |
| <kbd>Esc</kbd> | Leave focus mode |

## Project structure

```
├── index.html            # The study desk
├── styles.css, flow.css  # Main page styles
├── club.css, club-flow.css
├── guides/               # Study guides (Pomodoro, 25/5 vs 50/10, cozy study room)
├── help/  privacy/       # Help, payment FAQs and privacy pages
├── assets/               # Wallpapers and cat sprites (.webp)
├── src/                  # TypeScript source, compiled to js/
│   ├── app.mts           # Timer, tasks, sounds, wallpapers and the cat
│   ├── core.mts          # Pure timer helpers
│   ├── cat-dialogue.mts  # Everything the cat says
│   ├── companions.mts    # Kittens, outfits and sprite frames
│   ├── spotify.mts       # Spotify connection and Web Playback SDK
│   ├── club.mts          # "My desk": accounts, mixer, journal and shared rooms
│   ├── club-audio.mts    # The four-layer ambience mixer
│   └── membership.mts    # Plans and feature access
└── scripts/
    ├── dev.mjs           # Local dev server
    └── write-config.mjs  # Writes js/config.mjs from SPOTIFY_CLIENT_ID
```

There is no framework and no bundler. The browser loads the compiled ES modules from `js/` directly, and `js/` is git-ignored.

## Deployment

The site is deployed on [Vercel](https://vercel.com). `vercel.json` runs `npm run build` and serves the project root.

1. Import the repository into Vercel.
2. Optionally, add `SPOTIFY_CLIENT_ID` under **Settings → Environment Variables**.
3. Deploy.

Accounts, payments and shared rooms use a `/api/study` backend (Firebase sign-in and Razorpay subscriptions), which is not in this repository. Without it, the free study desk works fully.

## Privacy

Your tasks, settings and study totals stay in your browser. Music files you choose are played locally and are never uploaded. See the [privacy page](https://studywithcat.online/privacy/) for details.

<div align="center"><sub>Made for slow mornings & small victories. 🐾</sub></div>
