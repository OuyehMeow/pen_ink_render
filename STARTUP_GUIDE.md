# Startup & NAS Migration Guide — Engraving Plotter Studio

## 1. Docker Compose / Home NAS Quickstart (Synology / TrueNAS / Unraid / Linux)

```bash
cp .env.example .env
# Edit HOST_DATA_DIR in .env to point to your NAS shared folder
docker compose up -d --build
```

- Open in browser: `http://<NAS-IP>:8000`
- Healthcheck endpoint: `http://<NAS-IP>:8000/api/health`
- Exported SVGs saved via **"保存 SVG 到 NAS / 本地目录"** land in `${HOST_DATA_DIR}/exports/`.

## 2. Local Quickstart (Without Docker, Zero Dependencies)

Requires **Node.js 22+**:

```bash
ENGRAVING_DATA_DIR=~/pen_ink_references PORT=8000 node server/server.mjs
```

Then visit `http://localhost:8000` in your browser. All engraving computation runs locally in a browser Web Worker—no internet connection or external CDNs are required.

## 3. CLI Batch Tool (Optional)

To batch-generate all 4 workflows directly from the command line:

```bash
python3 src/engraving_lab/run_engraving_job.py \
  --input /path/to/photo.jpg \
  --out-dir /path/to/output_folder \
  --subject-width-mm 108 \
  --auto-crop
```

## 4. Backup & Migration

Because this project follows **"Method in the Cloud, Data at Local"**, all user uploads and exported SVGs stay strictly inside `HOST_DATA_DIR`. To migrate to another NAS or machine:
1. Pull the Git repo on the new host.
2. Copy your external `HOST_DATA_DIR` directory.
3. Point `.env` to the copied folder and run `docker compose up -d --build`.
