-- The "You" rows on reagent and Waylaid tooltips, worked out from the game
-- for the character you're on (GuildieData.liveMine, addon 0.27.0; built by
-- apps/web/convex/liveMine.ts). reagentUseMine and waylaidMine come from the
-- skill and recipes Guildie last saw, so they'd lag a skill-up or a recipe
-- learned since the last /reload. Here the same rules (reagentProgress.ts,
-- waylaidUse.ts) run on your skill now and the recipes the game has shown:
-- Guildie's list, plus profession windows you've opened, plus "You have
-- learned how to create..." this session.
-- Anything missing (an older GuildieData.lua, a character Guildie doesn't
-- list, professions not read yet) returns nil: the tooltip keeps Guildie's rows.

local ADDON, ns = ...

local L = {}
ns.live = L

local RANK = { orange = 0, yellow = 1, green = 2 }
L.RANK = RANK

--- A recipe's color at `skill`, as the profession window shows it (shared/recipeSkills.ts recipeColor).
local function colorAt(r, skill)
    if type(r.grey) ~= "number" or type(r.yellow) ~= "number" then return nil end
    if skill >= r.grey then return "grey" end
    if skill >= (r.green or r.grey) then return "green" end
    if skill >= r.yellow then return "yellow" end
    return "orange"
end
L.colorAt = colorAt

-- ---- Recipes learned this session ----------------------------------------------------

--- A Lua pattern for one of the game's "%s" messages, capturing the %s.
local function patternOf(format)
    if type(format) ~= "string" or not format:find("%%s") then return nil end
    local escaped = format:gsub("[%^%$%(%)%.%[%]%*%+%-%?]", "%%%0")
    local pattern = escaped:gsub("%%s", "(.+)", 1)
    return "^" .. pattern .. "$"
end
L.patternOf = patternOf

--- Lowercase recipe names learned since login (only names in liveMine count).
L.learned = {}

local function noteLearned(message)
    if type(message) ~= "string" then return end
    for _, key in ipairs({ "ERR_LEARN_RECIPE_S", "ERR_LEARN_SPELL_S" }) do
        local pattern = patternOf(_G[key])
        local name = pattern and message:match(pattern)
        if name then
            L.learned[name:lower()] = true
            return
        end
    end
end
L.noteLearned = noteLearned

local frame = CreateFrame and CreateFrame("Frame")
if frame and frame.RegisterEvent then
    pcall(frame.RegisterEvent, frame, "CHAT_MSG_SYSTEM")
    frame:SetScript("OnEvent", function(_, _, message) pcall(noteLearned, message) end)
end

-- ---- GuildieData.liveMine, indexed once per load ---------------------------------------

local indexed, index

local function data()
    local d = GuildieData and type(GuildieData.liveMine) == "table" and GuildieData.liveMine
    if not d or d.version ~= 1 or type(d.professions) ~= "table" or type(d.characters) ~= "table" then return nil end
    return d
end

--- { professions = { [name] = { byId, byItem, byName } }, reagents = { [itemId] = { { profession, recipe, quantity } } } }
local function getIndex(d)
    if indexed == d then return index end
    local professions, reagents = {}, {}
    for _, p in ipairs(d.professions) do
        if type(p) == "table" and type(p.name) == "string" and type(p.recipes) == "table" then
            local entry = { byId = {}, byItem = {}, byName = {} }
            professions[p.name] = entry
            for _, r in ipairs(p.recipes) do
                if type(r) == "table" and type(r.id) == "number" then
                    entry.byId[r.id] = r
                    if type(r.item) == "number" then
                        entry.byItem[r.item] = entry.byItem[r.item] or {}
                        table.insert(entry.byItem[r.item], r)
                    end
                    if type(r.name) == "string" then
                        local key = r.name:lower()
                        entry.byName[key] = entry.byName[key] or {}
                        table.insert(entry.byName[key], r)
                    end
                    local list = type(r.reagents) == "table" and r.reagents or {}
                    for i = 1, #list - 1, 2 do
                        local itemId, quantity = list[i], list[i + 1]
                        if type(itemId) == "number" then
                            reagents[itemId] = reagents[itemId] or {}
                            table.insert(reagents[itemId], { profession = p.name, recipe = r, quantity = quantity or 1 })
                        end
                    end
                end
            end
        end
    end
    indexed, index = d, { professions = professions, reagents = reagents }
    return index
end

-- ---- You, now ------------------------------------------------------------------------

--- Guildie's entry for the character you're on, your live skills (name ->
--- rank) and your class id; nil when either is missing.
local function you(d)
    local me = UnitName and UnitName("player")
    if not me then return nil end
    local entry
    for _, c in ipairs(d.characters) do
        if type(c) == "table" and c.name == me then entry = c end
    end
    if not entry then return nil end
    local current = ns.current and ns.current()
    local skills = current and current.professions and current.professions.skills
    if type(skills) ~= "table" or #skills == 0 then return nil end
    local ranks = {}
    for _, s in ipairs(skills) do
        if type(s) == "table" and s.name and type(s.rank) == "number" then ranks[s.name] = s.rank end
    end
    local classId = UnitClass and select(3, UnitClass("player")) or entry.classId
    return entry, ranks, classId, current, me
end

