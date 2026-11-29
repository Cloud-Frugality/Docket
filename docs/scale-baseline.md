# Scale baseline: the document lists with many files

How the list queries behave today as the file tables grow, measured on the test project (`gnljgwhjeztnbvturpio`, free plan, Postgres 17) on 2026-11-29. Nothing here was run on the live project. It is the "before" for any change to how visibility is computed: run the same harness again and compare.

## How it was measured

- `tests/scale/seed.mjs` loads the data inside Postgres: 20 teams, 201 people (ten a team, one global admin in no team), 2,000 clients, 10,000 engagements, 60,000 folders (up to four deep), then files in three steps. 85% of files are an engagement's, 15% have 2 to 4 versions, 3% are in the bin, 1% are locked; 2% of clients and engagements and 1% of folders are locked; about 1,100 people are added to items and about 500 shares exist.
- `tests/scale/measure.mjs` runs each query once to warm up, then five times under `explain (analyze, buffers, format json)`. The time shown is the median **server time** (planning and execution). The trip through the Management API added a steady 310 to 360 ms on top and is left out.
- The queries are what PostgREST runs for the calls in `document_administration` (`handleList`, `applyFilters`, `handleFacets`, `handleFolders`) and `placeFor`, rebuilt by hand: the function's whole result as a CTE, then the filter, the exact count and the page. Every list is narrowed to one team, as the Windows app does.
- Four people, all of team 1: a plain member, its team admin, the global admin, and a member at Documents Own. The member and the team admin each happen to be added to 60 places; the other two to none. That turns out to matter (below).
- The number in brackets is how many rows matched the filter.

## Size

| File rows | Files | Database |
|---:|---:|---:|
| 49,983 | 38,462 | 65 MB |
| 249,999 | 192,308 | 173 MB |
| 500,120 | 384,615 | 307 MB |

About 0.54 MB for every 1,000 file rows, most of it the 17 indexes on each file table. The places (clients, engagements, folders, people) are about 20 MB of the first step.

## Timings

**Plain member** (added to 60 places)

| Query | 50,000 rows | 250,000 rows | 500,000 rows |
|---|---:|---:|---:|
| List: newest 40 of the team, with count | 2,119 ms (1,881) | 4,515 ms (9,422) | 9,894 ms (18,518) |
| List: newest 40 of one folder | 2,145 ms (31) | 4,518 ms (178) | 10,624 ms (367) |
| List: page at offset 2,000 | 2,048 ms (1,881) | 4,544 ms (9,422) | 10,924 ms (18,518) |
| List: search, `ilike '%term%'` | 2,011 ms (2) | 4,618 ms (2) | 9,709 ms (2) |
| Facets: first 1,000 rows | 1,979 ms | 4,510 ms | 9,723 ms |
| `places_for`, one folder (as `placeFor`) | 1,702 ms | 1,833 ms | 1,741 ms |
| `clients_for`, 40 of the team | 1,665 ms (100) | 1,771 ms (100) | 1,694 ms (100) |
| `engagements_for`, 40 of the team | 1,623 ms (500) | 1,787 ms (500) | 1,760 ms (500) |
| `folders_for`, one engagement | 1,687 ms (5) | 1,717 ms (5) | 1,759 ms (5) |

**Team admin** (added to 60 places)

| Query | 50,000 rows | 250,000 rows | 500,000 rows |
|---|---:|---:|---:|
| List: newest 40 of the team, with count | 2,070 ms (1,891) | 4,495 ms (9,497) | 9,848 ms (18,675) |
| List: newest 40 of one folder | 2,025 ms (31) | 4,445 ms (179) | 9,715 ms (370) |
| List: page at offset 2,000 | 2,100 ms (1,891) | 4,482 ms (9,497) | 9,893 ms (18,675) |
| List: search, `ilike '%term%'` | 2,562 ms (2) | 4,827 ms (2) | 9,647 ms (2) |
| Facets: first 1,000 rows | 2,128 ms | 4,437 ms | 9,643 ms |
| `places_for`, one folder | 1,686 ms | 1,672 ms | 1,721 ms |
| `clients_for`, 40 of the team | 1,601 ms (100) | 1,629 ms (100) | 1,746 ms (100) |
| `engagements_for`, 40 of the team | 1,672 ms (500) | 1,627 ms (500) | 1,696 ms (500) |
| `folders_for`, one engagement | 1,703 ms (5) | 1,640 ms (5) | 1,851 ms (5) |

**Global admin** (added to nothing)

| Query | 50,000 rows | 250,000 rows | 500,000 rows |
|---|---:|---:|---:|
| List: newest 40 of the team, with count | 920 ms (1,891) | 3,552 ms (9,497) | 10,338 ms (18,675) |
| List: newest 40 of one folder | 922 ms (31) | 3,611 ms (179) | 10,124 ms (370) |
| List: page at offset 2,000 | 904 ms (1,891) | 3,617 ms (9,497) | 13,564 ms (18,675) |
| List: search, `ilike '%term%'` | 761 ms (2) | 3,616 ms (2) | 10,116 ms (2) |
| Facets: first 1,000 rows | 780 ms | 3,558 ms | 10,241 ms |
| `places_for`, one folder | 414 ms | 364 ms | 384 ms |
| `clients_for`, 40 of the team | 342 ms (100) | 340 ms (100) | 354 ms (100) |
| `engagements_for`, 40 of the team | 365 ms (500) | 370 ms (500) | 377 ms (500) |
| `folders_for`, one engagement | 522 ms (5) | 507 ms (5) | 510 ms (5) |

