-- Reads what Guildie uploads besides talents: gear (with each item's tooltip
-- as the game shows it), professions, weapon and armor skills, and known
-- recipes, bags and bank, and the quest log. Each reader returns
-- nil when the game can't answer right now, so Guildie.lua keeps the last good
-- read (and its time) instead of uploading a hole.
--
-- Written against both the classic-era API (GetSkillLineInfo, GetTradeSkillInfo,
-- the Craft API Enchanting uses) and the modern one (GetProfessions,
-- C_TradeSkillUI, C_TooltipInfo), whichever the client has.

local ADDON, ns = ...

local SLOTS = 19 -- INVSLOT_HEAD (1) .. INVSLOT_TABARD (19)
local MAX_TOOLTIP_LINES = 40
local MAX_TEXT = 300

-- ---- Text --------------------------------------------------------------------

local function hex(r, g, b)
    if type(r) ~= "number" or type(g) ~= "number" or type(b) ~= "number" then return nil end
    -- White is the default on the site, so it isn't sent.
    if r > 0.99 and g > 0.99 and b > 0.99 then return nil end
    local function byte(x) return math.max(0, math.min(255, math.floor(x * 255 + 0.5))) end
    return string.format("#%02x%02x%02x", byte(r), byte(g), byte(b))
end

--- A tooltip line's text without the game's inline markup (colors, textures,
--- atlases), and the color it starts with, if any (set lists color names inline).
local function clean(text)
    if type(text) ~= "string" then return nil end
    local color = text:match("^|c%x%x(%x%x%x%x%x%x)")
    text = text:gsub("|c%x%x%x%x%x%x%x%x", "")
    text = text:gsub("|r", "")
    text = text:gsub("|T.-|t", "")
    text = text:gsub("|A.-|a", "")
    text = text:gsub("^%s+", "")
    text = text:gsub("%s+$", "")
    if #text > MAX_TEXT then text = text:sub(1, MAX_TEXT) end
    return text, color and ("#" .. color:lower())
end
ns.cleanText = clean

local function addLine(lines, leftText, leftRGB, rightText, rightShown)
    local left, inline = clean(leftText)
    local right = rightShown and clean(rightText) or nil
    if right == "" then right = nil end
    if (not left or left == "") and not right then return end
    if #lines >= MAX_TOOLTIP_LINES then return end
    -- The line's own color, else the inline color it starts with (set pieces).
    local color = leftRGB and hex(leftRGB[1], leftRGB[2], leftRGB[3])
    table.insert(lines, { left = left or "", right = right, color = color or inline })
end

local function rgbOf(color)
    if type(color) ~= "table" then return nil end
    if color.r then return { color.r, color.g, color.b } end
    if color.GetRGB then return { color:GetRGB() } end
end

-- ---- Gear ----------------------------------------------------------------------

local scanner

--- The item's tooltip lines after its name, as the game shows them on this character.
local function tooltipLines(slot)
    -- Modern clients hand tooltip data over without a frame.
    if C_TooltipInfo and C_TooltipInfo.GetInventoryItem then
        local data = C_TooltipInfo.GetInventoryItem("player", slot)
        if data and data.lines then
            local lines = {}
            for i, line in ipairs(data.lines) do
                if line.args and line.leftText == nil and TooltipUtil and TooltipUtil.SurfaceArgs then
                    TooltipUtil.SurfaceArgs(line)
                end
                if i > 1 then
                    addLine(lines, line.leftText, rgbOf(line.leftColor), line.rightText, line.rightText ~= nil)
                end
            end
            return lines
        end
    end
    -- Classic clients: a hidden tooltip, read line by line.
    if not scanner then
        scanner = CreateFrame("GameTooltip", "GuildieScanTooltip", nil, "GameTooltipTemplate")
    end
    scanner:SetOwner(WorldFrame, "ANCHOR_NONE")
    scanner:ClearLines()
    scanner:SetInventoryItem("player", slot)
    local lines = {}
    for i = 2, scanner:NumLines() do
        local left = _G["GuildieScanTooltipTextLeft" .. i]
        local right = _G["GuildieScanTooltipTextRight" .. i]
        if left then
            addLine(lines, left:GetText(), { left:GetTextColor() },
                right and right:GetText(), right and right:IsShown())
        end
    end
    scanner:Hide()
    return lines
