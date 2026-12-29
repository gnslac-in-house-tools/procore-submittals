# Procore Submittals

An Edge or Chrome favorite that downloads the pending submittals in your Procore account, each one as a single PDF, into `folder\project\#number title`.

**Install:** https://gnslac-in-house-tools.github.io/procore-submittals/

## Install

1. Show the favorites bar with `Ctrl + Shift + B`.
2. Drag the "Procore Submittals" button from the page to the bar.
3. Open Procore, log in and click the favorite.

### With the logo, in Edge

A dragged favorite shows a gray globe, because browsers take the icon from a site and this favorite is code. To get the logo:

1. Download [submittals-favorito.html](https://gnslac-in-house-tools.github.io/procore-submittals/submittals-favorito.html) from the page.
2. In Edge, press `Ctrl + Shift + O`, open the "…" menu and choose "Import favorites".
3. Choose HTML file and select the one you downloaded.
4. If you had already dragged the button, delete the one with the globe.

Both work the same way and update themselves. Chrome can import the file too, but without the logo.

## What it does

- Lists the submittals in "My Open Items", with a project filter and search by project, number or title.
- "Waiting on" switches from your pending submittals to those of one or more people in your company, or the whole company. It only covers the projects the signed-in account can see.
- If the submittal open on the page is not in your list, it adds it, shows who has the turn and lets you download it.
- Saves one PDF per submittal, named like `#102213-1.0 Wire Mesh Mock UP.pdf`. It contains, in this order:
  1. Procore's official Cover Sheet.
  2. The attached PDFs, in Procore's order.
  3. The images, one per page, at the most common page size of the attached PDFs, with the file name in small text.
- The arrow next to "Download" has two options, both on by default: "Combine into one PDF" and, only when that is on, "Add images to the PDF". Without images, they are saved next to the PDF. Without combining, the Cover Sheet and every attachment are saved as separate files.
- Adds a bookmark per file that says whose it is: the original or a reviewer's copy, with company and name.
- Saves files that cannot be merged (DWG, Excel, Word, ZIP, password-protected PDFs) next to the PDF. PDFs with embedded files are merged and also saved separately.
- If any attachment fails to download, it does not save the PDF, so an incomplete one never looks finished.
- Skips a submittal that is already complete, and downloads it again if its attachments changed. It never replaces a PDF that someone edited.
- Saves a CSV report.

Merging removes the validity of digital signatures. Their appearance stays, and the signed original is still in Procore.

## What it reads

It uses your own Procore session. It does not store passwords, and it never responds to or edits a submittal. Everything is a read, except one request that asks Procore to generate the Cover Sheet PDF, the same one as Export > Cover Sheet > PDF. On your computer it only reads the folder you choose. It sends nothing to other sites; only the tool's code comes from GitHub.

It uses the same requests as the Procore page. If Procore changes them, the code needs an update.

## Publish

Push to `main`. GitHub runs the tests and, if they pass, publishes the page and the panel and records the next version in [Releases](https://github.com/gnslac-in-house-tools/procore-submittals/releases) (v1.1, v1.2…). If a test fails, nothing is published.

The favorite downloads the panel on every click, so nobody has to install it again. The "fixed version" on the page is the backup. Its panel does not update, but it still loads the PDF library from the site.

To move to version 2, create the tag `v2.0` on the last published commit; the next push will be v2.1.

## Development

```bash
node --test test/*.cjs   # tests
node build.mjs           # creates dist/ (page, panel and PDF library)
```

- `src/panel.js`: the panel.
- `src/cargador.js`: the favorite. If it changes, people who already have it keep the old one until they drag it again.
- `src/instalar.html`: the install page. It also creates `submittals-favorito.html`, which Edge imports to give the favorite an icon.
- `src/recursos/pdf-lib-1.17.1.min.js`: [pdf-lib](https://pdf-lib.js.org) (MIT), used to merge the PDFs. The panel loads it on the first download.
