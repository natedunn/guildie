# Changelog

What changed in each release of the Guildie app (Windows, macOS and Linux), at a glance. Most
of Guildie is the website, which the app shows, so a release also lists what
changed on the site since the last one. The release workflow uses the section
for its version as the GitHub release notes, and the app shows them under
Settings → App.

Each pull request adds a line under `## Unreleased` (in `### New`,
`### Improvements` or `### Fixes`), written for players and starting with
where you'll see the change: `**Guildie:**` (the site, in a browser or in the
app's window), `**App:**` (the desktop app itself: installing, updating, the
tray, uploads) or `**Addon:**` (in game), or several, e.g. `**Guildie, App:**`.
CI checks for it. A release turns `## Unreleased` into that version's section.

## Unreleased

## 0.4.9

### Improvements

- **Addon, App:** Live sync is now on for everyone who hadn't picked a sync setting, so you show up on your guild's map while you play. If you chose "When you reload or log out", that's kept. The addon's settings are the only place to turn it on or off; the app's switch is gone.
- **App, Addon:** If the app can't see the live sync square while you play, Guildie tells you in chat at your next login or /reload, and the app tells you when you close the game, with what to check (an overlay covering it) and how to move it in Edit Mode.
- **Guildie:** The guild map is easier to use: hovering a dot or a name marks the right person every time, guildmates online now pulse, dots that pile up in one place become a count that spreads out when you hover or tap it, and the list is grouped by continent with whoever's online first.
- **Guildie:** If you share your addons and play on more than one computer, your list now has the addons from all of them instead of switching to whichever you used last. Taking a break doesn't change it; a computer you stop using drops out after 30 days of playing elsewhere.

## 0.4.8

### New

- **Guildie, App:** Early alpha builds of the Guildie app for macOS and Linux, on a new Download page with all three systems. They're unfinished and untested with WoW, so each one explains what's likely to go wrong and asks you to confirm before downloading. The Mac build isn't signed by Apple yet. Windows stays the one to use.
- **Guildie, App:** Experimental live sync (the in-game sync square) also works in the macOS and Linux alpha. On macOS, allow Guildie under Privacy & Security → Screen Recording. On Linux it needs WoW in an X11 or XWayland window.

### Improvements

- **Guildie, App:** If you're not on your guild's map, the Map page says why: no app, live sync is off, or the app can't find the Guildie square in game.

### Fixes

- **Guildie, Addon:** Armor pieces that share a Unique-Equipped limit (like the Spiritcaller set) are no longer suggested as if you could wear two; the piece you'd have to give up counts too.

## 0.4.7

### Fixes

- **Guildie:** Raid gear and other items changed by a hotfix now update once a guildmate wearing them logs out, and their tooltips no longer show one player's enchant and durability.
- **Guildie, Addon:** Rings and trinkets that share a Unique-Equipped limit (like Don Julio's Band and Don Rodrigo's Band) say so, and are compared with the one you already wear.
- **Guildie, Addon:** AI apps no longer say your characters have 0 gold. The addon was saving your gold after the game had already cleared it at logout; it now keeps the real amount. Update the addon and log in once on each character to see it.
- **Addon:** The Settings tab in the Guildie window scrolls all the way to its last options; on smaller screens the bottom ones used to be cut off.

## 0.4.6

### Improvements

- **Guildie, Addon:** Gear that only helps a guildmate's other dual-spec build now says "off-spec upgrade" on item tooltips and the item panel, instead of looking like any other possible upgrade.

## 0.4.5

### New

- **Guildie:** The roster has views instead of tabs: Overview, Specs, Gear and Crafting, or pick your own columns and save them as a view. Each member's spec shows with its icon, and their off spec next to it. Click a member to see their specs, gear and professions in a panel beside the table.
- **Guildie:** Dual spec: the Talents tab switches between a character's two builds, Preferences lets you pick the main spec and set stats for each, and the roster and gear panels show the off spec too. Upgrades that only help the off spec say "off spec".

### Fixes

- **Guildie, Addon:** Gear suggestions, stat priority and the roster go by a dual-spec character's main spec (their primary talents) and suggest the other spec's upgrades as possible ones, instead of changing with whichever spec they were last in.
- **Guildie, Addon:** Guildie now keeps both of your dual-spec talent builds, and swapping between them in game no longer shows up as "Talents changed (respec)".
- **Guildie:** Auction house search now shows items matching every word you typed, with the exact name first, instead of anything matching any one word.

## 0.4.4

### New

- **Guildie:** Export your account and character data as JSON, or permanently delete your Guildie account (without affecting guild rosters or guild history), under Settings → Data & account.

### Improvements

- **Guildie:** Reorganized Settings with a grouped sidebar (and compact tabs on phones) across focused pages — Characters, Privacy, Guilds, Data & account, Addon, Windows app, AI apps, and Experimental — with tighter copy and unified setting cards.
- **Guildie:** Moved the manual guild sync button out of the sidebar into Settings → Guilds as a per-guild "Refresh data" button, freeing up sidebar space.

### Fixes

- **App, Addon:** Bumped the bundled addon version to 0.29.0 so anyone who missed the 0.4 addon update gets the latest addon installed automatically.

## 0.4.3

### Improvements

- **Guildie:** Moving between pages is faster and shows a loading indicator (and a thin progress bar at the top of the pane) whenever a page takes a moment to load, instead of appearing stuck on the previous page.
- **Guildie:** After a site update, opening a page you haven't visited yet automatically reloads into the new version instead of failing or stalling.

### Fixes

- **Guildie, Addon:** Logging out no longer clears your spells and icons on the Keybinds tab when the game unloads action bars before saving; keybind and action bar changes made during play are also captured before logout.

## 0.4.2

### Improvements

- **Guildie:** Auction prices show at once everywhere: Guildie keeps its own copy of your guild's auction houses, updated as soon as Forever AH has new prices, instead of asking for each item while you wait. Searching and sorting the Auction House page is instant too.
- **Guildie:** On the guild map, the list of who's where fills the space beside the map.

