# SAM Jet

Live scripture presentation for **Salvation Gospel Mission International (SGMI)**.

SAM Jet listens to the sermon and spots Bible references as the preacher says them, for example "John chapter three verse sixteen" or "Romans 8:28". The operator sees each verse in Preview and puts it on the projector or the livestream with one key.

## Arranging the screen

Drag the edge between two columns (Scriptures, Slides, Songs, Media, and the *On screen* side) to make one wider: a gold line shows the edge you are holding. SAM Jet remembers the widths on this computer. Double-click an edge to go back to the usual layout.

## Help and updates

- **Help:** press `F1` (or Settings → *Help guide*) for this guide inside SAM Jet, with a search box.
- **Updates:** each time SAM Jet opens (and every two hours while it runs) it checks for a new version. On Windows the update downloads by itself in the background; then the gold button shows **Restart**: press it, or simply close and reopen SAM Jet, and the new version is there, with the screens reopened. On a Mac a gold **Update** button opens the download page. Settings → *Updates* can turn the check off.

## Getting started

The first time SAM Jet opens, a **Getting started** checklist shows the steps before Sunday (projector, look, live listening, songs, plan, phones, backups, AI). The ticks appear by themselves as each step is done, and **Show me** opens the right place. Open it again from Settings or the keyboard list (`?`).

## What it does

- **Live detection:** transcribes the sermon through Deepgram and finds references, including spoken numbers ("first Corinthians thirteen four to seven") and follow-ons ("and verse seventeen…").
- **As it is said:** references go up while the preacher is still talking, as soon as they are complete ("Romans 8 28 says…" goes up at "says"; "Psalm one one…" waits for "nine"), and quoted verses are looked for in the words still coming in, not only when the sentence ends. With **Auto** on, spoken references go straight to the screen (Settings → *Auto mode* percentage), and quoted verses at their own percentage (Settings, 101 = never).
- **Fewer wrong quotes:** a quote needs words that are rare in the Bible ("shepherd … want"), so everyday church phrases ("the word of God", "see his glory") don't bring up verses; and when the preacher has just given a reference and reads it, other verses with the same words aren't added.
- **The way Pst Sam says references:** "Hebrews chapter 4 verse number 12" and "chapter number 20" are read as full references, so the verse goes up as he says it instead of the whole chapter.
- **Chapter first, verse after:** when the preacher names only a chapter ("Luke chapter four") the chapter is not put up; SAM Jet listens for the verse he then reads from it and finds it from just a few words ("the spirit of the Lord is upon me" → Luke 4:18). Weak quotes from a few words (under 57% while he is speaking, 54% at the end of a line) wait for more words, and Bible stories show only when the AI is at least 70% sure.
- **Staying on the verse he named:** after "John 8:44", other verses of John 8 that share a few of its words are treated as him reading 8:44 (the next three verses can still follow as he reads on). In a chapter he named a while ago, or after he named a verse, one everyday word pair ("sat down", "your father") is not enough to show a verse. A reference broken by a pause after "verse number" ("Proverbs chapter six verse number" … "17") is put together.
- **References finished after a pause, misheard and corrected:** "Hebrew chapter number" … "13 verse number five" is Hebrews 13:5, and so is "Hebrews number 13 verse 5". A verse that doesn't exist because "thirteen" was heard as "thirty" (Hebrews 5:30) is read as the teen (Hebrews 5:13). Within 10 seconds of a spoken verse, a number on its own ("…verse number 15," "14, the bible says") is the verse he moves to. "Verse two" after a verse he named goes up at once (90%), and after "Romans chapter eight" a "verse six" follows that chapter.
- **Chapters said without "chapter":** "Isaiah 53 … from verse seven to 12" is Isaiah 53:7-12 (the chapter is not put up on its own, and books that are everyday words, such as Job, Mark and Acts, need "chapter"). "Corinthian", "Galatian", "Ephesian", "Philippian", "Colossian" and "Thessalonian" are understood. "Verse 10" after a verse that was only found from his words (a quote), after two chapters named at once, or with another book named just before it, waits for the operator instead of going up by itself.
- **Staying with the chapter he is reading:** while he reads verse by verse ("verse number four", "verse number five"), a chapter mentioned in passing ("these are not stories in Genesis one") doesn't take "verse seven" away from it, and a quote from far ahead or behind in that chapter ("24 elders" is in Revelation 5:8 and 5:14) needs 76% (the next few verses don't). Two numbers followed by "verse" ("Job ten eight verse number one", where "thirty-eight" was misheard) wait for the operator instead of going up by themselves.
- **A verse in a translation, typed or said:** type "1 Corinthians 10:13 AMP" or "John 3:16 in the NKJV" in search, or the preacher says "Corinthians 10:13 amplified", and the translation switches with it (on this computer or online).
- **Translations asked for in a few words:** "Amplified version.", "New Living Translation?" or "with the New King James version" switch the translation, the same as "read it in the …". Copyrighted translations (AMP, NLT, NKJV, NIV…) switch at once when the church has imported its copy in Settings → Your own Bibles; otherwise SAM Jet says so.
- **The way preachers say it:** "Corinthians 8 verse 9" without a number means 1 Corinthians (or 2 Corinthians when the chapter and verse only exist there), the same for Thessalonians, Timothy, Peter, Samuel, Kings and Chronicles; Psalm numbers said short ("one one nine", "one twenty"); and a reference split by a pause ("James 1." … "verse 5").
- **Bible stories (AI):** with the Anthropic key, SAM Jet also finds the passages the preacher talks about without a reference, such as a Bible story retold in their own words ("Moses saw an Egyptian beating a Hebrew and killed him" → Exodus 2:11-12). They show in Detections with a purple **Story** tag and the reason; a line above Detections shows that it is working (or why not). Short sentences count ("David faced Goliath."). Settings → **Test AI with a Bible story** checks the key at once. Each sentence or two of speech is one short request; Settings can turn it off.
- **Quoted scripture:** finds verses the preacher quotes or paraphrases without giving a reference, such as "I can do all things through Christ who strengthens me". It works offline and checks the chosen Bible and the KJV. These show in Detected verses with a blue **Quoted** tag and a confidence score from 35% to 89%. They wait for the operator, so Auto mode only sends spoken references unless you lower its threshold.
- **Bible search:** type a reference (`jn 3:16`, `1 cor 13`, `ps 23`) or words (`shepherd`). Spelling mistakes in book names are forgiven (`mattew 5`, `galations 2:20`, `jhon 3:16`).
- **Preview → Live:** check a verse before it goes up. A queue lets you prepare verses before service.
- **Output window:** goes full screen on the projector or second screen. There are three looks:
  - **Full screen:** for the projector.
  - **Lower third:** for a screen behind the preacher.
  - **Lower third on green:** for OBS. Add a *Window Capture* of "SAM Jet Output" and a *Chroma Key* filter.
