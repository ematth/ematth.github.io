// Clock functionality
function updateClock() {
    const now = new Date();
    let hours = now.getHours();
    const minutes = now.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    
    hours = hours % 12;
    hours = hours ? hours : 12; // 0 should be 12
    const minutesStr = minutes < 10 ? '0' + minutes : minutes;
    
    const timeString = hours + ':' + minutesStr + ' ' + ampm;
    document.getElementById('clock').textContent = timeString;
}

updateClock();
setInterval(updateClock, 1000);

// Window dragging and resizing functionality
let activeWindow = null;
let isDragging = false;
let isResizing = false;
let resizeDirection = null;
let dragStartX = 0;
let dragStartY = 0;
let dragStartLeft = 0;
let dragStartTop = 0;
let initialWidth;
let initialHeight;

function getAllWindows() {
    return document.querySelectorAll('.window');
}

function isMaximized(win) {
    return win.dataset.maximized === 'true';
}

// Attach handlers to the static windows already in DOM
getAllWindows().forEach(win => setupWindowEvents(win));

function dragStart(e) {
    if (e.target.classList.contains('title-bar-button')) {
        return;
    }

    const win = e.target.closest('.window');
    if (!win || isMaximized(win)) {
        return;
    }

    activeWindow = win;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartLeft = parseInt(win.style.left) || 0;
    dragStartTop = parseInt(win.style.top) || 0;

    isDragging = true;
}

document.addEventListener('mousemove', drag);
document.addEventListener('mouseup', dragEnd);

function drag(e) {
    if (isDragging && activeWindow) {
        e.preventDefault();
        activeWindow.style.left = (dragStartLeft + e.clientX - dragStartX) + 'px';
        activeWindow.style.top = (dragStartTop + e.clientY - dragStartY) + 'px';
    }

    if (isResizing && activeWindow) {
        e.preventDefault();

        const deltaX = e.clientX - dragStartX;
        const deltaY = e.clientY - dragStartY;

        if (resizeDirection === 'right' || resizeDirection === 'corner') {
            const newWidth = initialWidth + deltaX;
            if (newWidth >= 200) {
                activeWindow.style.width = newWidth + 'px';
            }
        }

        if (resizeDirection === 'left') {
            const newWidth = initialWidth - deltaX;
            if (newWidth >= 200) {
                activeWindow.style.width = newWidth + 'px';
                activeWindow.style.left = (parseInt(activeWindow.dataset.initialLeft) + deltaX) + 'px';
            }
        }

        if (resizeDirection === 'bottom' || resizeDirection === 'corner') {
            const newHeight = initialHeight + deltaY;
            if (newHeight >= 100) {
                activeWindow.style.height = newHeight + 'px';
            }
        }

        if (resizeDirection === 'top') {
            const newHeight = initialHeight - deltaY;
            if (newHeight >= 100) {
                activeWindow.style.height = newHeight + 'px';
                activeWindow.style.top = (parseInt(activeWindow.dataset.initialTop) + deltaY) + 'px';
            }
        }
    }
}

function dragEnd(e) {
    isDragging = false;
    isResizing = false;
    resizeDirection = null;
}

function makeWindowActive(win) {
    const all = getAllWindows();
    all.forEach(w => w.classList.remove('active'));
    win.classList.add('active');

    let maxZ = 0;
    all.forEach(w => {
        const z = parseInt(window.getComputedStyle(w).zIndex) || 0;
        if (z > maxZ) maxZ = z;
    });
    win.style.zIndex = maxZ + 1;

    updateTaskbar();
}

// Add resize handles to a window
function addResizeHandles(win) {
    // Check if handles already exist
    if (win.querySelector('.resize-handle')) {
        return;
    }
    
    // Left edge
    const leftHandle = document.createElement('div');
    leftHandle.className = 'resize-handle left';
    leftHandle.addEventListener('mousedown', (e) => resizeStart(e, win, 'left'));
    win.appendChild(leftHandle);
    
    // Right edge
    const rightHandle = document.createElement('div');
    rightHandle.className = 'resize-handle right';
    rightHandle.addEventListener('mousedown', (e) => resizeStart(e, win, 'right'));
    win.appendChild(rightHandle);
    
    // Top edge
    const topHandle = document.createElement('div');
    topHandle.className = 'resize-handle top';
    topHandle.addEventListener('mousedown', (e) => resizeStart(e, win, 'top'));
    win.appendChild(topHandle);
    
    // Bottom edge
    const bottomHandle = document.createElement('div');
    bottomHandle.className = 'resize-handle bottom';
    bottomHandle.addEventListener('mousedown', (e) => resizeStart(e, win, 'bottom'));
    win.appendChild(bottomHandle);
    
    // Corner
    const cornerHandle = document.createElement('div');
    cornerHandle.className = 'resize-handle corner';
    cornerHandle.addEventListener('mousedown', (e) => resizeStart(e, win, 'corner'));
    win.appendChild(cornerHandle);
}