### Fixes

- **Guildie:** The guild map fills the window height properly again on wide screens with the list beside it, and you can filter the list by name or zone or press Escape to clear a selection.

## 0.4.1

### Fixes

- **App, Addon:** The app now installs the addon that came with 0.4.0, so you show up on the guild map, your own tooltip rows follow your live skill and guildmates online share their level, skills and gear. Restart the game after the app updates it.
- **Guildie:** The guild map shows the world map again, and on wide screens it fits the window instead of running off the bottom.

## 0.4.0

### New

- **Guildie, Addon:** A Keybinds tab on your characters shows which key casts what: a keyboard you can flip through Shift, Ctrl and Alt, every bind on a key when you hover or tap it, and a searchable list. Only you see it unless you make it public, and your connected AI apps can read it too. The addon reads your keybinds at /reload or logout.
- **Guildie, App, Addon:** See where your guildmates are in game on the guild's new Map page: the game's map of Azeroth with every zone's border (and Zephras Isle on its own tab), a dot in each character's class color or their face while they're playing, and who was where and when beside it. Click someone in the list to find them on the map. Players show up while they play with live sync on and the Windows app running; the app sends your zone every couple of minutes. It's shared with your guild only, and you can hide yours under Settings → Account → Privacy.
- **Guildie, App, Addon:** Experimental: UI backups, off until you turn them on. Turn them on in the Windows app (Settings → App → Experimental: UI backups) and your WoW: Forever UI and addon settings are saved to your Guildie account whenever you close the game: addon profiles, frame positions, chat windows, key bindings and macros. On another computer, restore everything or just one character's setup there (close WoW first; you can undo it). When a newer backup from another computer is waiting, the addon mentions it once in chat. Data addons rebuild by themselves, like auction prices, is left out, and so are graphics settings. Only you can see your backups.
- **Guildie:** An Auction House page: search anything up for sale and see what it costs and how many are up, at your faction's auction house or Blackwater (Booty Bay, Gadgetzan, Everlook), for your ruleset. Item panels show the price at both, hovering an item in your inventory shows what it and the whole stack would fetch, and connected AI apps can look up prices and work out what leveling a profession costs at each. Prices come from Forever AH and are about an hour behind the game.

### Improvements