- **Timer:** press **Timer** (or `T`) to set up the run order for the service: Worship, Choir, Sermon and so on. Paste the order of service, or open a text file, PDF or photo of it. Press ▶ to start a part. While a timer runs, the bar under Live lets you pause, add or take off a minute, or go to the next part. The timer turns amber when time is short, and at zero it counts over or shows "Time up". It sits in the middle of the screen until scripture goes live, then glides into a corner and comes back when you clear. You can also open a **stage monitor** that shows only the timer, and choose the font, colours, corner and a transparent background for keying in OBS.
- **Bibles included (public domain):** KJV (default), BSB, ASV, BBE, YLT, Darby and Webster.

## The Scriptures screen

- **Live transcript:** press Start listening. Hover any line and click **+ Excerpt** to turn it into a slide.
- **Detections and Excerpts:** verses the preacher names, quotes or paraphrases, with **+ Queue** and **Present** buttons. Under Excerpts, **Find** picks the strongest lines said so far, or **Add your own**.
- **Live display:** everything that has been on screen this service. Double-click to show one again.
- **On screen:** what the room sees, with verse and chapter arrows and the Timer controls. The **Look** picker beside *On screen* changes the main screen's theme at once (full screen, lower third, your own themes), e.g. lower third while the message goes on.
- **The passage:** type a reference (`jn 3:16`) and the chapter opens with the verse picked. **Enter** once previews, **Enter** again goes live. **Tab** switches to searching by words. Click a verse to preview it, shift-click to take several together, double-click to show it.
- **Preview and Queue:** check a verse in your theme before it goes up, and line up verses and excerpts for the service.
- **Top bar:** **Live** (anything you preview goes straight to the screen), **Black** (black out everything, press again to bring it back) and **Clear** (take the words off, keep the background). Outputs, Timer and Settings sit on the right.
- **A translation the preacher names:** "John 3 verse 16 in the Amplified version" switches to AMP if it is in SAM Jet. Copyrighted translations (AMP, NKJV, NIV…) can't come with SAM Jet: import the church's copy in Settings → *Your own Bibles*.
- **Spoken commands:** "next verse" and "go back a verse" move the verse on screen. "Read that in the Basic English" switches translation (the 7 bundled Bibles; others show a message).
- **Settings → Clear a verse automatically after** a number of seconds.
- **Find a story:** type a story the way people say it, such as *Jesus at the well in Samaria*, *prodigal son* or *David and Goliath*, in the search box (Ref or Words). SAM Jet switches to Words and puts the passage first: John 4:5-26, Luke 15:11-32, 1 Samuel 17:32-51. It knows about 140 well-known stories by name. For anything else it finds the places where the important words come together in a few verses. It works offline, with no key.
- **Passages on a topic (AI):** in **Words** search, type a topic such as *faith in hard times* and press **Find passages on this topic with AI**. Claude (with the Anthropic key from Settings) suggests passages and why each fits; SAM Jet shows only those that exist in your chosen Bible, in its own words, ready to preview and show.
- **Long passages in parts:** a passage of more than about 80 words (Psalm 23:1-6, say) goes on screen in parts split between verses, so the words stay big. Press `→` for the next part. Change the length, or turn it off with 0, in Settings.