// Start resizing
function resizeStart(e, win, direction) {
    e.stopPropagation();
    e.preventDefault();

    if (isMaximized(win)) {
        return;
    }

    activeWindow = win;
    isResizing = true;
    resizeDirection = direction;

    dragStartX = e.clientX;
    dragStartY = e.clientY;
    initialWidth = win.offsetWidth;
    initialHeight = win.offsetHeight;

    win.dataset.initialLeft = parseInt(win.style.left) || 0;
    win.dataset.initialTop = parseInt(win.style.top) || 0;

    makeWindowActive(win);
}

// Desktop icon functionality
const desktopIcons = document.querySelectorAll('.desktop-icon');

desktopIcons.forEach(icon => {
    let clickCount = 0;
    let clickTimer = null;
    
    icon.addEventListener('click', (e) => {
        clickCount++;
        
        if (clickCount === 1) {
            clickTimer = setTimeout(() => {
                // Single click - select icon
                desktopIcons.forEach(i => i.classList.remove('selected'));
                icon.classList.add('selected');
                clickCount = 0;
            }, 300);
        } else if (clickCount === 2) {
            // Double click - open window
            clearTimeout(clickTimer);
            clickCount = 0;
            
            const iconType = icon.dataset.icon;
            openIconWindow(iconType);
        }
    });
});

// Function to open windows based on icon type
function openIconWindow(iconType) {
    switch(iconType) {
        case 'computer':
            openMyComputerWindow();
            break;
        case 'documents':
            openMyDocumentsWindow();
            break;
        case 'network':
            openNetworkWindow();
            break;
        case 'recycle':
            openRecycleBinWindow();
            break;
        case 'ie':
            openInternetExplorerWindow();
            break;
        case 'normal-view':
            window.location.href = '/';
            break;
        case 'textgame':
            window.location.href = 'https://ematth.dev/textgame';
            break;
        case 'pinball':
            showMessageBox('Space Cadet Pinball', 'Coming Soon!');
            break;
    }
}

// Unified Explorer window for My Documents, My Network Places, Recycle Bin, and My Computer
window.openExplorerWindow = function(location, title, src) {
    const windowId = 'window-explorer';
    const existingWindow = document.getElementById(windowId);
    
    if (existingWindow) {
        // Window exists - navigate to new location
        existingWindow.style.display = 'flex';
        makeWindowActive(existingWindow);
        
        // Update title
        const titleBar = existingWindow.querySelector('.title-bar-text');
        if (titleBar) {
            titleBar.textContent = title;
        }
        
        // Navigate iframe to new location
        const iframe = existingWindow.querySelector('iframe');
        if (iframe) {
            iframe.src = src + '?t=' + Date.now();
        }
        
        updateTaskbar();
        return;
    }
    
    // Create new window
    createWindowWithIframe(windowId, title, src, 220, 140);
}

function openMyComputerWindow() {
    openExplorerWindow('my-computer', 'My Computer', 'mycomputer.html');
}

window.openWelcomeTxt = function() {
    createWindowWithIframe('window-welcome-txt', 'Welcome.txt - Notepad', 'documents/welcome-txt.html', 240, 160);
}

// Generic function to open any HTML document
window.openHTMLDocument = function(id, title, src, left, top) {
    // Check if src is an external URL (http:// or https://)
    if (src.startsWith('http://') || src.startsWith('https://')) {
        // Open external links in a new tab
        window.open(src, '_blank');
    } else {
        // Open local documents in an iframe window
        createWindowWithIframe(id, title, src, left || 260, top || 180);
    }
}

