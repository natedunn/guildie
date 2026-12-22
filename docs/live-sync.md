# Experimental sync without reloading

The main Guildie addon exports complete character snapshots through a small amber
square. The desktop app (Windows, macOS and Linux) captures and uploads those
snapshots through the existing authenticated endpoint. Normal SavedVariables sync
remains active. The addon's setting is the only switch: on unless the player
chose **When you reload or log out** (a saved `false`; never choosing leaves it
unset, which the addon turns on and says so once in chat). The app has no switch. The one live value the app sends on is the
player's position, for the guild map (see "The guild map" below); health and the
rest stay on the computer.

## Player controls

In WoW, open the Guildie window (minimap button or `/guildie`) → **Settings**:

- Sync: **Live, as you play** (on unless the player chose otherwise,
  remembered across logins) or **When you reload or log out**.
- Choose the default amber palette or grayscale for troubleshooting.
- Choose small or larger cells. The addon snaps to physical pixels when the
  client exposes screen dimensions; the intended sizes are 32×32 and 64×64.
- Move the square: Top left / Bottom left, or anywhere in the game's own Edit
  Mode (Escape → Edit Mode, drag it, close Edit Mode). Guildie only tells the
  player how; it never opens Edit Mode itself, because entering it from addon
  code taints its setup (blocked `TargetUnit`/`FocusUnit`, a half-entered Edit
  Mode). Export pauses while Edit Mode is open. Position is shared across
  layouts and saved on drag stop.

App capture is always on in builds that have it (the app no longer has a switch of its own; Settings → Experimental shows the status only). After the addon turns export on or off, `/reload` or logout saves the choice; the app reads the newest Forever account save and only starts capture when that setting is enabled. Missing or unreadable saves leave capture stopped. With multiple WoW accounts, the most recently saved account determines this preference.
Signing out stops the helper, and signing in resumes it if the setting is enabled.
Quitting the app or uninstalling the addon from it stops capture. Turning export off in WoW
hides the square immediately; `/reload` then tells the app to stop capture too.