end

local function itemLevelOf(link)
    if GetDetailedItemLevelInfo then
        local level = GetDetailedItemLevelInfo(link)
        if level and level > 0 then return level end
    end
    if C_Item and C_Item.GetDetailedItemLevelInfo then
        local level = C_Item.GetDetailedItemLevelInfo(link)
        if level and level > 0 then return level end
    end
    if GetItemInfo then
        local level = select(4, GetItemInfo(link))
        if level and level > 0 then return level end
    end
end

local function qualityOf(slot, link)
    local quality = GetInventoryItemQuality and GetInventoryItemQuality("player", slot)
    if quality then return quality end
    if GetItemInfo then return (select(3, GetItemInfo(link))) end
end

--- One worn item, or nil for an empty slot.
local function readSlot(slot)
    local link = GetInventoryItemLink("player", slot)
    if not link then return nil end
    -- item:id:enchant:gem1:gem2:gem3:gem4:suffix:...
    local fields = link:match("item:([%-%d:]+)")
    local parts = {}
    for n in ((fields or "") .. ":"):gmatch("(%-?%d*):") do table.insert(parts, tonumber(n) or 0) end
    local id = (GetInventoryItemID and GetInventoryItemID("player", slot)) or parts[1]
    if not id or id == 0 then return nil end
    local ok, lines = pcall(tooltipLines, slot)
    return {
        slot = slot,
        id = id,
        -- The link's text: the name as worn, random suffix included ("of the Eagle").
        name = link:match("|h%[(.-)%]|h") or (GetItemInfo and GetItemInfo(link)) or ("Item " .. id),
        quality = qualityOf(slot, link),
        itemLevel = itemLevelOf(link),
        enchant = (parts[2] and parts[2] ~= 0) and parts[2] or nil,
        suffix = (parts[7] and parts[7] ~= 0) and parts[7] or nil,
        tooltip = ok and lines or {},
    }
end

--- { averageItemLevel?, items = { ... } }; nil if the inventory can't be read yet.
function ns.readEquipment()
    if not GetInventoryItemLink then return nil end
    local items = {}
    for slot = 1, SLOTS do
        local item = readSlot(slot)
        if item then table.insert(items, item) end
    end
    -- Nothing worn at all is far more likely the inventory not being loaded
    -- yet (right after login) than a naked character: keep the last read.
    if #items == 0 then return nil end
    local average
    if GetAverageItemLevel then
        local _, equipped = GetAverageItemLevel()
        if equipped and equipped > 0 then average = math.floor(equipped * 100 + 0.5) / 100 end
    end
    return { averageItemLevel = average, items = items }
end

-- ---- Professions -----------------------------------------------------------------

-- English names, for clients without skill line IDs; anything the site doesn't
-- recognise is dropped there.
local PROFESSIONS = {
    Alchemy = true, Blacksmithing = true, Enchanting = true, Engineering = true,
    Herbalism = true, Leatherworking = true, Mining = true, Skinning = true,
    Tailoring = true, Jewelcrafting = true, Inscription = true,
    Cooking = true, ["First Aid"] = true, Fishing = true,
}
ns.PROFESSIONS = PROFESSIONS