// Deprecated: kept for backwards compatibility
window.openExampleDocument = function() {
    window.openHTMLDocument('window-example-doc', 'Example Document', 'documents/example-document.html', 260, 180);
}

function createWindowWithIframe(id, title, src, left = 200, top = 100) {
    const existingWindow = document.getElementById(id);
    if (existingWindow) {
        existingWindow.style.display = 'flex';
        makeWindowActive(existingWindow);
        
        // Reload the iframe to show latest content
        const iframe = existingWindow.querySelector('iframe');
        if (iframe) {
            iframe.src = iframe.src.split('?')[0] + '?t=' + Date.now();
        }
        return;
    }
    
    // Add cache-busting parameter to iframe src
    const cacheBustedSrc = src + '?t=' + Date.now();
    
    const windowHTML = `
        <div class="window" id="${id}" style="left: ${left}px; top: ${top}px; width: 500px; height: 380px;">
            <div class="title-bar">
                <div class="title-bar-text">${title}</div>
                <div class="title-bar-controls">
                    <button class="title-bar-button" aria-label="Minimize"></button>
                    <button class="title-bar-button" aria-label="Maximize"></button>
                    <button class="title-bar-button close-button" aria-label="Close"></button>
                </div>
            </div>
            <div class="window-content">
                <div class="menu-bar">
                    <span class="menu-item"><u>F</u>ile</span>
                    <span class="menu-item"><u>E</u>dit</span>
                    <span class="menu-item"><u>V</u>iew</span>
                    <span class="menu-item">F<u>a</u>vorites</span>
                    <span class="menu-item"><u>T</u>ools</span>
                    <span class="menu-item"><u>H</u>elp</span>
                </div>
                <iframe src="${cacheBustedSrc}" frameborder="0" style="width: 100%; flex: 1; border: none; background: white;"></iframe>
            </div>
        </div>
    `;
    
    const desktop = document.querySelector('.desktop');
    desktop.insertAdjacentHTML('beforeend', windowHTML);
    
    const newWindow = document.getElementById(id);
    setupWindowEvents(newWindow);
    makeWindowActive(newWindow);
    updateTaskbar();
}

function openMyDocumentsWindow() {
    openExplorerWindow('my-documents', 'My Documents', 'mydocuments.html');
}

function openNetworkWindow() {
    openExplorerWindow('my-network', 'My Network Places', 'mynetwork.html');
}

function openRecycleBinWindow() {
    openExplorerWindow('recycle-bin', 'Recycle Bin', 'recyclebin.html');
}

const IE_HOME_URL = '../index.html';
const IE_HOME_LABEL = 'ematth.dev';

function openInternetExplorerWindow() {
    let existingWindow = document.getElementById('window1');
    if (!existingWindow) {
        const ieHTML = `
            <div class="window ie-window" id="window1" style="left: 150px; top: 80px; width: 800px; height: 600px;">
                <div class="title-bar">
                    <div class="title-bar-text">
                        <img src="ICON2/e.svg" alt="IE" style="width: 16px; height: 16px; margin-right: 4px; vertical-align: middle;">
                        Ematth.dev - Microsoft Internet Explorer
                    </div>
                    <div class="title-bar-controls">
                        <button class="title-bar-button" aria-label="Minimize"></button>
                        <button class="title-bar-button" aria-label="Maximize"></button>
                        <button class="title-bar-button close-button" aria-label="Close"></button>
                    </div>
                </div>
                <div class="window-content">
                    <div class="menu-bar">
                        <span class="menu-item"><u>F</u>ile</span>
                        <span class="menu-item"><u>E</u>dit</span>
                        <span class="menu-item"><u>V</u>iew</span>
                        <span class="menu-item">F<u>a</u>vorites</span>
                        <span class="menu-item"><u>T</u>ools</span>
                        <span class="menu-item"><u>H</u>elp</span>
                    </div>
                    <div class="ie-toolbar">
                        <button class="ie-button" id="ie-back" title="Back"><span style="font-size: 14px;">←</span></button>
                        <button class="ie-button" id="ie-forward" title="Forward"><span style="font-size: 14px;">→</span></button>
                        <button class="ie-button" id="ie-stop" title="Stop"><span style="font-size: 12px;">✕</span></button>
                        <button class="ie-button" id="ie-refresh" title="Refresh"><span style="font-size: 14px;">↻</span></button>
                        <button class="ie-button" id="ie-home" title="Home"><span style="font-size: 12px;">🏠</span></button>
                        <div class="ie-address-bar">
                            <label style="margin-right: 4px;">Address</label>
                            <input type="text" id="ie-address" value="${IE_HOME_LABEL}" readonly>
                        </div>
                    </div>
                    <iframe id="ie-frame" src="${IE_HOME_URL}" frameborder="0"></iframe>
                </div>
            </div>
        `;
        document.querySelector('.desktop').insertAdjacentHTML('beforeend', ieHTML);
        existingWindow = document.getElementById('window1');
        setupWindowEvents(existingWindow);
        wireIEToolbar();
    }

    existingWindow.style.display = 'flex';
    makeWindowActive(existingWindow);
    updateTaskbar();

    const ieFrame = document.getElementById('ie-frame');
    if (ieFrame) {
        ieFrame.src = ieFrame.src || IE_HOME_URL;
    }
}