- **Guildie, Addon:** Gear suggestions now look up to 5 levels ahead (was 3) and say how far off the item is: "possible upgrade (in 3 lvls)" in game, "Possible upgrade, in 3 levels" on Guildie. When an item is only worth mentioning for you, its tooltip now also says "No guildmates need this" (or why it can't be traded), so you know nobody else was left out.
- **Addon:** Your own rows on reagent and Waylaid tooltips ("You | 131") now follow the character you're playing as you go: a skill-up, or a recipe you just learned, shows right away instead of after a /reload. Restart the game once after updating.
- **Addon:** Guildmates online with Guildie now share their level, profession skills and gear in game as they change, so recipe tooltips ("requires 125 (at 90)") and gear suggestions are up to date without anyone reloading. Turn it off in Guildie's Settings with "Share your level, skills and gear with guildmates in game".

### Fixes

- **App, Addon:** Played a new character that Guildie doesn't know yet? "Refresh my characters" now works in the Windows app too: it opens Battle.net in your browser, and the app picks up the new character by itself. The addon and the app's notice now say to do that, instead of telling you to claim it on guildie.club.
- **Guildie:** Links to Guildie shared in Discord and elsewhere show the current preview image instead of an old one.
- **Guildie, App, Addon:** A character you've claimed that Blizzard hasn't added to your guild's roster yet (new, or just joined) no longer leads to a "Nothing here" page. You see its page with what the Guildie app sent from the game, and a note that it joins the roster once Blizzard lists it. You get a notification when it's waiting and another when it's on the roster, and the addon's Status says "Waiting for Blizzard" instead of "Not on Guildie yet".

## 0.3.50

### New

- **Guildie:** AI apps connected to Guildie can see much more: your quests and their progress (and which guildmates share them), your tracked crafts, what your characters can craft and level with, your requests and notifications, your gold, your guild's dungeon quests and addons, any recipe or item, and public guilds' rosters. If you allow it when connecting (a new, separate box), they can also make, answer and close requests and track crafts for you. Already connected? Disconnect and connect again to allow it.
- **Addon:** The addon now reads how much gold each character has, so you (and only you) can see it on Guildie.
- **Addon:** Waylaid Crates and Waylaid Supplies tooltips now say who can fill them: guildmates (and your own characters) who gather what the crate takes, like herbalists for a crate of herbs, or know the recipe that makes it, like smelters for Bronze Bars. Next to each name is their skill; whoever can get every option in a crate comes first.

### Improvements

- **Guildie:** Notifications are easier to read: each shows the item's icon with a small mark for what happened (asked, accepted, mailed, complete, cancelled), and asks that were since cancelled, answered or completed say so, so you don't go looking for a request that's closed.

## 0.3.49

### Improvements

- **Addon:** Reagent tooltips also list your own characters who would level with it: "You" for the one you're playing, and your alts by name. Turn it off in the Guildie window under Display ("Show your characters on reagents").

## 0.3.48

### Fixes

- **Guildie, App:** Characters you deleted no longer bring back the "not claimed" notification every time the app starts. Guildie recognizes characters that have left your Battle.net account and stops asking about them. If one still shows up, Settings → Account lists it under "The addon also saw", where you can forget it (clicking the notification takes you there).
- **Guildie:** Item tooltips and upgrade suggestions catch up when a hotfix changes an item's stats or binding (like November's Soulforge armor and caster staves). Before, an item kept what it had when Guildie first saw it.
- **Guildie:** On phones, the roster's column headings stay at the top of the table instead of landing over the rows.
- **Guildie:** Dungeon quest chains mark optional "go talk to someone" quests (like Trouble in the Deeps before The Essence of Aku'Mai) as Optional, and as Skipped once you've moved past them, instead of Not picked up. They no longer count against being ready for a dungeon or done with its quests.

### Improvements

- **Guildie:** AI apps settings explain where to connect ChatGPT and Claude, how to enable Guildie in a chat, and how optional character changes and workspace permissions work.
- **Addon:** Reagent tooltips (addon 0.24.0) now show who would level their profession most with it. Each profession that uses the reagent gets its own line, then the best three guildmates, with their skill in the color and with the arrow their profession window shows (orange always gives a skill-up, yellow and green less often). Anyone the reagent can't help level isn't listed. When nobody is listed, it says what's missing: a recipe (and who's high enough for one), more skill (and who's closest), or anyone with the profession. Visiting a profession trainer, smelting included, now records which skill each recipe needs, for everyone in Guildie.

## 0.3.47

### Improvements

- **Guildie:** Crafting upgrades show Upgrade, Possible upgrade and Empty slot next to each person the item is for, instead of once for the whole row, so you can see what it means for each of them. The level an upgrade starts at shows once, next to the name, instead of twice (here and in the item panel).

## 0.3.46

### Improvements

- **Guildie:** Item tooltips show the whole item (what it does, binding, requirements) everywhere, not just the name, in white text that's easier to read. They open above the item, so they no longer cover the items beside it, and they never block hovering the next one.
- **Guildie:** Inventory's character menu is easier to read: the button shows just the name, and counts line up with the check mark.
- **Guildie:** The guild roster remembers how you sort and filter it, and its search, class, sort and filters are in the address bar, so a link opens the roster as you see it.

## 0.3.45

### Fixes

- **App, Addon:** The app installs the new Guildie addon (0.23.0). 0.3.44 left the old one in place, so the tooltip row for tracked crafts' reagents and "upgrade (-3 Int)" didn't reach the game until now.

## 0.3.44

### New

- **Guildie:** Hide a character you don't play, like a test or retired one, from Settings → Your characters. It disappears from Guildie for you and your guild (roster, feed, Dungeons, crafting, search, your sidebar and its page) but keeps syncing, so you can show it again there any time.
- **Guildie, App:** Experimental notifications while you play, off until you turn them on in Settings → App. Get a Windows notification when a guildmate mails you something you requested, before you open your mailbox. And get a reminder to /reload when guildmates' gear, levels, requests or recipes have changed a lot since you logged in, so your tooltips catch up.
- **App:** When WoW opens, the app fetches fresh guild data right away, so your tooltips start with the latest when you enter the world.
- **Guildie:** Track a craft from Crafting or an item's panel, and Inventory's new Tracked crafts tab lists its reagents: what you have across all your characters' bags and banks against what you need, and where to get the rest (a vendor, or who in your guild makes it). Set how many to make, and mark it done there.
- **Guildie:** Crafting rows keep their actions together in one tray: Request, Track mats, and Hide (was Remove; "Show removed" is now "Show hidden").
- **Guildie:** Inventory is redone: items sorted into categories like the game's bag addons (equipment, consumables, trade goods, recipes...), or as a list. Filter by character (all together by default) or bags and bank; your tracked crafts' reagents are outlined in place with how many you have and need. When each character was last read moved into the character menu.
- **Addon:** A reagent for a craft you track says how many more you need on its tooltip ("You | need 6 more for Greater Healing Potion ×5"), counting the character you're on as you loot. Turn it off in the Guildie window.

### Improvements

- **Guildie:** Crafting is split by what you want made: Gear (upgrades first, or all gear with the new "All gear" filter), Enchants (with armor kits, shield spikes and scopes) and Supplies (potions, food, bags, ammo, materials, with a type filter). Who can learn a recipe now shows right under who makes it, and Gear lists upgrades nobody knows yet with who could learn them. The Who can make and Who can learn tabs are gone.
- **Guildie, Addon:** Gear suggestions go by your stat weights: an item that's clearly better is an upgrade even when it gives up some of a stat you rank, and the in-game tooltip says what you'd lose ("upgrade (-3 Int)").

### Fixes

- **Guildie:** Level-ups in the Feed land on the day they happened. Blizzard's roster shows levels hours late, so a late-night level-up could show up under the next day.

## 0.3.43

### Improvements

- **Guildie:** Crafting opens on Upgrades now. Its filters are menus above the table at every size, with a new one for the kind: upgrades, possible upgrades or empty slots. The profession menus on Crafting match them. More room between the people in each list.
- **Guildie:** Search boxes have a magnifier at the start, like the ⌘K search.

## 0.3.42

### Improvements

- **Guildie:** New members show up in the guild's Feed when they join (or come back), instead of a "New" tag on the roster.

## 0.3.41

### Improvements

- **Guildie:** Crafting's Upgrades is one table now: what the guild can craft for your characters and what yours can craft for anyone, together. Each row says who it's for and who crafts it, yours first and then guildmates. Narrow it down from the sidebar (menus on smaller windows): who it's for, who crafts it (anyone, your characters, one of them, or guildmates) and the profession. Each row lists two guildmates; "+N more" opens everyone it's for and everyone who crafts it. Remove asks which of your characters when an item suits several.

## 0.3.40

### New

- **Guildie:** Each day on the Feed opens with three cards: items members sent each other, levels gained and quests completed. Hover one (tap, on phones) to see who led. Quests count once Blizzard's data catches up, after you log out.
- **Guildie:** A Thank you reaction on the Feed: praying hands.

### Improvements

- **Guildie:** The Feed's filters are chips now, with a search to find a member's activity.
- **Guildie:** Crafting's Upgrades shows all your characters at once, a card each, with a lit marker on every row for an upgrade, a possible upgrade or an empty slot (hover it for what it means), column headings, and a switch between Crafts for me and Crafts for others. Pick one character from the menu to see just theirs. Remove now asks first and says how to get the item back (Show removed), with "Don't ask again".
- **Guildie:** Item icons and item tooltips have a lit edge that catches the light at the top, like the rest of the app, and keep the game's quality colors and navy tooltip.
- **Guildie:** The roster's Filter menu drops "Show unpublished characters". Characters under level 10 are the ones it hides now; anyone level 10 or above who hasn't logged out yet still shows, marked as waiting on Blizzard.
- **Guildie:** Change your ongoing requests (how long they run, the note) right from the Ongoing list, not only under Mine. Fixed-amount requests can no longer be changed: cancel one and ask again instead. The item request form has a title now, and you pick a fixed amount or ongoing inside it.
- **Guildie:** On the Requests page, search results open over the page instead of pushing your requests down. Click away or press Escape to close them.
- **Guildie:** Crafting has three tabs now: Who can make, Who can learn and Upgrades, where you pick a character and switch between Get crafted and Craft for others. Searching Who can make also shows recipes nobody in the guild knows yet and who could learn them, and Who can learn finds patterns by what they make ("8 slot bag"). The Requests search links to the same search on Crafting.

## 0.3.39

### New

- **Guildie:** Pick your main under Settings → Account, and the roster marks it. Pin any of your characters to the sidebar from the same list; characters under level 5 stay out of it unless you pin them, with a View all link to the rest.

### Improvements

- **Guildie:** Guildie shows its own icon and description on the Addons page, with a link to set it up.
- **Guildie:** The roster hides characters under level 10 by default and says how many next to Filter; turn on "Show under level 10" to see them.

### Fixes

- **Guildie, Addon:** Fishing no longer throws off gear upgrades. While a fishing pole is in your main hand (and a fishing addon has swapped or taken off other gear), tooltips, your profile and guildmates' suggestions keep comparing with the gear you wore before you started fishing.

## 0.3.38

### Fixes

- **Addon:** The Live Pixels square keeps its chosen position after reloading the UI, even when the screen dimensions change during startup.

## 0.3.37

### Improvements

- **Guildie, App, Addon:** Items you mail or trade for a guildmate's request now count as soon as your Guildie app syncs, without waiting for them to collect it. When they do collect it, it isn't counted twice. If the mail comes back unopened, it stops counting once you collect it back (with the updated addon), and a request it had filled opens again. The request shows what's been delivered and what's sent but not collected yet.

## 0.3.36

### New

- **Guildie, App, Addon:** Craft requests are now asked of one guildmate who knows the recipe. They accept or decline (an ask with no answer lapses after a week), and you're notified either way. Once they accept, the mats you send them show as they arrive, and the request closes by itself when the crafted item reaches you, or, for an enchant, when they enchant your item over trade. You can still mark it done yourself.
- **Guildie, App, Addon:** Notifications. When someone takes on or sends one of your crafts, or a request of yours completes or expires, it shows under Personal → Notifications, with a count in the sidebar. The Windows app shows craft updates and completed requests as Windows notifications (click one to open the request), and the addon prints craft updates in chat when you log in or /reload.
- **Guildie:** React to what your guildmates do on the Feed: a heart, a thumbs up, or one of a few game icons. Reacting to a group ("14 members cleared Wailing Caverns") counts for the whole group.

### Improvements

- **Guildie:** Item requests are no longer claimed: anyone can send what they have, and with the Guildie app the request counts what arrives and closes once it's all there. You can still mark it done yourself. Craft requests work as before.
- **Guildie:** Feed rows no longer leave a wide gap on the left for big groups: a group's portraits share one small spot, with a count when there are more than three.

### Fixes

- **Addon:** Items you send or receive for a guild request through mail or trade are more reliably counted toward it: items you collect from the mailbox now count (they never did in Forever), names match with or without the surname, trades count even when the game doesn't report both sides accepting, and a report is only cleared from the addon once Guildie has processed it. `/guildie trace` logs each mail and trade step for troubleshooting.

## 0.3.35

### Improvements

- **Guildie:** More addons on the Addons page get their CurseForge icon, description and categories, including Auctionator, Baganator, RareScanner and Dialogue UI, even when the addon itself doesn't say which CurseForge project it is. Descriptions that were cut off now end with "…".

### Fixes

- **Guildie, Addon:** Gear suggestions: a stat on your own stat priority list never counts against an item, even near the bottom of the list. Bracers with your Intellect plus Spirit are no longer "not an upgrade" just because Spirit is last.

## 0.3.34

### Improvements

- **Guildie, Addon:** Gear suggestions are simpler: "upgrade" when it's clearly better and you give nothing up, otherwise "possible upgrade" (this replaces "maybe" and "trade-off"), so you decide. Armor of a type you didn't pick counts for more, so a good cloth piece on a leveling shaman or druid shows up as a possible upgrade instead of "not an upgrade". Your own row on item tooltips drops the percentage ("You | upgrade"): it was a rough estimate, and the game's compare tooltip shows the actual stat changes.
- **Guildie, Addon:** The guild's Addons page is easier to read: each addon shows its icon and description from CurseForge, with how many players run it. Addons are grouped into Most of the guild, Common and Just one person, and you can filter by category. Click an addon to see who runs it and which version. An addon's modules (like Deadly Boss Mods' raid packs) count as one addon. Icons and descriptions need the updated Guildie addon.

## 0.3.33

### New

- **Addon:** Item tooltips now say whether an item is an upgrade for the character you're on ("You | upgrade +35%", "not an upgrade", "can't use"), scored against what you're wearing right now. It also shows on quest rewards and loot rolls.
- **Addon:** Experimental: with the Dialogue UI addon installed, its quest window's item tooltips show the Guildie section too. Turn it off in Guildie's settings.
- **Guildie, Addon:** Share the addons you run, if you want to. Choose No one (the default), Guild or Public under Settings → Account → Privacy or on your character's new Addons tab. Your guild gets an Addons page showing what members run, most used first. Only enabled addons are listed. Your list shows up after your next /reload or logout in game.

### Fixes

- **Addon:** Guildie no longer tries to open the game's Edit Mode, which WoW blocked ("Guildie has been blocked from an action...") and left half open. To move the live sync square anywhere, press Escape, choose Edit Mode and drag it; the corner buttons in Guildie's settings still work.
- **Guildie, Addon:** Characters' professions show again. A failed read in game was replacing them with an empty list, and it also deleted the recipes the addon had read: open each profession window once after updating to read them again.
- **Guildie:** When the game and Blizzard disagree, the newer one shows again, so playing without the Guildie app no longer leaves old gear, talents or quests on your page. An empty read from either side never hides the other's data.

### Improvements

- **Addon:** A clearer Guildie window: one answer at the top ("Up to date", "Live sync on", "2 changes to upload", or what's wrong and how to fix it), details tucked away, and tabs that show which one you're on. Settings are grouped into Sync, Live square and Display, and you pick how you sync in one place. With live sync on, changes since your last reload no longer show as a warning.
- **Guildie:** Characters under level 10 say that their details come only from the Guildie app in game.
- **Guildie, Addon:** Gear suggestions are more sensible: an upgrade has to add at least a point of your main stat, white and grey armor is only suggested for an empty slot (and says "empty slot"), armor outside your preferred types (or cloth on a shaman, leather on a warrior in mail) is a "maybe" at most and counts for less as you level, items you already wear aren't suggested again, and hunters no longer get thrown weapons unless they choose them in their preferences.

## 0.3.32

### Improvements

- **Guildie, App, Addon:** Keep captured character data from being replaced by stale Blizzard responses, recover missed quest completions with periodic checks, retain delivery reports until acknowledged, and retry live captures saved on disk after app restarts. Healthy experimental sync no longer shows a permanent warning banner; upload and storage failures appear in the app's sync settings.

- **Guildie, Addon:** Fixed item requests count down as deliveries are received, and help suggestions use the amount still needed.

## 0.3.31

### Fixes

- **Addon:** Close the experimental sync warning without stopping sync. Your choice is remembered across reloads and logins; restore it in Settings, and view sync warnings anytime on Status.

## 0.3.30

### New

- **Guildie, Addon:** Keep sender and recipient names with request deliveries. The feed shows who received which items, how many, and whether they arrived by mail or trade, including partial contributions and the delivery that completed the request.

- **Guildie, App, Addon:** Item requests track partial deliveries and finish automatically when the recipient’s addon confirms enough items collected from mail or received in trade. Sender mail reports mark claimed requests sent; manual completion remains available. Requires a full game restart after updating the addon.

- **Guildie, App, Addon:** Remember confirmed quest turn-ins and sync them when the live square is visible again, or through normal reload/logout sync. Completed dungeon quest markers keep those confirmations even while Blizzard catches up.

### Improvements

- **Addon:** One wider Guildie window now contains Status and Settings tabs, opened from the minimap or the Options launcher. Status prioritizes actual data differences and warns about unverified or stalled experimental sync; pixel corners stay fully inset when scaling or resizing.

- **Guildie, Addon:** Recipe tooltips say "requires lvl 25 (at lvl 12)" for a guildmate whose skill is too low, instead of "at 25 (has 12)".

### Fixes

- **App:** Give the Windows taskbar group an explicit Guildie icon, separate from the window and tray icons.
- **App, Addon:** Guild data reaches the game again. For about a day the app couldn't download it, so tooltips kept showing old requests, reagents and upgrades, and "who can learn it" never appeared.

## 0.3.29

### New

- **Guildie, App, Addon:** Experimental sync without reloading (enable it in WoW; app capture is on by default unless previously disabled). Enable it in WoW's addon settings and reload once to sync through a small amber square, move it in Edit Mode, and let the app find it automatically. Updating the addon requires a full WoW restart.

### Improvements

- **Addon:** Open unified General and Experimental sync settings from the minimap button. Move the sync square to either left corner or use Edit Mode, with guidance to keep it uncovered.
- **App:** Capture follows the saved in-game setting after /reload. Manage the app override in Settings → Addon; the tray no longer has a separate toggle.

### Fixes

- **Addon:** Experimental sync starts and resets slightly inside the screen so its header is not clipped at the edge. Saved custom positions stay unchanged.

- **App:** Use Guildie's Windows icon for the running app's taskbar button.
- **Addon:** Keep experimental live-sync pixels aligned when the UI scale changes during login or display changes, so automatic capture can find the square.

## 0.3.28

### Fixes

- **Guildie, Addon:** First Aid manuals now say who can learn them too.
- **Guildie, Addon:** So do the Expert Cookbook, First Aid and Fishing books, Carrie's Cookbook, and Forever's new plans and patterns that Blizzard's recipe list doesn't have yet (like the "Adaptive" sets).

## 0.3.27

### New

- **Guildie, Addon:** See whether a recipe (pattern, plans, formula...) is worth sending someone: for each guildmate with the profession, whether they already know it, already have one, can learn it now, or need more skill first. It shows on the recipe's tooltip in game, in the item panel, under recipes in your Inventory, and on Crafting's new "Who can learn" tab. Guildmates see only the recipes you're holding for your own professions, nothing else in your bags.

### Improvements

- **Guildie:** Requests stay where they are while you're on the page, so a request you claim no longer jumps to the top of the list. Crafts you can make, then crafts in your professions, now come first.

## 0.3.26

### New

- **Guildie, Addon:** Ask the guild for an item as an ongoing request ("send me any you have") for 2 weeks, 1 month or 3 months, next to the fixed-amount requests. Ongoing requests have their own tab on Requests, where "I can help" shows what's in your bags that someone wants, and lead the item's tooltip in game as "wants all you have".

### Improvements

- **Guildie, App:** Signing out now ends that session right away, on every page and window that used it. Everyone is signed out once by this update; sign in again.

### Fixes

- **Guildie:** Let phone pages scroll behind the browser’s floating controls instead of stopping above an empty bottom area.

- **Guildie:** Members-only pages (Requests, Feed and others) no longer flash "only for members" or redraw the whole page while loading when you're signed in.
- **Guildie:** Align request feed text, show only inventory-covered requests in “I can help,” and add a searchable inventory character selector with an All characters view.

## 0.3.25

### Improvements

- **App:** The sidebar and title bar are one continuous dark frame around the page, with no seam where they meet.

## 0.3.24

### New

- **Guildie, Addon:** Remove a suggestion you don't want under Crafting → Upgrades for me, and it's never suggested for that character again, on the site or in anyone's tooltips in game. "Show removed" brings them back.
- **Guildie:** A Filter menu on the roster: level 60 only, and hide unpublished or unclaimed characters. New members get a "New" tag for their first week.
- **Guildie:** The sidebar shows how many things happened in each guild's Feed today.
- **Guildie:** Leaving a character's Preferences with unsaved changes now asks first.

### Improvements

- **Guildie:** Stat priority's weighting is now a simple dropdown (Balanced by default), with a "How does this work?" table showing what each of your stats is worth.
- **Guildie:** The Feed groups alike events into one row per day (everyone who cleared a dungeon or reached a level), and a day now runs until 4am, so a late night counts with its evening.
- **Guildie:** Quests shows one character at a time, picked from a searchable menu.
- **Guildie:** Upgrades for me and Upgrades I can craft are grouped into cards (Upgrades, Trade-offs, Maybe), and upgrade reasons show stats gained in green and lost in red, like the game.
- **Guildie:** On the roster, hover a character's claimed badge to see their player's BattleTag.
- **Guildie, App:** The Guildie icon is gold now, everywhere from the browser tab to the Windows app.
- **Guildie, App:** Other various UI tweaks and fixes.

### Fixes

- **Guildie:** Signing in on a phone no longer lands you on your guild looking signed out, without your characters.
- **Guildie, Addon:** Signing in no longer erases your characters' stat priority, gear preferences and removed suggestions. Settings lost before this fix have to be set again.
- **App:** If the app can't read its settings file for a moment, it no longer forgets your WoW folder and sign-in.
- **Guildie:** On phones, the roster no longer looks cut off at the side; swipe it sideways to see every column.

## 0.3.23

### Improvements

- **Guildie:** Downloading the Windows app first shows a short beta notice, including what to do if Windows says "Windows protected your PC".

### Fixes

- **Guildie:** Big headings no longer cut off the bottom of letters like g and y, and the home page's copy is tidier.

## 0.3.22

### Improvements

- **Guildie, App:** The browser tab icon, the app's icon and link previews (Discord, iMessage and the like) match the new look.

## 0.3.21

### New

- **Guildie, App:** Search everything with Ctrl+K (⌘K on a Mac), "/" or Search at the top of the sidebar: your guild's members, items by name or by what they do ("restores mana", "10 slot bag", flavor text) with how many you have in your bags and bank, recipes and who can craft them, quests, dungeons ("sfk" and "brd" work), open requests, other public guilds, every page and setting. It can also sync your roster, hide your BattleTag and sign you out.

### Improvements

- **Guildie:** A dungeon's quests say under their name whether they start inside, end inside or (in a chain) are done inside, and the roster's ticks are plain checkmarks.

### Fixes

- **App:** Signed out, the app opens the sign-in card again (with its title bar), not the website's landing page.

## 0.3.20

### New

- **Guildie:** A new home page for visitors who aren't signed in: a full-width tour of what Guildie does (the roster, gear upgrades, crafting and requests, dungeons, the addon's tooltips, the Windows app), with sign-in with Battle.net in one click. Guild search is gone for now.
- **Guildie:** The guild roster has a Gear tab: what each member can wear and wield at their level, the armor, weapons and stats they prefer, and whether the player set those or they follow their talents.

### Improvements

- **Guildie, App:** Signing in is one card that shows each step (signing in, reading your characters, finding and syncing your guild) and takes you to your guild, or explains what to do if it can't find one.
- **Guildie:** The sync button moved to the bottom of the sidebar, so every page shows when your guild last synced; tooltips have a cleaner look; Feed's filters are tabs like Crafting's; new Inventory and Gear icons.
- **Guildie, App:** A new look across the whole site, matching the new home page: cards lit from above, a faint map of Azeroth at the top of each page, warm amber for the tab, page and field you're on, and a frosted bar over the page as you scroll.

### Fixes

- **Guildie:** Deadmines lists The Unsent Letter and Scarlet Monastery lists Vorrel's Revenge, dungeon quests Blizzard doesn't mark as such; Shaper's Terrace's Digestible Research is shown as starting in the dungeon.
- **Guildie:** Dungeon quests that start inside the dungeon (from a drop, like the Crest of Lordaeron, or someone you meet in there) say "Starts in dungeon" instead of "Not picked up", and no longer count against being quest ready.
- **Guildie:** Dungeon quest chains show every step's name, instead of "Quest 97289" for steps Blizzard doesn't list as dungeon quests.

## 0.3.19

### Improvements

- **Guildie, Addon:** Gear suggestions for guildmates who can use an item a few levels from now say "Maybe, at lvl 24" on the site and "maybe (lvl 24)" in tooltips, instead of "at 24".
- **Guildie:** Simpler Dungeons pages. The Dungeons page is a grid of cards with each dungeon's level range and how many guildmates are level and quest ready, a search, and "View as" any guildmate to see which dungeons they've completed. A dungeon's page lists the whole roster with a column each for level, quests picked up and quests turned in (the level check is now the dungeon's own level), and its quests: only your guild's side, class quests marked, chains listed whole, colored by level and ticked for whoever you're viewing as, with links to Wowhead's guide and maps.

## 0.3.18

### Improvements

- **Guildie:** Your characters have a Preferences tab for their stats to look for and gear types, with room to see every option: each talent tree's top stats side by side, and your own stats with their weights in one list. The Gear tab still shows them.
- **Guildie:** Custom stat priorities can list up to 10 stats (pages still show the top three; an item is a trade-off only if it gives up one of your top five).
- **Guildie, Addon:** Prefer several armor and weapon types, in your order ("Two-Handed Axes, then Two-Handed Maces"), or allow only those. Each type further down counts a little less.

## 0.3.17

### New

- **Guildie:** Experimental: ask Claude, ChatGPT or another AI app about your guild. Add Guildie as a connector (Settings → Account → AI apps) and it can read your guilds' rosters, characters, crafters, requests and activity, and your own bags and banks. If you allow it, it can also set your characters' stat priority and gear preferences, and nothing else. Disconnect it any time.

## 0.3.16

### Improvements

- **Guildie, Addon:** Gear suggestions now tell a clear upgrade (more of your stats, nothing lost) from a trade-off (gives up some of one stat for more of another), on Crafting → Upgrades for me, the item panel and in-game tooltips.
- **Guildie:** Your stat priority can list up to five stats and say how much more the first counts: Even, Balanced, Steep or your own. Pages still show the top three. Change it on your character page, or reorder and set it right on Upgrades for me.

## 0.3.15

### New

- **Guildie:** Upgrades I can craft, on a guild's Crafting page: your recipes that would be an upgrade for someone in the guild (your other characters included), with why and any open requests for them.
- **Addon:** "Say why tooltips have nothing" in the `/guildie` window (on by default): items Guildie has nothing for say why, like "Soulbound, can't be traded" or "No guildmates need this".

### Improvements

- **Guildie, Addon:** Gear suggestions follow each character's stat priority. Pick another talent tree or your own three stats on your character page, and Upgrades for me, Upgrades I can craft, the item panel and guildmates' tooltips in game (after their Guildie app refreshes) use it.
- **Guildie, Addon:** Gear types: on your character page, pick the armor and weapon type you prefer, and whether to see only that type. Gear suggestions on the site and in game count other types less, or leave them out.
- **Addon:** Guildie's part of item tooltips is set apart from the item's own lines: it comes last, after a gap and a "Guildie" header with the addon's icon, with one short row per guildmate (their name, then what they're requesting, might want it for, or would get as an upgrade), instead of long wrapping lines that each started with "Guildie".
- **Addon:** "Might want" suggestions on reagent tooltips skip what nobody needs a guildmate for: reagents vendors sell (thread, vials, flux, dyes, Simple Wood), and the simple mats herbalists, skinners and miners only use for camping items (Incense Candle, Camp Chair, Lodestone); green camping mats like Silver Bar still show, as "Camping+Mining". Up to 8 guildmates are listed instead of 3.

