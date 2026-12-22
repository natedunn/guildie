-- Live sync is on unless the player chose otherwise, says so once, and passes
-- on the app's "can't find the square" (GuildieData.app.liveSquare).
local wow = dofile("apps/addon/tests/wow.lua")
local printed = {}
local realPrint = print
print = function(line) printed[#printed + 1] = line end
local function said(text)
    for _, line in ipairs(printed) do if line:find(text, 1, true) then return true end end
    return false
end

-- Never chose: turned on, told once.
local ns = wow.load({})
wow.fire("ADDON_LOADED", "Guildie")
assert(GuildieDB.livePixels.enabled == true, "on for a player who never chose")
wow.fire("PLAYER_ENTERING_WORLD")
assert(said("live sync is on"), "says it was turned on")
local count = #printed
wow.fire("PLAYER_ENTERING_WORLD")
assert(#printed == count, "only once")
local saved = GuildieDB
ns = wow.load({db = saved})
wow.fire("ADDON_LOADED", "Guildie")
wow.fire("PLAYER_ENTERING_WORLD")
assert(#printed == count, "not again after /reload")

-- Chose "When you reload or log out": stays off, nothing said.
printed = {}
ns = wow.load({db = {livePixels = {enabled = false}}})
wow.fire("ADDON_LOADED", "Guildie")
assert(GuildieDB.livePixels.enabled == false, "a player's choice is kept")
GuildieData = {app = {liveSquare = "missing"}}
wow.fire("PLAYER_ENTERING_WORLD")
assert(#printed == 0, "off: no turned-on line, no square warning")

-- On, and the app can't find the square: told once per load.
printed = {}
ns = wow.load({db = {livePixels = {enabled = true}}})
wow.fire("ADDON_LOADED", "Guildie")
GuildieData = {app = {liveSquare = "missing"}}
wow.fire("PLAYER_ENTERING_WORLD")
assert(#printed == 1 and said("couldn't see the live sync square") and said("Edit Mode"), "square warning")
wow.fire("PLAYER_ENTERING_WORLD")
assert(#printed == 1, "once per login or /reload, not each loading screen")
ns = wow.load({db = GuildieDB})
wow.fire("ADDON_LOADED", "Guildie")
GuildieData = {app = {}}
wow.fire("PLAYER_ENTERING_WORLD")
assert(#printed == 1, "found again: nothing")

print = realPrint
print("Live sync chat passed")