function createWindow(id, title, content, left = 200, top = 100) {
    const existingWindow = document.getElementById(id);
    if (existingWindow) {
        existingWindow.style.display = 'flex';
        makeWindowActive(existingWindow);
        return;
    }
    
    const windowHTML = `
        <div class="window" id="${id}" style="left: ${left}px; top: ${top}px; width: 500px; height: 380px;">
            <div class="title-bar">
                <div class="title-bar-text">${title}</div>
                <div class="title-bar-controls">
                    <button class="title-bar-button" aria-label="Minimize"></button>
                    <button class="title-bar-button" aria-label="Maximize"></button>
                    <button class="title-bar-button close-button" aria-label="Close"></button>
                </div>
            </div>
            <div class="window-content">
                <div class="menu-bar">
                    <span class="menu-item">File</span>
                    <span class="menu-item">Edit</span>
                    <span class="menu-item">View</span>
                    <span class="menu-item">Help</span>
                </div>
                ${content}
            </div>
        </div>
    `;
    
    const desktop = document.querySelector('.desktop');
    desktop.insertAdjacentHTML('beforeend', windowHTML);
    
    const newWindow = document.getElementById(id);
    setupWindowEvents(newWindow);
    makeWindowActive(newWindow);
    updateTaskbar();
}

function setupWindowEvents(win) {
    if (win.dataset.wmInit === 'true') return;
    win.dataset.wmInit = 'true';

    const titleBar = win.querySelector('.title-bar');
    const closeButton = win.querySelector('.close-button');
    const minimizeButton = win.querySelectorAll('.title-bar-button')[0];
    const maximizeButton = win.querySelectorAll('.title-bar-button')[1];

    addResizeHandles(win);

    win.addEventListener('mousedown', () => makeWindowActive(win));

    titleBar.addEventListener('mousedown', dragStart);

    closeButton.addEventListener('click', (e) => {
        e.stopPropagation();
        win.style.display = 'none';
        win.classList.remove('minimized');
        updateTaskbar();
    });

    minimizeButton.addEventListener('click', (e) => {
        e.stopPropagation();
        win.classList.add('minimized');
        win.style.display = 'none';
        updateTaskbar();
    });

    maximizeButton.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isMaximized(win)) {
            win.dataset.maximized = 'false';
            win.style.width = win.dataset.normalWidth || '500px';
            win.style.height = win.dataset.normalHeight || '380px';
            win.style.left = win.dataset.normalLeft || '200px';
            win.style.top = win.dataset.normalTop || '100px';
        } else {
            win.dataset.normalWidth = win.style.width;
            win.dataset.normalHeight = win.style.height;
            win.dataset.normalLeft = win.style.left;
            win.dataset.normalTop = win.style.top;

            win.dataset.maximized = 'true';
            win.style.width = '100%';
            win.style.height = 'calc(100% - 28px)';
            win.style.left = '0';
            win.style.top = '0';
        }
    });
}

// Click on desktop to deselect icons
document.querySelector('.desktop').addEventListener('click', (e) => {
    if (e.target.classList.contains('desktop')) {
        desktopIcons.forEach(i => i.classList.remove('selected'));
    }
});