If the app searches for the square for 5 minutes in all while WoW is in front
(per game session, so character select and loading screens don't count), the
square counts as missing until it's found (or the addon's setting is off). The
app writes `app = { liveSquare = "missing" }` into `GuildieData.lua`, and the
addon says so in chat once per login or `/reload` while export is on (it can't
hear from the app in between, so it doesn't repeat). When the game closes, the
app shows a notification (one over the game wouldn't be seen), reports
`missing` as its live state (the guild map's hint) and shows it in Settings →
Experimental.

The bundled helper monitors the original desktop process handle (Windows) or its
parent process (macOS, Linux: an orphan is reparented, so a reused PID never matches)
and exits if the app crashes or is force-closed, even when there are no new capture records.

The app scans the foreground WoW client rectangle to locate the protocol header,
validates eight distinct packets, then captures only the square. It searches again
after moving/resizing/theme changes or interrupted visibility. It does not capture
while another application is foreground. Captured images are never saved or uploaded.
The helper has no network calls and never receives the account token. Only complete
snapshots upload; live records only update capture status and the guild map's
position.

Status distinguishes waiting for WoW, searching, checking alignment, receiving,
stale and failed, plus `permission` (macOS: Screen Recording not allowed) and
`unsupported` (Linux: no X11 display to read). Receiving does not mean
a snapshot has uploaded: check Last upload
and the log for `Uploaded live pixel snapshot`. Bulk throughput is unchanged from
the pilot (~1.2 KB/sec); large snapshots can take minutes. Bank/recipe data still
requires opening those windows. Returned GuildieData.lua still loads on reload.

## The guild map

The guild's Map page (`/g/<region>/<guild>/map`, members only) shows where
players are. While capture is receiving, on any OS it runs on, the app takes the newest live record
and, every 2 minutes, sends only the GUID, zone, subzone and map position to
`POST /api/helper/location` (packages/sync `toLocation`, `Api.location`).
Only a record from the last 30 seconds counts, so nothing is sent while WoW
isn't in front, nor in the `permission` and `unsupported` states (nothing is
read then). Turning capture on, on Windows, macOS or Linux, therefore also
shares the position with the player's guild, unless they hide it. On macOS the
Screen Recording permission is what lets the app read the square at all; it
covers no more than that here, and images never leave the computer. The site keeps one row per character (`characterLocations`,
convex/locations.ts), writes at most every 30 seconds per character, and shows
it to the character's guild only. Players hide theirs under Settings →
Account → Privacy, which also deletes what was stored.

The addon's live record carries `worldMap`, `wx`, `wy`: the position on the
continent's world map (or on an island zone's own map, like Zephras Isle),
from `C_Map.GetWorldPosFromMapPos`/`GetMapPosFromWorldPos`; nothing in
dungeons. The page has a tab per world map: Azeroth is the game's own map
with the continents' maps (which have the zone borders) laid over it where
the game places them, and Zephras Isle is its own map
(apps/web/scripts/world-map-art.py, served from assets.guildie.club/maps/,
credited on the page; placements in convex/shared/worldMap.ts).

## Per OS

The helper (`apps/desktop/capture`) is the same program everywhere; only finding
the WoW window and the capture backend differ (`discovery.py`).

- **Windows:** the foreground window (`GetForegroundWindow`) whose title contains
  "World of Warcraft"; its client rectangle, captured with GDI (MSS).
- **macOS:** the frontmost normal window in Quartz's front-to-back window list
  (`CGWindowListCopyWindowInfo`, layer 0, invisible or tiny windows skipped). It is
  WoW when the owning app's name starts with "World of Warcraft" (the native client;
  needs no permission to read), or, for Wine/CrossOver (`*.exe`, `wine*`), when the
  window title passes the app's `isWowTitle` rule. A browser showing a WoW page is
  never matched. The whole window is searched, title bar included.
  - Capture needs **Screen Recording** permission. macOS gives it to the Guildie app
    (the helper is its child), not the helper. The helper checks
    `CGPreflightScreenCaptureAccess` before looking for WoW, asks once
    (`CGRequestScreenCaptureAccess`, which shows the system dialog only the first
    time) and otherwise reports `permission` without capturing anything. The player
    turns Guildie on in System Settings → Privacy & Security → Screen Recording and
    reopens it. While the app is ad-hoc signed, every update has a new signature,
    so macOS may stop honoring the grant after an update (toggle Guildie off and on
    there); a Developer ID signature fixes that.
  - **Retina:** screen coordinates are points, images are pixels. MSS normally asks
    Quartz for point-sized (downscaled) images, which blends the cells; the helper
    asks for full-resolution images instead and converts the square's pixel position
    back to a point region (rounded outward, with the pixel offset inside it), so
    cells keep their exact colors at 2×.
  - MSS uses `CGWindowListCreateImage`, which Apple deprecates in favor of
    ScreenCaptureKit; it still works at runtime (checked on macOS 27).
- **Linux:** the EWMH active window (`_NET_ACTIVE_WINDOW`) over X11 (python-xlib),
  matched with `isWowTitle` on `_NET_WM_NAME` (or `WM_NAME`); its client area in root
  coordinates, captured from the X root window (MSS). Wine draws WoW as an X11
  window, also on a Wayland desktop through XWayland, so the lookup usually works
  there. Capturing an XWayland window from the root can give black images under
  some compositors: after three all-black searches in a Wayland session the helper
  reports `unsupported` (and keeps checking slowly). With no `DISPLAY` at all (pure
  Wayland), it reports `unsupported` at once and captures nothing.

Every OS keeps the same rules: only while WoW is foreground, images stay in memory
and are dropped right after reading, the same JSON lines on stdout.

## Building the helper

The helper is a PyInstaller **one-directory** application with its Python runtime,
MSS and the OS's window library (pyobjc Quartz on macOS, python-xlib on Linux)
included; `requirements.txt` pins them with platform markers. Players do not
install Python. Release CI builds it on each OS before packaging it as
`resources/capture/` (`GuildieCapture.exe` on Windows, `GuildieCapture` on macOS
and Linux) with its files and `licenses/`. The addon is included through the
existing `resources/addon/Guildie` installation.

For a development or test build, use Python 3.12 and the repository's pinned pnpm:

```sh
pnpm install --frozen-lockfile
python -m pip install -r apps/desktop/capture/requirements.txt
python -m unittest discover -s apps/desktop/capture -p "test_*.py"
pnpm --filter @guildie/desktop capture:build
pnpm --filter @guildie/desktop build:win --publish never   # or build:mac, build:linux
```

