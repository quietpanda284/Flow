

import { app, BrowserWindow, globalShortcut, screen, ipcMain } from 'electron';
import path from 'path';
import isDev from 'electron-is-dev';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;
let widgetWindow;

// --- PERSISTENCE CONFIGURATION ---
const DATA_FILE = path.join(app.getPath('userData'), 'user-data.json');

// --- CENTRALIZED TIMER STATE (Single Source of Truth) ---
let timerState = {
    handle: null, // Interval ID (Not saved)
    secondsRemaining: 25 * 60,
    totalDuration: 25 * 60,
    status: 'IDLE', // 'IDLE' | 'RUNNING' | 'PAUSED'
    mode: 'FOCUS_25',
    activeCategory: null, // { id, name, type }
    availableCategories: [], // Cache for widget
    activeClient: null, // { id, name }
    availableClients: [],
    activeProject: null, // { id, name, clientId }
    availableProjects: [],
    
    // Persistent Data
    totalFocusTime: 0, // Total seconds focused lifetime
    dailyStats: {}, // Format: { "YYYY-MM-DD": seconds }
    lastFocusEndTime: null // Timestamp of when the last FOCUS session ended
};

// --- OPTIMIZATION STATE ---
// Track what we sent last time to avoid sending duplicate heavy objects over IPC
let lastSentCategoriesHash = '';
let lastSentActiveCategoryHash = '';
let lastSentActiveClientHash = '';
let lastSentActiveProjectHash = '';

let autoSaveHandle = null;
let showWidgetTimeout = null;
let widgetHoverInterval = null;
let lastWidgetHoverState = false;
let isWidgetDragging = false;

// --- PERSISTENCE FUNCTIONS ---

function loadUserData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const rawData = fs.readFileSync(DATA_FILE, 'utf-8');
            const savedData = JSON.parse(rawData);
            
            // Merge saved data into timerState, excluding non-serializable handle
            const { handle, ...dataToRestore } = savedData;
            
            timerState = {
                ...timerState,
                ...dataToRestore
            };
            
            // A timer session must never survive an app restart.
            // Always restore in a clean, stopped state with a full timer for the saved mode.
            timerState.handle = null;
            timerState.status = 'IDLE';
            timerState.secondsRemaining = timerState.totalDuration;

            console.log('User data loaded successfully.');
        }
    } catch (error) {
        console.error('Failed to load user data:', error);
    }
}

function saveUserData() {
    try {
        const { handle, ...dataToSave } = timerState;
        fs.writeFileSync(DATA_FILE, JSON.stringify(dataToSave, null, 2));
    } catch (error) {
        console.error('Failed to save user data:', error);
    }
}

function startAutoSave() {
    if (autoSaveHandle) clearInterval(autoSaveHandle);
    // Save every 30 seconds if timer is running
    autoSaveHandle = setInterval(() => {
        if (timerState.status === 'RUNNING') {
            saveUserData();
        }
    }, 30000);
}

// --- WINDOW MANAGEMENT ---

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  mainWindow = new BrowserWindow({
    icon: path.join(__dirname, '../public/icon.png'),
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: '#0f1117',
    titleBarStyle: 'hidden', // Hides title bar but keeps traffic lights on macOS (optional)
    frame: false, // REMOVES Frame (Windows/Linux)
    autoHideMenuBar: true, // REMOVES Menu Bar
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false,
  });

  const startUrl = isDev
    ? 'http://localhost:3000'
    : `file://${path.join(__dirname, '../dist/index.html')}`;

  mainWindow.loadURL(startUrl);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    createWidgetWindow();
    broadcastTimerUpdate(true); // Force full update
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (widgetWindow) widgetWindow.close();
  });
}

function stopWidgetHoverTracking() {
  if (widgetHoverInterval) {
    clearInterval(widgetHoverInterval);
    widgetHoverInterval = null;
  }
  lastWidgetHoverState = false;
  isWidgetDragging = false;
}

function setWidgetHoverState(isHovering) {
  if (isHovering === lastWidgetHoverState) return;
  lastWidgetHoverState = isHovering;
  if (
    widgetWindow &&
    !widgetWindow.isDestroyed() &&
    !widgetWindow.webContents.isDestroyed()
  ) {
    widgetWindow.webContents.send('widget-hover', isHovering);
  }
}