## Outputs, themes, alerts and remote control

- **Outputs** (top bar): add as many outputs as you need, for example the projector, a livestream feed and a screen in the overflow room. For each one choose its **screen** (or "No screen" for a feed used only in OBS), what it **shows** (everything, scripture only, song lyrics only, slides only, or the timer only for a stage monitor) and its **theme**. Under the theme, **Songs** can give song lyrics a look of their own on that output (for example full-screen scripture but lower-third lyrics). The first output's themes are also what the Preview and On screen monitors show.
- **OBS and vMix:** every output has a web address, for example `http://localhost:4316/output/livestream`. In OBS, add a **Browser Source** with that address at 1920 × 1080. With the built-in **Livestream (transparent)** theme, the words sit over the video with no green screen. To use it from another computer, turn on "Allow other computers on the church network" and use this computer's address instead of `localhost`.
- **Theme Designer** (Themes in the top bar): every theme is a 1920 × 1080 canvas. Click the scripture text, the reference, or anything you add (text such as the church name, shapes, pictures, QR codes) to select it; drag to move, pull a corner to resize (Shift keeps the shape), double-click text to edit it, arrow keys nudge, `Ctrl+Z`/`Ctrl+Y` undo and redo. The panel on the right sets position and size, font, weight, size (Auto fits the box), line height, letter spacing, colour and opacity, alignment, underline, capitals, the box behind the words, drop shadow and outline; with nothing selected it sets the background (gradient, colour, picture or transparent). Built-in themes are locked: press **Duplicate to edit**. Right-click a theme to use it on an output, duplicate it, export it as a file or delete it; **Import** brings a theme file back in. **Save changes** updates every screen using that theme. Backgrounds can also be **motion** (Flow, Aurora or Waves in three colours you choose; two built-in Motion themes) or a **video** (MP4 or WebM, muted and looping, with a darken slider); SAM Jet keeps a copy in its media folder and the video keeps playing as slides change. Zoom the canvas with the − / + buttons or Ctrl + mouse wheel. Slide decks follow the theme too: its font, colours and, for full-screen themes, its words area and extra items such as a logo.
- **Quick slides:** **Quick** under *On screen* has one-click messages: *Welcome*, *Please be seated*, *Please switch off your phones*, *Offering time*, *Let us pray*, *Altar call*, *First timers, please stand* and *The Grace*. Add your own, or right-click one to remove it. The phone remote has them too (`/api/control/quick?ref=<id>` for a Stream Deck).
- **The screen as a picture:** the camera button under *On screen* copies what's on screen as a 1920 × 1080 picture (or saves it as a PNG), in the first output's theme, ready to paste into WhatsApp, Instagram or a flyer. A see-through livestream theme uses the full-screen look instead.
- **Alerts** (top bar): show a message on every screen and the livestream, as a notice or an urgent red banner, at the top or bottom, still or scrolling, until cleared or for a set time.
- **Remote control:** a Stream Deck, Bitfocus Companion or lighting desk can press `next`, `prev`, `clear`, `black`, `logo`, `live`, `play`, `pause`, `fade` (music), `plan` (next plan item) and `planitem?i=0` (a plan item by position). Over HTTP use `GET` or `POST http://localhost:4316/api/control/next` (status at `/api/status`); over OSC send `/samjet/next` and so on to UDP port 8000 (turn OSC on under Outputs). Only allow network access on a network you trust.
- **Not yet:** NDI output. Use the OBS Browser Source above for now.