Build the helper on the OS it is for (PyInstaller does not cross-compile).
On macOS the build ad-hoc signs every Mach-O file in it (Apple Silicon runs only
signed code); `GUILDIE_CAPTURE_ARCH=universal2` builds a universal helper, which
needs a universal2 Python. The tests need no dependencies and run on any OS.
The old `--live-pixels-config` flag remains for manual diagnostic captures only.

The `setLivePixels(boolean)` desktop bridge method is retired: it still
validates a boolean behind the usual main-frame/site-origin checks, and does
nothing. The site no longer calls it.

## macOS and Linux acceptance (not yet run)

Run the Windows checklist below on each, plus:

1. macOS: first start with capture enabled shows the Screen Recording dialog once,
   naming Guildie; status says `permission` until it is allowed and Guildie reopened.
   Capture on a Retina display (2×) and a non-Retina one, windowed and fullscreen,
   small and large squares. Native client and, if possible, CrossOver. Update the
   app and check whether Screen Recording still works.
2. Linux on X11: Wine/Proton WoW, windowed and fullscreen, two monitors.
3. Linux on Wayland (GNOME and KDE) with WoW under XWayland: either it receives, or
   status turns `unsupported` within seconds instead of searching forever.
4. Quit or kill the app: no `GuildieCapture` process remains.

## Windows acceptance checklist before release

1. Disable the separate legacy `GuildieLivePixels` addon. Install the updated main
   Guildie addon (use Reinstall in the development app; the release version bump is
   still a maintainer step). Fully restart WoW because new Lua files were added.
2. Confirm the Guildie page appears in WoW's addon settings and defaults to Live, as you play (a fresh SavedVariables), saying so once in chat.
   Toggle export, then `/reload` to start or stop app capture; change palette and size there without slash commands. Restart/reload
   and verify preferences persist. Move/reset with the corner buttons and in the game's Edit Mode, including near edges; no Guildie taint warnings.
3. Launch the packaged app without Python installed or any pixel config/launch flag.
   Check capture in the updated app settings. Confirm automatic
   calibration on small and large squares, amber and grayscale, then move the
   square and verify recovery without entering coordinates. Try 100% and 125%
   Windows scaling; fractional scaling and HDR may need further tuning.
4. Change bags, gear, quests, bank and professions; compare their actual values on
   the site after complete snapshots upload. Server acceptance alone isn't enough.
5. Alt-tab, hide/cover the square, minimize/close/reopen WoW and change display
   configuration. Capture must pause outside foreground WoW and recover afterward.
6. Toggle capture off, sign out, quit, restart and uninstall the addon. Check no
   capture process remains after stopping and the app never silently re-enables
   a disabled preference. Test installer upgrade and normal sync fallback.
7. Check CPU/FPS over a longer session, especially while searching. Record sanitized
   outcomes in the repository; no raw snapshots, screenshots with private data,
   machine paths, tokens or local configuration files.

Current local tests cover protocol compatibility with the shipped Lua files,
palette/size/origin discovery, movement and foreground loss in simulated capture,
settings persistence and registration, process lifecycle and snapshot upload logic.
Actual in-game UI and the new packaged auto-discovery require this Windows pass.
Blizzard approval of this transport remains unconfirmed.

## Quest completion backlog (addon 0.17.0, payload 5)

The square repeats snapshots containing retained quest completion IDs. The
reader needs a complete valid snapshot, but does not need to see the moment of
the turn-in. It can recover after the square is uncovered or the app restarts.
Sending a snapshot never clears the addon's records: there is no acknowledgment
channel. Duplicate and out-of-order snapshots merge safely on the server.
SavedVariables uploads carry the same backlog when live export is off.

The existing 1 MiB live-snapshot limit still applies; growing history and many
saved alts can increase transfer time. SavedVariables remain the fallback.
In-memory events survive a covered square, but not necessarily a WoW crash
before its next save. Only data exposed by supported game APIs can be retained.

Acceptance on Forever (not yet run):

1. Install addon 0.17.0 and a matching desktop build that accepts payload 5;
   deploy the compatible backend first. Keep ordinary/custom quest UI addons on.
2. Enable experimental sync and `/reload`. Cover the square, turn in two quests
   (accepting a follow-up if available), then uncover it. Check both completed
   markers appear and the follow-up remains in the log, without another reload.
3. Turn in a quest with the app stopped, restart the app, and verify recovery.
   Reload/relog and verify the backlog survives; switch characters and verify
   completions remain separate.
