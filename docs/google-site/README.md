# The Google Site landing page

The owner's class link opens **https://sites.google.com/docchula.com/knowsis**, a Google Site that sends students to Knowsis Studio at `https://knowsis.vercel.app/#/`. This folder holds the page's source, so it can be changed without reading it back out of the Sites editor.

## How the site is built

- The site has one visible page, **Knowsis**, of the type "Full page embed". It is the homepage. A full page embed fills the whole window under the site's own bar; an ordinary embed block sits in a narrow centre column and looks like a small box.
- Its embed code is [knowsis.html](knowsis.html), pasted whole.
- An older page, **Home**, holds the first draft. It is hidden from the navigation, not deleted.
- Published 10 Dec 2026 at the address `knowsis` under the docchula.com domain. "Who can view": Anyone. Search engines may list it.

## Why a button and not a redirect

Google Sites runs every embed in a sandbox without `allow-top-navigation`, so a page inside it cannot move the window to another address. The page has one large button, "Open Knowsis Studio", which opens the Studio in a new tab (`target="_blank"`, which the sandbox allows).

## To change the page

1. Edit [knowsis.html](knowsis.html) and check it in a browser at desktop width and at 390 px. The headline is the owner's own Thai line; keep its wording unless the owner changes it.
2. Open the site in the Sites editor (the owner's account, or one with edit access), go to the **Knowsis** page, select the embed, press the pencil, and replace the code with the whole file.
3. Press Next, then Save. Check Preview at phone and desktop size, then press **Publish**. Publishing changes a public page, so ask the owner first.
