# AGENTS.md

Guidance for coding agents working in this repository.

`CLAUDE.md` points here so the two files stay aligned.

## Project Overview

Pod Worker syncs YouTube podcast episodes into Supabase and a Google Doc with AI-generated summaries. The TypeScript worker fetches channel videos, retrieves transcripts, writes summaries, and replaces the Google Doc from database state. An optional Next.js app in `ui/` reads the same Supabase tables.

The scheduled GitHub Actions workflow is disabled. The file is kept as `.github/workflows/sync.yml.disabled` for reference. CI lives in `.github/workflows/ci.yml`.

## Development Commands

Root worker:

```bash
npm install
python -m pip install -r requirements.txt

npm run dev          # run from TypeScript (requires .env)
npm run build        # compile to dist/
npm start            # run dist/index.js
npm test
npm run lint
npm run typecheck
npm run knip
npm run format
```

UI (`ui/`):

```bash
cd ui
npm install
npm run dev
npm run lint
npm run typecheck
npm run knip
npm run build
```

Python 3.10+ is required for transcript and audio helpers.

## Architecture Overview

### Entry Point and Flow

`src/index.ts` orchestrates a sync:

1. Loads configuration from `CHANNELS_JSON` / `CHANNELS_JSON_BASE64`, or `config/channels.json`, plus environment variables
2. Initializes the Supabase client and Google Docs writer
3. Runs `PodcastProcessor`
4. Exits 0 on success or 1 when configuration, channel, transcript, or sync errors occur

### Core Processing Pipeline (`src/processor.ts`)

`PodcastProcessor.run()` for each enabled channel:

1. Fetch latest videos from the YouTube Data API
2. Keep videos inside `DAYS_TO_LOOK_BACK` that are not already fully processed
3. For each new video:
   - Upsert channel and video metadata
   - Reuse a stored transcript when one exists
   - Otherwise fetch captions through `scripts/youtube_helper.py` (`youtube-transcript-api`)
   - If captions fail, download audio with `yt-dlp` and transcribe with OpenAI `gpt-transcribe`
   - Generate a summary with the configured OpenAI model (default `gpt-6.1-terra`)
   - Store transcript and summary in Supabase
4. After all channels, replace the Google Doc from stored summaries

### Module Responsibilities

**src/config.ts**: Loads channels and validates required environment variables. Default model is `gpt-6.1-terra`. Optional `OPENAI_MODEL` and `OPENAI_MAX_OUTPUT_TOKENS` override summary settings.

**src/youtube.ts**: YouTube Data API listing plus Python-helper transcript and audio download. Drops videos of 3 minutes or less.

**src/openai.ts**: Episode summaries through the OpenAI Responses API, and file transcription through `gpt-transcribe`.

**src/docs.ts**: Replaces Google Doc content. Channels use Heading 1, episodes use Heading 2.

**src/supabase.ts**: Service-role Supabase client. Uses `ws` as the realtime transport on Node.

**src/logger.ts**: Console logger with timestamps.

**scripts/youtube_helper.py**: CLI used by the worker for caption fetch and audio download.

**types/database.ts**: Reference TypeScript types for the worker tables. The worker does not import this file.

**ui/**: Read-only Next.js browser for episodes and summaries, gated by `AUTH_TOKEN`. See the README for UI setup.

### Database Schema

`schema.sql` is the source of truth. Worker tables:

- `channels`
- `videos`
- `transcripts`
- `summaries`

The UI also uses `episode_flags` for watched/favorite state.

### Configuration

**config/channels.json** is gitignored. **config/channels.example.json** is the committed template. Prefer `CHANNELS_JSON` or `CHANNELS_JSON_BASE64` in CI.

Required environment variables:

- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `YOUTUBE_API_KEY`
- `OPENAI_API_KEY`
- `GOOGLE_DOCS_DOCUMENT_ID`
- `GOOGLE_DOCS_CLIENT_EMAIL`, `GOOGLE_DOCS_PRIVATE_KEY`

Optional:

- `OPENAI_MODEL` (default: `gpt-6.1-terra`)
- `OPENAI_MAX_OUTPUT_TOKENS` (default: `100000`)
- `DAYS_TO_LOOK_BACK` (default: 30)
- `MAX_RESULTS_PER_CHANNEL` (default: 10)
- `CHANNELS_JSON` / `CHANNELS_JSON_BASE64`
- `PYTHON_BIN`

### GitHub Actions

- `.github/workflows/ci.yml`: lint, typecheck, knip, format, tests, and builds for the worker and `ui/`
- `.github/workflows/sync.yml.disabled`: former daily sync workflow, kept as a reference and not executed
- `.github/workflows/cc-assistant.yml`: Claude Code Action for `@claude` mentions
- `.github/workflows/auto-merger-dependabot.yml`: auto-merge for Dependabot minor and patch updates

YouTube often blocks GitHub-hosted runner IPs. README deployment options cover a self-hosted runner or local cron.

## Important Patterns

### Error Handling

- Missing configuration exits immediately with status 1
- Per-video errors are logged and processing continues
- Transcript failures are recorded and cause a failing exit after the run
- Google Docs sync errors are collected and cause exit 1

### Caching

- Videos already stored with a transcript and summary are skipped
- Existing transcripts are reused
- Lookback is limited by `DAYS_TO_LOOK_BACK`

### Google Docs Syncing

Each run rebuilds the document from database summaries. Formatting is applied through the Docs API.

### Video Filtering

- Lookback window from `DAYS_TO_LOOK_BACK`
- YouTube Shorts (duration <= 3 minutes) are excluded
- Videos that fail both captions and ASR are marked transcript-unavailable

## Key Dependencies

- `googleapis` / `google-auth-library`: YouTube Data API and Google Docs API
- `youtube-transcript-api` and `yt-dlp`: caption fetch and audio download (`requirements.txt`)
- `openai`: summaries and GPT-Transcribe
- `@supabase/supabase-js`: database client
- Next.js app in `ui/`

## Privacy Model

- Channel lists stay in secrets or gitignored `config/channels.json`
- Credentials stay in `.env` or GitHub Secrets
- Each deployment is a single-user sync

## Known Constraints

- YouTube Shorts are filtered out
- Transcript fetching needs Python helpers and can fail on blocked IPs
- The worker uses the service role key
- The Google Doc is fully replaced on each sync
