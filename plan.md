Windows 2000 desktop: functionality and polish

Current architecture (baseline)





Shell: [index.html](c:/Users/Ematt/Documents/website/index.html) hosts the desktop, IE window (#window1), taskbar, and Start menu. Main logic lives in [script.js](c:/Users/Ematt/Documents/website/script.js).



Unified Explorer: openExplorerWindow / createWindowWithIframe open [desktop.html](c:/Users/Ematt/Documents/website/desktop.html), [mydocuments.html](c:/Users/Ematt/Documents/website/mydocuments.html), [mynetwork.html](c:/Users/Ematt/Documents/website/mynetwork.html), [recyclebin.html](c:/Users/Ematt/Documents/website/recyclebin.html), and [mycomputer.html](c:/Users/Ematt/Documents/website/mycomputer.html) inside iframe windows.

flowchart LR
  indexHtml[index.html shell]
  scriptJs[script.js]
  explorerIframe[Explorer iframes]
  indexHtml --> scriptJs
  scriptJs --> explorerIframe



Critical window-management bugs (must fix first)

These explain “weird” focus, stacking, and dragging after opening Notepad/My Documents/etc.





Stale window list: At load, const windows = document.querySelectorAll('.window') freezes only the windows that existed at parse time. Windows created later via createWindowWithIframe/setupWindowEvents are never deactivated in makeWindowActive, because it still iterates the old NodeList ([script.js](c:/Users/Ematt/Documents/website/script.js) ~189–205). Fix: always query live nodes, e.g. document.querySelectorAll('.window'), inside makeWindowActive (and anywhere else that assumes “all windows”).



Shared drag offsets: Globals xOffset, yOffset, and the dragEnd bookkeeping (initialX = currentX) mean dragging window B after window A can jump or use wrong coordinates (dragStart / drag / dragEnd). Fix: derive position only from the dragged element (parseFloat(win.style.left), parseFloat(win.style.top)) plus movement deltas per mousemove, or store offsets on the element/dataset. Remove reliance on globals for multi-window correctness.



Maximized state detection: Maximizing compares win.style.width === '100%'. Inline styles often normalize (100.0%, computed px), which can strand a window in a broken state. Fix: toggle a dedicated class or data-maximized="true" on the window and branch on that for drag/resize disables and restore sizing.



openInternetExplorerWindow: Today it only restores #window1 when it exists; if the IE window were ever removed from the DOM, reopening would no-op (~440–455). MVP fix: if missing, recreate the IE window markup (same structure as index.html) via insertAdjacentHTML + setupWindowEvents, same as other dynamic windows—keeps desktop icons reliable.

Optional small consistency pass: unify IE “home” URL (http://ematth.dev/... vs https://ematth.dev/...) in [script.js](c:/Users/Ematt/Documents/website/script.js) (~709–712) with the iframe’s initial src in [index.html](c:/Users/Ematt/Documents/website/index.html).



Dead clicks and stubs (your “buttons going nowhere”)

Start menu ([index.html](c:/Users/Ematt/Documents/website/index.html) + [script.js](c:/Users/Ematt/Documents/website/script.js))

handleStartMenuAction uses alert() for Programs, Settings, Search, Help, Run, and a weak Shut Down (~633–661). Per your choice (MVP dialogs):







Action



MVP behavior





Programs



Toggle a Win2000-styled flyout anchored to the menu item with entries that call existing APIs: Internet Explorer (openInternetExplorerWindow), Notepad (openWelcomeTxt), Explorer targets (openExplorerWindow / openIconWindow), plus TextGame and Space Cadet Pinball (see New desktop and Programs applications).





Documents



Keep current behavior (simulate double-click My Documents); verify it still works after window-manager fixes.





Settings



Modal dialog with a few toggles stored in localStorage (e.g. classic vs high-contrast-teal accent, optional reduced motion)—applied via CSS variables on .desktop / .taskbar only. Avoid building a full Control Panel.





Search



Small dialog with a filter box that searches static labels: desktop icon names + known document titles from [documents/structure.json](c:/Users/Ematt/Documents/website/documents/structure.json) (fetch once). Selecting a result calls the same open helpers as double-clicks.





Help



Modal with short “About this desktop” text + keyboard hints; optional link to open IE to ematth.dev help/about.





Run



Dialog with text field + OK/Cancel: if input looks like http(s)://, window.open; if it matches a known route (mydocuments.html, etc.), call openExplorerWindow; else show a concise error—classic Win2000 Run behavior without a real shell.





Shut Down



Replace confirm/alert with a Win2000 Shut Down dialog (Shut down / Restart / Cancel). Shut down: overlay black screen + line of text (“It is now safe…”) or fade body; Restart: location.reload().

Implementation detail: add hidden markup in index.html for overlays (start-submenu, modal root) + CSS in [style.css](c:/Users/Ematt/Documents/website/style.css) using existing #D4D0C8 / inset-outset borders so it matches the rest of the UI.

Menu bars (File / Edit / View …)

All explorer/IE windows render .menu-item spans with no behavior. MVP: only implement high-value items without building full MDI:





File → Close: closes current shell window (display:none + taskbar sync), implemented in parent script.js by exposing something like window.closeActiveWindow() or posting postMessage from iframe—simplest is parent-only menus for iframe windows unless you duplicate minimal menu JS in each iframe. Recommendation: parent: for dynamically created iframe windows, attach menu handlers after createWindowWithIframe; for the static IE window, bind in the same block as existing IE toolbar code.

Explorer toolbars (Back / Forward / Up / Address)





[desktop.html](c:/Users/Ematt/Documents/website/desktop.html): Sidebar correctly calls openExplorerWindow; Desktop sidebar selection does nothing (no handler for data-folder="desktop"). Toolbar Back/Forward/Address do nothing. MVP: selecting Desktop updates the icon grid state only or no-op with correct selection highlight; wire Address <select> to jump to the same destinations as sidebar clicks.



[mydocuments.html](c:/Users/Ematt/Documents/website/mydocuments.html): Up works; Back/Forward do not. MVP: maintain pathHistory / forwardStack arrays around currentPath and displayCurrentFolder() so Back/Forward navigate folder depth inside My Documents.

Address bar mismatch ([mydocuments.html](c:/Users/Ematt/Documents/website/mydocuments.html))

updateAddressBar() sets addressDropdown.value to strings like My Documents\Photos, but <option> values are only “My Documents”, “Desktop”, “My Computer”—so the control cannot display the path correctly. MVP: replace the faux <select> with a read-only text field (Explorer-like) showing the path string, or dynamically rebuild <option> list for each segment—readonly text is faster and clearer.



New desktop and Programs applications

Add two shortcuts in both places: the main desktop in [index.html](c:/Users/Ematt/Documents/website/index.html) (with icons under ICON2/ where applicable) and the Programs flyout once that UI exists.

TextGame





Behavior: Navigate to [https://ematth.dev/textgame](https://ematth.dev/textgame) when the user opens the shortcut (double-click desktop icon or chooses it under Programs).



Implementation: window.location.href = 'https://ematth.dev/textgame' leaves the Win2000 shell (true “redirect”). If you prefer keeping the desktop open in another tab, use window.open(url, '_blank') instead—same handler, one-line swap.



openIconWindow: Extend the switch in [script.js](c:/Users/Ematt/Documents/website/script.js) with new data-icon values (e.g. textgame, pinball) alongside existing computer, ie, etc.

Space Cadet Pinball





MVP: Show a Win2000-styled message box (“Coming Soon!”) consistent with other MVP dialogs—not a bare alert(), so it matches the shell.



Later: Replace the handler with createWindowWithIframe(...) pointing at your self-hosted build when you have a properly sourced artifact (Pinball is Microsoft proprietary; typical web ports use clean-room or open engines—keep licensing in mind before embedding).

Explorer desktop mirror ([desktop.html](c:/Users/Ematt/Documents/website/desktop.html))

The in-shell “Desktop” explorer view lists icons in an iframe; add the same two items there with matching data-icon values so behavior stays consistent when users browse Desktop inside Explorer.



Broken or inconsistent content





Missing file: [mydocuments.html](c:/Users/Ematt/Documents/website/mydocuments.html) references documents/about-me.html, which does not exist. MVP: add [documents/about-me.html](c:/Users/Ematt/Documents/website/documents/about-me.html) as a thin wrapper (iframe-friendly) that mirrors or links to [ematth.dev/about.html](c:/Users/Ematt/Documents/website/ematth.dev/about.html), or point documentSrc directly at ematth.dev/about.html if same-origin rules are acceptable on your host (often cross-origin in dev—wrapper under /documents/ is safer for a local iframe).



documents/structure.json vs static HTML: On successful fetch, displayCurrentFolder() replaces the entire file list. Hard-coded rows in mydocuments.html (Resume, About Me, Example, etc.) vanish; only what’s in JSON remains. MVP: merge desired files into [documents/structure.json](c:/Users/Ematt/Documents/website/documents/structure.json) (e.g. portfolio PDF link, About Me, example doc) so behavior matches what the UI promises.



Orphan / duplicate UI





[index.html](c:/Users/Ematt/Documents/website/index.html) includes #window2 “My Computer” (display:none) while real My Computer uses the iframe explorer. MVP: remove #window2 or repurpose it—removal reduces confusion and avoids duplicate window IDs if ever shown.



Suggested implementation order





Fix window list + drag state + maximize flag + IE reopen in [script.js](c:/Users/Ematt/Documents/website/script.js).



Start menu MVP (Programs flyout, Run, Search, Settings, Help, Shut Down) in index.html + style.css + script.js, including TextGame and Space Cadet Pinball in Programs.



Add desktop icons + openIconWindow cases for TextGame (redirect) and Pinball (Coming Soon dialog); mirror icons in desktop.html for the Explorer Desktop view.



Explorer: Desktop sidebar/toolbar; My Documents Back/Forward + address readonly path; optional light File → Close on shell windows.



Content: about-me + align structure.json with intended files; remove dead #window2 if desired.



Out of scope for this MVP (can follow later)





Full Programs cascading tree beyond a handful of entries.



Real Web-style Search indexing sitewide.



Context menus on desktop icons and taskbar (nice Win2000 touch but large).



Embedded Space Cadet Pinball in an iframe window (blocked until you have a legitimate build/source strategy and assets).

