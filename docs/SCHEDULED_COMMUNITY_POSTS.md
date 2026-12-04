# Scheduled AI community posts

Admins can schedule posts that the AI writes and publishes on the forum at chosen times. Each post sums up recent news with an illustration.

UI: **Admin → Lịch đăng bài AI / Scheduled AI posts** (`/admin/community-posts`).

## What a schedule holds

| Field | Meaning |
|---|---|
| Times, days, timezone | Up to 12 `HH:mm` slots on the chosen weekdays, in an IANA timezone (default `Asia/Ho_Chi_Minh`) |
| Category, research community | Where the post goes: a forum category, and optionally a research community |
| Topics | Search terms. When empty, the community's research topics or field are used |
| Sources | LumiGap data (recent papers and research gaps), admin-entered HTTPS RSS/Atom feeds, or both |
| Illustration | Whether to generate an image with `GEMINI_IMAGE_MODEL` |
| Language, notes | Post language (`vi` / `en`) and extra writing instructions for the AI |

Posts are published by the admin who created the schedule, as a `DISCUSSION` post. Each post ends with a numbered source list and a note saying the AI wrote it.

## How a run works

1. The `community-summary` worker queues a `tick` job on the `community-posts` queue every 60 s.
2. Each tick finds due schedules. It claims each slot with a compare-and-set on `next_run_at`, so a slot runs only once even with several workers.
3. If a slot is more than 30 minutes late, for example because the worker was down, it is recorded as `SKIPPED` and not posted.
4. A run collects sources:
   - papers created or published in the last 21 days, matched by full-text search;
   - research gaps from the last 21 days;
   - RSS items from the last 3 days.
   Sources used by the last 30 published posts are excluded, at most 12 sources are kept, and a run with fewer than 2 sources is `SKIPPED`.
5. The LLM writes `{title, body, imagePrompt, tags}` through `cachedGenerateJSON` (task `community-post`). Feed text is treated as untrusted data in the prompt.
6. The image is stored in the `community_post_images` table and served publicly at `GET /api/v1/community-post-images/:id`. It is also uploaded to Cloudinary when Cloudinary is configured. If image generation fails, the post is still published and the run notes the failure.
7. Runs have `attempts: 1`, so a failure never double-posts. Admins can press **Đăng ngay / Post now** to run a schedule at once. This is refused while a run is still queued or running.

The worker uses the platform AI key, not a user's personal AI connection.

## RSS safety

Feeds must be HTTPS and resolve to public IP addresses. The resolved address is pinned for the request. Limits:

- at most 2 redirects;
- 2 MB per response;
- 12 s timeout;
- 10 feeds per schedule.

Only `http(s)` links from feed items are kept.

## Operations

- Migration: `20261204090000_community_post_schedules` (tables `community_post_schedules`, `community_post_runs`, `community_post_images`).
- Worker: `pnpm --filter backend worker:community-summary` (Docker service `worker-community-summary`) must be running for schedules to fire.
- Env: `GEMINI_IMAGE_MODEL` (default `gemini-2.5-flash-image`). Image models may not be available on every key or free tier. When generation fails, posts go out without an image.
- Queue status: Admin → Pipeline shows the "Scheduled Community Posts" queue.