// Taskbar button functionality
function updateTaskbar() {
    const taskbarButtons = document.querySelector('.taskbar-buttons');
    taskbarButtons.innerHTML = '';
    
    // Get all windows (including dynamically created ones)
    const allWindows = document.querySelectorAll('.window');
    
    allWindows.forEach(win => {
        // Show button if window exists and hasn't been closed (not minimized counts)
        const isClosed = win.style.display === 'none' && !win.classList.contains('minimized');
        
        if (!isClosed) {
            const button = document.createElement('button');
            button.className = 'taskbar-button';
            button.textContent = win.querySelector('.title-bar-text').textContent;
            button.dataset.window = win.id;
            
            if (win.classList.contains('active') && win.style.display !== 'none') {
                button.classList.add('active');
            }
            
            button.addEventListener('click', () => {
                if (win.style.display === 'none') {
                    // Restore minimized window
                    win.style.display = 'flex';
                    win.classList.remove('minimized');
                    makeWindowActive(win);
                } else if (win.classList.contains('active')) {
                    // Minimize if clicking on already active window
                    win.classList.add('minimized');
                    win.style.display = 'none';
                    updateTaskbar();
                } else {
                    // Activate if not active
                    makeWindowActive(win);
                }
            });
            
            taskbarButtons.appendChild(button);
        }
    });
}

// Initialize
updateTaskbar();
const initialWindows = getAllWindows();
if (initialWindows.length > 0 && initialWindows[0].style.display !== 'none') {
    makeWindowActive(initialWindows[0]);
}

// Start Menu functionality
const startButton = document.querySelector('.start-button');
const startMenu = document.getElementById('start-menu');

startButton.addEventListener('click', (e) => {
    e.stopPropagation();
    startMenu.classList.toggle('active');
    startButton.classList.toggle('active');
});

// Close start menu when clicking outside
document.addEventListener('click', (e) => {
    const flyout = document.getElementById('programs-flyout');
    if (flyout && flyout.contains(e.target)) return;
    if (!startMenu.contains(e.target) && !startButton.contains(e.target)) {
        startMenu.classList.remove('active');
        startButton.classList.remove('active');
        if (flyout) flyout.remove();
    }
});

// Handle start menu item clicks
const startMenuItems = document.querySelectorAll('.start-menu-item');
startMenuItems.forEach(item => {
    item.addEventListener('click', (e) => {
        const action = item.getAttribute('data-action');
        const keepOpen = handleStartMenuAction(action);
        if (!keepOpen) {
            startMenu.classList.remove('active');
            startButton.classList.remove('active');
            const flyout = document.getElementById('programs-flyout');
            if (flyout) flyout.remove();
        }
    });
});

function handleStartMenuAction(action) {
    switch(action) {
        case 'programs':
            toggleProgramsFlyout();
            return true; // keep start menu open
        case 'documents':
            openMyDocumentsWindow();
            break;
        case 'settings':
            showSettingsDialog();
            break;
        case 'search':
            showSearchDialog();
            break;
        case 'help':
            showHelpDialog();
            break;
        case 'run':
            showRunDialog();
            break;
        case 'shutdown':
            showShutdownDialog();
            break;
    }
}

// --- Modal dialog system (Win2000-styled) ---
function closeModal() {
    const overlay = document.getElementById('modal-overlay');
    if (overlay) overlay.remove();
}

function showModal({ title, bodyHTML, buttons, width = 360, onOpen }) {
    closeModal();
    const overlay = document.createElement('div');
    overlay.id = 'modal-overlay';
    overlay.className = 'modal-overlay';

    const buttonsHTML = (buttons || [{ label: 'OK', onClick: closeModal, primary: true }])
        .map((b, i) => `<button class="modal-button${b.primary ? ' primary' : ''}" data-btn-index="${i}">${b.label}</button>`)
        .join('');

    overlay.innerHTML = `
        <div class="modal-window" style="width: ${width}px;">
            <div class="title-bar">
                <div class="title-bar-text">${title}</div>
                <div class="title-bar-controls">
                    <button class="title-bar-button close-button modal-close" aria-label="Close"></button>
                </div>
            </div>
            <div class="modal-body">${bodyHTML}</div>
            <div class="modal-buttons">${buttonsHTML}</div>
        </div>
    `;
    document.body.appendChild(overlay);

    overlay.querySelector('.modal-close').addEventListener('click', closeModal);
    (buttons || [{ onClick: closeModal }]).forEach((b, i) => {
        const el = overlay.querySelector(`[data-btn-index="${i}"]`);
        if (el) el.addEventListener('click', () => b.onClick && b.onClick(overlay));
    });

    // Dismiss on overlay click-outside (but not when clicking modal content)
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
    });

    if (onOpen) onOpen(overlay);
}