### Fixes

- **Addon:** The Guildie logo sits centered in the `/guildie` window's portrait ring and in the minimap button.

## 0.3.14

### New

- **Guildie:** Upgrades for me, on a guild's Crafting page: everything guildmates can craft that would be an upgrade for your characters, with why ("+4 Agility, +4 Stamina over Archery Training Gloves"), who can make it and a Request button.

### Improvements

- **Guildie, Addon:** Items nobody can trade (Binds when picked up, Soulbound, Quest Item) are no longer suggested as upgrades for guildmates or as "might want this" reagents, and can't be requested. A crafted Binds when picked up item still shows under Upgrades for me when your own character knows the recipe.

## 0.3.13

### New

- **Guildie:** A new Dungeons page: a card per dungeon with its art and how many guildmates are ready (level and every dungeon quest for their class picked up or done), partly ready (level only) and completed. Each dungeon has its own page with everyone's status and what they're missing, its quests (class-only ones marked) and its bosses.
- **Guildie:** A guild Feed: who leveled up, who cleared a dungeon for the first time, who turned in dungeon quests, and who requested, claimed and fulfilled requests. Filter by kind, and show level-ups only every 5 levels.
- **Guildie:** Stat priority: the three stats each character should look for on gear, from their main talent tree. See it on the roster's new Stat priority view and on a character's Gear tab, with a link to Wowhead's class guides. Doing something unusual? Change it for a character you've claimed: pick another tree's, or your own three.