4. Abandon a different quest and finish another's objectives without turning it
   in. Neither should gain a turned-in marker.
5. Turn off live capture, turn in another quest, and `/reload`. Verify normal
   SavedVariables upload updates the same marker. Trigger a Blizzard refresh;
   a stale result must not remove the addon-confirmed completion.
6. Check an earlier completed quest is restored by the available history API.
   If no history API works, report that limitation separately from event capture.

Automated coverage drops pixel frames during turn-ins, then decodes a subsequent
snapshot using the shipped Lua exporter and Python reader. It also covers event
bursts, duplicate delivery, reload persistence, character isolation, history API
failures and older payloads. This does not establish Forever API support.

## Request delivery acceptance (payload 6; not yet verified in Forever)

This builds on the retained quest backlog. Only ordinary **item** requests are
tracked; crafted item requests, enchant services, COD and ambiguous matches
retain the manual workflow. Both sides count: per sender, the request counts the
larger of what they reported sending and what the requester reported receiving
from them, so one delivery seen from both sides counts once. Mail the sender
collects back unopened (`mailReturned`) takes their send back and reopens a
request the sends had closed (not one the requester marked done). Ongoing
requests record deliveries without closing.

The addon must have the request in its downloaded GuildieData before the action.
It binds the event to that request ID. Names: Blizzard's `name` for a Forever
character is the first name only (`Bung`), with the surname only in the slug
(`bung-dingus`), and the game may show either. A name counts when it equals
the first name or the full `{name}-{surname}` (`sameCharacter`, the same rule in
`Deliveries.lua` and `shared/requests.ts`). The reporter itself is pinned by its
GUID, so names only check the other side. Its existing limited tooltip request
cache may omit a request; stale or missing data requires manual completion.
The currently loaded cache only updates at reload/login. No mail text, subject,
coins, or unrelated transactions are uploaded.

Events retain a per-character ID through reloads. The server records consumed
IDs atomically with progress, so repeat snapshots cannot count twice; receiver
and sender reports update separate totals. Changed claims, closed requests,
non-item requests, wrong characters/guilds, and events predating the request are
ignored. Records are addon observations, not independently verified Blizzard
receipts. A unique matching delivery is assumed to fulfill that request; the
addon cannot infer whether the player intended it as an unrelated gift.

The addon retains the most recent 200 matching records per character, for up to
30 days (pruned when recording new transactions); the server ignores older ones.
Long offline periods or more than 200 unsynced records can require manual
completion. Reload/logout writes them to SavedVariables; live pixels carry the
same records sooner. A crash before saving can lose unsynced records. Ingestion
schedules bounded batches of 50, so completion may appear shortly after upload.
The existing payload/live snapshot size limits still apply.