**Member at Documents Own** (added to no place)

| Query | 50,000 rows | 250,000 rows | 500,000 rows |
|---|---:|---:|---:|
| List: newest 40 of the team, with count | 824 ms (179) | 3,119 ms (868) | 8,407 ms (1,750) |
| List: newest 40 of one folder | 855 ms (1) | 3,155 ms (18) | 8,395 ms (39) |
| List: page at offset 2,000 | 793 ms (179) | 3,174 ms (868) | 9,950 ms (1,750) |
| List: search, `ilike '%term%'` | 822 ms (1) | 3,133 ms (1) | 9,115 ms (1) |
| Facets: first 1,000 rows | 802 ms | 3,109 ms | 10,695 ms |
| `places_for`, one folder | 372 ms | 474 ms | 484 ms |
| `clients_for`, 40 of the team | 358 ms (100) | 390 ms (100) | 463 ms (100) |
| `engagements_for`, 40 of the team | 347 ms (500) | 398 ms (500) | 462 ms (500) |
| `folders_for`, one engagement | 367 ms (5) | 411 ms (5) | 472 ms (5) |

At the first step the team has fewer than 2,000 files, so the page at offset 2,000 comes back empty; the function would then ask for the count a second time, which is not in these numbers.

### The whole facets read (extrapolated, not measured)

The facets read every file the caller sees in the team, 1,000 at a time, and each page runs the whole function again. Only the first page was timed; the rest is that time multiplied by the number of pages.

| | 50,000 rows | 250,000 rows | 500,000 rows |
|---|---:|---:|---:|
| Member | 2 pages, about 4 s | 10 pages, about 45 s | 19 pages, about 185 s |
| Team admin | 2 pages, about 4 s | 10 pages, about 44 s | 19 pages, about 183 s |
| Global admin | 2 pages, about 1.6 s | 10 pages, about 36 s | 19 pages, about 195 s |
| Own only | 1 page, 0.8 s (measured) | 1 page, 3.1 s (measured) | 2 pages, about 21 s |

## Where the time goes

The plan of each call, in a line. They are the same for every role and size; only the numbers grow.

- **Every list query** (team, folder, offset, search, facets page): one function scan of `register_for`, which takes all of the time (9,855 ms of 9,894 at 500,000 rows for the member). It returns every row the person sees (27,430), and the filter then removes 8,912 to 27,428 of them; the sort and the page work on what is left and cost nothing by comparison. The filter, the order and the limit never reach the tables.
- **`places_for`, `clients_for`, `engagements_for`, `folders_for`**: one function scan that builds all 72,028 places and then removes all but the ones asked for (72,028 removed to return one folder).
- **Inside `register_for`** (its own SQL, run with the person written in): seq scan of `engagement_documents` (429,980 rows) and `client_documents` (70,178), seq scans of `engagements` and `clients`, a window over all 500,158 rows fed by a sort that spills to disk (144 MB at 500,000 rows, 72 MB at 250,000, 14 MB at 50,000), then `place_reach` (392 to 1,771 ms). No index on the file tables is used.
- **Inside `place_reach`**: seq scans of `clients`, `engagements` and `document_folders` (the folders four times over, once a level), and for each of the 72,028 places a scan of the person's `added` list. For the member, added to 60 places, that is 15.6 million rows read and thrown away; for someone added to nothing it is none.

The functions are `security definer`, which Postgres never inlines into the query that calls them. That is why nothing asked of the list can narrow the work inside. Times for the inside of a function are from `explain analyze` of a larger plan and run higher than the call itself (14.7 s against 9.9 s); read them for shape, not size.

## Reading it

1. **The places break first, before the files matter.** `place_reach` costs 0.35 to 0.5 s whatever is asked, because it works out all 72,000 places every time, and 1.7 s for someone added to 60 of them, because the list of what they are added to is read again for every place. It runs inside every list call and on its own for `placeFor`, which most changes call. So with 50,000 file rows a member's every call already takes about 2 s, and 1.7 s of that has nothing to do with files. The cost grows with places times items the person is added to, not with files.
2. **Then every list costs the whole register.** Opening one folder with 31 files, or searching for two, costs the same as listing the team, because the function reads, sorts and numbers every file version in the database before anything is filtered. It grows in a straight line: about 1.8 s for every 100,000 file rows on this instance. 4.5 s a page at 250,000 rows, 10 s at 500,000.
3. **The facets go first among the list calls**, since they repeat that cost a page: an estimated 45 s at 250,000 rows and three minutes at 500,000 for one team of 19,000 files. That is past what a request can wait for.
4. **Being a global admin or at Documents Own does not help.** They see more or fewer rows, but the same work is done.
5. A request is more than one of these calls (the list also loads the caller's reach and names; `folders` calls two of them), so what a person waits for is a multiple of the numbers above plus the network.

The instance is the smallest one, so the absolute times would be lower on paid compute. The shape would not: the work is every row, every time.

## What was left in the test project

The 50,000-row step (38,462 files in 49,983 rows, 66 MB), reloaded after the larger steps were wiped. `node --use-system-ca tests/scale/seed.mjs 250000` adds to it, and `wipe` removes it. The access tests' own small world sits beside it under different ids.