--- Recipe ids you know in `profession`: Guildie's, what the profession
--- window showed (by the item it makes, then by name, like the site's
--- matchRecipes), and what you learned this session (by name).
local function knownIn(entry, current, profession, prof)
    local known = {}
    for _, p in ipairs(type(entry.professions) == "table" and entry.professions or {}) do
        if type(p) == "table" and p.name == profession then
            for _, id in ipairs(type(p.known) == "table" and p.known or {}) do known[id] = true end
        end
    end
    local function pick(list)
        if type(list) ~= "table" then return nil end
        for _, r in ipairs(list) do
            if known[r.id] then return r end
        end
        return list[1]
    end
    for _, section in ipairs(current and type(current.recipes) == "table" and current.recipes or {}) do
        if type(section) == "table" and section.profession == profession then
            for _, k in ipairs(type(section.known) == "table" and section.known or {}) do
                local r = (type(k.item) == "number" and pick(prof.byItem[k.item]))
                    or (type(k.name) == "string" and pick(prof.byName[k.name:lower()]))
                if r then known[r.id] = true end
            end
        end
    end
    for name in pairs(L.learned) do
        local r = pick(prof.byName[name])
        if r then known[r.id] = true end
    end
    return known
end

--- Your row per profession for a reagent: { [profession] = { name, classId,
--- skill, color } or false (none: it gives you no skill-ups) }, for every
--- profession of yours whose recipes Guildie listed; nil when it can't say.
--- Same rule as reagentProgress.ts: a recipe you know, or one a trainer
--- teaches once you have its skill; not grey; best color, then fewer per
--- craft, then further from grey.
function L.reagentRows(itemID)
    local d = data()
    if not d then return nil end
    local idx = getIndex(d)
    local entry, ranks, classId, current, me = you(d)
    if not entry then return nil end
    local out = {}
    for profession in pairs(idx.professions) do out[profession] = false end
    local best = {}
    local knownBy = {}
    for _, use in ipairs(idx.reagents[itemID] or {}) do
        local skill = ranks[use.profession]
        if skill then
            local known = knownBy[use.profession]
            if not known then
                known = knownIn(entry, current, use.profession, idx.professions[use.profession])
                knownBy[use.profession] = known
            end
            local r = use.recipe
            local learnable = type(r.learn) == "number" and skill >= r.learn
            local color = colorAt(r, skill)
            if (known[r.id] or learnable) and color and color ~= "grey" then
                local into = skill < r.yellow and 1 or (r.grey - skill) / (r.grey - r.yellow)
                local c = { color = color, quantity = use.quantity, into = into }
                local b = best[use.profession]
                if not b
                    or RANK[c.color] < RANK[b.color]
                    or (RANK[c.color] == RANK[b.color] and (c.quantity < b.quantity
                        or (c.quantity == b.quantity and c.into > b.into))) then
                    best[use.profession] = c
                end
            end
        end
    end
    for profession, b in pairs(best) do
        out[profession] = { name = me, classId = classId, skill = ranks[profession], color = b.color }
    end
    return out
end

--- Your row per Waylaid source ("makes:Tailoring", "gathers:Herbalism"):
--- { name, classId, skill, covers, color? } or false (you can't supply any
--- of it); nil when it can't say. Same rule as waylaidUse.ts: gathers at
--- the skill each bundle asks for, makes with a recipe you know (its best
--- non-grey color ranks you).
function L.waylaidRows(itemID)
    local d = data()
    if not d or type(d.waylaid) ~= "table" then return nil end
    local sources = d.waylaid[itemID]
    if type(sources) ~= "table" then return nil end
    local idx = getIndex(d)
    local entry, ranks, classId, current, me = you(d)
    if not entry then return nil end
    local out = {}
    for _, s in ipairs(sources) do
        if type(s) == "table" and s.name and (s.how == "makes" or s.how == "gathers") then
            local key = s.how .. ":" .. s.name
            out[key] = false
            local skill = ranks[s.name]
            if skill then
                local covers, color = 0, nil
                local prof = idx.professions[s.name]
                local known = s.how == "makes" and prof and knownIn(entry, current, s.name, prof) or {}
                for _, item in ipairs(type(s.items) == "table" and s.items or {}) do
                    local can = false
                    if s.how == "gathers" then
                        can = type(item.skill) == "number" and skill >= item.skill
                    else
                        for _, id in ipairs(type(item.recipes) == "table" and item.recipes or {}) do
                            if known[id] then
                                can = true
                                local c = prof.byId[id] and colorAt(prof.byId[id], skill)
                                if c and c ~= "grey" and (not color or RANK[c] < RANK[color]) then color = c end
                            end
                        end
                    end
                    if can then covers = covers + 1 end
                end
                if covers > 0 then
                    out[key] = { name = me, classId = classId, skill = skill, covers = covers, color = color }
                end
            end
        end
    end
    return out
end

--- `users` (Guildie's rows for your characters, best first) with yours
--- replaced by `row` (false or nil: left out), placed before the first one
--- it beats by `better(a, b) < 0`. A new list.
function L.place(users, me, row, better)
    local out = {}
    for _, u in ipairs(users or {}) do
        if u.name ~= me then table.insert(out, u) end
    end
    if row then
        local at = #out + 1
        for i, u in ipairs(out) do
            if better(row, u) <= 0 then
                at = i
                break
            end
        end
        table.insert(out, at, row)
    end
    return out
end
