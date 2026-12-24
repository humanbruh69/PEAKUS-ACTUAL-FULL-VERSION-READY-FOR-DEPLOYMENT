<a id="top"></a>

![Peakus — Your study desk in the browser](docs/peakus.svg)

<p align="center">
  <a href="#your-first-session">First session</a> &nbsp; · &nbsp;
  <a href="#inside-peakus">Features</a> &nbsp; · &nbsp;
  <a href="#run-locally">Quick start</a> &nbsp; · &nbsp;
  <a href="#development">Development</a>
</p>

**Peakus** brings a Pomodoro timer, notes, PDFs, and study rooms into one browser workspace. Keep a chapter open beside your notes, put rain in the background, and give yourself 25 minutes to answer one question.

## Your first session

1. **Pick a finish line.** Add a task like “Explain photosynthesis in three sentences.”
2. **Set the scene.** Choose a background, open your PDF, and start a 25-minute focus timer.
3. **Write from memory.** When the timer ends, close the PDF and write those three sentences in Notes.
4. **Plan the next round.** Turn anything you missed into a follow-up task, then take a break.

## Inside Peakus

| | What you can do |
| --- | --- |
| ⏱️ **Focus** | Save timer presets, alternate focus blocks with breaks, or extend a session when you're in flow. |
| 📖 **Study** | Annotate PDFs, keep notes, save links, and break tasks into subtasks. |
| 🌙 **Atmosphere** | Pair ambient sounds with a fireplace, ocean waves, or a video of your own. |
| 👥 **Study rooms** | Join friends in a shared space and use room chat to check in. |
| 📊 **Progress** | Look back at session history, compare focus time, and track your streak. |
| 💬 **Peakus CLI** | Ask Gemini about your notes or tasks from the built-in command window. |

## Run locally

Use **Node.js 24** and npm. Run these commands from a terminal with Git installed.

```sh
git clone https://github.com/humanbruh69/PEAKUS-ACTUAL-focus.git peakus
cd peakus
npm install
npm run dev
```

Open **[localhost:3000](http://localhost:3000)**. The Express server runs the API and serves the Vite app on the same port.

### Optional services

Copy [`.env.example`](.env.example) to `.env` in the project root and restart the server after changing values.

| Setting | Purpose |
| --- | --- |
| `PORT` | Change the local server port from `3000`. |
| `GEMINI_API_KEY` | Provide a server-side key for Gemini requests. |
| `YOUTUBE_API_KEY` | Enable YouTube Data API searches for videos and music. |

> [!IMPORTANT]
> Keep server keys in the ignored `.env` file. Vite exposes variables prefixed with `VITE_` to the browser.

**Hosting your own instance?** Peakus reads Firebase settings from [`firebase-applet-config.json`](firebase-applet-config.json). Point it at your own project, configure Authentication, and review and deploy the [Firestore rules](firestore.rules) before enabling cloud sync and study rooms.

## Development

The [React interface](src/components/) uses TypeScript and Tailwind CSS. The [timer engine](src/lib/pomodoroEngine.ts) and other app logic live in [`src/lib`](src/lib/). [`server.ts`](server.ts) handles API requests and serves the production build.

| Command | Purpose |
| --- | --- |
| `npm run lint` | Check TypeScript types without emitting files. |
| `node --import tsx --test src/lib/*.test.ts` | Run the library tests. |
| `npm run build` | Build the web app into `dist/`. |
| `npm start` | Serve the built app and API together after building. |

<p align="center"><a href="#top">Back to top ↑</a></p>
