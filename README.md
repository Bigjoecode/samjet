# SAM Jet

Live scripture presentation for **Salvation Gospel Mission International (SGMI)**.

SAM Jet listens to the sermon and spots Bible references as the preacher says them, for example "John chapter three verse sixteen" or "Romans 8:28". The operator sees each verse in Preview and puts it on the projector or the livestream with one key.

## What it does (Phase 1)

- **Live detection:** transcribes the sermon through Deepgram and finds references, including spoken numbers ("first Corinthians thirteen four to seven") and follow-ons ("and verse seventeen…").
- **Bible search:** type a reference (`jn 3:16`, `1 cor 13`, `ps 23`) or words (`shepherd`).
- **Preview → Live:** check a verse before it goes up. A queue lets you prepare verses before service.
- **Output window:** goes full screen on the projector or second screen. There are three looks:
  - **Full screen:** for the projector.
  - **Lower third:** for a screen behind the preacher.
  - **Lower third on green:** for OBS. Add a *Window Capture* of "SAM Jet Output" and a *Chroma Key* filter.
- **Bibles included (public domain):** KJV (default), BSB, ASV, BBE, YLT, Darby and Webster.

## Keyboard

| Key | Action |
| --- | --- |
| `/` | Search |
| `Enter` (in search) | Preview the top result (`Ctrl+Enter` sends it live) |
| `Space` | Send Preview live |
| `←` `→` | Previous / next verse on screen |
| `B` or `Esc` | Blank screen |
| `L` | Show the SAM Jet logo |
| `Q` | Add Preview to the queue |

## Setting up at church

1. Install SAM Jet. Get the Windows `.exe` or Mac `.dmg` from the GitHub Actions "Build installers" run.
2. Create a Deepgram account at <https://console.deepgram.com>, make an API key, and paste it into **Settings**.
3. In **Settings**, choose the microphone. For the best accuracy, use a feed from the sound desk rather than a laptop mic.
4. Connect the projector, pick it under **Screen**, then click **Open output**.
5. Click **Start listening**. You can also type a sentence into the test box to try detection without a microphone.

**Auto** mode sends detections at or above the confidence you set in Settings (90% by default) straight to the screen. Otherwise they wait in Preview for the operator.

## Developing

```bash
npm install
npm start          # run the app
npm test           # reference detection and Bible tests
npm run dist:win   # build a Windows installer (on Windows)
npm run dist:mac   # build a Mac installer (on a Mac)
```

The code is laid out like this:

- `src/main`: the Electron main process (windows, displays, settings).
- `src/renderer`: the operator screen and the output.
- `src/shared`: book names, the reference parser and the Bible helpers. These are plain JavaScript and are tested with `node --test`.

### Bible translations

The bundled Bibles live in `data/bibles` and are built from the public-domain files in [scrollmapper/bible_databases](https://github.com/scrollmapper/bible_databases):

```bash
node scripts/build-bibles.mjs path/to/bible_databases/formats/json
```

NIV, ESV, NKJV, NLT, NASB and AMP are under copyright. SAM Jet can only include them with permission or a license from each publisher (Biblica, Crossway, HarperCollins/Thomas Nelson, Tyndale, Lockman). Once you have a license, add a file in the same format to `data/bibles` and list it in `index.json`.

## Roadmap

- **Phase 2:** detection of paraphrased scripture (AI search by meaning), a song lyrics library, NDI output for OBS, and themes with the church's own backgrounds.
- **Phase 3:** saved sermon transcripts, AI sermon notes, and a members' phone app.