## Sunday tools

- **Service plan** (Plan in the top bar): list Sunday's order once (songs, scriptures, slide decks, parts like the offering or announcements, and reminders), each with a length. On Sunday the **Next** button under On screen, or the `N` key, starts each item: it goes on screen and the Timer starts for its length. **Save this plan as…** keeps it (e.g. *Sunday service*, *Midweek service*, *Night vigil*); next time pick it and press **Use this plan**, then change anything for that day without touching the saved one.
- **Pre-service loop** (Slides → open a deck → **Loop**): the pages play by themselves every few seconds, with an optional **countdown to the service** on the Timer. The loop stops when anything else goes on screen or when the countdown reaches zero.
- **Sermon recording** (Settings): while SAM Jet listens, it also records the sermon audio to *Documents › SAM Jet recordings* (Opus/WebM, about 30 MB an hour), saved piece by piece so a crash loses only seconds.
- **Inbox**: prayer requests, questions for the pastor and testimonies sent from the members' phone page arrive here (with a count on the button). They stay on this computer. Each phone can send up to five a minute. **Show on screen** puts a question or testimony up as a quote, e.g. for a Q&A time.

- **Stage display** (Outputs → Shows → *Stage display*): a plain screen for the preacher or worship leader with the time, the Timer, what is on screen **now** in large text, what comes **next** (the next verse, lyric slide, page or plan item), and messages typed under On screen (*Message to the stage display*, e.g. "5 minutes").
- **Speaker captions** (Caption under On screen): save the names and roles of the pastor, guest ministers and worship leader, then show one as a lower third on the livestream. Captions appear on outputs set to Everything or Scripture only.
- **Announcements from your calendar** (Slides → + New deck): paste the church calendar's iCal address (Google Calendar: Settings → your calendar → *Secret address in iCal format*) or open an .ics file, and SAM Jet makes a slide for each event in the coming weeks, ready to Loop before the service. The calendar is fetched only when you press the button.
- **Members' website** (Studio → *Export members' website*): writes a small website of everything published to members (sermon notes, devotionals) into a folder. SAM Jet does not upload it: put the folder on any web host (for example Netlify Drop or GitHub Pages) to share beyond the church Wi-Fi.

## Phones: members follow along, media team remote

- Turn on **Outputs → Allow other computers on the church network**, then look under **Outputs → Phones**.
- **Members** see the **order of service** from the plan as it goes (reminders stay private), the live words when shared, and the scripture.
- **Members** scan the QR code (press **Show this QR on screen** to put it on the projector) and see each verse on their phone as it goes up, earlier verses from today, and the sermon notes you **Publish to members** from the Content Studio. No app to install; phones must be on the same Wi-Fi as this computer.
- **Media team remote**: Next, Back, Clear, Black, Logo, Live on/off, and "show John 3:16" from a phone. It shows what is on screen and what comes next, can put a typed message on screen (e.g. a car blocking the gate), has **Play/Pause** while a video is up and **Fade music**, and lists the **service plan**: tap any item to start it, or press **Next in plan**. It asks for the PIN shown under Phones (**New PIN** changes it). Remote control from other devices always needs the PIN; from this computer (OBS, Companion) it doesn't.

## Languages

