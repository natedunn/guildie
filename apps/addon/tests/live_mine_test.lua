-- Your own rows on reagent and Waylaid tooltips from the game (0.27.0):
-- GuildieData.liveMine (apps/web/convex/liveMine.ts) worked out in Live.lua
-- with your skill now and the recipes you've learned since the last reload.
--   luajit apps/addon/tests/live_mine_test.lua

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

--- The skill-up colors as "[High]", "[Medium]", "[Low]"; other colors left out.
local COLORS = { ffff8040 = "[High] ", ffffff00 = "[Medium] ", ff40bf40 = "[Low] " }
local function plain(text)
    return ((text or ""):gsub("|c(%x%x%x%x%x%x%x%x)", function(c) return COLORS[c] or "" end):gsub("|r", ""))
end

local SILK = 4306
local CRATE = 248686
local KINGSBLOOD = 3356

-- Bolt of Silk Cloth (known, yellow 135, grey 145) and Azure Silk Hood
-- (trainer from 150, yellow 165, grey 185), both with Silk; a pattern
-- recipe (Spider Silk Slippers) nobody knows yet.
local LIVE = {
    version = 1,
    professions = {
        { name = "Tailoring", recipes = {
            { id = 1, name = "Bolt of Silk Cloth", item = 4305, yellow = 135, green = 140, grey = 145, reagents = { SILK, 4 } },
            { id = 2, name = "Azure Silk Hood", item = 7048, yellow = 165, green = 175, grey = 185, learn = 150, reagents = { SILK, 2 } },
            { id = 3, name = "Spider Silk Slippers", item = 4321, yellow = 160, green = 170, grey = 180, reagents = { SILK, 3 } },
        } },
        { name = "Herbalism", recipes = {} },
    },
    characters = {
        { name = "Lich", classId = 5, professions = { { name = "Tailoring", known = { 1 } }, { name = "Herbalism", known = {} } } },
        { name = "Ivar", classId = 1, professions = { { name = "Tailoring", known = { 1 } } } },
    },
    waylaid = {
        [CRATE] = { { name = "Herbalism", how = "gathers", of = 2, items = { { itemId = 3820, skill = 85 }, { itemId = KINGSBLOOD, skill = 125 } } } },
    },
}

--- Guildie's view: Lich at 130 Tailoring (orange Bolt), Ivar at 138.
local function data()
    return {
        generatedAt = (NOW - 600) * 1000, guilds = { "Unbound" }, mine = { "Lich", "Ivar" }, reagents = {},
        reagentUse = {},
        reagentUseMine = { [SILK] = { { name = "Tailoring", users = {
            { name = "Lich", classId = 5, skill = 130, color = "orange" },
            { name = "Ivar", classId = 1, skill = 138, color = "yellow" },
        } } } },
        waylaid = {},
        waylaidMine = { [CRATE] = { { name = "Herbalism", how = "gathers", of = 2, users = {
            { name = "Lich", classId = 5, skill = 100, covers = 1 },
        } } } },
        liveMine = LIVE,
    }
end

--- The game now: skills by name, recipes seen in the profession window.
local function load(d, skills, recipes)
    local ns = wow.load({
        db = {}, time = NOW, guid = GUID, name = "Lich", level = 24,
        guild = { name = "Unbound", rank = "Member", rankIndex = 5 },
    })
    _G.GuildieData = d
    if skills then
        local list = {}
        for name, rank in pairs(skills) do table.insert(list, { name = name, rank = rank, max = 300 }) end
        GuildieDB.characters = { [GUID] = { guid = GUID, name = "Lich", professions = { capturedAt = NOW, skills = list }, recipes = recipes } }
    end
    return ns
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
    wow.guildieRows(added, ns)
    local rows = {}
    for i = 3, #added do table.insert(rows, plain((added[i]:gsub("^   ", "", 1)))) end
    return rows
end

test("no live read yet: Guildie's rows as they are", function()
    local lines = hover(load(data()), SILK)
    eq(lines[2], "   You | [High] 130")
    eq(lines[3], "   Ivar | [Medium] 138")
end)

test("a skill-up: your number and color from the game, placed by color", function()
    local lines = hover(load(data(), { Tailoring = 141 }), SILK)
    eq(#lines, 3)
    eq(lines[2], "   Ivar | [Medium] 138")
    eq(lines[3], "   You | [Low] 141")
end)

test("past grey: your row goes", function()
    local lines = hover(load(data(), { Tailoring = 145 }), SILK)
    eq(#lines, 2)
    eq(lines[2], "   Ivar | [Medium] 138")
end)

test("past a trainer's skill: the trainer's recipe counts unlearned", function()
    local lines = hover(load(data(), { Tailoring = 150 }), SILK)
    eq(lines[2], "   You | [High] 150")
end)

test("a pattern seen in the profession window counts", function()
    local recipes = { { profession = "Tailoring", capturedAt = NOW, known = { { name = "Spider Silk Slippers", item = 4321 } } } }
    local lines = hover(load(data(), { Tailoring = 146 }, recipes), SILK)
    eq(lines[2], "   You | [High] 146")
end)

test("a recipe learned this session (system message) counts", function()
    local ns = load(data(), { Tailoring = 146 })
    eq(#hover(ns, SILK), 2, "not known yet: only Ivar")
    _G.ERR_LEARN_RECIPE_S = "You have learned how to create a new item: %s."
    wow.fire("CHAT_MSG_SYSTEM", "You have learned how to create a new item: Spider Silk Slippers.")
    local lines = hover(ns, SILK)
    eq(lines[2], "   You | [High] 146")
end)

test("unlearned in game: no row of yours", function()
    local lines = hover(load(data(), { Herbalism = 100 }), SILK)
    eq(#lines, 2)
    eq(lines[2], "   Ivar | [Medium] 138")
end)

test("older guild data without liveMine: Guildie's rows", function()
    local d = data()
    d.liveMine = nil
    local lines = hover(load(d, { Tailoring = 145 }), SILK)
    eq(lines[2], "   You | [High] 130")
end)

test("a character Guildie doesn't list: Guildie's rows", function()
    local d = data()
    d.liveMine = { version = 1, professions = LIVE.professions, characters = {}, waylaid = {} }
    local lines = hover(load(d, { Tailoring = 145 }), SILK)
    eq(lines[2], "   You | [High] 130")
end)

test("Waylaid: a gatherer's skill-up covers more", function()
    local lines = hover(load(data(), { Herbalism = 125 }), CRATE)
    eq(lines[1], "Herbalism")
    eq(lines[2], "   You | 125")
end)

test("the pattern of a message with magic characters", function()
    local ns = load(data())
    local p = ns.live.patternOf("You have learned a new spell: %s.")
    eq(("You have learned a new spell: Enchant Bracer - Minor Health."):match(p), "Enchant Bracer - Minor Health")
    eq(("You have learned a new spell: X"):match(p), nil, "needs the full stop")
end)

print(string.format("%d passed, %d failed", passed, failures))
os.exit(failures == 0 and 0 or 1)