// Draggable regions (-webkit-app-region: drag) do not receive DOM mouse events,
// so track the global cursor position in the main process instead.
function startWidgetHoverTracking() {
  stopWidgetHoverTracking();

  const updateHoverState = () => {
    if (!widgetWindow || widgetWindow.isDestroyed()) {
      stopWidgetHoverTracking();
      return;
    }

    // While the window is being dragged, treat the cursor as not hovering so
    // the widget never hides mid-drag even though the cursor stays in bounds.
    let isHovering = false;
    if (widgetWindow.isVisible() && !isWidgetDragging) {
      const cursor = screen.getCursorScreenPoint();
      const bounds = widgetWindow.getBounds();
      isHovering =
        cursor.x >= bounds.x &&
        cursor.x < bounds.x + bounds.width &&
        cursor.y >= bounds.y &&
        cursor.y < bounds.y + bounds.height;
    }

    setWidgetHoverState(isHovering);
  };

  updateHoverState();
  widgetHoverInterval = setInterval(updateHoverState, 100);
}

function createWidgetWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const widgetWidth = 320;
  const widgetHeight = 50;

  const xPos = width - widgetWidth - 24;
  // Position at TOP Right so dropdown menu can flow downwards
  const yPos = 24; 

  widgetWindow = new BrowserWindow({
    width: widgetWidth,
    height: widgetHeight,
    x: xPos,
    y: yPos,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    transparent: true,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false,
  });

  widgetWindow.loadFile(path.join(__dirname, 'widget.html'));

  widgetWindow.once('ready-to-show', () => {
    widgetWindow.showInactive();
    startWidgetHoverTracking();
    broadcastTimerUpdate(true); // Force full update
  });

  // Manual window moves (via -webkit-app-region: drag) start with `will-move`
  // and finish with `moved`. Suppress hover-hide for the duration.
  widgetWindow.on('will-move', () => {
    isWidgetDragging = true;
    setWidgetHoverState(false);
  });

  widgetWindow.on('moved', () => {
    isWidgetDragging = false;
  });

  widgetWindow.on('closed', () => {
    stopWidgetHoverTracking();
    widgetWindow = null;
  });
}

// --- TIMER LOGIC ---

function getTodayStr() {
    const now = new Date();
    const offset = now.getTimezoneOffset();
    const local = new Date(now.getTime() - (offset * 60 * 1000));
    return local.toISOString().split('T')[0];
}

function getModeDurationSeconds(mode) {
    switch (mode) {
        case 'FOCUS_50': return 50 * 60;
        case 'FOCUS_25': return 25 * 60;
        case 'BREAK_10': return 10 * 60;
        case 'BREAK_5': return 5 * 60;
        default: return timerState.totalDuration;
    }
}

/**
 * Optimized Broadcast
 * @param {boolean} force - If true, sends all data regardless of change detection
 */
function broadcastTimerUpdate(force = false) {
    const today = getTodayStr();
    const todayFocusTime = timerState.dailyStats[today] || 0;

    // 1. Prepare Lightweight Payload (Always Sent)
    const payload = {
        secondsRemaining: timerState.secondsRemaining,
        totalDuration: timerState.totalDuration,
        status: timerState.status,
        mode: timerState.mode,
        totalFocusTime: timerState.totalFocusTime,
        lastFocusEndTime: timerState.lastFocusEndTime,
        todayFocusTime: todayFocusTime
    };

    // 2. Prepare Heavyweight Data (Conditional Send)
    // We use JSON stringify to detect deep changes efficiently for this scale of data
    const currentCategoriesHash = JSON.stringify(timerState.availableCategories);
    const currentActiveCategoryHash = JSON.stringify(timerState.activeCategory);

    let hasHeavyChanges = false;

    if (force || currentCategoriesHash !== lastSentCategoriesHash) {
        payload.availableCategories = timerState.availableCategories;
        lastSentCategoriesHash = currentCategoriesHash;
        hasHeavyChanges = true;
    }

    if (force || currentActiveCategoryHash !== lastSentActiveCategoryHash) {
        payload.activeCategory = timerState.activeCategory;
        lastSentActiveCategoryHash = currentActiveCategoryHash;
        hasHeavyChanges = true;
    }

    const currentActiveClientHash = JSON.stringify(timerState.activeClient);
    if (force || currentActiveClientHash !== lastSentActiveClientHash) {
        payload.activeClient = timerState.activeClient;
        lastSentActiveClientHash = currentActiveClientHash;
        hasHeavyChanges = true;
    }

    const currentActiveProjectHash = JSON.stringify(timerState.activeProject);
    if (force || currentActiveProjectHash !== lastSentActiveProjectHash) {
        payload.activeProject = timerState.activeProject;
        lastSentActiveProjectHash = currentActiveProjectHash;
        hasHeavyChanges = true;
    }

    // 3. Send to Windows
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('timer-update', payload);
    }
    if (widgetWindow && !widgetWindow.isDestroyed()) {
        widgetWindow.webContents.send('timer-update', payload);
    }
}

