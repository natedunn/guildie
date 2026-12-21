-- Guildmates online with Guildie share level, skills and gear in game
-- (Peers.lua, 0.27.0): the messages, what's refused, and the tooltips.
--   luajit apps/addon/tests/peers_test.lua

local here = debug.getinfo(1, "S").source:match("^@(.*/)") or "./"
local wow = dofile(here .. "wow.lua")

local failures, passed = 0, 0
local function test(name, fn)
    local ok, err = pcall(fn)
    if ok then
        passed = passed + 1
    else
        failures = failures + 1
        print("FAIL " .. name .. ": " .. tostring(err))
    end
end
local function eq(actual, expected, what)
    if actual ~= expected then
        error(string.format("%s: expected %s, got %s", what or "value", tostring(expected), tostring(actual)), 2)
    end
end

local NOW = 1794300000
local GUID = "Player-4904-004E2B22"

local function plain(text)
    return (text or ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
end

--- Loads the addon; `sent` collects what it sends to the guild.
local function load(data)
    local state = {
        db = {}, time = NOW, guid = GUID, name = "Lich", level = 24,
        guild = { name = "Unbound", rank = "Member", rankIndex = 5 },
        gear = {},
    }
    local sent, timers = {}, {}
    local ns = wow.load(state)
    _G.C_ChatInfo = { SendAddonMessage = function(prefix, text, channel)
        table.insert(sent, { prefix = prefix, text = text, channel = channel })
    end }
    _G.C_Timer = { After = function(delay, fn) table.insert(timers, { delay = delay, fn = fn }) end }
    _G.GetTime = function() return 1000 end
    _G.GuildieData = data
    return ns, state, sent, timers
end

local function hover(ns, itemID)
    local added = {}
    local tooltip = {
        GetName = function() return "GameTooltip" end,
        AddLine = function(_, text) table.insert(added, text) end,
        AddDoubleLine = function(_, left, right) table.insert(added, left .. " | " .. right) end,
        Show = function() end,
    }
    ns.addToTooltip(tooltip, itemID)
    return wow.guildieRows(added, ns)
end

local function recipeData()
    return {
        generatedAt = (NOW - 600) * 1000, guilds = { "Unbound" }, mine = { "Lich" }, reagents = {},
        recipes = { items = { [2598] = { "Tailoring", 25, 2389 } }, crafters = {
            { name = "Bo", classId = 1, skills = { Tailoring = 5 }, known = {}, has = {} },
        } },
    }
end

test("state: level and skills from the last read; hello asks for theirs", function()
    local ns = load(recipeData())
    GuildieDB.characters = { [GUID] = { professions = { skills = {
        { name = "Tailoring", rank = 131 }, { name = "First Aid", rank = 75 }, { name = "Swords", rank = 100 },
    } } } }
    eq(ns.peers.stateMessage(), "S1|Lich|24|First Aid=75;Tailoring=131")
    eq(ns.peers.stateMessage(true), "S1|Lich|24|First Aid=75;Tailoring=131|h")
end)

test("sends to the guild, again only when something changed", function()
    local ns, state, sent = load(recipeData())
    ns.peers.broadcast(false)
    eq(#sent, 3, "state and two gear parts")
    eq(sent[1].prefix, "Guildie")
    eq(sent[1].channel, "GUILD")
    ns.peers.broadcast(false)
    eq(#sent, 3, "nothing new")
    state.level = 25
    ns.peers.broadcast(false)
    eq(#sent, 4, "the state only")
    eq(sent[4].text, "S1|Lich|25|")
end)

test("the setting off: nothing sent", function()
    local ns, _, sent = load(recipeData())
    ns.settings().shareInGame = false
    ns.peers.broadcast(true, true)
    eq(#sent, 0)
end)

test("a guildmate's skill-up moves the recipe tooltip on", function()
    local ns = load(recipeData())
    eq(plain(hover(ns, 2598)[1]), "Bo | requires lvl 25 (at lvl 5)")
    wow.fire("CHAT_MSG_ADDON", "Guildie", "S1|Bo|12|Tailoring=30", "GUILD", "Bo-Bonzalezz")
    eq(plain(hover(ns, 2598)[1]), "Bo | can learn it")
end)

test("never lower than Guildie's", function()
    local ns = load(recipeData())
    ns.peers.receive("S1|Bo|12|Tailoring=1", "Bo")
    eq(plain(hover(ns, 2598)[1]), "Bo | requires lvl 25 (at lvl 5)")
end)

test("refused: another name, our own, a bad number or profession, another channel", function()
    local ns = load(recipeData())
    eq(ns.peers.receive("S1|Bo|12|Tailoring=30", "Todd"), false, "Todd can't speak for Bo")
    eq(ns.peers.receive("S1|Bo|12|Tailoring=30", "Bob"), false, "a longer name isn't Bo")
    eq(ns.peers.receive("S1|Lich|12|Tailoring=30", "Lich"), false, "our own")
    eq(ns.peers.receive("S1|Bo|x|Tailoring=30", "Bo"), false)
    eq(ns.peers.receive("S1|Bo|12|Juggling=30", "Bo"), false)
    eq(ns.peers.receive("S1|Bo|12|Tailoring=30.5", "Bo"), false)
    wow.fire("CHAT_MSG_ADDON", "Guildie", "S1|Bo|12|Tailoring=30", "WHISPER", "Bo")
    eq(ns.peers.list.Bo, nil, "guild channel only")
    eq(plain(hover(ns, 2598)[1]), "Bo | requires lvl 25 (at lvl 5)")
end)

test("an empty skill read keeps what they sent before", function()
    local ns = load(recipeData())
    ns.peers.receive("S1|Bo|12|Tailoring=30", "Bo")
    ns.peers.receive("S1|Bo|12|", "Bo")
    eq(ns.peers.list.Bo.skills.Tailoring, 30)
end)

test("hello: we answer once a minute, a moment later", function()
    local ns, _, sent, timers = load(recipeData())
    ns.peers.receive("S1|Bo|12||h", "Bo")
    ns.peers.receive("S1|Ada|12||h", "Ada")
    eq(#timers, 1, "one answer for both")
    timers[1].fn()
    eq(#sent, 3)
end)

test("gear: taken once every part of one read is in", function()
    local ns = load(recipeData())
    ns.peers.receive("G1|Bo|7|1|2|1:7048::,5:2568:15:", "Bo")
    eq(ns.peers.list.Bo.gear, nil, "half a read")
    ns.peers.receive("G1|Bo|7|2|2|16:1384::-12", "Bo")
    local gear = ns.peers.list.Bo.gear
    eq(gear[1], "item:7048:0:::::0")
    eq(gear[5], "item:2568:15:::::0")
    eq(gear[16], "item:1384:0:::::-12")
    ns.peers.receive("G1|Bo|8|1|2|1:7048::", "Bo")
    eq(ns.peers.list.Bo.gear[16], "item:1384:0:::::-12", "a newer read in part: the last whole one stays")
end)

test("our gear in parts, as links show it", function()
    local ns, state = load(recipeData())
    state.gear[1] = { id = 7048 }
    state.gear[16] = { id = 1384 }
    local parts = ns.peers.gearMessages()
    eq(#parts, 2)
    eq(parts[1]:match("^G1|Lich|%d+|1|2|(.*)$"):match("^1:7048:") ~= nil, true)
    eq(parts[2]:match("^G1|Lich|%d+|2|2|(.*)$"):match("^16:1384:") ~= nil, true)
    -- What we send, they take.
    local other = load(recipeData())
    local sender = "Lich"
    UnitName = function() return "Bo" end
    eq(other.peers.receive(parts[1], sender), true)
    eq(other.peers.receive(parts[2], sender), true)
    eq(other.peers.list.Lich.gear[16]:match("^item:1384:") ~= nil, true)
end)

test("upgrade profiles: their level now, and online counts as seen", function()
    local ns = load(recipeData())
    local m = { name = "Bo", classId = 1, level = 20, seen = 0 }
    eq(ns.peers.member(m, {}), m, "nothing from Bo: Guildie's")
    ns.peers.receive("S1|Bo|24|", "Bo")
    local live = ns.peers.member(m, {})
    eq(live.level, 24)
    eq(live.seen, NOW)
    eq(m.level, 20, "Guildie's copy untouched")
end)

print(string.format("%d passed, %d failed", passed, failures))
os.exit(failures == 0 and 0 or 1)