function showMessageBox(title, message) {
    showModal({
        title,
        bodyHTML: `<p>${message}</p>`,
        buttons: [{ label: 'OK', primary: true, onClick: closeModal }]
    });
}

function showHelpDialog() {
    showModal({
        title: 'Help',
        bodyHTML: `
            <p><b>About this desktop</b></p>
            <p>A Windows 2000-styled portfolio for Evan Matthews. Double-click icons to open windows, drag title bars to move, and use Start for programs and settings.</p>
            <p style="margin-top:8px;"><b>Tips:</b></p>
            <ul style="margin-left:16px;">
                <li>Double-click desktop icons to open</li>
                <li>Use Start &rarr; Programs for shortcuts</li>
                <li>Click a taskbar button to minimize/restore</li>
            </ul>
        `,
        width: 380
    });
}

function showRunDialog() {
    showModal({
        title: 'Run',
        bodyHTML: `
            <p style="margin-bottom:8px;">Type the name of a program, folder, document, or Internet resource, and Windows will open it for you.</p>
            <label style="display:flex;align-items:center;gap:6px;">
                <span>Open:</span>
                <input type="text" id="run-input" class="modal-input" style="flex:1;" />
            </label>
        `,
        buttons: [
            { label: 'OK', primary: true, onClick: (overlay) => {
                const val = (overlay.querySelector('#run-input').value || '').trim();
                closeModal();
                executeRunCommand(val);
            } },
            { label: 'Cancel', onClick: closeModal }
        ],
        width: 380,
        onOpen: (overlay) => {
            const input = overlay.querySelector('#run-input');
            input.focus();
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    const val = input.value.trim();
                    closeModal();
                    executeRunCommand(val);
                } else if (e.key === 'Escape') {
                    closeModal();
                }
            });
        }
    });
}

function executeRunCommand(val) {
    if (!val) return;
    const lower = val.toLowerCase();
    if (/^https?:\/\//i.test(val)) {
        window.open(val, '_blank');
        return;
    }
    const routes = {
        'mydocuments.html': () => openMyDocumentsWindow(),
        'mycomputer.html': () => openMyComputerWindow(),
        'mynetwork.html': () => openNetworkWindow(),
        'recyclebin.html': () => openRecycleBinWindow(),
        'desktop.html': () => openExplorerWindow('desktop', 'Desktop', 'desktop.html'),
        'notepad': () => openWelcomeTxt(),
        'iexplore': () => openInternetExplorerWindow(),
        'iexplore.exe': () => openInternetExplorerWindow()
    };
    if (routes[lower]) { routes[lower](); return; }
    showMessageBox('Run', `Windows cannot find '${val}'. Make sure you typed the name correctly.`);
}

function showShutdownDialog() {
    showModal({
        title: 'Shut Down Windows',
        bodyHTML: `
            <p style="margin-bottom:10px;">What do you want the computer to do?</p>
            <label style="display:block;margin-bottom:4px;"><input type="radio" name="shutdown-choice" value="shutdown" checked> Shut down</label>
            <label style="display:block;margin-bottom:4px;"><input type="radio" name="shutdown-choice" value="restart"> Restart</label>
        `,
        buttons: [
            { label: 'OK', primary: true, onClick: (overlay) => {
                const choice = overlay.querySelector('input[name="shutdown-choice"]:checked').value;
                closeModal();
                if (choice === 'restart') {
                    location.reload();
                } else {
                    performShutdown();
                }
            } },
            { label: 'Cancel', onClick: closeModal }
        ],
        width: 340
    });
}

function performShutdown() {
    const overlay = document.createElement('div');
    overlay.className = 'shutdown-screen';
    overlay.innerHTML = `<div class="shutdown-text">It is now safe to turn off your computer.</div>`;
    document.body.appendChild(overlay);
}