### Improvements

- **Guildie:** A clearer dungeon page: big Ready, Partly ready and Completed tiles that switch who's listed, guildmates with avatars and a square per quest (done, in their log, not picked up), and a quest table with the guild's progress. Quest rewards are gone: Blizzard's data leaves out many of them.
- **Guildie:** The roster is split into views (Overview, Stat priority, Professions) so it fits on the screen.
- **Guildie:** A tighter character page: the gear, with their stats to look for, talents and what they can use in panels beside it.

## 0.3.12

### Improvements

- **Addon:** A clearer in-game window with separate sync, guild tooltip, request and preference sections, shorter labels, and scrolling on smaller screens. Sync now explains the UI reload and is unavailable during combat.
- **Addon:** The window's scroll bar only shows when there's something to scroll.
- **Addon:** Item tooltips no longer suggest guildmates for Cooking, Fishing or First Aid reagents, since nearly everyone has those.
- **App:** Installing or reinstalling the addon checks that World of Warcraft: Forever was found first, and says what to do if it wasn't.
- **Guildie, App:** In the Windows app, one addon notice at the bottom of the sidebar when needed: the addon isn't installed (dismiss it if you don't want it), an addon update didn't install (Update addon), or WoW is still running the old addon after an update (type /reload). Nothing shows while an app update is ready, since it brings the addon with it.
- **Addon:** Saves its own version, so the app can tell when WoW needs a /reload to load an update.
- **Guildie:** The roster and crafting lists keep every column on narrow windows and phones and scroll sideways instead of hiding them.
- **Guildie:** How gear-upgrade suggestions are worked out, with every spec's stat weights, is written up in docs/gear-upgrades.md.

