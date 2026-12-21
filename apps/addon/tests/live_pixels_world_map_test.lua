-- The guild map's position: on the continent's map, or on an island zone's own.
local wow = dofile("apps/addon/tests/wow.lua")
local ns = wow.load({})
local worldPosition = ns.livePixels.worldPosition

local function pos(x, y)
    return {GetXY = function() return x, y end}
end
local MAPS = {
    [947] = {mapType = 1, parentMapID = 946},
    [946] = {mapType = 0, parentMapID = 0},
    [1415] = {mapType = 2, parentMapID = 947},
    [1429] = {mapType = 3, parentMapID = 1415}, -- Elwynn Forest
    [2521] = {mapType = 3, parentMapID = 947}, -- Zephras Isle
}
C_Map = {
    GetMapInfo = function(id) return MAPS[id] end,
    GetWorldPosFromMapPos = function(map, p)
        assert(map == 1429)
        local x, y = p:GetXY()
        return 0, {zx = x, zy = y}
    end,
    GetMapPosFromWorldPos = function(continent, world, target)
        assert(continent == 0 and target == 1415)
        -- Elwynn sits at 0.4-0.5 x, 0.7-0.8 y of the Eastern Kingdoms.
        return target, pos(0.4 + world.zx / 10, 0.7 + world.zy / 10)
    end,
}

local map, x, y = worldPosition(1429, pos(0.5, 0.25))
assert(map == 1415 and x == 0.45 and y == 0.725, "zone position lands on the continent")

map, x, y = worldPosition(2521, pos(0.123456, 0.9))
assert(map == 2521 and x == 0.1235 and y == 0.9, "an island zone keeps its own map, rounded")

assert(worldPosition(1415, pos(1.5, 0.2)) == nil, "off the map: nothing")
assert(worldPosition(nil, pos(0.1, 0.1)) == nil, "no map (a dungeon): nothing")

C_Map.GetWorldPosFromMapPos = function() error("not here") end
assert(worldPosition(1429, pos(0.5, 0.5)) == nil, "a failing API: nothing")
print("Live pixel world map passed")
