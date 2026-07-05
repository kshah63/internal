# 🎯 Drill Portal

An in-house teaching portal for running question drills on a smart interactive TV.
You keep a bank of questions (imported from PDFs, generated with AI, or written by
hand), then run full-screen drills while teaching several students at once — with a
per-question timer, answer reveal, a random student picker, and a live scoreboard.

Run it either **locally** (free, on your own computer) or **hosted on the web**
(the TV just opens your URL — nothing needs to run at home). Data lives in plain
JSON files either way.

## Option A — run locally (free)

```bash
npm install
npm start
```

Then open **http://localhost:4600** on the computer. On the TV, open
`http://<your-computer's-IP>:4600` in the TV's browser — both devices must be on
the same Wi‑Fi/network. To find your computer's IP: `ipconfig` on Windows (look
for "IPv4 Address") or `ip a` / System Settings → Wi‑Fi on Mac/Linux. Works in
any modern browser; a wireless keyboard or the TV's touch screen both drive the
drill fine.

To use a different port: `PORT=8080 npm start`.

## Option B — host it on the web (Render)

The repo ships a `render.yaml` blueprint, so deployment is a few clicks:

1. Create a free account at [render.com](https://render.com) and connect your
   GitHub account.
2. Click **New → Blueprint**, pick this repository, and apply.
3. When prompted, set **`PORTAL_PASSWORD`** — required, this is what keeps
   strangers out of your portal — and optionally **`ANTHROPIC_API_KEY`** for AI
   generation.
4. Render gives you a URL like `https://drill-portal.onrender.com`. Open that on
   the TV (and anywhere else), sign in with your password, done.

Notes:
- The blueprint uses Render's **Starter plan (~$7/month)** because the question
  bank needs a persistent disk — free tiers wipe uploaded data on every restart.
- Any Docker-capable host (Railway, Fly.io, a VPS) also works via the included
  `Dockerfile`; set `DATA_DIR` to a mounted volume and `PORTAL_PASSWORD`.
- The password gate also works locally if you want it:
  `PORTAL_PASSWORD=something npm start`.

## Enabling AI question generation (optional)

The **Generate** tab can turn any topic or pasted material (including imported PDF
text) into ready-made questions using the Anthropic API:

```bash
ANTHROPIC_API_KEY=sk-ant-... npm start
```

(or set `ANTHROPIC_API_KEY` in your host's environment settings). Get a key at
[console.anthropic.com](https://console.anthropic.com). Without a key, the rest of
the portal works normally and the Generate tab shows setup instructions.

## What's inside

| Tab | What it does |
|---|---|
| **Drill** | Pick subject/topics/difficulty, question count, and a per-question timer, then start a full-screen drill. |
| **Bank** | Browse, search, edit, and delete saved questions. Start a drill straight from any filtered set. |
| **Import PDF** | Upload a question paper or paste text. Numbered questions, A/B/C/D options, `Answer:` lines, and trailing answer keys are detected automatically; you review and fix before saving. |
| **Generate** | AI-written questions from a topic and/or source material, reviewed before saving. |
| **Builder** | Write or edit individual questions (multiple choice, true/false, short answer). |
| **Class** | Manage the student roster and browse saved session results. |

### During a drill

- **Space** — reveal the answer, **→ / ←** — next / previous question
- **P** — random student picker (balances turns automatically), **F** — fullscreen, **Esc** — end screen
- After revealing, tap ✓ / ✗ next to student names to score them
  (easy = 1 pt, medium = 2 pts, hard = 3 pts)
- Finish (or End) shows the leaderboard; **Save session** stores the results under Class

## Data & backup

All state is in `data/` next to the server (or in `DATA_DIR` when hosted):
`questions.json`, `roster.json`, `sessions.json`. Copy that folder to back up or
move machines. Delete `questions.json` to re-seed the sample questions on next
start.

## Import format tips

The extractor recognizes text like:

```
1. What is 2 + 2?
A) 3
B) 4
C) 5
Answer: B

2. True or false: The sun is a star.
Answer: True

3. Name the capital of France.
Answer: Paris
```

Answer keys at the end of a document (`Answer Key  1. B  2. C`) are matched to the
right questions. Scanned/image-only PDFs have no extractable text — paste the
material into the Generate tab instead.