function stopTimer() {
    if (timerState.handle) {
        clearInterval(timerState.handle);
        timerState.handle = null;
    }
    
    // Calculate elapsed time (how much work was done before stopping)
    const elapsedSeconds = timerState.totalDuration - timerState.secondsRemaining;
    
    // If user focused for at least 60 seconds, create a record
    if (timerState.status !== 'IDLE' && elapsedSeconds >= 60) {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('timer-complete', {
                mode: timerState.mode,
                duration: elapsedSeconds / 60
            });
        }
    }

    // Update last focus time if we were in a focus mode
    if (timerState.mode.includes('FOCUS')) {
        timerState.lastFocusEndTime = Date.now();
    }

    const baseDuration = getModeDurationSeconds(timerState.mode);
    timerState.status = 'IDLE';
    // Reset to the base duration of current mode (extensions are per-session)
    timerState.totalDuration = baseDuration;
    timerState.secondsRemaining = baseDuration;
    
    broadcastTimerUpdate(true); // State change often implies full refresh need
    saveUserData(); // Save immediately on stop
}

function extendTimer(minutes = 5, mode = null, baseMinutes = null, currentSeconds = null) {
    const extraSeconds = Math.round((Number(minutes) || 5) * 60);
    if (extraSeconds <= 0) return;

    if (timerState.status === 'IDLE') {
        // While idle, extend the focus duration currently shown in the React UI.
        const chosenMode = mode || timerState.mode;
        if (!chosenMode.includes('FOCUS')) return;
        timerState.mode = chosenMode;
        const baseSeconds = baseMinutes
            ? Math.round(Number(baseMinutes) * 60)
            : getModeDurationSeconds(chosenMode);
        const shownSeconds = Number(currentSeconds);
        const startSeconds = Number.isFinite(shownSeconds) && shownSeconds > 0
            ? Math.round(shownSeconds)
            : baseSeconds;
        timerState.totalDuration = startSeconds;
        timerState.secondsRemaining = startSeconds;
    } else if (!timerState.mode.includes('FOCUS')) {
        // Only active focus sessions can be extended; breaks are excluded.
        return;
    }

    timerState.totalDuration += extraSeconds;
    timerState.secondsRemaining += extraSeconds;

    broadcastTimerUpdate(true);
    saveUserData();
}

function startTimer(durationMinutes, mode) {
    if (timerState.handle) clearInterval(timerState.handle);
    
    // Update State
    if (durationMinutes) {
        timerState.totalDuration = durationMinutes * 60;
        timerState.secondsRemaining = durationMinutes * 60;
    }
    if (mode) timerState.mode = mode;
    
    timerState.status = 'RUNNING';
    
    broadcastTimerUpdate(true);
    saveUserData(); // Save state immediately

    // Start Interval
    timerState.handle = setInterval(() => {
        timerState.secondsRemaining--;

        // Track Statistics (Only for Focus modes, not breaks)
        if (timerState.mode.includes('FOCUS')) {
            timerState.totalFocusTime++;
            const today = getTodayStr();
            timerState.dailyStats[today] = (timerState.dailyStats[today] || 0) + 1;
        }

        if (timerState.secondsRemaining <= 0) {
            // Timer Complete
            const completedDurationMinutes = timerState.totalDuration / 60;
            clearInterval(timerState.handle);
            timerState.handle = null;
            timerState.status = 'IDLE';
            timerState.secondsRemaining = 0;
            timerState.totalDuration = getModeDurationSeconds(timerState.mode);

            if (timerState.mode.includes('FOCUS')) {
                timerState.lastFocusEndTime = Date.now();
            }
            
            saveUserData();
            broadcastTimerUpdate(true);
            
            // Notify Main Window to save session
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('timer-complete', {
                    mode: timerState.mode,
                    duration: completedDurationMinutes
                });
            }
        } else {
            // Standard Tick - pass false to avoid re-sending categories
            broadcastTimerUpdate(false);
        }
    }, 1000);
}

