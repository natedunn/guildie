# Auction house

Guildie shows auction house prices on the Auction House page
(`/auction-house`), in the item panel, in the inventory's item tooltips
(`ItemHover` with `auction`, warmed for the whole page by
`useWarmAuctionPrices`; nothing for Soulbound, Binds when picked up or quest
items), and to AI apps (`auction_price`, `profession_cost`; docs/mcp.md).

## Where prices come from

Blizzard publishes every WoW: Forever auction house through the Game Data
API, once an hour: `GET /data/wow/ruleset/{ruleset}/auctions/{house}` and
`.../commodities`, namespace `dynamic-forever-{region}`. It can't be
filtered: each call is the whole house (100k+ listings, tens of MB).

So Guildie doesn't call it. [Forever AH](https://forever-ah.com/api/)
reads every house each hour and answers per item (`/v1/houses/{key}/market?ids=…`,
up to 100 ids; search with `q`; history per item). It's free, needs no
key, and asks callers to cache what they can, keep to about one request a
second, and credit "Forever AH" and Blizzard's Battle.net API. Every place
Guildie shows prices carries that credit.

`convex/auctions.ts` talks to it:

- `auctionPrices`: one row per item per house, fetched again when a page or
  AI tool asks for it and the row is older than `PRICE_TTL_MS` (20 min).
  `listed: false` remembers that nothing was up.
- `auctionHouses`: Forever AH's own key for each house (its URLs use that,
  not Blizzard's id), from its house list, read again daily.
- Pages read the cache with `view` (live) and ask for stale rows with
  `refresh` (`useAuctionPrices`, `src/lib/auctions.ts`). The page's list and
  search is `browse`, which also stores the prices it brings back and
  fetches unknown items' icons from Blizzard (`items.ensure`).
- Forever AH can take 10s or more to answer what isn't in its own cache
  (a repeat comes back at once), so `sourceGet` waits up to 30s and never
  sends a timed-out request again. It answers 502-504 for a few seconds now
  and then; those are tried once more after two seconds. Requests go one
  at a time (houses one after another). Cached prices keep showing while
  it's down.

"Each" prices are the 10th percentile (`buyPrice`): what buying a few
would cost, so one cheap listing doesn't set the price.

## Houses

Forever has no realms. Each ruleset has three houses: Alliance (Stormwind,
Ironforge, Darnassus), Horde (Orgrimmar, Undercity, Thunder Bluff) and
Blackwater, the neutral one Booty Bay, Gadgetzan and Everlook share.
Blizzard numbers the houses and lists all of them under every ruleset (the
ruleset in the URL filters nothing), so which is whose comes from players
checking in game (`HOUSES` in `convex/shared/auctions.ts`):

| Ruleset      | Alliance | Horde | Blackwater | Checked in game |
| ------------ | -------- | ----- | ---------- | --------------- |
| PvP          | 110      | 113   | 116        | yes             |
| Normal       | 111      | 114   | 117        | yes             |
| Roleplay     | 119      | 120   | 121        | no (left over)  |
| Roleplay PvP | 123      | 124   | 125        | no (left over)  |

112, 115 and 118 are always empty. The two Roleplay groups could be the
other way round; a Roleplay player looking up one item at their auction
house and comparing would settle it.

A player's houses come from their characters' guilds: the guild API gives
the ruleset (`guilds.ruleset`) and the faction (`auctions.homes`). Signed
out, or with no guild, the page starts on PvP Alliance.
