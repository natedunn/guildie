-- Guildmates online with Guildie tell each other, over the game's addon
-- channel to the guild, their level, profession skills and worn gear as they
-- change (addon 0.27.0). Tooltips use it on top of GuildieData.lua, which
-- only changes at /reload: "Miller | requires lvl 125 (at lvl 90)" moves on
-- as Miller levels Tailoring, and gear suggestions judge what guildmates
-- wear now, at their level now.
--
-- Display only, for this session: nothing here is saved or uploaded (anyone
-- in the guild could send anything; each player's own upload stays what
-- Guildie records). A value is only ever taken when it's newer than
-- Guildie's (levels and skills only go up). Messages that don't parse, or
-- don't come from the character they name, are dropped, and without any
-- the tooltips show Guildie's data as before.
--
-- Messages (prefix "Guildie", channel GUILD, at most 255 bytes):
--   S1|name|level|Tailoring=131;First Aid=75|h   state; "h": just logged in, send yours
--   G1|name|seq|part|parts|slot:id:enchant:suffix,...   worn gear, in parts

local ADDON, ns = ...

local P = {}
ns.peers = P

local PREFIX = "Guildie"
P.PREFIX = PREFIX
local MAX_PEERS = 200
local GEAR_PARTS = 2

--- name -> { level?, skills = { [profession] = rank }, gear = { [slot] = link }?, version }
P.list = {}
local count = 0
local version = 0

local function enabled()
    local s = ns.settings and ns.settings() or (GuildieDB and GuildieDB.settings) or {}
    return s.shareInGame ~= false
end

-- ---- Sending ---------------------------------------------------------------------------

local function api(name)
    if C_ChatInfo and C_ChatInfo[name] then return C_ChatInfo[name] end
    return _G[name]
end

local function send(text)
    local fn = api("SendAddonMessage")
    if not fn or #text > 255 then return false end
    if IsInGuild and not IsInGuild() then return false end
    local ok = pcall(fn, PREFIX, text, "GUILD")
    return ok
end

local function myName()
    local name = UnitName and UnitName("player")
    if type(name) ~= "string" or name == "" or name:find("[|;,=:]") then return nil end
    return name
end

--- "S1|Lich|24|Tailoring=131;First Aid=75" from the last read (Guildie.lua capture).
function P.stateMessage(hello)
    local name = myName()
    if not name then return nil end
    local level = UnitLevel and UnitLevel("player")
    local skills = {}
    local current = ns.current and ns.current()
    for _, s in ipairs(current and current.professions and current.professions.skills or {}) do
        if type(s.name) == "string" and ns.PROFESSIONS[s.name] and type(s.rank) == "number" then
            table.insert(skills, s.name .. "=" .. math.floor(s.rank))
        end
    end
    table.sort(skills)
    local text = string.format("S1|%s|%d|%s", name, tonumber(level) or 0, table.concat(skills, ";"))
    if hello then text = text .. "|h" end
    return text
end

--- The gear messages: worn slots as "slot:id:enchant:suffix", in GEAR_PARTS parts.
local gearSeq = 0
function P.gearMessages()
    local name = myName()
    if not name or not GetInventoryItemLink then return nil end
    local parts = {}
    for i = 1, GEAR_PARTS do parts[i] = {} end
    for slot = 1, 19 do
        local link = GetInventoryItemLink("player", slot)
        local id, enchant, suffix = (link or ""):match("item:(%d+):(%-?%d*):[^:]*:[^:]*:[^:]*:[^:]*:(%-?%d*)")
        if not id and link then id = link:match("item:(%d+)") end
        if id then
            local part = parts[slot <= 9 and 1 or 2]
            table.insert(part, string.format("%d:%s:%s:%s", slot, id, enchant or "", suffix or ""))
        end
    end
    gearSeq = gearSeq % 9999 + 1
    local out = {}
    for i, part in ipairs(parts) do
        table.insert(out, string.format("G1|%s|%d|%d|%d|%s", name, gearSeq, i, GEAR_PARTS, table.concat(part, ",")))
    end
    return out
end

local lastState, lastGear