function pauseTimer() {
    if (timerState.handle) {
        clearInterval(timerState.handle);
        timerState.handle = null;
    }
    timerState.status = 'PAUSED';
    broadcastTimerUpdate(true);
    saveUserData();
}

function resumeTimer() {
    if (timerState.status === 'PAUSED' || timerState.status === 'RUNNING') {
        if (timerState.handle) clearInterval(timerState.handle);

        timerState.status = 'RUNNING';
        broadcastTimerUpdate(true);
        
        timerState.handle = setInterval(() => {
            timerState.secondsRemaining--;
            
            // Track Statistics
            if (timerState.mode.includes('FOCUS')) {
                timerState.totalFocusTime++;
                const today = getTodayStr();
                timerState.dailyStats[today] = (timerState.dailyStats[today] || 0) + 1;
            }

            if (timerState.secondsRemaining <= 0) {
                 const completedDurationMinutes = timerState.totalDuration / 60;
                 clearInterval(timerState.handle);
                 timerState.handle = null;
                 timerState.status = 'IDLE';
                 timerState.secondsRemaining = 0;
                 timerState.totalDuration = getModeDurationSeconds(timerState.mode);

                 if (timerState.mode.includes('FOCUS')) {
                    timerState.lastFocusEndTime = Date.now();
                 }
                 
                 saveUserData();
                 broadcastTimerUpdate(true);
                 
                 if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('timer-complete', {
                        mode: timerState.mode,
                        duration: completedDurationMinutes
                    });
                 }
            } else {
                broadcastTimerUpdate(false);
            }
        }, 1000);
    }
}

// --- IPC HANDLERS ---