function showSettingsDialog() {
    const current = loadSettings();
    showModal({
        title: 'Settings',
        bodyHTML: `
            <p style="margin-bottom:8px;"><b>Display</b></p>
            <label style="display:block;margin-bottom:6px;">
                Accent:
                <select id="settings-accent" class="modal-input">
                    <option value="classic" ${current.accent === 'classic' ? 'selected' : ''}>Classic (blue)</option>
                    <option value="teal" ${current.accent === 'teal' ? 'selected' : ''}>High-contrast teal</option>
                </select>
            </label>
            <label style="display:block;margin-top:8px;">
                <input type="checkbox" id="settings-reduce-motion" ${current.reduceMotion ? 'checked' : ''}>
                Reduce motion
            </label>
        `,
        buttons: [
            { label: 'OK', primary: true, onClick: (overlay) => {
                saveSettings({
                    accent: overlay.querySelector('#settings-accent').value,
                    reduceMotion: overlay.querySelector('#settings-reduce-motion').checked
                });
                applySettings();
                closeModal();
            } },
            { label: 'Cancel', onClick: closeModal }
        ],
        width: 340
    });
}

function loadSettings() {
    try {
        return JSON.parse(localStorage.getItem('win2k-settings') || '{}');
    } catch { return {}; }
}

function saveSettings(s) {
    localStorage.setItem('win2k-settings', JSON.stringify(s));
}

function applySettings() {
    const s = loadSettings();
    document.body.dataset.accent = s.accent || 'classic';
    document.body.dataset.reduceMotion = s.reduceMotion ? 'true' : 'false';
}

applySettings();

function showSearchDialog() {
    showModal({
        title: 'Search',
        bodyHTML: `
            <label style="display:flex;align-items:center;gap:6px;">
                <span>Named:</span>
                <input type="text" id="search-input" class="modal-input" style="flex:1;" placeholder="Type to search...">
            </label>
            <div id="search-results" class="search-results"></div>
        `,
        buttons: [{ label: 'Close', onClick: closeModal }],
        width: 420,
        onOpen: (overlay) => {
            const input = overlay.querySelector('#search-input');
            const results = overlay.querySelector('#search-results');
            input.focus();
            buildSearchIndex().then(index => {
                const render = (query) => {
                    const q = query.toLowerCase().trim();
                    const matches = q ? index.filter(i => i.name.toLowerCase().includes(q)) : index;
                    results.innerHTML = matches.slice(0, 30).map((m, i) =>
                        `<div class="search-result" data-idx="${i}">${m.icon || '📄'} ${m.name}</div>`
                    ).join('') || '<div class="search-empty">No results</div>';
                    results.querySelectorAll('.search-result').forEach((el, i) => {
                        el.addEventListener('dblclick', () => {
                            closeModal();
                            matches[i].open();
                        });
                    });
                };
                render('');
                input.addEventListener('input', () => render(input.value));
            });
        }
    });
}

let _searchIndexCache = null;
async function buildSearchIndex() {
    if (_searchIndexCache) return _searchIndexCache;
    const items = [
        { name: 'My Computer', icon: '💻', open: () => openMyComputerWindow() },
        { name: 'My Documents', icon: '📄', open: () => openMyDocumentsWindow() },
        { name: 'My Network Places', icon: '🌐', open: () => openNetworkWindow() },
        { name: 'Recycle Bin', icon: '🗑️', open: () => openRecycleBinWindow() },
        { name: 'Ematth.dev (Internet Explorer)', icon: '🌐', open: () => openInternetExplorerWindow() },
        { name: 'Welcome.txt (Notepad)', icon: '📄', open: () => openWelcomeTxt() },
        { name: 'TextGame', icon: '🎮', open: () => openIconWindow('textgame') },
        { name: 'Space Cadet Pinball', icon: '🎳', open: () => openIconWindow('pinball') }
    ];
    try {
        const res = await fetch('documents/structure.json?t=' + Date.now());
        const data = await res.json();
        const pushAll = (arr) => {
            (arr || []).forEach(item => {
                if (item.type === 'folder') {
                    pushAll(item.contents);
                } else {
                    items.push({
                        name: item.name,
                        icon: item.icon,
                        open: () => {
                            if (item.openFunction === 'openWelcomeTxt') {
                                openWelcomeTxt();
                            } else if (item.openFunction === 'openHTMLDocument') {
                                openHTMLDocument(item.documentId, item.documentTitle, item.documentSrc);
                            }
                        }
                    });
                }
            });
        };
        pushAll(data.folders);
        pushAll(data.files);
    } catch (e) {}
    _searchIndexCache = items;
    return items;
}