--- Sends what changed since the last send (everything when `force`).
function P.broadcast(force, hello)
    if not enabled() then return end
    local state = P.stateMessage(hello)
    if state and (force or hello or state ~= lastState) then
        if send(state) then lastState = state:gsub("|h$", "") end
    end
    local gear = P.gearMessages()
    if gear then
        local key = table.concat(gear, "\n"):gsub("G1|[^|]*|%d+|", "G1|")
        if force or hello or key ~= lastGear then
            local all = true
            for _, text in ipairs(gear) do
                if not send(text) then all = false end
            end
            if all then lastGear = key end
        end
    end
end

-- ---- Receiving --------------------------------------------------------------------------

--- Does the game's sender ("Todd", "Todd-Realm", "Todd Bonzalezz") name this character?
local function sentBy(sender, name)
    if type(sender) ~= "string" or sender == name then return sender == name end
    local rest = sender:sub(#name + 1)
    return sender:sub(1, #name) == name and (rest:sub(1, 1) == "-" or rest:sub(1, 1) == " ")
end
P.sentBy = sentBy

local function int(text, low, high)
    local n = tonumber(text)
    if not n or n ~= math.floor(n) or n < low or n > high then return nil end
    return n
end

local function peer(name)
    local p = P.list[name]
    if not p then
        if count >= MAX_PEERS then return nil end
        p = { skills = {} }
        P.list[name] = p
        count = count + 1
    end
    return p
end

local function changed(p)
    version = version + 1
    p.version = version
end

local replyAt = 0

--- One message from the guild channel. Returns true when it was taken.
function P.receive(text, sender)
    if type(text) ~= "string" or #text > 255 then return false end
    local fields = {}
    for field in (text .. "|"):gmatch("([^|]*)|") do table.insert(fields, field) end
    local kind, name = fields[1], fields[2]
    if type(name) ~= "string" or name == "" or #name > 48 or not sentBy(sender, name) then return false end
    if name == myName() then return false end
    if kind == "S1" then
        local level = int(fields[3], 0, 100)
        if not level then return false end
        local skills = {}
        for pair in (fields[4] or ""):gmatch("[^;]+") do
            local profession, rank = pair:match("^(.+)=(%d+)$")
            rank = int(rank, 0, 1000)
            if not profession or not ns.PROFESSIONS[profession] or not rank then return false end
            skills[profession] = rank
        end
        local p = peer(name)
        if not p then return false end
        p.level = level > 0 and level or p.level
        -- An empty read (not loaded yet at login) keeps what they sent before.
        if next(skills) then p.skills = skills end
        changed(p)
        -- Someone just logged in: send ours too, once a minute at most, a moment later.
        local now = (GetTime and GetTime()) or 0
        if fields[5] == "h" and enabled() and now >= replyAt then
            replyAt = now + 60
            if C_Timer and C_Timer.After then
                C_Timer.After(2 + math.random() * 8, function() P.broadcast(true) end)
            end
        end
        return true
    elseif kind == "G1" then
        local seq, part, parts = int(fields[3], 1, 9999), int(fields[4], 1, 4), int(fields[5], 1, 4)
        if not seq or not part or not parts or part > parts then return false end
        local slots = {}
        for entry in (fields[6] or ""):gmatch("[^,]+") do
            local slot, id, enchant, suffix = entry:match("^(%d+):(%d+):(%-?%d*):(%-?%d*)$")
            slot, id = int(slot, 1, 19), int(id, 1, 10000000)
            enchant = enchant ~= "" and int(enchant, -10000000, 10000000) or 0
            suffix = suffix ~= "" and int(suffix, -10000000, 10000000) or 0
            if not slot or not id or not enchant or not suffix then return false end
            slots[slot] = string.format("item:%d:%d:::::%d", id, enchant, suffix)
        end
        local p = peer(name)
        if not p then return false end
        if not p.pending or p.pending.seq ~= seq then p.pending = { seq = seq, parts = parts, got = {}, slots = {} } end
        local pending = p.pending
        if pending.got[part] then return true end
        pending.got[part] = true
        for slot, link in pairs(slots) do pending.slots[slot] = link end
        for i = 1, pending.parts do
            if not pending.got[i] then return true end
        end
        -- Every part of one read: that's what they wear (a lost part keeps the last).
        p.gear = pending.slots
        p.pending = nil
        changed(p)
        return true
    end
    return false
end

-- ---- What the tooltips use ---------------------------------------------------------------

--- A guildmate's skill in a profession: the higher of Guildie's and theirs now.
function P.skill(name, profession, known)
    local p = P.list[name]
    local live = p and p.skills[profession]
    if type(live) ~= "number" then return known end
    if type(known) ~= "number" or known < 0 then return live end
    return math.max(known, live)
end

local liveMembers = setmetatable({}, { __mode = "k" })

--- A guildmate's upgrade profile (GuildieData.upgrades.members) as they are
--- now: their level, and (with all their gear's parts) what they wear, read
--- the same way as your own (Upgrades.lua liveMember). `m` itself otherwise.
function P.member(m, rules)
    local p = m and P.list[m.name]
    if not p then return m end
    local cached = liveMembers[m]
    if cached and cached.version == p.version and cached.complete then return cached.live end
    local U = ns.upgrades
    local level = math.max(tonumber(m.level) or 0, tonumber(p.level) or 0)
    level = level > 0 and level or m.level
    local live, complete = nil, true
    if p.gear and U and U.liveMember then
        live = U.liveMember(m, rules, level, function(slot)
            local link = p.gear[slot]
            if not link then return nil end
            local id = tonumber(link:match("item:(%d+)"))
            local lines = {}
            local data = C_TooltipInfo and C_TooltipInfo.GetHyperlink and C_TooltipInfo.GetHyperlink(link)
            if data then lines = U.tooltipLines(nil, data) end
            local item = U.readItem(link, lines)
            if not item then complete = false end
            return id, item
        end)
    else
        live = {}
        for k, v in pairs(m) do live[k] = v end
        live.level = level
    end
    -- Online now: active, whatever Guildie last saw.
    live.seen = math.max(tonumber(m.seen) or 0, (GetServerTime and GetServerTime()) or 0)
    liveMembers[m] = { version = p.version, live = live, complete = complete }
    return live
end

--- `members` with each one Guildie knows as they are now (P.member).
function P.members(members, rules)
    if not next(P.list) then return members end
    local out = {}
    for i, m in ipairs(members or {}) do out[i] = P.member(m, rules) end
    return out
end

-- ---- Events --------------------------------------------------------------------------------

local frame = CreateFrame and CreateFrame("Frame")
if frame and frame.RegisterEvent then
    local register = api("RegisterAddonMessagePrefix")
    if register then pcall(register, PREFIX) end
    for _, event in ipairs({ "CHAT_MSG_ADDON", "PLAYER_ENTERING_WORLD", "PLAYER_LEVEL_UP", "SKILL_LINES_CHANGED",
        "PLAYER_EQUIPMENT_CHANGED", "GET_ITEM_INFO_RECEIVED" }) do
        pcall(frame.RegisterEvent, frame, event)
    end
    local pending, greeted = false, false
    -- Changes come in bursts (a gear swap, crafting a stack): one send per 10 seconds.
    local function soon(delay)
        if pending or not enabled() or not (C_Timer and C_Timer.After) then return end
        pending = true
        C_Timer.After(delay, function()
            pending = false
            pcall(P.broadcast, false)
        end)
    end
    frame:SetScript("OnEvent", function(_, event, prefix, text, channel, sender)
        if event == "CHAT_MSG_ADDON" then
            if prefix == PREFIX and channel == "GUILD" then pcall(P.receive, text, sender) end
        elseif event == "GET_ITEM_INFO_RECEIVED" then
            -- A guildmate's item loaded: build their profile again next time.
            for m in pairs(liveMembers) do
                if not liveMembers[m].complete then liveMembers[m] = nil end
            end
        elseif event == "PLAYER_ENTERING_WORLD" then
            if not greeted and C_Timer and C_Timer.After then
                greeted = true
                -- After the login read has settled (Guildie.lua reads again at 5s).
                C_Timer.After(8 + math.random() * 4, function() pcall(P.broadcast, true, true) end)
            end
        else
            soon(10)
        end
    end)
end
