# Engram guide

Engram helps you remember study material for the long term: you write exercises, and every day the app picks the ones you are about to forget. [Русская версия](guide.md)

## Installing

Installers are on the [Releases](https://github.com/airflech/engram/releases/latest) page and on the [website](https://airflech.github.io/engram/en/).

### macOS 11 and later

1. Download `Engram_…_universal.dmg`. It works on both Intel and Apple Silicon.
2. Open it and drag Engram into Applications.
3. Start Engram from Launchpad or Spotlight. To keep it at hand, right-click its Dock icon → Options → Keep in Dock.

Until the installer is signed with an Apple certificate, macOS says on first launch that the app was not opened. Click Done (not Move to Trash), open System Settings → Privacy & Security and click Open Anyway next to the message about Engram. You only need to do this once.

### Windows 10 and later

1. Download `Engram_…_x64-setup.exe` and run it.
2. Pick the installer language. No administrator rights are needed: Engram installs for the current user only.
3. On the last step, keep "Create desktop shortcut" checked.

If SmartScreen says "Windows protected your PC", click More info → Run anyway. This goes away once the installer is signed.

### Linux

- **Debian, Ubuntu, Mint:** `sudo apt install ./engram_…_amd64.deb`
- **Fedora, openSUSE:** `sudo dnf install ./engram-…x86_64.rpm`
- **Any distribution:** make `engram_…_amd64.AppImage` executable (`chmod +x`) and run it.

After installing a package, Engram appears in the applications menu under Education. To put a shortcut on the desktop, copy it there: `cp /usr/share/applications/engram*.desktop ~/Desktop/`. GNOME shows desktop icons only with an extension such as Desktop Icons NG.

### Updates

Engram checks for updates on start and offers to install a new version. Updates are signed: the app installs only builds from this repository. To check by hand, open Settings → Updates.

## How it is organized

- A **space** holds the topics of one course or exam, such as "Anatomy, year 2".
- A **topic** holds exercises and can hold subtopics nested to any depth.
- An **exercise** is one thing to remember. Several short exercises work better than one long one.
- **Tags** let you review across topics, for example everything tagged "exam".

Every topic has its own colour and a small print beside its name. Whole lines mean you remember the topic, dots mean it is being forgotten. You can change the colour on the topic's page.

The large print on the Today screen is your whole memory: every line is an exercise. A thin line has not been reviewed yet, a thick one is remembered, and a forgotten one crumbles into dots until you review it. Point at a line to see the exercise, click it to open the topic. In a library of more than 300 exercises, neighbours of one topic share a line.

## Exercise types

| Type          | What you do                                                  |
| ------------- | ------------------------------------------------------------ |
| Card          | Recall the answer; can also be asked the other way round     |
| Gaps          | Fill in the missing words                                    |
| Choice        | Pick one or several correct options                          |
| True or false | Judge a statement                                            |
| Typed answer  | Write the answer; small typos, case and accents are forgiven |
| Order         | Put items in order                                           |
| Pairs         | Join the pairs                                               |
| Groups        | Sort items into groups                                       |
| Diagram       | Name the hidden parts of a picture                           |
| Explanation   | Answer in your own words, then compare with a model answer   |

Questions and answers support Markdown, LaTeX formulas (`$a^2 + b^2 = c^2$`) and pictures: paste or drop a file into the field. An exercise can have a hint and an explanation shown after the answer.

## Reviewing

Today lists the exercises that are due. Those you are about to forget come first; topics are mixed.

When there is more than 10 minutes of work, you can choose below the button how long to study: 10, 20, 40 or 60 minutes a day, or everything at once. Engram remembers the choice; it starts at 20 minutes. If you used Engram before portions appeared, it stays at everything at once until you choose one. The rest waits until tomorrow, and after finishing a portion you can take another.

After a break, Engram tells you when you will catch up with the portion you chose, and warns you if it is too small. While the backlog does not fit into a portion, reviews start with what you remember best and new exercises wait.

One missed day a week does not break your streak if you study the day after.

- Engram checks exercises with a right answer (choice, typing, ordering…) itself. Before checking, say how sure you are: a lucky guess comes back sooner.
- You rate flashcards, pictures and explanations yourself: Forgot, Hard, Recalled or Easy. Each button shows when the exercise comes back.
- What you forget comes back in the same session a few minutes later. A new exercise is asked once more too, even after a right answer, to make it stick.
- The counter "43 of 143" shows how many exercises you have gone through. Repeats are counted apart: "12 more to repeat", and after the first round "Repeats, 12 left".

The [FSRS](https://github.com/open-spaced-repetition/fsrs-rs) algorithm schedules reviews: it estimates how likely you are to recall each exercise and brings it back when that drops to about 90%.

To go through a whole topic, say before an exam, open it and click Review the whole topic. Mistakes to work on collects everything you forgot this week.

## Statistics and goal

Statistics shows how much you studied, how often you recall on the first try, what comes back in the next week and how firmly the material is learned. There you also set a daily goal: how many answers you want to give a day. 0 turns the goal off.

## Importing

Import adds an Engram pack (`.json`, or `.zip` with pictures), a CSV table or an Anki deck (`.apkg`). Before anything is added you see what goes in and what is left out.

### Create with AI

Connect a model in Settings → AI model: Claude, ChatGPT, Gemini, OpenRouter, DeepSeek, a model on your own computer (Ollama, LM Studio) or any OpenAI-compatible service. You need an API key; local models need nothing. Then open “Create with AI”, name a topic or paste your notes and press “Write exercises”. You see the result before anything is added.

The key is kept in the system’s secure storage (Keychain, Windows Credential Manager, Secret Service on Linux), not in the library or its backups. The topic and material go only to the service you chose, and only when you press the button. The service charges for requests at its own rates. Models make mistakes: check important facts.

Without a key, any AI chat will do: the Import screen has a ready prompt. Copy it, fill in the topic and the number of exercises, send it with your notes to ChatGPT, Claude or another model, save the answer to a file and import it. The pack format is described in [import.md](import.md).

## Connect an AI program

Claude, Claude Code and other programs that support MCP can work with your library directly: “see what I am forgetting in biochemistry and add exercises for it”.

1. Open Settings → Connect an AI program and tick “Allow access”.
2. Press “Copy the settings” and paste the text into the program’s settings. In Claude that is the Developer section, button Edit Config. If the file already has `mcpServers`, add only the `engram` part to it. For Claude Code on macOS and Linux there is a ready command.
3. Restart the AI program. Engram itself may be closed.

**What the program can do:** see spaces and topics, search exercises, see what is slipping, create topics and add exercises of every type. **What it can’t do:** delete or change your exercises, answer for you or move your reviews.

**What leaves your computer.** Whatever the program reads is sent to the service of its model: for Claude that is Anthropic. To share less, pick “Chosen topics only”: the program sees them, their subtopics and the name of the space. This limits the connection to Engram; a program you allowed to read files on your computer can also open the library file itself.

**Checking before adding.** Tick “Show me what they add first”, and new exercises go to “Waiting for you”. Until you accept them they are in neither reviews nor counts.

**Undoing.** Every addition can be undone as a whole in the list “What programs added”. Exercises you have already answered or changed stay; the undo window lets you remove them too, with the answers. Engram tells you how much will go before removing anything.

A program can add at most 100 exercises at a time and 1000 a day.

- The program can’t find Engram after you moved the app: copy the settings again.
- After an update, open Engram once and restart the AI program.
- After restoring a backup, access may switch off so that an old copy does not open more than you allow now. Check the setting and switch it on again.

## Backups and your data

All data stays on your computer, in one SQLite file:

| System  | Folder                                                    |
| ------- | --------------------------------------------------------- |
| macOS   | `~/Library/Application Support/io.github.airflech.engram` |
| Windows | `%APPDATA%\io.github.airflech.engram`                     |
| Linux   | `~/.local/share/io.github.airflech.engram`                |

Once a day on start, Engram saves a copy of the whole library into the `backups` subfolder and keeps the last 14. In Settings → Backups you can back up right away or restore the library from any copy. The current state is saved before a restore too.

## Keys

| Keys                   | Action                              |
| ---------------------- | ----------------------------------- |
| ⌘K / Ctrl+K            | Command palette: topics and actions |
| Enter                  | Start a review, check, continue     |
| Space                  | Show the answer                     |
| 1 – 4                  | Rate how well you remembered        |
| H                      | Hint                                |
| Esc                    | Finish the review                   |
| N                      | New exercise in the open topic      |
| ⌘Enter / Ctrl+Enter    | Save the exercise                   |
| ⌘K / Ctrl+K in a cloze | Turn the selection into a gap       |

## Language

The interface is in English and Russian. Choose in Settings → Language; by default Engram follows the system language. Your topics and exercises are not translated.

Pressed the wrong button? "Undo answer" or ⌘Z / Ctrl+Z brings the exercise back as if you had not answered. You can undo several answers in a row, and the last one from the summary.

Letter keys also work in non-Latin layouts. If you leave the editor without saving, Engram asks before dropping what you entered.

## Theme and new exercises

Settings let you pick a light or dark theme or follow the system. "New per day" there sets how many new exercises join the review, 20 by default. They join as long as they fit into the day's portion.

## Scale

The interface grows with the window. Set a fixed scale from 90% to 200% in Settings → Scale, or with Ctrl (⌘ on macOS) and +, − or 0; 0 returns to Auto.

## If something goes wrong

Describe the problem in [Issues](https://github.com/airflech/engram/issues): what you did, what you expected, what happened, your Engram version and system.