- Bibles: KJV, BSB, ASV, BBE, YLT, Darby and Webster (public domain), and **Yoruba (YOR), Igbo (IBO) and Hausa (HAU)** contemporary Bibles from Biblica, CC BY-SA 4.0 (see `data/bibles/LICENSE-Biblica.txt`; added with `scripts/build-ebible.mjs` from eBible.org).
- **Online Bibles (API.Bible)**: the Amplified, NKJV, NLT, The Message, NASB, CSB and other copyrighted translations, free for churches through API.Bible (American Bible Society). Sign up at api.bible (Starter plan: free, for ministries without ads or sales), create an app, and paste its key in Settings → *Online Bibles*. Press **Show the Bibles this key can use**, tick up to three copyrighted ones (open ones such as the WEB don't count), and Save: they appear under *Online (API.Bible)* in the translation list. Choose one there, or the preacher says "Amplified version", and verses go on screen in it; search, listening and the chapter list keep using the Bible on this computer. Each verse is fetched the first time it is shown (the internet is needed then) and kept on this computer for 30 days, so the free 5,000 look-ups a month go a long way. If the internet is slow, the local translation goes up first and the online words replace it as soon as they arrive. "via API.Bible" next to the translation list opens api.bible, and hovering it shows the publisher's copyright line. The key stays on this computer and is left out of backups unless you include keys.
- **Your own Bibles**: Settings → *Your own Bibles* → **Import a Bible…** reads e-Sword (.bblx), MySword, MyBible, Zefania XML, OSIS XML, USFM (or a zip of USFM files) and one-verse-per-line text files. SAM Jet shows how many verses it found and a sample (John 3:16), you confirm the name and short name (e.g. NKJV), and it appears beside the other Bibles, for search, live listening, two languages on screen and voice commands. Verses are lined up with the KJV's numbering. Only import Bibles your church may use: many modern translations are copyrighted. Encrypted e-Sword modules can't be read.
- **Two languages on screen**: Settings → *Second Bible shown under each verse*, e.g. KJV with Yoruba underneath.
- **Songs in two languages**: in the song editor, add the second-language lyrics with the same part names ([Verse 1], [Chorus]); both show on each slide.
- Saying "read it in Yoruba / Igbo / Hausa" switches the Bible.

## Tuning with the pastor's recordings

Make detection better and better with your own pastor's messages:

1. Under the transcript, press **Practise with a recording** and choose a recorded message (MP3, M4A, WAV, or a video). SAM Jet listens to it exactly as on Sunday (Deepgram), at 1×, 1.25× or 1.5×, with **Hear it** to play it through the speakers too. Practice stays out of the service report, the Sermons library and the live words.
2. Mark each detection **✓ right** or **✗ wrong**, and on a transcript line where it missed something, press **+ Missed verse** and type the verse (e.g. Psalm 119:8). The **Tuning** window shows every line with its time in the recording, and can be opened again later.
3. **Copy report** (or **Save report…**) and send it to the SAM Jet team: it has the pastor's exact words for each miss and wrong detection, so the rules can be fixed and tested with them.
4. After each update, open the session and press **Check again with this version**: detection runs on the same words again (no audio, no cost) and shows which misses are now caught.

**Words to listen for** (Settings): add the pastor's name, the church's name, places and Yoruba, Igbo or Hausa words he uses, one per line; Deepgram listens out for them, live and in practice.

## Sermon library

**Sermons** (top bar) lists every sermon SAM Jet has listened to, newest first:
- who preached (from the speaker caption shown), the scriptures read, how long it was and its word count;
- the transcript, and the audio recording if *Record the sermon audio* was on (**Play the recording** opens it; **Show the file** finds it in Documents › SAM Jet recordings);
- anything written from it in the Content Studio.

Give each sermon a title. **Search every sermon** finds words across all the transcripts ("forgiveness", "waiting is not wasting"), with the place highlighted; click a result to open that sermon at that moment. **Copy the transcript**, or **Write notes or a devotional from it** in the Content Studio.

## Live words: captions and translation

- **Settings → Live words:** while SAM Jet is listening, the preacher's words go to members' phones (a **Live words** tab on the members' page), so members who are deaf or hard of hearing, or far from the speakers, can read along. It is off until you turn it on.
- **Subtitles:** in Outputs, set **Subtitles** on an output (e.g. the livestream) to *As spoken* or *Translated*. The latest words show along the bottom for a few seconds, and step aside while a lower-third slide is up.
- **Translation:** type a language (Yoruba, Igbo, Hausa, Nigerian Pidgin, French…) and, with the Anthropic key, each sentence or two is translated by Claude and shown on phones (members choose *As spoken* or the language) and on outputs set to *Translated*. Each passage is one short request, so a 40-minute sermon is a few hundred small requests on the church's Anthropic account.

## Prayer team

- The prayer team opens `http://<this computer>:4316/prayer` on their phones (QR code in Outputs → Phones; same PIN as the remote). Prayer requests, questions and testimonies from members' phones appear as they arrive, and **Mark prayed for** marks them done here and in SAM Jet's Inbox.
- The words only travel with the PIN: the network only hears that something changed.

## Ushers and first timers

- Ushers open `http://<this computer>:4316/ushers` on their phones (QR code in Outputs → Phones; same PIN as the remote). They count **men, women and children** with big + / − buttons and add **first timers' names** (and where they are from). **Save to SAM Jet** sends it; the latest save for the day counts, so several ushers can update it.
- The figures go into the **service report**. **Report → Welcome them on screen** puts up a welcome slide with the first timers' names.
- Only names are kept: the page asks ushers not to type phone numbers.

## On Sunday: reliability

- **Screens come back by themselves:** SAM Jet remembers which screens were open. If it is restarted, or closes unexpectedly, they open again when it starts (Settings → *On Sunday* can turn this off).
- **No sleeping:** while a screen is open, the computer and projector are kept awake (no screen saver or sleep in the middle of the sermon).
- **Backups somewhere safe:** Settings → Backup → **Also keep the daily backup in a folder…** copies each day's backup to a folder you choose, such as a USB stick or a OneDrive or Google Drive folder. Backups never contain the API keys.
- **When listening won't start:** if Deepgram can't be reached, SAM Jet checks why and says so under **Start listening**:
  - **the key was refused:** open the church setup file again;
  - **the account is out of credit:** add credit at console.deepgram.com;
  - **something on the computer is blocking SAM Jet:** an antivirus such as 360 Total Security, a firewall or a proxy. Allow SAM Jet in it, and check the computer's date and time.
- Press **?** for every keyboard key.

## Backup

- SAM Jet saves a backup of songs, decks, themes, transcripts and settings every day it is opened (the last 14 days, in the app's data folder under `backups`). API keys are left out.
- Settings → **Back up everything** saves one file (keep a copy on a USB stick); **Restore from a backup** shows what the file holds, then replaces the library and restarts. Background videos are not included.

## Word study (Greek and Hebrew)

- In the Detections panel, **Word study** searches Strong's Greek and Hebrew dictionary by Greek or Hebrew word (`agape`, `chesed`, `shalom`), English word (`grace`) or Strong's number (`G26`, `H430`). Each entry shows the original word, transliteration, pronunciation, definition, how the KJV translates it and where it comes from, with **Present** and **+ Queue**.
- **The verse in Greek or Hebrew:** for the verse in Preview or on screen, Word study shows its original words (Hebrew right to left), each with its English meaning. Click a word for its Strong's entry.
- When the preacher says "the Greek word here is agape" or "in the Hebrew, chesed", the tab opens with that word.
- Data: Strong's dictionaries in JSON by Open Scriptures (CC-BY-SA), see `data/lexicon/LICENSE.txt`. Greek and Hebrew text: STEPBible.org TAGNT/TAHOT from Tyndale House Cambridge (CC BY 4.0), see `data/interlinear/LICENSE.txt`; rebuild with `node scripts/build-interlinear.mjs <folder>`. Rebuild with `node scripts/build-lexicon.mjs <greek.js> <hebrew.js>` from https://github.com/openscriptures/strongs.

## Content Studio

- **Studio** in the top bar. Every sermon SAM Jet listens to is saved under **Transcripts**, with the verses detected in it.
- Pick **Sermon note**, **Newsletter**, **Daily devotional** (3, 5 or 7 days), **Tract material** or **Church publication**, choose the sermon, and press **Write with AI**. The text appears as it is written. It keeps to what was preached and quotes Bible verses only from the verses detected in the sermon; always read it through before sharing.
- Writing with AI uses Claude (Claude Opus 5.5) through your own **Anthropic API key**, added in Settings (from console.anthropic.com; each piece costs a small amount on that account). The key stays on this computer and is never sent to the screens or the web server. Without a key, **Draft without AI** lays out the sermon's verses and strongest lines for you to finish.
- Edit, **Copy**, **Save as text**, **Save as PDF**, or **Make slides** (a sermon note becomes a deck in the Slides tab).

## The Slides screen

- **+ New deck:** paste your sermon notes or outline and press **Build deck**. The first line becomes the title page. Headings (`1.`, `Point 2:`, `#`, `Response:`) start a page of points and bullets fill it. A Bible reference on its own line becomes a scripture page with the verse text, and a line in quotation marks becomes a quote. This uses simple rules, not AI. You can also start a blank deck, or import a **PowerPoint** (text and the first picture on each slide), a **PDF** (each page exactly as printed) or **pictures**.
- **Present:** click a page to preview it, double-click to put it on screen, drag pages to reorder. `Space`/`PgDn` next page, `PgUp` back.
- **Edit a page:** choose its layout (Title, Points, Announcement, Scripture, Quote, Picture), heading, text, picture and speaker notes. Type a reference on a Scripture page and the verse is looked up.
- **Speaker notes on the stage display:** the notes on a page show to the preacher on a stage display output (never on the projector or livestream).
- **Announcements from text:** in **+ New deck**, paste the bulletin or the WhatsApp announcements and press **Make announcement slides**: each numbered or bulleted item (or paragraph) becomes a slide, with the words before a colon as its heading. WhatsApp's *bold* and _italic_ marks are removed.
- **Celebrations this week:** type the birthday and wedding-anniversary celebrants (one per line) and press **Make celebration slides** for *Happy Birthday* and *Happy Wedding Anniversary* slides, up to 8 names each.
- **As the sermon goes:** while listening, SAM Jet suggests the page the preacher has reached, ready to present with one click.
- **Export** any deck to PowerPoint or PDF. Right-click a deck to rename, duplicate or delete it.

## The Songs screen

- **Bring your songs in** (press **+ Add songs**): SAM Jet can find EasyWorship 6/7 on this computer and read its whole song library. It also reads CCLI **SongSelect** downloads (.usr and the lyrics .txt, keeping the CCLI number, writers and copyright out of the words), **OpenSong** songs (with their chords and key), PowerPoint (.pptx), Word (.docx), PDF, text, ChordPro, OpenLyrics/OpenLP and ProPresenter 4–7 files, a whole folder at once, or lyrics you paste. Files can also be dropped on the library. Nothing is uploaded, and EasyWorship keeps working as before.
- **Drafts:** imported songs arrive as drafts so you can check the words before saving them to the library (one at a time, or **Save all drafts**).
- **Hymn numbers:** give a song its number in your hymnal (song editor → *Hymn number*); the library shows *Hymn 123*, typing the number in the search finds it, and when the preacher says "hymn number 123" during live listening, that hymn is selected in Songs, ready to show with `Space`.
- **Library:** search by title, author, CCLI number, or switch to **Lyrics** and type any line you remember. Double-click or `Enter` to present. Right-click to edit, add to the setlist or delete.
- **Slides:** click a slide to present it. List or Grid view. Each part of the song is split into slides of up to 4 lines (change it in Settings).
- **Keys:** `Space` / `PgDn` next slide, `PgUp` back, `1`–`9` that verse, `P` chorus, `O` bridge.
- **Songs it hears:** while listening, SAM Jet recognises a library song being sung and suggests it. Present it with one click, then **Follow singers** turns the slides as the worship team moves on, through repeated choruses too. Your team can take over with the keys at any time.
- **Setlist** (beside the Queue): plan Sunday's songs in order. Each song shows the key the band plays it in, and **Copy** puts the list with keys on the clipboard for the band's WhatsApp group. When one song ends, the next is ready, and SAM Jet listens for the next setlist song first.
- **CCLI:** add your church's CCLI licence number in Settings and the first slide of each song shows the song details and licence. Each song used is logged; export the log as a CSV for your CCLI report from Settings. SAM Jet does not license songs; your church's own licence still applies.
- **Chords for the band:** songs keep their chords, whether written inline in ChordPro style (`[G]Amazing [D]grace`) or on a line above the words. The words on the projector never show chords. Musicians see them on a stage display with **Chords** ticked (Outputs), or on their own phones and tablets at `http://<this computer>:4316/band` (QR code in Outputs → Phones). Use the **Key − / +** buttons beside the song title to transpose for the band; the words don't change.
- **Not yet:** EasyWorship 2009 databases, searching for songs online, and a built-in hymnal.

## The Media screen

- **Pictures and videos:** press **+ Add** or drop files on the Media tab: announcement videos, testimonies, countdown videos, event photos (MP4, WebM, MOV, JPG, PNG, GIF, WebP). They are copied into SAM Jet's own folder on this computer.
- **On screen:** double-click or press **Show on screen**. Choose **Whole picture** (black bars if needed) or **Fill the screen** for each item, and whether a video plays on a loop.
- **Video controls** appear under *On screen*: Play/Pause, back to the start, Loop and a bar to move through the video, with the time left. Every screen and OBS output plays together. `Space` pauses, `R` restarts, `←` `→` go to the previous or next item.
- **Sound** comes from the screens ticked for **Sound** in Outputs: the first screen and OBS outputs at first, so the sound isn't doubled. The operator's monitor is always silent.
- **Background music:** add music files too (MP3, M4A, WAV, OGG) for walk-in, the offering or an altar call. Double-click to play. The music plays through this computer's sound (or another sound output you choose, e.g. a USB interface to the mixer), never on the screens. The music bar under *On screen* has Play/Pause, Next, **Fade out** (`F`), Shuffle and volume. When a video goes on screen, the music fades out by itself.
- Add a picture, video or music to the **service plan**, and play or pause videos from a Stream Deck or Companion with `/api/control/play` and `/api/control/pause`.

## Service report

Press **Report** (top bar) after the service. SAM Jet makes the report by itself from what went on screen that day:
- the order of service from the plan, with planned and actual minutes;
- speakers (from captions), scriptures (verses read in a row become one passage), songs with CCLI numbers;
- slides, videos, pictures, background music and sermon quotes;
- how long live listening ran, and how many prayer requests, questions and testimonies came from phones.

**Copy as text** to paste into WhatsApp or email, or **Save as PDF** for the church records. Earlier Sundays are in the list too. The logs stay on this computer (one small file a day).

## Keyboard

| Key | Action |
| --- | --- |
| `/` | Search |
| `Enter` `Enter` (in search) | Preview, then go live |
| `Tab` (in search) | Switch between reference and word search |
| `Space` | Send Preview live |
| `←` `→` | Previous / next verse on screen |
| `<` `>` | Previous / next chapter |
| `1`–`9` | Show that verse of the chapter (type `1` `6` for verse 16) |
| `C` or `Esc` | Clear the screen |
| `B` | Black out (press again to undo) |
| `L` | Live on/off |
| `Q` | Add Preview to the queue |
| `T` | Timer |

## Setting up at church

1. Install SAM Jet. Get the Windows `.exe` or Mac `.dmg` from the GitHub Actions "Build installers" run.
2. Create a Deepgram account at <https://console.deepgram.com>, make an API key, and paste it into **Settings**.

   **Church setup file (new installs).** The keys are never in the public download. On the computer that already has them, go to **Settings → Make a church setup file…** and send that file **privately**, for example on WhatsApp, to your media team. Never post it. On a new install, go to **Settings → Open church setup file…** to add the Deepgram key, plus the Anthropic and API.Bible keys and the online Bibles if you have them. Nothing else changes: songs, decks and themes stay as they are.
3. In **Settings**, choose the microphone. For the best accuracy, use a feed from the sound desk rather than a laptop mic.
4. Connect the projector, pick it under **Screen**, then click **Open output**.
5. Click **Start listening**. You can also type a sentence into the test box to try detection without a microphone.

**Auto** mode sends detections at or above the confidence you set in Settings (90% by default) straight to the screen. Otherwise they wait in Preview for the operator.

## Developing

```bash
npm install
npm start          # run the app (works from VS Code terminals too)
npm test           # reference detection and Bible tests
npm run dist:win   # build a Windows installer (on Windows)
npm run dist:mac   # build a Mac installer (on a Mac)
```

### Releasing a new version

Push a version tag and GitHub Actions builds the Windows and Mac installers and publishes them as a GitHub Release:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

Each computer type publishes its own installer in the release as soon as it is built: Windows doesn't wait for the Mac build (GitHub's Mac machines are sometimes busy for a long time), and the Mac files are added when they are ready. The tag sets the version inside the installers, and the release includes `latest.yml`, so SAM Jet on Windows can download and install it itself. SAM Jet checks for the newest release each time it opens and every two hours (Settings → *Updates* can turn this off). On Windows it downloads and installs it on the next restart; on a Mac the **Update** button opens the release page. Only GitHub's public release information is fetched; nothing about the church is sent.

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

## Before version 1.0

What is left, and what each needs:

- **Trying it on real Sundays:** live translation and passages on a topic with the church's own Anthropic key; phones on the church Wi-Fi (members, remote, ushers, band, prayer team); the projector and livestream with real videos and music through the sound desk.
- **One-click updates on Windows:** built in this version; the first time it can actually be used is when the version after this one is released.
- **Signed installers** (no "Windows protected your PC" or Mac warning, and one-click updates on Macs too): needs a code-signing certificate for Windows and an Apple Developer account for Mac, both bought in the church's name.
- **EasyWorship 2009 songs:** needs a copy of that older song database to build the importer from.
- **NDI output** (sending the screens over the network to video mixers as NDI): needs NewTek's NDI software and NDI equipment to test with. The OBS browser source works now.