**Seen in Forever (PR #76 pass, 2026-11-13).** `UnitName` gives the first name
("Todd"), `GetUnitName(unit, true)` the full "Todd Bonzalezz"; the addon records
the full one. The mail sender and a typed recipient show full names.
`MAIL_SUCCESS` fires with no argument. Sending matched a request, uploaded, and
was settled on the server (rejected "request not claimed", correct for one's own
alts) and acknowledged. Retest after the collection fix (`a4059c6`): a direct
attachment click (×1) and Open All on one mail (×2) each recorded one receipt,
the request reached 3/3 and closed, the feed credited the real sender with full
names, and both reports were acknowledged.

Trades (`22c9ee5`, partner with nothing installed, unclaimed request for 5):
2 + 1 + 2 counted and closed the request; a cancelled trade and a changed offer
(3 accepted, changed to 1) counted nothing and 1. `TRADE_ACCEPT_UPDATE` showed
`1 1` before completion in only one of three completed trades, so requiring it
(the earlier code) would have missed most. Every completed trade fired
`TRADE_CLOSED` twice before "Trade complete". `GetUnitName("NPC", true)` gives
the partner's full name. Still untried in Forever: the sender side of a claimed
request, Open All across several mails, full-bag failure, COD and returned mail.

**Trace.** `/guildie trace` (again to stop) logs each mail and trade step, the
names the client shows (`UnitName`, `GetUnitName`, `UnitFullName`) and every match
decision to `GuildieDB.deliveryTrace` (the last 400 lines, written at `/reload` or
logout, never uploaded); decisions also print to chat. Run it for every PC test
and keep the trace with the result. On the server, every report that reaches a
request leaves a `requestDeliveryEvents` row; one that didn't count has
`rejected` saying why (`shared/requests.ts`, `DeliveryRejection`).

PC test, using a matching backend/app and both players' updated addons:

1. Fully restart WoW (new `Deliveries.lua` file). Create a 20-item request,
   claim it on the sender, download guild data and reload both clients. Verify
   exact first/surname identity with the default UI and the players' mail addons.
2. Mail 7 items. Sync the sender: sent progress should show 7; request stays open.
   Open the receiver's mailbox without collecting: received stays 0. Collect and
   sync: received becomes 7/20. Repeat uploads/reloads: still 7/20.
3. Trade the remaining 13. Both click accept, complete and sync: request closes
   at 20/20. Upload both clients in both orders; a send and its receipt count once.
4. Repeat with pixel export disabled and reload/logout uploads, and with the
   square covered during delivery then uncovered. Stop/restart the companion.
5. Cancel/decline a trade, change its offered items, fail mail collection with
   full bags, and send COD. None should count as fulfillment. Return a mail
   unopened and collect it as the sender: the send no longer counts, and a
   request it had closed reopens. Test individual attachments and the default/custom open-all
   actions. Overlapping/uncorrelated collection operations intentionally fail
   closed and may need manual completion.
6. Test multiple stacks, partial collections, another character, multiple
   contributors to an ongoing request, a stale/missing request cache, and a
   cancelled request followed by a new one for the same item. Old receipts must
   never fulfill the new request. Craft/enchant requests retain manual controls.

Mail collection counts when the taken items left that sender's mail in the
inbox (a live count, so shifting indexes don't matter) and the bag count rose,
each by the full amount, within 30 seconds of the take. Forever's `MAIL_SUCCESS`
carries no item ID (seen in game, PR #76), so it is only a cue to check. A
failed take moves neither; a bag increase from elsewhere doesn't empty the mail.
Trades count on `UI_INFO_MESSAGE` matching `ERR_TRADE_COMPLETE` within 5 seconds of
the trade window. "Both accepted" isn't required (clients don't always report
it before the trade closes). The items counted are the offer as of the last
accept (any change to the items undoes an accept), so a window that empties
while completing still counts what was traded. UI errors during a trade are
only noted: a failed trade never says "Trade complete".
Confirm these actual event sequences on Forever before approving release; tests
use API stubs and do not establish client support. Unknown/restricted APIs are
caught and leave the manual controls available. Nothing clicks or accepts for
the player, and no game memory or UI widget text is read.

## Unified addon window and sync warnings

Options → Addons → Guildie now shows only the logo, name and Open Guildie button.
The minimap and addon compartment open the same wider modal on Status. Settings
contains general preferences followed by Experimental pixel sync. Each tab's body
scrolls only if it exceeds the available screen height; Status lists all changes.

Status compares actual local content against the loaded server view, regardless
of transport: level, talents, gear, professions/recipes, bags, bank, quest log,
completion IDs and uploaded delivery report IDs. A recent Blizzard profile does
not override a differing bag/quest/receipt comparison. The new optional
`addonSnapshots.deliveryIds` field acknowledges upload receipt, not request
fulfillment. Existing records need no migration. Missing comparison sections or
a server view older than 15 minutes show unverified status, not "up to date".
The server view still loads only at login/reload; live upload may have succeeded
since that view was downloaded. The app remains the source for live receiver and
upload health. Bank/recipe capture still requires opening the relevant windows.

With pixel sync enabled, an in-game reminder keeps the unobstructed-square
requirement visible. Its close button hides it across reloads and logins without
stopping sync; Settings → Show on-screen sync warning restores it. Status always
keeps the warning details available. Warnings identify locally missing data, stopped/failed
export, Edit Mode pauses, unusually long snapshot cycles, and stale/unverified
server comparisons. **The addon cannot detect external window occlusion, reader
packet loss, or an app that has stopped.** There is no live acknowledgement
channel. These states are never presented as confirmed receiver failures or
successful uploads.

Corner placement uses the physical screen rectangle, compensates for UIParent's
origin and frame scale, leaves a 12-physical-pixel margin, and clamps saved custom
positions. Corner choices are reapplied after display/UI-scale and square-size
changes. Fallback custom editing has a Done button and preserves sync enablement.

PC acceptance (not yet run):
- Open the launcher, minimap, slash command and addon compartment; confirm one
  window, two tabs, no settings embedded in Blizzard's category.
- Check each tab on a normal and short window; content must wrap, scroll only on
  overflow, and remain reachable. Verify all controls and combat restrictions.
- With pixel sync on, change gear, bags and quests. The actual differences must
  remain prominent even if another data source synced more recently. Check the
  app separately, then reload after downloading fresh guild data to reconcile.
- Stop the app or cover the square: the addon must not claim it detected either
  condition. It should show the visibility reminder and explain unverified
  receipt. Verify local export failures and Edit Mode pauses show warnings.
- At 100%, 125%, 150% Windows scaling and different in-game UI scales, move both
  square sizes to both left corners. Capture a screenshot and verify the whole
  square is at least 12 physical pixels inside the client image. Resize the
  window, change square size, reload, and test a previously off-screen position.

### Delivery identities and feed entries

New matched delivery ledger entries retain sender and recipient snapshots (the
observed names, with character IDs/slugs/class IDs only when resolved), item ID,
quantity, mail/trade method, event time, guild/request IDs, reporting character,
and reporter GUID. The addon records its own name alongside the other person's
name at capture time; older v6 records fall back to the uploaded character name.
The other character is linked only after an exact name match in the same game
flavor/region. Unknown names remain text, never guessed character links.

Only recipient-confirmed reports produce delivery feed entries. Partial receipts
show their own item quantity and actual sender; the receipt crossing the target
adds "Request completed". This replaces the automatic generic fulfilled entry,
so the last contributor is not credited with supplying the entire request.
Manual completion retains its existing feed behavior. The ledger, request update
and delivery feed insertion are in the same mutation, with the existing
character/event ID deduplication preventing repeat upload entries.

Schema fields are optional for older rows; no missing historical identities are
invented or backfilled. This is request-matched delivery information, not a log
of every mail or trade. Existing request matching and receipt requirements apply.

Extend the PC pass: verify sender/recipient orientation in both mail and trade
reports, exact names in partial and completion feed entries, known character
links versus an unknown sender's plain name, and repeated uploads from both sides
without duplicate feed entries or quantity changes.

## Recovery and source precedence

Which source a character page shows (the game or Blizzard) is one rule for
every part: the newer one, except that an empty read never hides the other
source's data, and recipes and turned-in quests combine both. Details and how
to check it: docs/addon.md, "Which data wins". (Addon 0.18.0 briefly made every
in-game read win; that hid Blizzard's professions behind empty in-game reads.)

Quest history and the current log are reconciled every 60 seconds as well as on
login/events. Only positive completion confirmations are added. API failures,
missing bank access and unopened recipe windows retain existing reads.

Delivery reports have stable IDs and are deduplicated server-side. Pending reports
live in SavedVariables separately from the 200-event transmission window. They
are removed only when the downloaded per-character delivery IDs acknowledge
them, loaded on login/reload. A report is acknowledged once the server has
processed it (counted, or recorded as rejected), not on upload, so a failed
processing run leaves it pending and it is sent again. Reports from a character
not yet in a guild's roster stay pending. Unacknowledged reports older than 31
days are dropped (the server ignores them after 30). Acknowledgement is not
request fulfillment. More than 200 pending events
advance in batches across reloads. Server matching still refuses ambiguous,
expired (over 30 days), or no-longer-active requests; manual completion remains
available. No claim of guaranteed automatic matching is made.

The desktop app commits complete live snapshots to `sync-outbox` under userData
before uploading, scoped by a hash of site and token. Atomic replacement and
file flushing protect received captures across normal shutdown/app crashes.
Compaction removes an older snapshot only when a newer one covers its characters,
section timestamps and event IDs. Only wholly accepted uploads remove queued
snapshots; failed/partial uploads retry. Explicit sign-out/account replacement
purges the old token's queue; turning off capture does not discard received data.
The queue has a 64 MiB limit: it refuses new captures with a visible sync issue
rather than deleting existing pending captures. Rejected captures move to the back of the queue so other characters can
continue uploading; inspect claims/addon version to resolve persistent failures.

The HUD banner now appears only for a local encoding error or stalled pixel
output, remains dismissible, and is not driven by cached server comparisons.
Status retains comparison details; app Settings → Addon shows upload/storage
errors. The addon cannot detect external occlusion or confirm live receipt.
A game crash before transmission or a SavedVariables write can still lose an
event. Full machine/power-loss durability is not guaranteed.
