# Auction house

Guildie shows auction house prices on the Auction House page
(`/auction-house`), in the item panel, in the inventory's item tooltips
(`ItemHover` with `auction`; nothing for Soulbound, Binds when picked up or
quest items), and to AI apps (`auction_price`, `profession_cost`;
docs/mcp.md). All of them read Guildie's own copy of the houses, so prices
show at once and no player's visit ever reaches Forever AH.

## Where prices come from

Blizzard publishes every WoW: Forever auction house through the Game Data
API, once an hour: `GET /data/wow/ruleset/{ruleset}/auctions/{house}` and
`.../commodities`, namespace `dynamic-forever-{region}`. It can't be
filtered: each call is the whole house (100k+ listings, tens of MB).

So Guildie doesn't call it. [Forever AH](https://forever-ah.com/api/)
reads every house each hour and serves it as JSON (`/v1/houses/{key}/market`,
200 items a page, sortable; search with `q`; history per item). It's free,
needs no key, and asks callers to cache what they can, keep to about one
request a second, and credit "Forever AH" and Blizzard's Battle.net API.
Every place Guildie shows prices carries that credit.

## Guildie's copy (`convex/auctionMirror.ts`)

Guildie keeps a copy of the houses its players use, and that's the only
code that calls Forever AH:

- Every 10 minutes (`crons.ts`) `tick` reads Forever AH's house list (one
  request): its key for each house (`auctionHouses.houseKey`; its URLs use
  that, not Blizzard's id) and when it last read each house.
- The houses copied: each guild's faction house and its ruleset's
  Blackwater (`housesToMirror`), plus any house a player looked at in the
  last 3 days (`wantedAt`, set by the Auction House page and the AI tools
  when they ask for a house that isn't copied).
- When one of those has a newer snapshot than Guildie's copy, a chain of
  `step`s reads it a page of 200 at a time, sorted by name, the next
  request 2 seconds after the last answer. Two chains (`CHAINS`) run side
  by side, each on its own house. A house is about 7,000 items, so about 37
  requests; with Forever AH taking 10-15s per page, that's about 10 minutes
  a house and one request every 5-8 seconds while houses change, and
  nothing in between. The number of players makes no difference.
- Only items whose numbers changed are written (`samePrice`). Once a house
  is read, items that were up but weren't seen are marked `listed: false`
  (`sweep`), and the house gets `mirroredSnapshot` (what "as of" shows) and
  `listedCount`.
- Each chain holds a lease (an `auctionMirror` row per slot) it renews
  each step. If Forever AH fails or times out (30s), that page is tried again a
  minute later; after 3 failures in a row the chain stops until the next
  tick. Either way it carries on from the page it got to (`auctionRuns`). If
  Forever AH takes a new snapshot partway through, the house is read again
  from the start.
- Item names and icons for items Guildie hasn't seen come from Blizzard
  (`items.ensure`), once per item.

## Reading it (`convex/auctions.ts`)

- `view`: some items' prices at some houses, their icons, and whether each
  house is copied yet (`useAuctionPrices`, `src/lib/auctions.ts`; tooltips
  and the item panel).
- `market`: the Auction House page: a house sorted by most listed,
  priciest, biggest change or name (an index each), or a search by name
  (`search_name`, up to 200 results).
- A house that isn't copied yet (none of Guildie's guilds trade there)
  shows "Guildie is copying this auction house" and is asked for
  (`wantHouse`); its prices appear within minutes.
- Price history per item isn't shown anywhere, so it isn't copied.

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
