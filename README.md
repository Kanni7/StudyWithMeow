<div align="center">

<img src="favicon.svg" width="88" alt="Study With Meow logo">

# Study With Meow

**A cozy Pomodoro timer with a cat who studies alongside you.**

An aesthetic study timer, calm music, beautiful wallpapers, a little task list, and a kitten you can name.

[**studywithmeow-rho.vercel.app**](https://studywithmeow-rho.vercel.app) ·
[Help](https://studywithmeow-rho.vercel.app/help/) ·
[Privacy](https://studywithmeow-rho.vercel.app/privacy/)

![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![No framework](https://img.shields.io/badge/framework-none-f5e6dc)
![Deployed on Vercel](https://img.shields.io/badge/deployed%20on-Vercel-000?logo=vercel)

<img src="docs/screenshots/hero.jpg" alt="Study With Meow: the Pomodoro timer on the left and Mochi the cat studying with a pencil and notebook on the right, over a pink sunset lake wallpaper">

</div>

## Features

Everything is free: there are no plans, subscriptions or payments.

**The study desk**

- **Pomodoro timer**: focus, short break and long break, with a long break after every four focus sessions. Every length can be set from 1 to 180 minutes.
- **A cat companion**: Mochi studies with you while the timer runs and naps on your breaks. Pat, play ball, stretch together, or give a tiny treat. Rename your kitten to make them yours.
- **Little intentions**: a task list where the current task appears under the countdown.
- **Set the mood**: soft piano, rainfall and brown noise, all generated live with the Web Audio API (no audio files). You can also play your own music file or connect Spotify.
- **Twelve wallpapers**: Peach hour, Secret garden, Rainy escape, Alpine morning, After-hours library, Coastal blossoms, Wisteria steps, Water lily hour, Rainy bookshop, Lantern cove, After the rain and Palm lake.
- **Focus mode**: hides everything except the timer, the cat and a small music dock.
- **Nothing to sign up for**: tasks, settings, your kitten's name and today's focus total are kept in your browser's `localStorage`.

**My desk**

- Five kittens (Mochi, Luna, Pip, PeePee and Coco) and six outfits
- Saved spaces: wallpaper, rhythm and sound together
- A four-layer ambience mixer: rain, café, fireplace and piano
- A study journal with subject history, a daily goal and CSV export
- Account backup: sign in with Google to save your setup and restore it on another device
- Shared study rooms for up to six people: everyone runs their own timer, and friends' kittens sit at your desk showing their countdowns. The host can make everyone follow one timer instead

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

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/Kanni7/StudyWithMeow.git
cd StudyWithMeow
npm install
npm run dev
```

`npm run dev` compiles the TypeScript in watch mode, serves the site at <http://localhost:3000>, and opens it in your browser. It also runs the account API in `api/`, so sign-in works locally once Firebase is set up. Set `PORT` to use a different port, or `BROWSER=none` to skip opening a tab.

| Command | What it does |
| --- | --- |
| `npm run dev` | Watch-compile `src/` and serve the site locally |
| `npm run build` | Write `js/config.mjs` and compile `src/` into `js/` |
| `npm run typecheck` | Type-check without writing any files |

### Spotify (optional)

The Spotify button uses the Authorization Code flow with PKCE, so no client secret is needed. Spotify Premium is required for playback.

1. Create an app at [developer.spotify.com](https://developer.spotify.com/dashboard) and copy its **Client ID**.
2. Add your site's URL as a redirect URI. For local testing, add `http://127.0.0.1:3000/` and open the site at that address, because Spotify does not accept `localhost` redirects.
3. Put the ID in a `.env.local` file in the project root. Git ignores this file.

   ```bash
   SPOTIFY_CLIENT_ID=your32characterclientid
   ```

Without a Client ID the site still works. The Spotify button just says it isn't set up yet.

### Accounts (Firebase)

Google sign-in and the account backup run through `/api/study`, a small backend in this repository (`api/study.js` and `server/study.js`). It uses Firebase Authentication to check who is signed in and Firestore to store one document per account.

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com).
2. **Authentication → Sign-in method:** turn on **Google**.
3. **Authentication → Settings → Authorized domains:** add every address the site runs on, such as `your-project.vercel.app` and your own domain. `localhost` is already there; add `127.0.0.1` too if you open the site that way.
4. **Firestore Database:** create a database in **production mode**. Only the backend reads and writes it, so no client access is needed.
5. **Project settings → General → Your apps:** add a **Web app** and note its `apiKey` and `appId`.
6. **Project settings → Service accounts:** click **Generate new private key**. Keep this file secret and never commit it.
7. Set these environment variables in Vercel, or in `.env.local` for local development:

   | Variable | Value |
   | --- | --- |
   | `FIREBASE_SERVICE_ACCOUNT` | The whole service account JSON file, pasted as is (in `.env.local`, on one line inside single quotes) or base64-encoded |
   | `FIREBASE_API_KEY` | The web app's `apiKey` |
   | `FIREBASE_APP_ID` | The web app's `appId` |
   | `FIREBASE_AUTH_DOMAIN` | Optional. Defaults to `<project-id>.firebaseapp.com` |

What works today:

| Action | Status |
| --- | --- |
| Sign in with Google | Works |
| Save the account backup | Works for every account |
| Restore the account backup | Works for every account that has saved one |
| Shared study rooms | Works for every account. Up to six people; rooms last 24 hours |

Each account has one document under **Firestore → members**, holding its email, when it was created, its latest backup and the study room it is in.

Each study room is one document under **Firestore → rooms**, holding its name, invite code, timer mode (`own` or `host`), the host's timer and each member's kitten name, cat, outfit, own timer and last check-in. To delete ended rooms automatically, add a TTL policy in **Firestore → Time-to-live** on the `rooms` collection group with the field `expiresAt`. Without it, ended rooms are deleted the next time someone opens them.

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
├── help/  privacy/       # Help, FAQs and privacy pages
├── assets/               # Wallpapers and cat sprites (.webp)
├── src/                  # TypeScript source, compiled to js/
│   ├── app.mts           # Timer, tasks, sounds, wallpapers and the cat
│   ├── core.mts          # Pure timer helpers
│   ├── cat-dialogue.mts  # Everything the cat says
│   ├── companions.mts    # Kittens, outfits and sprite frames
│   ├── room-friends.mts  # Friends' kittens at your desk in a shared study room
│   ├── spotify.mts       # Spotify connection and Web Playback SDK
│   ├── club.mts          # "My desk": accounts, mixer, journal and shared rooms
│   ├── club-audio.mts    # The four-layer ambience mixer
│   ├── sign-in-flow.mts  # Google sign-in helpers
│   └── membership.mts    # Saved rooms and study journal helpers
├── api/study.js          # Vercel Function for /api/study
├── server/study.js       # The account backend: sign-in checks and backups
└── scripts/
    ├── dev.mjs           # Local dev server, including /api
    └── write-config.mjs  # Writes js/config.mjs from SPOTIFY_CLIENT_ID
```

There is no framework and no bundler. The browser loads the compiled ES modules from `js/` directly, and `js/` is git-ignored.

**Outfit sprites:** Cozy scarf, Sage beanie and Daisy crown come from `assets/cat-mochi-wardrobe.webp`, `cat-luna-wardrobe.webp`, `cat-pip-wardrobe.webp`, `cat-peepee-wardrobe.webp` and `cat-coco-wardrobe.webp`. Each is a 1536×1024 sprite sheet of 3 columns (scarf, beanie, daisy crown) by 2 rows (resting on top, studying below). If a kitten's sheet is missing, the wardrobe hides those three outfits for that kitten.

## Deployment

The site is deployed on [Vercel](https://vercel.com). `vercel.json` runs `npm run build` and serves the project root, and Vercel turns `api/study.js` into the `/api/study` function.

1. Import the repository into Vercel.
2. Under **Settings → Environment Variables**, add the [Firebase variables](#accounts-firebase) and, optionally, `SPOTIFY_CLIENT_ID`.
3. Deploy. Environment variable changes only apply to new deployments, so redeploy after changing them.

Without the Firebase variables, everything except sign-in and backup still works, and sign-in reports that it could not load.

## Privacy

Your tasks, settings and study totals stay in your browser. Music files you choose are played locally and are never uploaded. See the [privacy page](https://studywithmeow-rho.vercel.app/privacy/) for details.

<div align="center"><sub>Made for slow mornings & small victories. 🐾</sub></div>
