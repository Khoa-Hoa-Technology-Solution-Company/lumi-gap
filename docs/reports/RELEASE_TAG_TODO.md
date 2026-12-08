# Places to update after creating the release tag

Repository: `https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap`
Planned tag: `release-1.0` (Report 2, section 9: set on the defence version).
Checked on 08/12/2026 on branch `docs/review2-cleanup` (commit d5cc3c7b plus the uncommitted Report 7 and slide 32 edits).

Tag created:

- Tag name: `release-1.0` (lightweight tag; the GitHub Release has the same name, is not a draft, and has an empty body)
- Commit on main: `d7850f2e` (Merge pull request #223, 08/12/2026 23:07 +07:00)
- Release published: 08/12/2026 23:21 +07:00 (16:21 UTC)
- Tag link: `https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/releases/tag/release-1.0`

## Status on 08/12/2026, after the tag

- Done: sections 1 and 2 below. R1, R2, R6 and R7 name the tag and commit d7850f2e. Every repository link now points to `/tree/release-1.0/`. The tag has the same 215 migrations as main 63a7ea51 and pubspec 1.0.0+1.
- Open: the APK is not attached to the release yet (0 assets); see section 5.
- Open: the tag does not contain the docs commits pushed after PR #222: ab2c9785, 3714d09d, da8516e4, cdd24aa4, and the tag update itself. The reports inside the tag are the d5cc3c7b versions: no RUN-21, still 164 of 173, no APK in R6, no tag text. To include them, merge `docs/review2-cleanup` into main and either accept that the tag holds older docs, or move the tag. Moving a published tag rewrites it for everyone who fetched it.

## 1. Text that says the tag "is not created yet" (must change)

| File | Line | Current text | Change to |
|---|---|---|---|
| `generator/build_r1.py` | 176 | `Git repository; tag release-1.0 is set on the defence version (not yet created on 08/12/2026); ...` | `... tag release-1.0 (commit ________, created __/12/2026); ...` |
| `generator/build_r2.py` | 209 | `Tags: review-2 marks the code used at Review 2 (commit 38bd8898). It is the only tag in the repository on 08/12/2026 ... Planned tags for later submissions: r5-submitted, release-1.0.` | Add `release-1.0` (commit, date). Decide whether `r5-submitted` is still planned or should be dropped. |
| `generator/build_r2.py` | 220 | Same sentence as R1 line 176 (deliverables table) | Same change as R1 |
| `generator/build_r2.py` | 71 | History row: `the release tag row says ... not yet created` | Add a new history row for the tag; leave the old row as history |
| `generator/build_r6.py` | 38 | `The release tag is not created yet; release-1.0 is planned for the defence version (Report 2, section 9). Until then every artefact refers to main 471cffb1.` | `Every artefact refers to tag release-1.0 (commit ________).` |
| `generator/build_r6.py` | 40 | Version column `release-1.0 (planned); now main 471cffb1` | `release-1.0 (commit ________)` |

## 2. Links that point to a branch (point them to the tag)

| File | Line | Current link | Change to |
|---|---|---|---|
| `generator/build_r1.py` | 45 | `REPO/tree/main/docs/reports` | `REPO/tree/release-1.0/docs/reports`. The docs live on `docs/review2-cleanup`, not on main: check that the tag commit actually contains them. |
| `generator/build_r6.py` | 43 | `REPO/tree/main/apps/ai-reviewer` | `REPO/tree/release-1.0/apps/ai-reviewer` |
| `generator/build_r6.py` | 44 | `REPO/tree/main/apps/backend/compiler` | `REPO/tree/release-1.0/apps/backend/compiler` |
| `generator/build_r6.py` | 45 | `REPO/tree/main/apps/flutter_mobile` | `REPO/tree/release-1.0/apps/flutter_mobile` |
| `generator/build_r6.py` | 46 | `REPO/tree/main/apps/backend/prisma` (`215 SQL migrations (main 63a7ea51)`) | Tag link; re-count migrations on the tag commit |
| `generator/build_r7.py` | 129, 130, 131 | `REPO/tree/docs/review2-cleanup/docs/testing` (evidence column for OBJ-02, OBJ-03, OBJ-04) | Tag link, if the tag contains `docs/testing`; otherwise keep the branch link |

## 3. Baseline constant (decide)

`BASE = "main 471cffb1"` in `build_r5.py` line 10 and `build_r6.py` line 9, and `BASE`/`BASE2` in `build_r4.py` lines 28-29. These mark the commit the reports were measured on. Change them only if you re-measure on the tag commit. Otherwise keep them, and add one sentence saying the tag contains the measured commit.

## 4. Slides (`presentation/LumiGap_Defence_Gap_Evidence_with_script.pptx`)

No slide mentions the tag or a repository link. Slides 21, 24, 27, 30, 36 (`main c7e109ae`), 37-45 (`main 8c530090`) and 32 (`main f6580fa7`) give the commit each figure was measured on. These are provenance and stay as they are. If you want the tag on a slide, the natural place is the footer of slide 32 or the closing slide.

## 5. Android APK (attach to the GitHub Release, do not commit it)

Measured on 08/12/2026 from `C:\Users\hoang\Downloads\app-release.apk` (aapt2 and apksigner from build-tools 37.0.0):

| Field | Value |
|---|---|
| Package / version | `com.lumigap.flutter_mobile` 1.0.0, versionCode 1 |
| SDK | min 24 (Android 7.0), target and compile 36 |
| ABIs | arm64-v8a, armeabi-v7a, x86_64 |
| API built in | `https://api.lumigap.io.vn/api/v1` (production) |
| Signature | V2, certificate `CN=Android Debug` (debug key) |
| Size / SHA-256 | 72,049,726 bytes / `9f13c18884b393b1344316ec9be2fbdbb6f64e8a89dd4669ad807ba83bb1b9ac` |

Steps when the tag exists:

1. Create the GitHub Release from tag `release-1.0` and attach the APK as an asset, for example under the name `LumiGap-1.0.0-android.apk`. Put the SHA-256 above in the release notes. The file is 72 MB, so keep it out of the repository.
2. If the APK is rebuilt before the tag, measure the new file again: `aapt2 dump badging <apk>`, `apksigner verify --print-certs <apk>`, `sha256sum <apk>`. Then update this table and `build_r6.py` line 45 (section 1, Mobile app row).
3. Optional: sign with a release key instead of the debug key. Then update the signature in R6 (section 1 and section 2.2 C).
4. After the release exists, add the release asset link to R6 section 1 (Mobile app row, link column) and rebuild R6 and then R7.

## 6. After editing

1. Rebuild in this order: R1, R2, R6, then R7 (R7 collects R1-R6): `python build_rN.py ../<Report file>.docx`.
2. In Word, update fields and the table of contents, then export the PDF.
3. Before rebuilding, search the generators again for leftovers: `grep -n "release-1.0\|/tree/main\|/tree/docs/review2-cleanup" build_r*.py`.
