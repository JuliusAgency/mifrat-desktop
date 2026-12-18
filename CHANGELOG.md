# Mifrat desktop: what's new

Each release's notes on GitHub come from its section here
(`.github/workflows/release.yml`). Add a `## <version>` section before you
publish. Write it for the people who use the app, not for developers.

## 1.15.3

- **You can see dictation start.** While you hold the key a pill with your voice shows at the bottom of the screen, also when the floating rail is there (it showed only in the rail's small ring before).
- **Mac: dictation works again after an update.** macOS keeps the Accessibility permission for the exact build it was given to, so after an update it quietly stopped applying while Mifrat still showed as switched on. Now, when the permission is missing, Mifrat clears its own stale entry, asks again and opens the Accessibility page: switch Mifrat on once.
- **No endless writing.** If Mifrat's page did not answer (signed out, or the window was loading), letting go of the key no longer leaves the dictation spinning for minutes: it says so within a few seconds.

## 1.15.2

- **Mac: dictation no longer calls Siri.** Dictation is on **Fn** (🌐), and one permission is now enough: allow Mifrat in **Accessibility** and it both hears Fn and types the text. While that is still missing, the stand-in shortcut is **⌥⇧Space** instead of ⌘⇧Space, which called Siri. If macOS itself does something on Fn (switches the language, opens emoji or Apple's dictation), Mifrat tells you and opens Keyboard settings to set **Press 🌐 key to** › **Do Nothing**.
- **Dictate as long as you like.** Hands-free dictation no longer stops after six minutes. A long dictation is written down in parts while you speak, so the text still comes quickly when you finish.

## 1.15.1

- **Run Flows directly in Claude Code.** Connect Claude Code to Mifrat MCP to run a published Flow on your computer. Claude follows each step’s instructions, uses its attached skills and reports progress in Mifrat. You can run these Flows without installing the Julius plugin.

## 1.15.0

- **A rail on the side of the screen.** The floating button is now a black rail docked to the side of the screen, with Julius, the meeting and dictation, each a round button with a ring and a word under it. Point at one and its card slides out: ask Julius or open Mifrat, transcribe or stop with the clock, see your dictation key. Click a button (or the pin) to keep its card open.
- **Rings that show what is going on.** The meeting ring goes round in red while it records, with the clock under it; the dictation ring moves with your voice, then turns while the text is written; Julius's ring fills when an answer waits.
- **Settings on the gear.** The gear below the rail holds Dictate anywhere, Offer to transcribe calls, and what comes out of the rail.
- **Drag it to either side.** Drag the rail up or down, or across: it docks to the nearer side of the screen you let it go on. Dragging never opens Mifrat.
- **Dictation on a Mac tells you what is missing.** A red dot on the dictation button means macOS still needs Input Monitoring (to hear the key) or Accessibility (to type the text); the card names it and **Open settings** goes straight there. A permission given after Mifrat started now works without restarting dictation, and a paste refused before is tried again.

## 1.14.1

- **Mac: the floating button no longer brings Mifrat to the front.** With Mifrat open on another screen, pressing or dragging the button made Mifrat's window take the focus, and the button hid under the pointer before a drag could start. Now the button moves, its menu opens, and Mifrat stays where it is until you press **Open Mifrat**.

## 1.14.0

- **One small button for everything.** The floating button no longer opens wide windows. What happens comes out of it as a short chip that leaves by itself: a task, a decision or a bug Julius marked in the meeting, an offer to transcribe a call, Julius's answer.
- **The meeting's words are off by default.** While a meeting records, the button shows a ring, not the transcript. Point at it for the clock and **Stop**. To see the words as they are said, turn on **Live words** in the Mifrat icon by the clock › **On the floating button**; **Tasks and notes from the meeting** and **Julius's answers** turn off there too.
- **Note this.** In a meeting, point at the button and press **Note this**: the moment is kept with the words just said, under **Marked by you** on the meeting's page. Julius gives it a short title.
- **Dictation shows inside the button.** The voice bars and the writing dots are in the button itself, not in a pill at the bottom of the screen. (With the floating button hidden, the pill is still there.)
- **Easier to see.** The button is a solid white disc with a dark edge, so it stands out on light and dark screens alike.
- **Put the button anywhere.** Drag it to any place on any screen and it stays there. It no longer jumps back to the edge of the main screen.
- **Fixed:** after the button was hidden with the pointer on it, an invisible area around it could swallow clicks until the pointer crossed the button again.

## 1.13.0

- **Pick the model and effort for a Claude Code or Codex chat.** Before a chat starts, the chip beside the send button chooses the model (Opus, Sonnet, GPT-5.6 Sol and the others) and its effort, from **Low** up to **Max** (**Extra high** for Codex): more effort thinks longer on a hard task. **Default** keeps the agent's own setting. Your pick is offered again in every project, separately for Claude Code and Codex, and the chat's top line shows it once the chat runs.

## 1.12.0

- **Dictate anywhere.** Hold **Ctrl+Win** (on a Mac, **Fn** (the globe key)), speak, and let go: the text is typed where your cursor is, in any app: a mail, WhatsApp, a document, a Claude Code prompt. Hebrew and English, even in one sentence. Fillers, false starts and your own corrections ("no wait, I mean…") are cleaned up.
- **Hands-free.** Tap the key instead of holding it, talk as long as you need, and press it again to finish. **Esc** cancels.
- **Your choice of key.** The Mifrat icon by the clock › **Dictation**: another key, clean-up on or off, and **Paste the last dictation**. On a Mac, allow Mifrat in Input Monitoring and Accessibility the first time.

## 1.11.1

- **A flow on this computer runs in the chat.** **Run flow** › **On this computer** no longer opens a terminal: the run opens as a Claude Code chat right here in Mifrat, in **Auto** mode, so you watch every step there and only risky actions stop for your answer.

## 1.11.0

- **Run a flow on this computer.** In a flow, **Run flow** now asks **Where**: choose **On this computer** to run that flow on a task or a whole sprint with Claude Code, in the project's folder. Mifrat leads it step by step, and each step shows in the run view as in the cloud, marked with this computer's name. It needs the Julius plugin in Claude Code.
- **Auto mode for Claude Code chats.** Next to Ask every time, Accept edits and Plan only there is now **Auto**: Claude Code runs safe steps on its own and still asks before anything risky, so a long task or a flow no longer waits on a card for every command. The mode you pick last is offered again in every project.

## 1.10.0

- **Mifrat updates itself.** It checks for a new version every two hours and downloads it in the background. Nothing to click or download: the new version is in the next time Mifrat restarts.
- **It restarts on its own when you are away.** When you are not using the computer, or Mifrat is hidden by the clock, Mifrat restarts into the new version by itself, and comes back hidden if it was hidden. It never restarts during a meeting recording, a call, or while Claude Code or Codex works on your computer, and never loses unsaved changes: it waits for a better moment.
- **Or restart now.** Once a new version is ready, the tray menu and the Help menu show **Restart to update**.
- **On a Mac too.** The Mac app replaces itself with the new version when it quits, after checking the download. (This is the last version that asks Mac users to download by hand.)

## 1.9.2

- **Grey, not purple.** Julius's answer card on the floating button, the offline page and the unread dot on the taskbar are now ink grey, like the rest of Mifrat.

## 1.9.1

- **The floating button stays still.** It no longer jumps and flickers when you point at it: the button keeps its place, and its actions open beside it.
- **Clicks stay on the button.** A click on the floating button shows its actions (Transcribe, Ask Julius, Open Mifrat) and a click on the live transcript opens the last few lines right there. Nothing opens Mifrat unless you press **Open Mifrat**.
- **No more doubles.** While Mifrat's own window is in front, the floating button steps aside; it comes back as soon as you switch to another app.
- **A meeting keeps going.** Transcribe starts in the background without opening Mifrat. If Mifrat reloads during a meeting (an update, a crash), the same meeting continues on its own with its transcript and clock, instead of offering to start a new one.

## 1.9.0

- **Julius in your meetings.** While you record a meeting, Julius listens for questions about the project. When the project's data answers one that nobody in the room has answered yet, a short private card appears on the floating button: the question, the answer and where it comes from. **Open in chat** opens the quick chat on that question; **Not now** stops the cards for this meeting. Cards fade after 20 seconds, and the same question is never offered twice.
- **The chat knows the meeting.** A message you send to Julius during a meeting is answered with what was just said, and with the questions noted so far.
- **Faster first answers.** A question in the chat gets a first answer within a moment, from the project data already loaded; Julius then checks it with its tools and completes or corrects it in the same message.

## 1.8.2

- **Quit quits.** When a page had changes not saved yet (a design, a document, a draft), Quit was cancelled without a word and Mifrat stayed open, without its tray icon. Now Mifrat asks once: quit anyway, or cancel and keep working.
- **Claude Code and Codex stop with Mifrat.** Quitting, closing or deleting one of their chats now ends everything it started on Windows, not only its first process.
- **Mac: the floating button opens only the quick chat.** The quick chat no longer brings Mifrat's main window to the front with it. Cmd+C, Cmd+V, Cmd+X, Cmd+A and Cmd+Z work in it as before.

## 1.8.1

- **Updates arrive again.** Versions 1.7.0 and 1.8.0 went live without their installers, so the app could not update to them. This version, and every one after it, is published only with its installers.
- **Claude Code and Codex in the chat's mode switch.** In a project's chat, the switch at the top now reads Julius, Julius Code, Claude Code and Codex (the ones installed on this computer). Pick Claude Code to start a chat with it in the project's folder.

## 1.8.0

- **Rename and delete Claude Code and Codex chats** in Chat history, like Julius's chats.
- **Claude Code and Codex chats without a project.** New chat (+) outside a project starts one in a folder you pick on this computer; the folders you picked before are offered again.
- **Tags.** Add tags to a Claude Code or Codex chat from its top line. Chat history shows each chat's tags, and a tag at the top of the list shows only the chats that have it.

## 1.7.0

- **Claude Code and Codex are chats in the project chat.** In a project's Chat history, New chat (+) now offers Julius, Claude Code or Codex. A Claude Code or Codex chat looks and works like Julius's: replies stream in, every step shows (a sub-agent's steps under the step that started it), / lists Claude Code's own commands, Stop stops it, and its permission questions come as Allow / Allow for this chat / Deny cards. These chats are listed in Chat history with Julius's and pick up where they left off. The separate Local work page is gone.

## 1.6.0

- **Claude Code and Codex, run from Mifrat.** A new Local work page in the side bar starts a session on this computer, in the project's folder (chosen once per project), with Claude Code or Codex. Every step shows as it happens: what it reads, edits and runs. Its permission questions come to Mifrat as Allow, Allow for this session, or Deny. You can stop a session, send a follow-up, or reopen an earlier one and carry on. It uses the Claude Code or Codex you already have installed and signed in; nothing goes through Mifrat's servers.

## 1.5.0

- **The quick chat is glass now:** no white title bar and no logo. The project picker is the header, with buttons to open the chat in Mifrat and to close it. On Windows 11 22H2 or newer, and on Mac, the window is frosted see-through glass; on older Windows it is Mifrat's solid light glass.

## 1.4.2

- **A click on the floating button opens the quick chat**, not Mifrat. Click again to hide it. Open Mifrat is still in the button's menu and the tray.
- **The quick chat's project list can be searched:** type a few letters to find any of your projects, not just the latest 50.

## 1.4.1

- **The floating button stays in view** over Mifrat's own window, and it is smaller, in a see-through glass style.
- **Dragging the button just moves it.** Letting go after a drag no longer opens Mifrat.
- **Calls are noticed sooner:** the offer to transcribe appears about 3 seconds after a call starts (it took up to 10).

## 1.4.0

- **Every meeting is saved.** When you stop recording, the meeting is saved right away: in Meetings, and as a file in the project's **Files › Meetings** (transcript and Julius's notes). A meeting without a project waits in Meetings until you choose one.
- **Five kinds of meetings.** Julius tells what kind of meeting it was (spec call, QA call, design call, brainstorm or team status, up to two at once) and a small card offers the next step: create the tasks, the bugs or the design fixes, update the spec, develop an idea, or follow up on blockers. You can switch the kind with one tap.
- **Continue in chat.** Anything else: Julius's chat opens with the meeting file attached.
- **Give Julius context.** In the chat, **+** or typing **@** opens a picker: project files and meetings, sprints, modules, epics (feature blocks), code from the project's GitHub repository (a file, a module's code, or a pasted snippet), and in this app, the project's folder on this computer (its map, or files you pick). Only what you pick is sent.

## 1.3.0

- **Live transcript.** While a meeting is recorded, its text shows as people talk, in Hebrew and English (mixed in one sentence too), with your projects' and team's names spelled right. Find it on the new **Meetings** page, together with every meeting you saved: summary, decisions, tasks and the full transcript.
- **Floating button.** A small Mifrat button stays at the edge of the screen, above every app. Hover it to **Transcribe** or **Ask Julius**. While transcribing it shows the clock and the latest words. Drag it up or down, or right-click to hide it.
- **Mifrat by the clock.** Hover the Mifrat icon by the clock (the menu bar on a Mac) for the same quick panel. Right-click it for the menu. Closing the window keeps Mifrat running there.
- **Ask Julius from anywhere.** A small Julius window with a project picker opens from the floating button, the icon by the clock, or Ctrl+Shift+J (Cmd+Shift+J on a Mac).
- **Offers to transcribe a call.** When Zoom, Teams, Google Meet in a browser, WhatsApp or Slack starts using the microphone, Mifrat asks whether to transcribe it. When the call ends, it offers to stop and sum up.
- **Meeting reminders.** Two minutes before a meeting on your Mifrat calendar, a notification offers to transcribe it. One click starts recording for that meeting's project.

## 1.2.1

- **Find what the desktop app can do.** The first time you open a new version, a short window lists what only the installed app does, and where to find each thing. You can also try them right from there: start a meeting recording or send yourself a test notification.
- The same list is always in **Settings › Desktop app** and in the app's menu under **Help › What the desktop app can do**.

## 1.2.0

- **Record a meeting.** Press the microphone in the side bar, or Ctrl+Shift+M (Cmd+Shift+M on a Mac). Mifrat records you and the other side of the call (Zoom, Teams, Meet, WhatsApp or anything else that plays on the computer). No bot joins the call.
- **From the meeting to the work.** When you stop, Julius writes a summary with the decisions, open questions and suggested tasks. Pick the tasks to create, update the project's spec with Julius, or start a new project from the meeting.
- A small panel shows the time and level while recording. You can pause and resume. The computer stays awake, and closing the window asks first.
- **Mac:** the first time, macOS asks to allow **System Audio Recording** for Mifrat. Nothing on your screen is recorded. Until you allow it, Mifrat records your microphone and tells you where to turn it on.
- **Windows:** nothing to allow. The computer's sound is recorded straight away.
- Tip: wear headphones for the cleanest transcript.

## 1.1.0

- **Desktop notifications.** Mifrat notifications pop up on your computer even when the window is closed or minimized, and the unread count shows on the app icon. Clicking one opens the right place.
- **Run on this computer.** In a task's Julius chat, "Run on this computer" opens Claude Code in a terminal in the project's folder, with the task and everything linked to it.
- **Works offline.** The app opens at once with the last data you saw and keeps showing it without a connection. It updates when you're back online.
- Starts faster.