--- { { name, id?, rank, max }, ... }, and whether the list is complete (a
--- collapsed skill header hides what's under it); nil if unreadable.
--- An empty list is ambiguous: no professions, or not loaded yet (Forever's
--- GetProfessions returns all nil right after login). The caller keeps the
--- last non-empty read over an empty one.
function ns.readProfessions()
    if GetProfessions and GetProfessionInfo then
        local skills = {}
        -- prof1, prof2, archaeology, fishing, cooking, first aid and one more
        -- on Forever (7 values): nil where missing, so not ipairs.
        local indexes = { n = 7, GetProfessions() }
        local seen = {}
        for i = 1, indexes.n do
            local index = indexes[i]
            if index and not seen[index] then
                seen[index] = true
                local name, _, rank, max, _, _, skillLine = GetProfessionInfo(index)
                if name then table.insert(skills, { name = name, id = skillLine, rank = rank, max = max }) end
            end
        end
        return skills, true
    end
    if not GetNumSkillLines or not GetSkillLineInfo then return nil end
    local skills, complete = {}, true
    for i = 1, GetNumSkillLines() do
        local name, isHeader, isExpanded, rank, _, _, max, isAbandonable = GetSkillLineInfo(i)
        if isHeader then
            if not isExpanded then complete = false end
        elseif name and (PROFESSIONS[name] or isAbandonable) then
            table.insert(skills, { name = name, rank = rank or 0, max = max or 0 })
        end
    end
    return skills, complete
end

-- ---- Weapon and armor skills ---------------------------------------------------------
-- What the character has trained, as the game's skill list names them
-- (English). The site checks these against its rules for who can use what
-- (apps/web/convex/shared/proficiencies.ts); a skill the rules say a class
-- can't have is how a wrong rule shows up.

local COMBAT_SKILLS = {
    Cloth = true, Leather = true, Mail = true, ["Plate Mail"] = true, Shield = true,
    Axes = true, ["Two-Handed Axes"] = true, Maces = true, ["Two-Handed Maces"] = true,
    Swords = true, ["Two-Handed Swords"] = true, Polearms = true, Staves = true,
    Daggers = true, ["Fist Weapons"] = true, Bows = true, Guns = true, Crossbows = true,
    Thrown = true, Wands = true, ["Dual Wield"] = true, ["Feral Combat"] = true,
    Defense = true, Unarmed = true,
}
local COMBAT_HEADERS = { ["Weapon Skills"] = true, ["Armor Proficiencies"] = true }

--- { skills = { name, ... } (sorted), dualWield = bool? }, and whether the
--- list is complete (a collapsed header hides what's under it); nil if the
--- client has no skill list.
function ns.readProficiencies()
    if not GetNumSkillLines or not GetSkillLineInfo then return nil end
    local skills, seen, complete, header = {}, {}, true, nil
    for i = 1, GetNumSkillLines() do
        local name, isHeader, isExpanded = GetSkillLineInfo(i)
        if isHeader then
            header = name
            if not isExpanded and COMBAT_HEADERS[name] then complete = false end
        elseif name and not seen[name] and not PROFESSIONS[name]
            and (COMBAT_SKILLS[name] or COMBAT_HEADERS[header]) then
            seen[name] = true
            table.insert(skills, name)
        end
    end
    local dualWield = nil
    if CanDualWield then
        local ok, can = pcall(CanDualWield)
        if ok then dualWield = can and true or false end
    end
    if dualWield and not seen["Dual Wield"] then table.insert(skills, "Dual Wield") end
    table.sort(skills)
    return { skills = skills, dualWield = dualWield }, complete
end

-- ---- Known recipes -----------------------------------------------------------------
-- Only readable while the profession's window is open, so each profession's
-- list is captured when the player opens it and kept until next time.

local function itemIdOf(link)
    return link and tonumber(link:match("item:(%d+)")) or nil
end

--- The open trade skill window: profession name and { { name, item? }, ... }.
local function readTradeSkill()
    if GetTradeSkillLine and GetNumTradeSkills and GetTradeSkillInfo then
        local profession = GetTradeSkillLine()
        if not profession or profession == "UNKNOWN" then return nil end
        local known = {}
        for i = 1, GetNumTradeSkills() do
            local name, kind = GetTradeSkillInfo(i)
            if name and kind ~= "header" and kind ~= "subheader" then
                table.insert(known, { name = name, item = itemIdOf(GetTradeSkillItemLink and GetTradeSkillItemLink(i)) })
            end
        end
        return profession, known
    end
    if C_TradeSkillUI and C_TradeSkillUI.GetAllRecipeIDs then
        local info = C_TradeSkillUI.GetBaseProfessionInfo and C_TradeSkillUI.GetBaseProfessionInfo()
        local profession = info and info.professionName
        if not profession and C_TradeSkillUI.GetTradeSkillLine then
            profession = select(2, C_TradeSkillUI.GetTradeSkillLine())
        end
        if not profession then return nil end
        local known = {}
        for _, recipeID in ipairs(C_TradeSkillUI.GetAllRecipeIDs() or {}) do
            local recipe = C_TradeSkillUI.GetRecipeInfo(recipeID)
            if recipe and recipe.learned and recipe.name then
                local link = C_TradeSkillUI.GetRecipeItemLink and C_TradeSkillUI.GetRecipeItemLink(recipeID)
                table.insert(known, { name = recipe.name, item = itemIdOf(link) })
            end
        end
        return profession, known
    end
end

--- The open craft window (Enchanting on classic-era clients).
local function readCraft()
    if not (GetCraftDisplaySkillLine and GetNumCrafts and GetCraftInfo) then return nil end
    local profession = GetCraftDisplaySkillLine()
    if not profession then return nil end
    local known = {}
    for i = 1, GetNumCrafts() do
        local name, _, kind = GetCraftInfo(i)
        if name and kind ~= "header" then
            table.insert(known, { name = name, item = itemIdOf(GetCraftItemLink and GetCraftItemLink(i)) })
        end
    end
    return profession, known
end

--- profession, known recipes for the window that's open ("trade" or "craft").
function ns.readRecipes(which)
    if which == "craft" then return readCraft() end
    return readTradeSkill()
end

-- ---- Trainers (learn levels) -------------------------------------------------
-- The skill a trainer asks for to learn each recipe isn't in the game's
-- files, only in the trainer's window. Read it there, for everyone: it's the
-- same for every player (docs/game-data.md, "Learn levels").

local MAX_TRAINER_SERVICES = 1000

--- Is the open trainer a profession trainer? nil when the client can't say.
local function tradeskillTrainer()
    if C_Trainer and C_Trainer.GetTrainerType and Enum and Enum.TrainerType then
        local ok, kind = pcall(C_Trainer.GetTrainerType)
        if ok and kind ~= nil then return kind == Enum.TrainerType.Tradeskills end
    end
    if IsTradeskillTrainer then
        local ok, yes = pcall(IsTradeskillTrainer)
        if ok then return yes and true or false end
    end
    return nil
end

--- The open profession trainer's list: { [profession] = { { name, item?, skill }, ... } }
--- (skill 0: no requirement), and whether recipes the character can't learn
--- yet are listed (the window's "Unavailable" filter). nil when no
--- profession trainer is open or the client lacks the API.
function ns.readTrainer()
    if not (GetNumTrainerServices and GetTrainerServiceInfo and GetTrainerServiceSkillReq) then return nil end
    if tradeskillTrainer() == false then return nil end
    local byProfession, count = {}, 0
    for i = 1, GetNumTrainerServices() or 0 do
        local name, kind = GetTrainerServiceInfo(i)
        if name and kind ~= "header" and count < MAX_TRAINER_SERVICES then
            local skill, rank = GetTrainerServiceSkillReq(i)
            local profession = skill
            if not profession and GetTrainerServiceSkillLine then profession = GetTrainerServiceSkillLine(i) end
            if type(profession) == "string" and profession ~= "" then
                local list = byProfession[profession] or {}
                byProfession[profession] = list
                table.insert(list, {
                    name = name,
                    item = itemIdOf(GetTrainerServiceItemLink and GetTrainerServiceItemLink(i)),
                    skill = (skill and tonumber(rank)) or 0,
                })
                count = count + 1
            end
        end
    end
    if not next(byProfession) then return nil end
    local unavailableShown = nil
    if GetTrainerServiceTypeFilter then
        local ok, shown = pcall(GetTrainerServiceTypeFilter, "unavailable")
        if ok then unavailableShown = shown and true or false end
    end
    return byProfession, unavailableShown
end

-- ---- Bags and bank (guild requests) ------------------------------------------
-- What's in your bags, and in your bank as of the last time it was open, as
-- item id -> count. guildie.club uses it only to tell you whether you have
-- the reagents for your own craft requests; nobody else sees it. Like the
-- rest, it reaches Guildie when the game saves (/reload or logout).

local function numSlots(bag)
    if C_Container and C_Container.GetContainerNumSlots then return C_Container.GetContainerNumSlots(bag) or 0 end
    if GetContainerNumSlots then return GetContainerNumSlots(bag) or 0 end
    return nil
end

--- The name inside an item link: "|cff...|Hitem:...|h[Silk Cloth]|h|r" -> "Silk Cloth".
local function linkName(link)
    return type(link) == "string" and link:match("|h%[(.-)%]|h") or nil
end

--- itemID, count, name, quality (0-7) in one slot (nil when empty). The name
--- and quality let Guildie show items Blizzard's web API doesn't list.
local function slotItem(bag, slot)
    if C_Container and C_Container.GetContainerItemInfo then
        local info = C_Container.GetContainerItemInfo(bag, slot)
        if info then return info.itemID, info.stackCount, linkName(info.hyperlink), info.quality end
        return nil
    end
    if GetContainerItemInfo then
        local _, count, _, quality, _, _, link, _, _, id = GetContainerItemInfo(bag, slot)
        return id or itemIdOf(link), count, linkName(link), quality
    end
end

--- { { id, count }, ... } summed over `bags`, or nil when the game can't say
--- (no container API, or nothing loaded yet).
local function readContainers(bags)
    local counts, order, slots, names, qualities = {}, {}, 0, {}, {}
    for _, bag in ipairs(bags) do
        local n = numSlots(bag)
        if n == nil then return nil end
        slots = slots + n
        for slot = 1, n do
            local id, count, name, quality = slotItem(bag, slot)
            if id and id > 0 then
                if not counts[id] then table.insert(order, id) end
                counts[id] = (counts[id] or 0) + (count and count > 0 and count or 1)
                names[id] = names[id] or name
                if type(quality) == "number" and quality >= 0 and quality <= 7 then qualities[id] = quality end
            end
        end
    end
    if slots == 0 then return nil end
    local items = {}
    for _, id in ipairs(order) do
        table.insert(items, { id = id, count = counts[id], name = names[id], quality = qualities[id] })
    end
    return items
end

--- The last bag on your character: the backpack is 0, then bag slots (and a
--- reagent bag on clients that have one).
local function lastBag()
    return NUM_TOTAL_EQUIPPED_BAG_SLOTS or NUM_BAG_SLOTS or 4
end

function ns.readBags()
    local bags = {}
    for bag = 0, lastBag() do table.insert(bags, bag) end
    return readContainers(bags)
end

--- Only while the bank is open (the game doesn't answer otherwise).
function ns.readBank()
    local bank = BANK_CONTAINER or -1
    local bags = { bank }
    for i = 1, NUM_BANKBAGSLOTS or 6 do table.insert(bags, lastBag() + i) end
    return readContainers(bags)
end

-- ---- Quests --------------------------------------------------------------------
-- The quest log: each quest's id, title, level, tag (Dungeon, Elite, Raid...),
-- the header it's under (a zone or a dungeon), whether it's complete (or
-- failed), and its objectives as the game words them. Quests are public on
-- Blizzard's profiles too; guildies see who's on which (for grouping), and
-- only you see your progress. Collapsed headers hide their quests from the
-- API, so the reader also says which headers were collapsed and Guildie.lua
-- keeps the last read's quests under them.

local MAX_QUESTS = 60
local MAX_OBJECTIVES = 12

--- Plain text the site accepts: no markup, no pipes or control characters, at most `max` long.
local function plainText(text, max)
    local s = clean(text)
    if not s then return nil end
    s = s:gsub("|", ""):gsub("%c", " ")
    if #s > max then s = s:sub(1, max) end
    if s == "" then return nil end
    return s
end

--- "Dungeon", "Raid", "Elite"... or nil for an ordinary quest.
local function questTag(questID)
    if C_QuestLog and C_QuestLog.GetQuestTagInfo then
        local ok, info = pcall(C_QuestLog.GetQuestTagInfo, questID)
        if ok and type(info) == "table" then return plainText(info.tagName, 32) end
    end
    if GetQuestTagInfo then
        local ok, _, name = pcall(GetQuestTagInfo, questID)
        if ok then return plainText(name, 32) end
    end
end

local function questObjectives(questID, logIndex)
    local list = {}
    local function add(text, done)
        text = plainText(text, 200)
        if text and #list < MAX_OBJECTIVES then table.insert(list, { text = text, done = done and true or false }) end
    end
    if C_QuestLog and C_QuestLog.GetQuestObjectives then
        local ok, objectives = pcall(C_QuestLog.GetQuestObjectives, questID)
        if ok and type(objectives) == "table" then
            for _, o in ipairs(objectives) do add(o.text, o.finished) end
            return list
        end
    end
    if GetNumQuestLeaderBoards and GetQuestLogLeaderBoard then
        for i = 1, GetNumQuestLeaderBoards(logIndex) or 0 do
            local text, _, finished = GetQuestLogLeaderBoard(i, logIndex)
            add(text, finished)
        end
    end
    return list
end

--- The quest log's entries through the modern API (C_QuestLog) or the
--- classic one (GetQuestLogTitle), whichever the client has; nil without either.
local function questLogApi()
    if C_QuestLog and C_QuestLog.GetInfo and C_QuestLog.GetNumQuestLogEntries then
        return C_QuestLog.GetNumQuestLogEntries(), function(i)
            local info = C_QuestLog.GetInfo(i)
            if not info then return nil end
            local id = info.questID
            local complete = info.isComplete
            if id and C_QuestLog.IsComplete then complete = C_QuestLog.IsComplete(id) end
            local failed = id and C_QuestLog.IsFailed and C_QuestLog.IsFailed(id)
            return {
                title = info.title, level = info.level, header = info.isHeader, collapsed = info.isCollapsed,
                id = id, hidden = info.isHidden,
                complete = complete == true or complete == 1, failed = failed == true or complete == -1,
            }
        end
    end
    if GetQuestLogTitle and GetNumQuestLogEntries then
        return GetNumQuestLogEntries(), function(i)
            local title, level, _, isHeader, isCollapsed, isComplete, _, questID = GetQuestLogTitle(i)
            if not title then return nil end
            return {
                title = title, level = level, header = isHeader, collapsed = isCollapsed, id = questID,
                complete = isComplete == 1 or isComplete == true, failed = isComplete == -1,
            }
        end
    end
end

--- The quest log: { { id, title, level, tag, zone, complete, failed, objectives }, ... }
--- and the set of collapsed headers, or nil when the game can't say (no quest
--- log API, or an empty log before the game has loaded it at login).
function ns.readQuests()
    local n, entry = questLogApi()
    if not entry or type(n) ~= "number" then return nil end
    if n == 0 and not ns.questLogReady then return nil end
    local list, collapsed, header = {}, {}, nil
    for i = 1, n do
        local e = entry(i)
        if e and e.header then
            header = plainText(e.title, 64)
            if header and e.collapsed then collapsed[header] = true end
        elseif e and type(e.id) == "number" and e.id > 0 and not e.hidden and #list < MAX_QUESTS then
            local objectives = questObjectives(e.id, i)
            table.insert(list, {
                id = e.id,
                title = plainText(e.title, 120),
                level = type(e.level) == "number" and e.level > 0 and e.level or nil,
                tag = questTag(e.id),
                zone = header,
                complete = e.complete or nil,
                failed = e.failed or nil,
                objectives = #objectives > 0 and objectives or nil,
            })
        end
    end
    return list, collapsed
end

-- Completion confirmations are independent of the quest UI. Never infer a
-- turn-in from a quest disappearing or having all its objectives complete.
function ns.validCompletedQuestID(id)
    local ok, valid = pcall(function()
        if issecretvalue and issecretvalue(id) then return false end
        return type(id) == "number" and id > 0 and id <= 10000000 and id == math.floor(id)
    end)
    return ok and valid
end

function ns.readCompletedQuestIDs()
    local get = C_QuestLog and C_QuestLog.GetAllCompletedQuestIDs
    if type(get) == "function" then
        local ok, ids = pcall(get)
        if ok and type(ids) == "table" then return ids end
    end
    -- Older clients fill an id -> true table (the query may arrive later).
    if type(GetQuestsCompleted) == "function" then
        local completed = {}
        local ok = pcall(GetQuestsCompleted, completed)
        if ok then
            local ids = {}
            for id, done in pairs(completed) do
                if done == true or done == 1 then ids[#ids + 1] = id end
            end
            return ids
        end
    end
end

-- Addon titles and versions can carry color codes and inline textures.
local function plainText(text, max)
    if type(text) ~= "string" then return nil end
    text = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", ""):gsub("|", ""):gsub("%c", "")
    text = text:match("^%s*(.-)%s*$")
    if text == "" then return nil end
    return text:sub(1, max)
end
ns.plainText = plainText

local MAX_ADDONS = 200

--- The addons running for this character (loaded ones: disabled addons
--- aren't), for the player's Addons list on Guildie. The site keeps it only
--- if the player chose to share it. nil when the client can't list them.
function ns.readAddons()
    local api = C_AddOns or {}
    local count = api.GetNumAddOns or GetNumAddOns
    local info = api.GetAddOnInfo or GetAddOnInfo
    local loaded = api.IsAddOnLoaded or IsAddOnLoaded
    local meta = api.GetAddOnMetadata or GetAddOnMetadata
    if type(count) ~= "function" or type(info) ~= "function" or type(loaded) ~= "function" then return nil end
    local list = {}
    for i = 1, count() do
        local name, title = info(i)
        if type(name) == "string" and not name:find("^Blizzard_") and loaded(i) then
            local version = meta and plainText(meta(i, "Version"), 40)
            -- The CurseForge project the site looks up for an icon, summary
            -- and link (addon 0.20+); without one, the .toc's own short
            -- description. Kept short: live sync streams the whole payload.
            local curse = meta and plainText(meta(i, "X-Curse-Project-ID"), 12)
            curse = curse and curse:match("^%d+$") or nil
            local notes = not curse and meta and plainText(meta(i, "Notes"), 120) or nil
            table.insert(list, {
                name = plainText(name, 64),
                title = plainText(title, 100),
                version = version,
                notes = notes,
                curse = curse,
            })
            if #list >= MAX_ADDONS then break end
        end
    end
    table.sort(list, function(a, b) return (a.name or "") < (b.name or "") end)
    return list
end

-- Keybinds: every key bound to something, and for action bar buttons what
-- the button holds (spell, item, macro), for the player's own Keybinds tab
-- on Guildie. Read only; nothing here changes a binding.

local MAX_KEYBINDS = 400

--- Blizzard's bar bindings: the button frames and their first action slot
--- (the frame's own `action` wins: it follows stance and form pages).
local BAR_BUTTONS = {
    ACTIONBUTTON = { frame = "ActionButton", first = 1 },
    MULTIACTIONBAR1BUTTON = { frame = "MultiBarBottomLeftButton", first = 61 },
    MULTIACTIONBAR2BUTTON = { frame = "MultiBarBottomRightButton", first = 49 },
    MULTIACTIONBAR3BUTTON = { frame = "MultiBarRightButton", first = 25 },
    MULTIACTIONBAR4BUTTON = { frame = "MultiBarLeftButton", first = 37 },
    MULTIACTIONBAR5BUTTON = { frame = "MultiBar5Button", first = 145 },
    MULTIACTIONBAR6BUTTON = { frame = "MultiBar6Button", first = 157 },
    MULTIACTIONBAR7BUTTON = { frame = "MultiBar7Button", first = 169 },
}

--- An icon as the site can show it: a file ID ("136243") or the texture's
--- file name ("spell_fire_fireball"), or nil.
local function iconToken(icon)
    if type(icon) == "number" then return tostring(math.floor(icon)) end
    if type(icon) == "string" then
        local file = icon:match("([^\\/]+)$")
        return file and file:gsub("%.%a+$", ""):lower():sub(1, 80) or nil
    end
end

local function spellName(id)
    if type(id) ~= "number" then return nil end
    if C_Spell and C_Spell.GetSpellName then return C_Spell.GetSpellName(id) end
    if GetSpellInfo then return (GetSpellInfo(id)) end
end

--- The action slot a button frame shows, or nil.
local function frameSlot(frame)
    if type(frame) ~= "table" then return nil end
    local slot = frame.action
    if type(slot) ~= "number" and frame._state_type == "action" then slot = frame._state_action end
    if type(slot) ~= "number" and frame.GetAttribute then
        local ok, attr = pcall(frame.GetAttribute, frame, "action")
        slot = ok and tonumber(attr) or nil
    end
    return type(slot) == "number" and slot > 0 and slot or nil
end

--- What an action slot holds: { type, id, name, icon }, or nil when empty.
local function actionAt(slot)
    if not slot or not GetActionInfo then return nil end
    if HasAction and not HasAction(slot) then return nil end
    local kind, id = GetActionInfo(slot)
    if type(kind) ~= "string" then return nil end
    local action = {
        type = plainText(kind, 24),
        id = type(id) == "number" and id or nil,
        icon = iconToken(GetActionTexture and GetActionTexture(slot)),
    }
    if kind == "spell" then
        action.name = spellName(id)
    elseif kind == "item" then
        action.name = GetItemInfo and (GetItemInfo(id)) or nil
    elseif kind == "macro" then
        action.name = (GetActionText and GetActionText(slot)) or (GetMacroInfo and (GetMacroInfo(id))) or nil
        action.id = nil
    else
        action.name = GetActionText and GetActionText(slot) or nil
    end
    action.name = plainText(action.name, 100)
    return action
end

--- What a bound command does when it's a button: an action bar slot, a
--- stance or form, or a pet action. nil for everything else.
local function commandAction(command)
    local prefix, n = command:match("^(.-BUTTON)(%d+)$")
    n = tonumber(n)
    local bar = prefix and BAR_BUTTONS[prefix]
    if bar and n then
        local slot = frameSlot(_G[bar.frame .. n]) or (bar.first + n - 1)
        return actionAt(slot)
    end
    if prefix == "SHAPESHIFTBUTTON" and n and GetShapeshiftFormInfo then
        local icon, _, _, spellID = GetShapeshiftFormInfo(n)
        if not icon and not spellID then return nil end
        return { type = "stance", id = spellID, name = plainText(spellName(spellID), 100), icon = iconToken(icon) }
    end
    if prefix == "BONUSACTIONBUTTON" and n and GetPetActionInfo then
        -- Modern clients: name, texture, isToken; classic: name, subtext, texture, isToken.
        local name, a, b, c = GetPetActionInfo(n)
        if not name then return nil end
        local texture, isToken = a, b
        if type(b) ~= "boolean" then texture, isToken = b, c end
        if isToken and type(_G[name]) == "string" then name = _G[name] end
        return { type = "pet", name = plainText(name, 100), icon = iconToken(isToken and _G[texture] or texture) }
    end
    -- An action bar addon's buttons ("CLICK BT4Button1:LeftButton").
    local button = command:match("^CLICK ([^:]+)")
    if button then return actionAt(frameSlot(_G[button])) end
    -- Bound straight to a spell, item or macro (SetBindingSpell and friends).
    local kind, what = command:match("^(%u+) (.+)$")
    if kind == "SPELL" or kind == "ITEM" or kind == "MACRO" then
        return { type = kind:lower(), name = plainText(what, 100) }
    end
end

--- Every key bound to something: { set = 1 (account) or 2 (character),
--- list = { { key, command, label, category, action }, ... } }, or nil when
--- the client can't list them.
function ns.readKeybinds()
    if not GetNumBindings or not GetBinding then return nil end
    local list = {}
    for i = 1, GetNumBindings() do
        local command, category, key1, key2 = GetBinding(i)
        if type(command) == "string" and command ~= "" and (key1 or key2) then
            local label = _G["BINDING_NAME_" .. command]
            local ok, action = pcall(commandAction, command)
            for _, key in ipairs({ key1, key2 }) do
                if type(key) == "string" and key ~= "" then
                    table.insert(list, {
                        key = plainText(key, 40),
                        command = plainText(command, 80),
                        label = plainText(type(label) == "string" and label or nil, 100),
                        category = plainText(type(category) == "string" and (_G[category] or category) or nil, 60),
                        action = ok and action or nil,
                    })
                    if #list >= MAX_KEYBINDS then break end
                end
            end
        end
        if #list >= MAX_KEYBINDS then break end
    end
    local set = GetCurrentBindingSet and GetCurrentBindingSet() or nil
    return { set = (set == 1 or set == 2) and set or nil, list = list }
end