## 0.3.11

### New

- **Guildie:** A Personal section in the sidebar. Inventory: all your characters' bags and banks on one page, with a search ("where's my Silk Cloth?" Lich bags 37 · Isai bank 20), a character filter and when each was last read; it replaces the Inventory tab on character pages. Quests: your characters' quests in progress, by character or by zone, each with a Wowhead link and who in your guild is on it too.
- **Guildie:** Dungeons, under each of your guilds: the dungeon and raid quests members have in progress, by dungeon, so you can see who to group with. Only the guild's members see it.
- **Addon:** Saves your quest log (each quest's progress, and whether it's complete), so Guildie shows your quests after a /reload instead of after you log out. Addon 0.10.0.

## 0.3.10

### Fixes

- **Guildie:** Items in the Inventory tab missing their name and icon. Guildie now also fills in any it's missing once a day.
- **Addon:** The addon saves each bag and bank item's name, so items Blizzard's website data doesn't list still show by name. Addon 0.9.0.

### New

- **Guildie:** An Inventory tab on your own characters: what's in their bags and bank, as the addon last read them (bags at your last /reload or logout, the bank as of the last time you opened it). Only you can see it.

### Improvements

- **Guildie, App:** Release notes label changes to the site "Guildie" (in a browser or the app's window) instead of "Web".
- **Guildie:** Works better on phones: add Guildie to your home screen as an app, nothing runs off the side of the screen, the roster fits, talents show their tooltip when tapped, buttons are easier to tap, and typing in a search box no longer zooms in on iPhones.
- **Guildie:** The roster's column names stay in view as you scroll.
- **Guildie:** Search for what you need right on the Requests page ("What do you need?"), then request the item, or a craft when someone in the guild can make it.

## 0.3.9

### New

- **Guildie:** Guild requests: ask your guild for reagents or a craft (open an item, or Request on Crafting), and claim what you can provide or make. The requester marks it done; requests over a week old ask "Still need this?", and close after 30 days.
- **Addon:** Tooltips say who in your guild is requesting an item, and the Guildie window shows your open requests. Addon 0.8.0; restart WoW once to load it.
- **Addon, App:** For craft requests, Guildie checks your bags and bank as of your last /reload or logout, so guildmates see "Has the mats". Nobody else sees what's in your bags.

### Improvements

- **Guildie, App:** Release notes say where each change shows: Guildie, App or Addon.
- **App:** The app checks for updates every hour instead of every 6 hours.
- **Guildie:** A little more room under each guild's name in the sidebar.

## 0.3.8

### New

- **Guildie:** Links to Guildie show a proper preview when shared (Discord, messages, social sites), with the guild's or character's name where there is one.
- **Guildie:** A Gear page for each guild: which class can wear and wield what (and from which level), and "Who can use…": pick an armor or weapon type to see the guildmates who can use it now and who will.
- **Guildie:** Character pages show what they can use under their gear ("Mail at 40" until then).
- **Addon:** The addon sends your weapon and armor skills, so Guildie can check its rules against the game.

### Improvements

- **Guildie:** Settings → Addon and → App say Guildie is open source, with links to the code and to report a bug.
- **Guildie, Addon:** Who can use what now comes from WoW: Forever's own game data, checked daily. Gear suggestions now count Rogues for axes, and polearms only from level 20.

## 0.3.7

### Improvements

- **App:** A subtle border of Guildie's own around the window on Windows 11, instead of none.
- **Guildie:** The roster no longer shows guild rank (character pages still do).
- **Guildie:** Sidebar icons line up with their labels in the app.

## 0.3.6

### New

- **Addon:** A redesigned in-game window with the Guildie logo and an "On Guildie" check: it lists what Guildie doesn't have yet for your character (level, talents, gear, professions, recipes). Addon 0.6.0; restart WoW once to load it.

### Improvements

- **App:** After an upload, the app fetches Guildie's data right away, so your next /reload shows you caught up.
- **Guildie:** Spacing on the guild pages and icon alignment in the sidebar.

### Fixes

- **App:** The window's accent-colored outline stayed while the window was focused on Windows 11.

## 0.3.5

### New

- **Addon, Guildie:** Gear suggestions: hover an item in game and Guildie says which guildmates it would help ("upgrade for…", "maybe…"), a best guess from their spec and what they wear. The item panel on the site shows the same, with the reason. Addon 0.5.0; restart WoW once to load it.
- **App, Guildie:** Check for updates, in the tray and in Settings → App, which also shows when an update is downloading.

### Improvements

- **App:** No more accent-colored outline around the window on Windows 11.

## 0.3.4

### New

- **Guildie:** What's new: after an update, the app tells you and shows what changed (Settings → App).
- **Guildie:** Settings has tabs: Account, Guilds, Addon and App.
- **Guildie:** The sync button on a guild shows when it last synced with Blizzard and when it syncs next.

### Improvements

- **Guildie:** The roster sorts by level, and search also finds race and class ("night elf druid").
- **Guildie:** Characters Blizzard hasn't published yet (under level 10, or not logged out since) get a placeholder and an explanation instead of an empty page.
- **Guildie:** Members only moved to Settings → Guilds, for the guild's owner.
- **Guildie:** The sidebar groups your guilds under one Guilds heading, so several guilds read clearly.

### Fixes

- **Guildie:** The sidebar shows your level from the game when it's newer than Blizzard's.

## 0.3.3

### New

- **Addon, Guildie:** Everything the game knows about your character now reaches Guildie when you /reload or log out: level, gear (with the exact tooltips, enchants included), profession skills, and the recipes in each profession window you open. Addon 0.4.0; restart WoW once to load it.

## 0.3.2

### Improvements

- **Guildie:** A clearer sidebar: your guilds and characters, with portraits and levels, and Settings.
- **Guildie, App:** Slightly warmer colors throughout.

## 0.3.1

### New

- **Guildie, App:** An Addon page: see whether the addon is installed and which version, install, update or uninstall it, and choose your WoW folder.
- **Guildie:** The roster's "Last synced" shows whether a character's data came from the game or from Blizzard.

## 0.3.0

### New

- **App:** Guildie installs the addon for you and keeps it up to date.
- **App:** The app updates itself in the background.
- **App:** A proper installer; no admin rights needed.
