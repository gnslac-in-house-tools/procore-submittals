# Procore Submittals

An Edge or Chrome favorite that downloads the pending submittals in your Procore account, each one as a single PDF, into one folder or into each project's own folder.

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
- Saves one PDF per submittal, named like `#102213-1 Revision 0 Wire Mesh Mock UP_GEN.pdf` (102213-1.0 in Procore). It contains, in this order:
  1. Procore's official Cover Sheet.
  2. The attached PDFs, in Procore's order.
  3. The images, one per page, at the most common page size of the attached PDFs, with the file name in small text.
- The same menu has "Name suffix": what goes at the end of the PDF name, `_GEN` by default. Change it or leave it empty for that session; it goes back to `_GEN` when Procore reloads. Folders and separate files do not get it.
- The arrow next to "Download" has two options, both on by default: "Combine into one PDF" and, only when that is on, "Add images to the PDF". Without images, they are saved next to the PDF. Without combining, the Cover Sheet and every attachment are saved as separate files.
- Adds a bookmark per file that says whose it is: the original or a reviewer's copy, with company and name.
- Saves files that cannot be merged (DWG, Excel, Word, ZIP, password-protected PDFs) next to the PDF. PDFs with embedded files are merged and also saved separately.
- If any attachment fails to download, it does not save the PDF, so an incomplete one never looks finished.
- The first time, it asks where to save, one question at a time, and remembers the answers in your browser:
  - **Each project's folder:** choose the folder that holds one Windows shortcut per project, named with the project code and SUB or SUBM, such as `ABC110 - SUBM`. The panel reads where each one points. Then choose a folder that contains all the destinations. Those paths are not part of this repository. Each submittal gets its own folder there, with the PDF inside. The panel warns if it is already there, or in a `COMPLETED` or `TBR` subfolder.
  - **One folder:** everything goes to the folder you choose.
- If a project has no shortcut, or its shortcut no longer works, the panel asks for its folder before downloading. You choose it once. It works for any project, whatever its name.
- "Change", at the top right, switches the destination, the shortcuts or the folders chosen by hand.
- Shows the submittals of the company that is open in Procore. To see another company's, open it, reload the page and click the favorite.
- With One folder, a combined PDF goes straight into it. Separate files, or the ones that do not fit in the PDF, go into a folder named like the submittal.
- Before downloading, it lists missing folders and submittals that are already there. By default it creates nothing and skips them. It never replaces a file: a second copy gets a number, such as `(2)`.
- Skips a submittal that is already complete.
- Compares the list with the tracking Excel file, if you connect it, and saves a CSV report.

Merging removes the validity of digital signatures. Their appearance stays, and the signed original is still in Procore.

## What it reads

It uses your own Procore session. It does not store passwords, and it never responds to or edits a submittal. Everything is a read, except one request that asks Procore to generate the Cover Sheet PDF, the same one as Export > Cover Sheet > PDF. On your computer it only reads the folder and the Excel file you choose. It sends nothing to other sites; only the tool's code comes from GitHub.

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