ipcMain.on('timer-command', (event, cmd) => {
    switch (cmd.type) {
        case 'START':
            startTimer(cmd.payload.minutes, cmd.payload.mode);
            break;
        case 'STOP':
            stopTimer();
            break;
        case 'PAUSE':
            pauseTimer();
            break;
        case 'RESUME':
            resumeTimer();
            break;
        case 'EXTEND': {
            const payload = cmd.payload && typeof cmd.payload === 'object' ? cmd.payload : {};
            extendTimer(
                payload.minutes ?? 5,
                payload.mode ?? null,
                payload.baseMinutes ?? null,
                payload.currentSeconds ?? null
            );
            break;
        }
        case 'SET_CATEGORY': {
            // Update active category (null/empty = Default / uncategorized)
            const catId = cmd.payload;
            if (!catId) {
                if (timerState.activeCategory) {
                    timerState.activeCategory = null;
                    broadcastTimerUpdate(true);
                    saveUserData();
                }
                break;
            }
            const cat = timerState.availableCategories.find(c => c.id === catId);
            if (cat) {
                timerState.activeCategory = cat;
                broadcastTimerUpdate(true);
                saveUserData();
            }
            break;
        }
        case 'SYNC_CATEGORIES': {
            // React app sends list of categories to cache for widget
            const newCats = cmd.payload.categories || [];
            const newActive = cmd.payload.activeCategory;
            
            let hasChanged = false;

            // Update Categories List
            const catsChanged = JSON.stringify(newCats) !== JSON.stringify(timerState.availableCategories);
            if (catsChanged) {
                timerState.availableCategories = newCats;
                hasChanged = true;
            }

            // Always reconcile the active category with the current list:
            // clear it when deleted, refresh its details when renamed.
            if (timerState.activeCategory) {
                const found = newCats.find(c => c.id === timerState.activeCategory.id);
                if (!found) {
                    timerState.activeCategory = null;
                    hasChanged = true;
                } else if (JSON.stringify(found) !== JSON.stringify(timerState.activeCategory)) {
                    timerState.activeCategory = found;
                    hasChanged = true;
                }
            }
            
            // Update Active Category from Payload (if explicit)
            if (newActive && JSON.stringify(newActive) !== JSON.stringify(timerState.activeCategory)) {
                timerState.activeCategory = newActive;
                hasChanged = true;
            }

            if (hasChanged) {
                broadcastTimerUpdate(true); // Force update to sync widget
                saveUserData();
            }
            break;
        }
        case 'SET_CLIENT': {
            const clientId = cmd.payload;
            if (!clientId) {
                if (timerState.activeClient) {
                    timerState.activeClient = null;
                    broadcastTimerUpdate(true);
                    saveUserData();
                }
                break;
            }
            const client = timerState.availableClients.find(c => c.id === clientId && !c.isDeleted);
            if (client) {
                timerState.activeClient = { id: client.id, name: client.name };
                if (timerState.activeProject && timerState.activeProject.clientId && timerState.activeProject.clientId !== client.id) {
                    timerState.activeProject = null;
                }
                broadcastTimerUpdate(true);
                saveUserData();
            }
            break;
        }
        case 'SET_PROJECT': {
            const projectId = cmd.payload;
            if (!projectId) {
                if (timerState.activeProject) {
                    timerState.activeProject = null;
                    broadcastTimerUpdate(true);
                    saveUserData();
                }
                break;
            }
            const project = timerState.availableProjects.find(p => p.id === projectId && !p.isDeleted);
            if (project) {
                timerState.activeProject = { id: project.id, name: project.name, clientId: project.clientId ?? null };
                if (project.clientId) {
                    const client = timerState.availableClients.find(c => c.id === project.clientId && !c.isDeleted);
                    if (client) timerState.activeClient = { id: client.id, name: client.name };
                }
                broadcastTimerUpdate(true);
                saveUserData();
            }
            break;
        }
        case 'SYNC_CLIENTS': {
            const newClients = cmd.payload.clients || [];
            let changed = false;
            if (JSON.stringify(newClients) !== JSON.stringify(timerState.availableClients)) {
                timerState.availableClients = newClients;
                changed = true;
            }
            if (timerState.activeClient) {
                const found = newClients.find(c => c.id === timerState.activeClient.id);
                if (!found || found.isDeleted) {
                    timerState.activeClient = null;
                    changed = true;
                } else if (found.name !== timerState.activeClient.name) {
                    timerState.activeClient = { id: found.id, name: found.name };
                    changed = true;
                }
            }
            if (changed) {
                broadcastTimerUpdate(true);
                saveUserData();
            }
            break;
        }
        case 'SYNC_PROJECTS': {
            const newProjects = cmd.payload.projects || [];
            let changed = false;
            if (JSON.stringify(newProjects) !== JSON.stringify(timerState.availableProjects)) {
                timerState.availableProjects = newProjects;
                changed = true;
            }
            if (timerState.activeProject) {
                const found = newProjects.find(p => p.id === timerState.activeProject.id);
                if (!found || found.isDeleted) {
                    timerState.activeProject = null;
                    changed = true;
                } else {
                    const next = { id: found.id, name: found.name, clientId: found.clientId ?? null };
                    if (JSON.stringify(next) !== JSON.stringify(timerState.activeProject)) {
                        timerState.activeProject = next;
                        changed = true;
                    }
                }
            }
            if (changed) {
                broadcastTimerUpdate(true);
                saveUserData();
            }
            break;
        }
    }
});