// --- Programs flyout ---
function toggleProgramsFlyout() {
    let flyout = document.getElementById('programs-flyout');
    if (flyout) { flyout.remove(); return; }

    flyout = document.createElement('div');
    flyout.id = 'programs-flyout';
    flyout.className = 'programs-flyout';
    flyout.innerHTML = `
        <div class="start-menu-item" data-prog="ie">
            <img src="ICON2/e.svg" class="start-menu-icon"><span class="start-menu-text">Internet Explorer</span>
        </div>
        <div class="start-menu-item" data-prog="notepad">
            <img src="ICON2/101.png" class="start-menu-icon"><span class="start-menu-text">Notepad (Welcome.txt)</span>
        </div>
        <div class="start-menu-item" data-prog="documents">
            <img src="ICON2/101.png" class="start-menu-icon"><span class="start-menu-text">My Documents</span>
        </div>
        <div class="start-menu-item" data-prog="computer">
            <img src="ICON2/77.png" class="start-menu-icon"><span class="start-menu-text">My Computer</span>
        </div>
        <div class="start-menu-separator"></div>
        <div class="start-menu-item" data-prog="textgame">
            <img src="ICON2/166.png" class="start-menu-icon"><span class="start-menu-text">TextGame</span>
        </div>
        <div class="start-menu-item" data-prog="pinball">
            <img src="ICON2/166.png" class="start-menu-icon"><span class="start-menu-text">Space Cadet Pinball</span>
        </div>
    `;
    document.body.appendChild(flyout);

    const anchor = document.querySelector('.start-menu-item[data-action="programs"]');
    const rect = anchor.getBoundingClientRect();
    flyout.style.left = (rect.right - 2) + 'px';
    flyout.style.top = rect.top + 'px';

    flyout.querySelectorAll('.start-menu-item').forEach(el => {
        el.addEventListener('click', () => {
            const prog = el.dataset.prog;
            flyout.remove();
            startMenu.classList.remove('active');
            startButton.classList.remove('active');
            switch(prog) {
                case 'ie': openInternetExplorerWindow(); break;
                case 'notepad': openWelcomeTxt(); break;
                case 'documents': openMyDocumentsWindow(); break;
                case 'computer': openMyComputerWindow(); break;
                case 'textgame': openIconWindow('textgame'); break;
                case 'pinball': openIconWindow('pinball'); break;
            }
        });
    });
}

function wireIEToolbar() {
    const ieFrame = document.getElementById('ie-frame');
    const ieAddress = document.getElementById('ie-address');
    const ieBack = document.getElementById('ie-back');
    const ieForward = document.getElementById('ie-forward');
    const ieRefresh = document.getElementById('ie-refresh');
    const ieStop = document.getElementById('ie-stop');
    const ieHome = document.getElementById('ie-home');

    if (!(ieFrame && ieBack && ieForward && ieRefresh && ieHome)) return;
    if (ieFrame.dataset.wired === 'true') return;
    ieFrame.dataset.wired = 'true';

    ieBack.addEventListener('click', () => {
        try { ieFrame.contentWindow.history.back(); } catch (e) {}
    });
    ieForward.addEventListener('click', () => {
        try { ieFrame.contentWindow.history.forward(); } catch (e) {}
    });
    ieRefresh.addEventListener('click', () => {
        ieFrame.contentWindow.location.reload();
    });
    ieStop.addEventListener('click', () => {
        try { ieFrame.contentWindow.stop(); } catch (e) {}
    });
    ieHome.addEventListener('click', () => {
        ieFrame.src = IE_HOME_URL;
        ieAddress.value = IE_HOME_LABEL;
    });

    ieFrame.addEventListener('load', () => {
        try {
            const currentPath = ieFrame.contentWindow.location.pathname;
            const currentSearch = ieFrame.contentWindow.location.search;
            if (currentPath) {
                const pathParts = currentPath.split('/');
                const relevantPath = pathParts.slice(-2).join('/');
                ieAddress.value = relevantPath + currentSearch;
            }
        } catch (e) {}
    });
}

wireIEToolbar();

// Automatically open welcome.txt on page load
window.addEventListener('load', function() {
    // Small delay to ensure everything is initialized
    setTimeout(function() {
        openWelcomeTxt();
    }, 300);
});
