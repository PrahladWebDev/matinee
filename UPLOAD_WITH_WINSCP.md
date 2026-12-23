# Upload videos to Matinee with WinSCP
### Pick a folder on your PC → drop it into a folder on the server → it appears on the site

Use this for anything bigger than a few files. It's faster than uploading in the browser, it can resume after a power cut, and it can run in the background.

**How it fits together:** the server keeps your videos in `/var/media/matinee/`. Every folder inside it becomes a folder on the website. Copy files in, and about a minute after each copy finishes the video appears on the site. No script and no Scan click needed.

```
/var/media/matinee/
├── Meal Time/                 → folder "Meal Time" on the site
│   └── Zamaana/               → sub-folder "Zamaana"
│       ├── Bijli Gul.mp4      → video "Bijli Gul"
│       └── ...
└── Friends/
    ├── Season 1/
    └── Season 2/
```

---

## One-time: save your server login in WinSCP

1. Open WinSCP. On the login screen fill in:
   - **File protocol:** SFTP
   - **Host name:** `50.6.44.245`
   - **Port number:** `22`
   - **User name:** `prahlad`
   - **Password:** your server password
2. Click **Save**, give it a name like `Matinee VPS`, and click OK.
3. From now on, just double-click `Matinee VPS` to connect.

You'll see two panels: **left = your PC, right = the server.**

---

## Every time you add videos

### Step 1 — Choose the folder on your PC (left panel)
- Use the drive dropdown at the top-left of the left panel to pick a drive (for example `F:`).
- Double-click through to the folder that has your videos.
- Or press `Ctrl+O` in the left panel and type the path, for example `F:\prahlad`.

### Step 2 — Choose the destination on the server (right panel)
- Click once in the right panel, press `Ctrl+O`, type the path, and press Enter. For example:
  ```
  /var/media/matinee/Meal Time/Zamaana
  ```
- **The folder doesn't exist yet?** Go one level up, press **F7** (New Directory), type the name, and press Enter. Then open it. You can create the folder here or in **Admin → Folders**. Both work.

**Rules for folder names:**
- Use plain names, like `Friends`, `Season 1`, `Zamaana`.
- Avoid `/ \ : * ? " < > |` in names.
- Names are case-sensitive on the server, so `Friends` and `friends` are two different folders.

### Step 3 — Copy
- **A few files:** click them in the left panel (hold `Ctrl` to pick several, or `Ctrl+A` for all) and press **F5**.
- **A whole folder with sub-folders** (for example a series with `Season 1`, `Season 2`): drag the folder from the left panel into the right panel. The sub-folders are copied too, and become sub-folders on the site.
- In the dialog, tick **Transfer in background (add to transfer queue)** so you can keep using WinSCP, then click **OK**.

### Step 4 — Wait until the queue is empty
Watch the **Queue** panel at the bottom of WinSCP. It shows percentage, speed and time left.
- Keep the PC on and connected. Turn off sleep in Windows while it runs.
- Files that are still being copied are not shown. Leave WinSCP's *transfer resume* setting on (the default): unfinished files then end in `.filepart`, which Matinee waits for.
- Interrupted (shutdown, internet drop)? Reconnect, select all again, press F5, and choose **Skip** (or **Resume**) for files already there. Nothing needs to be deleted.

### Step 5 — Check that everything arrived (optional but quick)
Over SSH on the server:
```bash
ls "/var/media/matinee/Meal Time/Zamaana" | wc -l       # number of files
du -sh "/var/media/matinee/Meal Time/Zamaana"           # total size
```
Compare with the count and size on your PC.

### That's it: the server does the rest
1. About a minute after a file is complete, it appears on the site in the matching folder.
2. Its thumbnail follows.
3. Files a browser cannot play well (MKV, AVI, HEVC, AC3/DTS sound, a slow-start MP4) are fixed in the background, one at a time. All audio languages and subtitles are kept, and the original is only deleted after the new file was checked. The video keeps its title and share link.

MKV files with H.264 video take a minute or so. **HEVC (x265) has to be re-encoded, which can take hours per film on a VPS.** Until then such a video is listed but may not play in every browser.

**Admin → Scan** shows what is still being copied or converted. To switch this off, set `AUTO_IMPORT=false` or `AUTO_OPTIMIZE=false` in `server/.env` and restart.

**Videos that were already on the site** are not converted by themselves. To check them all once, run this inside `tmux`:
```bash
cd /var/www/projects/matinee
bash deploy/optimize.sh "/var/media/matinee"
```

---

## Tips

**Playing order.** Episodes are sorted by title with numbers read as numbers, so `Ep 2` comes before `Ep 10`. To control the order, name files `01 - Pilot.mp4`, `02 - Second.mp4`, and so on. You can also rename a title later in **Admin → Manage videos** (the file itself is unchanged).

**Titles.** A video's title is its file name without `.mp4`. Rename files before copying if you want nicer titles. On the home page and folder pages, resolution tags like `(720P_HD)` are hidden automatically.

**Supported files:** `.mp4`, `.m4v`, `.webm`, `.mkv`, `.mov`. MP4 (H.264 + AAC) is the safest for browsers.

**Moving a video to another folder.** Use **Admin → Manage videos → Move to…**. This moves the real file on the server. Its subtitle files move along. If you move files in WinSCP instead, the video counts as a new one and loses its share link.

**Deleting.**
- In **Admin**, **Delete** removes the video and its file.
- If you delete files in WinSCP instead, click **Admin → Scan → Scan now** afterwards and the site removes those entries. If more than half of the library is missing, it asks first.

**Disk space.** Check how much room is left before a big copy:
```bash
df -h /var
```
Keep 10 GB or more free.

**Your originals.** The files on your PC are untouched. Keep them until you've confirmed playback works.

---

## If something goes wrong

| Problem | Fix |
|---|---|
| Videos don't show on the site | Wait a minute, then look at **Admin → Scan**. Also check that they're inside `/var/media/matinee/...`, not your home folder `/home/prahlad/`. |
| Scan says `Added 0 videos` | The queue is probably not finished, the files are in the wrong folder, or the extension isn't supported. |
| Video is listed but says "This file won't play in your browser" | It may still be waiting for conversion: see **Admin → Scan**. For older videos run `deploy/optimize.sh` on the folder. |
| Plays but is slow to start or seek | Run `deploy/optimize.sh` on the folder. |
| No thumbnails | Wait a few minutes after the scan. If still missing, run `ffmpeg -version` on the server. Then click **Scan now** again, which retries missing thumbnails. |
| Wrong folder name on the site | In **Admin → Folders → Rename**. This renames the display name only. |
| WinSCP says "Permission denied" | You're probably in the wrong server folder. Go to `/var/media/matinee/` and try again. |
| File transfer failed on one file | WinSCP shows the file name. Right-click it in the queue and **Retry**, or repeat the copy and choose **Skip** for the rest. |

---

## 30-second version

1. Open WinSCP and connect to `Matinee VPS`.
2. Left: your videos folder. Right: `/var/media/matinee/<Folder>/`.
3. Drag the files or folder across, in background mode.
4. Wait until the queue is empty.
5. Done. The videos appear on the site by themselves.
