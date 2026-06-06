# Media pipeline

WAPI runs a BullMQ-backed worker that transcodes audio, transcodes video, and generates thumbnails. The pipeline runs on inbound media automatically and on outbound media on demand.

System binaries are used — `ffmpeg` for audio/video, `sharp` for images. No bundled binaries; install them on the host (or use the Docker image which already has them).

## What runs and when

| Inbound type | Pipeline jobs |
|---|---|
| `IMAGE` | `THUMBNAIL` (sharp 320×320 webp, EXIF stripped) |
| `VIDEO` | `THUMBNAIL` (ffmpeg frame at 1s) + `TRANSCODE_VIDEO` (h264 + faststart) |
| `AUDIO` / `PTT` | `TRANSCODE_AUDIO` (opus 32 kbps mono) — skipped if already opus |
| `STICKER` | nothing |
| `DOCUMENT` | nothing |

Outbound: pass `?transcode=1` on `POST /v1/messages/media`. WAPI persists the raw bytes via `MediaService.put`, enqueues a sync transcode job, awaits up to `MEDIA_JOB_TIMEOUT_MS` (default 60s), and uses the transcoded bytes for the gateway send. On timeout/fail it falls back to the original — so a slow worker doesn't block sends.

## Codecs and flags

```
TRANSCODE_AUDIO  ffmpeg -i in -vn -c:a libopus -b:a 32k -ac 1 -application voip out.opus
TRANSCODE_VIDEO  ffmpeg -i in -c:v libx264 -preset veryfast -crf 28 -movflags +faststart \
                        -c:a aac -b:a 96k out.mp4
THUMBNAIL (img)  sharp -> resize 320x320 inside -> webp quality 80 (strip metadata)
THUMBNAIL (vid)  ffmpeg -ss 1 -i in -frames:v 1 -vf scale=320:-1 -f image2 out.jpg
```

Output bytes go through `IMediaStore.put` and become a new `mediaRef`. The `MediaJob` row gets `outputRef` and timing fields. For thumbnails, `Message.thumbnailUrl` is updated with a signed URL.

The original media is **always** preserved — pipeline outputs are sidecars, never replacements.

## Configuration

```bash
# .env
MEDIA_PIPELINE_ENABLED=true
MEDIA_PIPELINE_MAX_BYTES=52428800     # 50MB. Oversize: video thumb only, audio skipped.
MEDIA_JOB_TIMEOUT_MS=60000
MEDIA_WORKER_CONCURRENCY=2
WORKER_ROLE=all                       # api | media | all
FFMPEG_PATH=                          # auto-discover if blank
```

`WORKER_ROLE` controls which workloads this process runs. The Docker compose stack sets the api container to `all` and the worker container to `media` so the workers don't compete with API request handling.

Disk pressure pre-check: each job bails if the free space on `MEDIA_DIR` is less than 2× the input size. Failed-by-disk jobs are surfaced through `media.processed` with `error="DISK_LOW"`.

## Inspecting jobs

```bash
# single message: any pipeline outputs?
curl -s "$BASE/v1/messages/$WAID/thumbnail"   -H "Authorization: Bearer $KEY"
curl -s "$BASE/v1/messages/$WAID/transcoded"  -H "Authorization: Bearer $KEY"

# raw job row
curl -s "$BASE/v1/media-jobs/$JID" -H "Authorization: Bearer $KEY"
```

Both endpoints return a signed URL when ready, `404 NOT_FOUND` when the job hasn't completed yet, or `410 GONE` when the job failed terminally.

## Webhook event

```json
{
  "event": "media.processed",
  "sessionId": "clxxx...",
  "data": {
    "jobId": "med_...",
    "kind": "TRANSCODE_VIDEO",
    "sourceRef": "med_...",
    "outputRef": "med_...",
    "messageId": "msg_...",
    "durationMs": 4123,
    "status": "DONE"
  }
}
```

Listen if you need to push the transcoded URL into a downstream pipeline (object storage, CDN warmer, etc.).

## Failure handling

3 attempts with exponential backoff (1s, 5s, 25s). On final fail:

- `MediaJob.status = FAILED`, `errorMsg` populated.
- `media.processed` event fires with `status: "FAILED"`.
- Original media remains queryable as before.

The pipeline is best-effort — a failure does **not** affect the underlying message delivery (inbound or outbound).

## Outbound transcode flow

```mermaid
sequenceDiagram
  participant C as Client
  participant API as WAPI API
  participant Q as Redis (wapi-media)
  participant W as Media worker
  participant WA as WhatsApp Web

  C->>API: POST /messages/media?transcode=1 (base64 voice)
  API->>API: persist raw bytes (sourceRef)
  API->>Q: enqueue TRANSCODE_AUDIO
  Q->>W: pull job
  W->>W: ffmpeg → opus
  W->>API: put outputRef
  API->>WA: send opus bytes
  WA-->>API: ack
  API-->>C: 200 { id, waId, status }
```

If the worker doesn't finish within `MEDIA_JOB_TIMEOUT_MS`, the API uses the raw bytes and the job continues in the background. The `media.processed` webhook still fires when it's done.

## Operating notes

- **One worker, many sessions.** The worker is session-agnostic — concurrency is global.
- **Concurrency tuning.** Each ffmpeg job uses ~1 CPU core. Set `MEDIA_WORKER_CONCURRENCY` to `min(cores − 1, expected parallel jobs)`.
- **Memory.** sharp keeps decoded images in memory; large source images can spike RSS by 200-500 MB. Cap producer image sizes at the API layer.
- **GPU.** Not used. CPU encode only. The `veryfast` preset is the right tradeoff for chat-grade video — switching to `medium` or slower buys ~10% bitrate at 3-5× the CPU cost.

## Common issues

- **`MEDIA_PIPELINE_TIMEOUT`** on outbound — bump `MEDIA_JOB_TIMEOUT_MS` or scale workers.
- **`media-jobs/$JID` returns DISK_LOW** — `MEDIA_DIR` partition is full or close to it. Free space, then re-enqueue with `POST /v1/media-jobs/$JID/retry`.
- **Audio not transcoded** — input was already opus; WAPI skips redundant work. Check `MediaJob.errorMsg = "ALREADY_OPUS"`.
- **Big lag in inbound thumbnails** — worker is the bottleneck. Split `WORKER_ROLE=media` into its own process and raise concurrency.

## Where to next

- [Operations / Deployment](../operations/deployment.md) — running api and media workers in separate containers.
- [Operations / Scaling](../operations/scaling.md) — sizing the worker process.
- [`reference/env-vars.md`](../reference/env-vars.md) — full env list.