// Widget visibility commands
ipcMain.on('widget-command', (event, command) => {
    if (command.type === 'HIDE_WIDGET') {
        if (widgetWindow) widgetWindow.hide();
        
        // Handle "Hide for X minutes" logic
        if (command.payload && typeof command.payload === 'number') {
            if (showWidgetTimeout) clearTimeout(showWidgetTimeout);
            
            showWidgetTimeout = setTimeout(() => {
                if (widgetWindow && !widgetWindow.isDestroyed()) {
                    widgetWindow.showInactive();
                    broadcastTimerUpdate(true);
                }
            }, command.payload * 60 * 1000); // payload is in minutes
        }

    } else {
        // Forward timer commands from widget to the logic above
        if (command.type === 'START_FOCUS') startTimer(command.payload, command.payload === 50 ? 'FOCUS_50' : 'FOCUS_25');
        else if (command.type === 'START_BREAK') startTimer(command.payload, command.payload === 10 ? 'BREAK_10' : 'BREAK_5');
        else if (command.type === 'STOP_TIMER') stopTimer();
        else if (command.type === 'SET_CATEGORY') {
             if (!command.payload) {
                 if (timerState.activeCategory) {
                     timerState.activeCategory = null;
                     broadcastTimerUpdate(true);
                     saveUserData();
                 }
             } else {
                 const cat = timerState.availableCategories.find(c => c.id === command.payload);
                 if (cat) {
                     timerState.activeCategory = cat;
                     broadcastTimerUpdate(true);
                     saveUserData();
                 }
             }
        }
    }
});

ipcMain.on('toggle-widget', () => {
    if (widgetWindow) {
        if (widgetWindow.isVisible()) widgetWindow.hide();
        else {
            widgetWindow.showInactive();
            broadcastTimerUpdate(true);
        }
    } else {
        createWidgetWindow();
    }
});

ipcMain.on('widget-resize', (event, { width, height, align }) => {
    if (!widgetWindow || widgetWindow.isDestroyed()) return;
    const bounds = widgetWindow.getBounds();
    const { width: screenWidth } = screen.getPrimaryDisplay().workAreaSize;

    let newWidth = bounds.width;
    let newHeight = bounds.height;
    let newX = bounds.x;
    let newY = bounds.y;

    // Handle Width Resize
    if (width && width !== bounds.width) {
        newWidth = width;
        // Keep right alignment
        newX = screenWidth - newWidth - 24;
    }

    // Handle Height Resize
    if (height && height !== bounds.height) {
        newHeight = height;
        
        if (align === 'top') {
            // Keep top Y constant, let it grow downwards
            newY = bounds.y;
        } else {
            // Default: Keep bottom alignment (grows upwards)
            const bottomY = bounds.y + bounds.height;
            newY = bottomY - newHeight;
        }
    }

    widgetWindow.setBounds({
        x: newX,
        y: newY,
        width: newWidth,
        height: newHeight
    });
});

// --- NEW WINDOW CONTROLS ---
ipcMain.on('window-control', (event, command) => {
    if (!mainWindow) return;
    switch (command) {
        case 'minimize':
            mainWindow.minimize();
            break;
        case 'maximize':
            if (mainWindow.isMaximized()) mainWindow.unmaximize();
            else mainWindow.maximize();
            break;
        case 'close':
            mainWindow.close();
            break;
    }
});


const registerGlobalShortcuts = () => {
  const ret = globalShortcut.register('CommandOrControl+K', () => {
    if (!mainWindow) {
        createWindow();
        return;
    }
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
};

app.whenReady().then(() => {
  loadUserData(); // LOAD
  startAutoSave(); // AUTO-SAVE
  
  createWindow();
  registerGlobalShortcuts();
  
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Called while the app is closing: stop counting and leave a clean IDLE snapshot on disk.
function stopTimerForShutdown() {
    if (timerState.handle) {
        clearInterval(timerState.handle);
        timerState.handle = null;
    }
    timerState.status = 'IDLE';
    timerState.secondsRemaining = timerState.totalDuration;
}

app.on('will-quit', () => {
  stopTimerForShutdown();
  saveUserData(); // SAVE
  globalShortcut.unregisterAll();
  if (autoSaveHandle) clearInterval(autoSaveHandle);
  if (showWidgetTimeout) clearTimeout(showWidgetTimeout);
  stopWidgetHoverTracking();
});

app.on('window-all-closed', () => {
  stopTimerForShutdown();
  saveUserData(); // SAVE
  if (process.platform !== 'darwin') app.quit();
});
