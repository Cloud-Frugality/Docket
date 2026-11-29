# What Docket costs to run as it grows

An estimate for planning, written on 29 November 2026. Prices are Supabase's published ones on that day (supabase.com/pricing and its billing and backup guides). The file sizes and usage are assumptions, stated below, because today's data is seed data: 103 files averaging 4 KB.

## The short answer

- Up to about 100,000 files, Docket runs on the Pro plan for about **$25 a month**.
- At 1 million files it is about **$55 to $100 a month**.
- At 5 million files it is about **$260 a month**.
- Add **$100 a month** if you want point-in-time recovery of the database.
- Storage is cheap enough that moving closed work to cheaper "cold" storage is not worth building until Docket holds tens of terabytes.
- Move from the Free plan to Pro before real people use Docket. The reasons are in the last section.

## Assumptions

| Assumption | Value | Why |
|---|---|---|
| Average file size | 1 MB | Typical for a mix of Office files and PDFs. Scans and slide decks are larger; halve or double the storage line to see the effect. |
| Versions per file | 1.3 | Most files are never revised. |
| Database space | 1.1 MB per 1,000 versions, doubled for history and indexes | The 1.1 MB was measured on the test project after the restructure. The doubling is a guess. |
| Downloads | 200 people, 20 files each a working day | About 90 GB a month, inside the 250 GB the plan includes. |

## Monthly cost by size

| | 100,000 files | 1 million files | 5 million files |
|---|---:|---:|---:|
| Pro plan | $25 | $25 | $25 |
| File storage (100 GB included, then $0.0213 per GB) | 130 GB: $1 | 1,300 GB: $26 | 6,500 GB: $136 |
| Database disk (8 GB included, then $0.125 per GB) | 0.3 GB: $0 | 3 GB: $0 | 15 GB: $1 |
| Database size of server (the plan's $10 credit covers the smallest) | Micro: $0 | Small to Medium: $5 to $50 | Large: $100 |
| Downloads (250 GB included, then $0.09 per GB) | $0 | $0 | $0 |
| **Total** | **about $26** | **about $56 to $102** | **about $262** |

The server sizes are estimates. What was measured: on the Free plan's smallest server, a page of files took about 25 ms with 310,000 file rows loaded. Nobody has measured many people using it at once, which is what a bigger server is for.

## What is not in those numbers

- **A second copy of the files.** Supabase's database backups do not include the stored files, only their records. If a file is deleted from storage, a database restore does not bring it back. Docket guards against deletion (the recycle bin, holds and retention), but a real backup needs the files copied somewhere else, which roughly doubles the storage line. Copying files out to SharePoint or a file share (audit item ST1) would serve as that second copy.
- **Point-in-time recovery:** $100 a month for 7 days. Without it, Pro keeps a daily database backup for 7 days.
- **A test project.** The second project used for tests costs its own server ($10 a month on Pro, or free while it stays on the Free plan and under 500 MB).
- **Email.** Invitations and codes go through your own SMTP service.

## Cold storage

Supabase has one storage tier at about $21 per terabyte a month. It has no cheaper tier for files that are rarely opened. Moving closed engagements to cheaper storage would mean building the storage layer from the audit (ST7) and paying another provider.

At 5 million files the whole storage bill is about $136 a month, so the most that could be saved is a part of that. It becomes worth doing somewhere past 20 terabytes. Until then, leave everything in one place.

## Why move to Pro before real use

The Free plan is fine for building and testing. It is not fit for real documents:

- A Free project is paused after a week without use.
- It has no backups.
- It holds 1 GB of files and a 500 MB database.
- It cannot set the 14-day session limit on the server (audit item S6), which needs Pro.
- Uploads are capped at 50 MB a file. That matches Docket's own ceiling today, so it is the one limit that does not bite.
