
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Play, Pause, Square, ChevronDown, Coffee, Brain, Battery, Plus, Save, RefreshCw, Maximize2, Minimize2, Monitor, Loader2, Zap, X, Check, Edit2, Trash2, AlertTriangle, Volume2, VolumeX } from 'lucide-react';
import { TimerState, CategoryType, Category, TimeBlock, Client, Project } from '../types';
import { addCategory, deleteCategory, updateCategory, addTimeBlock } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { soundManager } from '../utils/SoundManager';
import { Dropdown, DROPDOWN_PANEL_BASE, DROPDOWN_TRIGGER_BASE, DROPDOWN_OPTION_BASE, dropdownPanelStateClass, dropdownOptionClass } from './Dropdown';

type TimerVariant = 'FOCUS_25' | 'FOCUS_50' | 'BREAK_5' | 'BREAK_10';

const MODES: Record<TimerVariant, { label: string; minutes: number; color: string; bg: string; icon: any }> = {
  FOCUS_25: { label: 'Focus', minutes: 25, color: 'text-accent-focus', bg: 'bg-accent-focus', icon: Brain },
  FOCUS_50: { label: 'Deep Focus', minutes: 50, color: 'text-accent-focus', bg: 'bg-accent-focus', icon: Brain },
  BREAK_5: { label: 'Short Break', minutes: 5, color: 'text-accent-break', bg: 'bg-accent-break', icon: Coffee },
  BREAK_10: { label: 'Long Break', minutes: 10, color: 'text-accent-break', bg: 'bg-accent-break', icon: Battery },
};

const formatLocalDate = (date: Date) => {
    const offset = date.getTimezoneOffset();
    const local = new Date(date.getTime() - offset * 60 * 1000);
    return local.toISOString().split('T')[0];
};

const formatClockTime = (date: Date) => (
    `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
);

const createSessionBlock = ({
    id,
    durationMinutes,
    startDate,
    endDate,
    sessionMode,
    category,
    client,
    project,
    isLive = false,
}: {
    id: string;
    durationMinutes: number;
    startDate: Date;
    endDate: Date;
    sessionMode: string;
    category: Category | null;
    client: Client | null;
    project: Project | null;
    isLive?: boolean;
}): TimeBlock => {
    const isModeFocus = sessionMode.startsWith('FOCUS');
    let categoryId: string | null = null;
    let type: CategoryType = isModeFocus ? 'focus' : 'break';
    let title = isModeFocus ? 'Focus Session' : 'Break';

    const modeInfo = MODES[sessionMode as TimerVariant];
    if (modeInfo) {
        title = modeInfo.label;
    }

    if (isModeFocus && category) {
        categoryId = category.id;
        title = category.name;
        type = category.type;
    }

    const block: TimeBlock = {
        id,
        title,
        app: 'Timer',
        startTime: formatClockTime(startDate),
        endTime: formatClockTime(endDate),
        durationMinutes,
        type,
        categoryId,
        clientId: isModeFocus ? (project?.clientId ?? client?.id ?? null) : null,
        projectId: isModeFocus ? (project?.id ?? null) : null,
        isPlanned: false,
        date: formatLocalDate(endDate),
    };

    if (isLive) {
        block.isLive = true;
    }

    return block;
};

const generateUUID = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
};

interface FocusTimerProps {
    onTimerComplete?: (block?: TimeBlock) => void;
    onLiveSessionChange?: (block: TimeBlock | null) => void;
    isDevMode?: boolean;
    categories: Category[];
    clients?: Client[];
    projects?: Project[];
    isDataLoaded?: boolean;
    onCategoryChange?: () => void;
}

export const FocusTimer: React.FC<FocusTimerProps> = ({ 
    onTimerComplete, 
    onLiveSessionChange,
    isDevMode = false,
    categories,
    clients = [],
    projects = [],
    isDataLoaded = true,
    onCategoryChange
}) => {
  const { user } = useAuth();
  
  // Local UI State (Data comes from Electron now)
  const [timerState, setTimerState] = useState<TimerState>(TimerState.IDLE);
  const [mode, setMode] = useState<TimerVariant>('FOCUS_25');
  const [timeLeft, setTimeLeft] = useState(MODES.FOCUS_25.minutes * 60);
  const [totalDuration, setTotalDuration] = useState(MODES.FOCUS_25.minutes * 60);
  const [lastSavedMessage, setLastSavedMessage] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(soundManager.isMuted);
  
  // Category UI
  const [activeCategory, setActiveCategory] = useState<Category | null>(null);
  const [activeClient, setActiveClient] = useState<Client | null>(null);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryTitle, setNewCategoryTitle] = useState('');
  const [newCategoryType, setNewCategoryType] = useState<CategoryType>('focus');
  
  // Category Editing UI
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // Delete Confirmation UI
  const [deleteConfirmationId, setDeleteConfirmationId] = useState<string | null>(null);

  // View State
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullScreenRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownTriggerRef = useRef<HTMLButtonElement>(null);
  const dropdownPanelRef = useRef<HTMLDivElement>(null);
  const [dropdownPosition, setDropdownPosition] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
    placement: 'down' | 'up';
  } | null>(null);

  const isFocus = mode.startsWith('FOCUS');
  const isTimerActive = timerState !== TimerState.IDLE;
  
  // Refs for current data snapshot (used in callbacks)
  const stateRef = useRef({ categories, user, activeCategory, activeClient, activeProject });

  useEffect(() => {
    stateRef.current = { categories, user, activeCategory, activeClient, activeProject };
  }, [categories, user, activeCategory, activeClient, activeProject]);

  const liveSessionChangeRef = useRef(onLiveSessionChange);
  useEffect(() => {
    liveSessionChangeRef.current = onLiveSessionChange;
  }, [onLiveSessionChange]);

  const sessionMetaRef = useRef<{ id: string; startedAt: number } | null>(null);
  const savingSessionIdRef = useRef<string | null>(null);
  const liveClearTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTimerStatusRef = useRef<TimerState>(TimerState.IDLE);

  const cancelLiveClearTimeout = () => {
    if (liveClearTimeoutRef.current !== null) {
      clearTimeout(liveClearTimeoutRef.current);
      liveClearTimeoutRef.current = null;
    }
  };

  const clearLiveSession = (sessionId?: string) => {
    if (sessionId && sessionMetaRef.current?.id !== sessionId) return;
    cancelLiveClearTimeout();
    sessionMetaRef.current = null;
    liveSessionChangeRef.current?.(null);
  };

  const scheduleClearForEndedSession = () => {
    const endingId = sessionMetaRef.current?.id;
    if (!endingId) return;
    cancelLiveClearTimeout();
    liveClearTimeoutRef.current = setTimeout(() => {
      liveClearTimeoutRef.current = null;
      if (sessionMetaRef.current?.id === endingId) {
        sessionMetaRef.current = null;
        liveSessionChangeRef.current?.(null);
      }
    }, 300);
  };

  const activeClients = clients.filter(c => !c.isDeleted);
  const activeProjects = projects.filter(p => !p.isDeleted);
  const selectableProjects = activeProjects.filter(p => !activeClient || !p.clientId || p.clientId === activeClient.id);

  // If a selected client/project is deleted elsewhere, drop the stale selection.
  useEffect(() => {
    setActiveClient(prev => (prev ? activeClients.find(c => c.id === prev.id) ?? null : null));
    setActiveProject(prev => (prev ? activeProjects.find(p => p.id === prev.id) ?? null : null));
  }, [clients, projects]);

  // Keep the client selector aligned when the active project's client changes.
  useEffect(() => {
    if (!activeProject?.clientId || activeClient?.id === activeProject.clientId) return;
    const client = activeClients.find(c => c.id === activeProject.clientId);
    if (client) {
      setActiveClient(client);
      sendCommand('SET_CLIENT', client.id);
    }
  }, [activeProject, clients]);

  // Preload Sounds
  useEffect(() => {
    soundManager.preload();
  }, []);

  // --- FIX 1: INFINITE LOOP ---
  // We removed 'activeCategory' from the payload and the dependency array.
  // React now only syncs the LIST of categories. The ACTIVE state is owned by Electron.
  useEffect(() => {
    if (!isDataLoaded || !(window as any).electron) return;
    (window as any).electron.send('timer-command', {
        type: 'SYNC_CATEGORIES',
        payload: {
            categories: categories.map(c => ({ id: c.id, name: c.name, type: c.type })),
            // activeCategory: activeCategory  <-- REMOVED THIS LINE TO STOP LOOP
        }
    });
  }, [categories, isDataLoaded]);

  // Drop a stale active category if it was deleted or no longer exists.
  useEffect(() => {
    if (!isDataLoaded || !activeCategory) return;
    if (!categories.some(c => c.id === activeCategory.id)) {
        setActiveCategory(null);
        sendCommand('SET_CATEGORY', null);
    }
  }, [categories, isDataLoaded, activeCategory]);

  // Sync clients/projects to Electron once initial data is loaded, so startup
  // never clears the restored selection with an empty pre-fetch list.
  useEffect(() => {
    if (!isDataLoaded || !(window as any).electron) return;
    (window as any).electron.send('timer-command', {
        type: 'SYNC_CLIENTS',
        payload: {
            clients: clients.map(c => ({ id: c.id, name: c.name, isDeleted: !!c.isDeleted }))
        }
    });
  }, [clients, isDataLoaded]);

  useEffect(() => {
    if (!isDataLoaded || !(window as any).electron) return;
    (window as any).electron.send('timer-command', {
        type: 'SYNC_PROJECTS',
        payload: {
            projects: projects.map(p => ({ id: p.id, name: p.name, clientId: p.clientId ?? null, isDeleted: !!p.isDeleted }))
        }
    });
  }, [projects, isDataLoaded]);

  // Fullscreen Listener
  useEffect(() => {
    const handleFullscreenChange = () => {
        setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Dropdown Click Outside Listener
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
        const target = event.target as Node;
        const insideTrigger = dropdownRef.current?.contains(target);
        const insidePanel = dropdownPanelRef.current?.contains(target);
        if (!insideTrigger && !insidePanel) {
            setIsDropdownOpen(false);
            setEditingCategoryId(null); // Reset edit state when closing
        }
    };

    if (isDropdownOpen) {
        document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
        document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isDropdownOpen]);

  // The category UI is only visible in focus mode while the timer is idle.
  useEffect(() => {
    if (!isFocus || isTimerActive) {
        setIsDropdownOpen(false);
        setEditingCategoryId(null);
    }
  }, [isFocus, isTimerActive]);

  // Position the portaled dropdown so it is never clipped by the timer card's scroll area.
  useLayoutEffect(() => {
    if (!isDropdownOpen) return;

    const GAP = 8;
    const MAX_DROPDOWN_HEIGHT = 256;

    const updateDropdownPosition = () => {
        const trigger = dropdownTriggerRef.current;
        if (!trigger) return;

        const rect = trigger.getBoundingClientRect();
        const width = Math.min(rect.width, window.innerWidth - 16);
        const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
        const spaceBelow = window.innerHeight - rect.bottom - GAP;
        const spaceAbove = rect.top - GAP;
        const openUp = spaceBelow < Math.min(MAX_DROPDOWN_HEIGHT, 200) && spaceAbove > spaceBelow;
        const available = Math.max(0, openUp ? spaceAbove : spaceBelow);
        const maxHeight = Math.max(120, Math.min(MAX_DROPDOWN_HEIGHT, available));

        setDropdownPosition({
            left,
            width,
            top: openUp ? undefined : rect.bottom + GAP,
            bottom: openUp ? window.innerHeight - rect.top + GAP : undefined,
            maxHeight,
            placement: openUp ? 'up' : 'down',
        });
    };

    updateDropdownPosition();
    window.addEventListener('resize', updateDropdownPosition);
    window.addEventListener('scroll', updateDropdownPosition, true);
    return () => {
        window.removeEventListener('resize', updateDropdownPosition);
        window.removeEventListener('scroll', updateDropdownPosition, true);
    };
  }, [isDropdownOpen]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
        fullScreenRef.current?.requestFullscreen().catch((err) => {
             console.error(`Error attempting to enable full-screen mode: ${err.message}`);
        });
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    }
  };

  const handleToggleMute = () => {
      const muted = soundManager.toggleMute();
      setIsMuted(muted);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const showFeedback = (msg: string) => {
      setLastSavedMessage(msg);
      setTimeout(() => setLastSavedMessage(null), 3000);
  };

  // --- SAVE LOGIC ---
  const saveSession = async (durationMinutes: number, completedMode: string) => {
    const {
      user: currentUser,
      activeCategory: currentCat,
      activeClient: currentClient,
      activeProject: currentProject
    } = stateRef.current;

    cancelLiveClearTimeout();
    const savedSessionId = sessionMetaRef.current?.id ?? generateUUID();
    savingSessionIdRef.current = savedSessionId;
    
    const now = new Date();
    const effectiveDuration = Math.max(1, Math.round(durationMinutes));
    const startDate = new Date(now.getTime() - effectiveDuration * 60000);
    
    const newBlock = createSessionBlock({
        id: savedSessionId,
        durationMinutes: effectiveDuration,
        startDate,
        endDate: now,
        sessionMode: completedMode,
        category: currentCat,
        client: currentClient,
        project: currentProject,
    });

    if (currentUser?.isGuest) {
        showFeedback(`Saved ${effectiveDuration}m (Guest)`);
        if (onTimerComplete) onTimerComplete(newBlock);
        savingSessionIdRef.current = null;
        clearLiveSession(savedSessionId);
        return;
    }

    try {
        await addTimeBlock(newBlock, false);
        showFeedback(`Saved ${effectiveDuration}m session`);
        if (onTimerComplete) onTimerComplete(newBlock);
    } catch (error) {
        console.error("Failed to save timer session", error);
        showFeedback("Failed to save session");
    } finally {
        if (savingSessionIdRef.current === savedSessionId) {
            savingSessionIdRef.current = null;
        }
        clearLiveSession(savedSessionId);
    }
  };

  // --- IPC LISTENERS ---
  useEffect(() => {
      if (!(window as any).electron) return;

      // Listen for updates
      const updateId = (window as any).electron.receive('timer-update', (data: any) => {
          // Update Local State from Truth
          const nextStatus = data.status as TimerState;
          const previousStatus = lastTimerStatusRef.current;
          const nextSecondsRemaining = typeof data.secondsRemaining === 'number' ? data.secondsRemaining : 0;
          const nextTotalDuration = typeof data.totalDuration === 'number'
              ? data.totalDuration
              : nextSecondsRemaining;

          if (nextStatus === TimerState.RUNNING) {
              cancelLiveClearTimeout();
              if (previousStatus === TimerState.IDLE || !sessionMetaRef.current) {
                  const elapsedSeconds = Math.max(0, nextTotalDuration - nextSecondsRemaining);
                  sessionMetaRef.current = {
                      id: generateUUID(),
                      startedAt: Date.now() - elapsedSeconds * 1000,
                  };
              }
          } else if (nextStatus === TimerState.IDLE) {
              if (
                  sessionMetaRef.current &&
                  savingSessionIdRef.current !== sessionMetaRef.current.id
              ) {
                  scheduleClearForEndedSession();
              }
          }

          lastTimerStatusRef.current = nextStatus;
          setTimerState(nextStatus); // 'IDLE' | 'RUNNING' | 'PAUSED'
          setTimeLeft(data.secondsRemaining);
          if (typeof data.totalDuration === 'number') {
              setTotalDuration(data.totalDuration);
          }
          
          if (data.mode) setMode(data.mode);
          
          // Sync Active Category if changed externally
          // Note: We check if data.activeCategory exists to avoid nulling it out if payload is partial
          if (data.activeCategory !== undefined) {
              setActiveCategory(data.activeCategory);
          }
          if (data.activeClient !== undefined) {
              setActiveClient(data.activeClient);
          }
          if (data.activeProject !== undefined) {
              setActiveProject(data.activeProject);
          }
      });

      // Listen for completion (Trigger Save)
      const completeId = (window as any).electron.receive('timer-complete', (data: any) => {
          console.log("Timer complete received:", data);
          cancelLiveClearTimeout();
          soundManager.play('COMPLETE');
          saveSession(data.duration, data.mode);
      });

      return () => {
          cancelLiveClearTimeout();
          if ((window as any).electron.removeListener) {
            (window as any).electron.removeListener(updateId);
            (window as any).electron.removeListener(completeId);
          }
      };
  }, []);

  // Keep a live preview block updated for the timeline while a session is active.
  useEffect(() => {
      if (timerState === TimerState.IDLE) return;
      const meta = sessionMetaRef.current;
      if (!meta) return;

      const elapsedSeconds = Math.max(0, totalDuration - timeLeft);
      const startDate = new Date(meta.startedAt);
      const endDate = new Date(meta.startedAt + elapsedSeconds * 1000);

      const liveBlock = createSessionBlock({
          id: meta.id,
          durationMinutes: elapsedSeconds / 60,
          startDate,
          endDate,
          sessionMode: mode,
          category: activeCategory,
          client: activeClient,
          project: activeProject,
          isLive: true,
      });

      liveSessionChangeRef.current?.(liveBlock);
  }, [timerState, totalDuration, timeLeft, mode, activeCategory, activeClient, activeProject]);

  // --- ACTIONS (Send Commands) ---

  const sendCommand = (type: string, payload?: any) => {
      if ((window as any).electron) {
          (window as any).electron.send('timer-command', { type, payload });
      }
  };

  const switchTab = (tab: 'FOCUS' | 'BREAK') => {
    if (isTimerActive) return;
    const newMode: TimerVariant = tab === 'FOCUS' ? 'FOCUS_25' : 'BREAK_5'; 
    setMode(newMode);
    setTimeLeft(MODES[newMode].minutes * 60);
  };

  const toggleDuration = () => {
      if (isTimerActive) return;
      let newMode: TimerVariant = mode;
      if (mode === 'FOCUS_25') newMode = 'FOCUS_50';
      else if (mode === 'FOCUS_50') newMode = 'FOCUS_25';
      else if (mode === 'BREAK_5') newMode = 'BREAK_10';
      else if (mode === 'BREAK_10') newMode = 'BREAK_5';
      setMode(newMode);
      setTimeLeft(MODES[newMode].minutes * 60);
  };

  const handleStart = () => {
      soundManager.play('START');
      // Preserve any idle "+5 min" extension in the displayed duration.
      const minutes = timeLeft > 0 ? Math.max(1, Math.round(timeLeft / 60)) : MODES[mode].minutes;
      sendCommand('START', { minutes, mode });
  };

  const handleExtendTimer = () => {
      if (!isFocus || timerState !== TimerState.RUNNING) return;
      sendCommand('EXTEND', {
          minutes: 5,
          mode,
          baseMinutes: MODES[mode].minutes,
          currentSeconds: timeLeft,
      });
  };
  
  const handleStop = () => {
      sendCommand('STOP');
  };

  const toggleTimerPause = () => {
      if (timerState === TimerState.RUNNING) sendCommand('PAUSE');
      else if (timerState === TimerState.PAUSED) sendCommand('RESUME');
  };

  const handleSelectCategory = (cat: Category | null) => {
      // Optimistic update
      setActiveCategory(cat);
      setIsDropdownOpen(false);
      setEditingCategoryId(null);
      // Send Truth to Electron (null = Default / uncategorized)
      sendCommand('SET_CATEGORY', cat?.id ?? null);
      dropdownTriggerRef.current?.focus();
  };

  const focusCategoryOption = (mode: 'selected' | 'first' | 'last' = 'selected') => {
      const panel = dropdownPanelRef.current;
      if (!panel) return;
      const options = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-category-option]'));
      if (!options.length) return;
      const selected = options.find(option => option.getAttribute('aria-selected') === 'true');
      const target = mode === 'first'
          ? options[0]
          : mode === 'last'
              ? options[options.length - 1]
              : selected ?? options[0];
      target?.focus();
  };

  const handleCategoryTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (!isDropdownOpen) setIsDropdownOpen(true);
          requestAnimationFrame(() => focusCategoryOption('selected'));
      } else if (event.key === 'Escape' && isDropdownOpen) {
          event.preventDefault();
          setIsDropdownOpen(false);
          setEditingCategoryId(null);
      }
  };

  const handleCategoryPanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (editingCategoryId) {
              setEditingCategoryId(null);
              return;
          }
          setIsDropdownOpen(false);
          dropdownTriggerRef.current?.focus();
          return;
      }

      if (event.target instanceof HTMLInputElement) return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;

      const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-category-option]'));
      if (!options.length) return;
      event.preventDefault();
      const currentIndex = options.indexOf(document.activeElement as HTMLButtonElement);
      let nextIndex: number;
      if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = options.length - 1;
      else if (event.key === 'ArrowDown') nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % options.length;
      else nextIndex = currentIndex < 0 ? options.length - 1 : (currentIndex - 1 + options.length) % options.length;
      options[nextIndex]?.focus();
  };

  const handleSelectClient = (clientId: string) => {
      if (!clientId) {
          setActiveClient(null);
          sendCommand('SET_CLIENT', null);
          return;
      }
      const client = activeClients.find(c => c.id === clientId) ?? null;
      setActiveClient(client);
      // If the current project belongs to a different client, clear it.
      if (client && activeProject && activeProject.clientId && activeProject.clientId !== client.id) {
          setActiveProject(null);
          sendCommand('SET_PROJECT', null);
      }
      sendCommand('SET_CLIENT', client?.id ?? null);
  };

  const handleSelectProject = (projectId: string) => {
      if (!projectId) {
          setActiveProject(null);
          sendCommand('SET_PROJECT', null);
          return;
      }
      const project = activeProjects.find(p => p.id === projectId) ?? null;
      setActiveProject(project);
      // Selecting a project that belongs to a client auto-selects that client.
      if (project?.clientId) {
          const client = activeClients.find(c => c.id === project.clientId);
          if (client) {
              setActiveClient(client);
              sendCommand('SET_CLIENT', client.id);
          }
      }
      sendCommand('SET_PROJECT', project?.id ?? null);
  };

  const handleAddCategory = async () => {
    if (newCategoryTitle.trim()) {
        try {
            if (!user?.isGuest) {
                await addCategory(newCategoryTitle.trim(), newCategoryType);
            }
            if (onCategoryChange) onCategoryChange(); // Refresh App categories
            setNewCategoryTitle('');
            setIsAddingCategory(false);
            // Re-open dropdown to show new category
            setIsDropdownOpen(true);
            requestAnimationFrame(() => dropdownTriggerRef.current?.focus());
        } catch (e) { console.error(e); }
    }
  };

  const handleDeleteCategory = (id: string) => {
      setDeleteConfirmationId(id);
  };

  const executeDeleteCategory = async () => {
      if (!deleteConfirmationId) return;
      
      try {
          await deleteCategory(deleteConfirmationId);
          if (activeCategory?.id === deleteConfirmationId) {
              setActiveCategory(null); // Clear optimistic
              sendCommand('SET_CATEGORY', null); 
          }
          if (onCategoryChange) onCategoryChange();
      } catch(e) { console.error(e); }
      
      setDeleteConfirmationId(null);
  };

const handleEditCategory = async () => {
      const nameToSave = editingName.trim();
      if (editingCategoryId && nameToSave) {
          try {
              await updateCategory(editingCategoryId, nameToSave);
              
              // 1. Optimistic UI Update (Instant feedback)
              if (activeCategory?.id === editingCategoryId) {
                  setActiveCategory(prev => prev ? { ...prev, name: nameToSave } : null);
              }

              // 2. CRITICAL FIX: Force Sync Electron IMMEDIATELY
              // We construct the new list locally so we don't have to wait for the Parent -> Prop cycle
              // This prevents the "Stomp" bug where Electron sends back the old name.
              const updatedCategories = categories.map(c => 
                  c.id === editingCategoryId ? { ...c, name: nameToSave } : c
              );
              
              if ((window as any).electron) {
                  (window as any).electron.send('timer-command', {
                      type: 'SYNC_CATEGORIES',
                      payload: {
                          categories: updatedCategories,
                          // Explicitly tell Electron: "The active category has changed, update your cache NOW"
                          activeCategory: activeCategory?.id === editingCategoryId 
                              ? { ...activeCategory, name: nameToSave } 
                              : undefined
                      }
                  });
              }

              setEditingCategoryId(null);
              setEditingName('');
              requestAnimationFrame(() => {
                  const option = dropdownPanelRef.current?.querySelector<HTMLButtonElement>(
                      `[data-category-id="${editingCategoryId}"]`
                  );
                  (option ?? dropdownTriggerRef.current)?.focus();
              });
              
              if (onCategoryChange) onCategoryChange();
          } catch(e) { console.error(e); }
      }
  };

  const CurrentIcon = MODES[mode].icon;
  const isCategoryMenuOpen = isDropdownOpen && isFocus && !isTimerActive;

  const handleToggleWidget = () => {
      if ((window as any).electron) (window as any).electron.send('toggle-widget');
  };

  return (
    <div 
        ref={fullScreenRef}
        className="bg-card border border-border rounded-xl p-8 flex flex-col h-full max-w-2xl mx-auto relative shadow-2xl overflow-y-auto custom-scrollbar"
    >
      <div className={`absolute -top-32 -right-32 w-64 h-64 rounded-full blur-[100px] opacity-20 transition-all duration-700 pointer-events-none ${isFocus ? 'bg-accent-focus' : 'bg-accent-break'} ${timerState === TimerState.RUNNING ? 'scale-125 opacity-30' : ''}`} />

      <div className="absolute top-6 right-6 z-40 flex gap-2">
           <button onClick={handleToggleMute} className="text-gray-500 hover:text-white transition-colors p-2 rounded-lg hover:bg-white/5" title={isMuted ? "Unmute" : "Mute Sounds"}>
               {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
           </button>
           <button onClick={handleToggleWidget} className="text-gray-500 hover:text-white transition-colors p-2 rounded-lg hover:bg-white/5" title="Toggle Mini Widget"><Monitor size={20} /></button>
           <button onClick={toggleFullscreen} className="text-gray-500 hover:text-white transition-colors p-2 rounded-lg hover:bg-white/5" title={isFullscreen ? "Exit Full Screen" : "Enter Full Screen"}>{isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}</button>
      </div>

      <div className={`absolute top-4 left-1/2 -translate-x-1/2 z-50 transition-all duration-300 ${lastSavedMessage ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2 pointer-events-none'}`}>
          <div className="bg-accent-focus/10 border border-accent-focus/30 text-accent-focus px-3 py-1.5 rounded-lg flex items-center gap-2 text-sm font-medium shadow-lg backdrop-blur-md">
              <Save size={14} />{lastSavedMessage}
          </div>
      </div>

      <div className="flex flex-col items-center mb-8 z-10 relative mt-4">
        <div className="flex p-1 bg-[#0f1117] rounded-lg border border-[#2a2d36] mb-6">
            <button onClick={() => switchTab('FOCUS')} disabled={isTimerActive} className={`px-6 py-2 rounded-md text-sm font-medium transition-all duration-200 ${isFocus ? 'bg-[#2a2d36] text-white shadow-sm' : 'text-gray-500 hover:text-gray-300'} ${isTimerActive ? 'opacity-50 cursor-not-allowed' : ''}`}>Focus</button>
            <button onClick={() => switchTab('BREAK')} disabled={isTimerActive} className={`px-6 py-2 rounded-md text-sm font-medium transition-all duration-200 ${!isFocus ? 'bg-[#2a2d36] text-white shadow-sm' : 'text-gray-500 hover:text-gray-300'} ${isTimerActive ? 'opacity-50 cursor-not-allowed' : ''}`}>Break</button>
        </div>
        
        <button onClick={toggleDuration} disabled={isTimerActive} className={`group flex items-center gap-2 px-4 py-1.5 rounded-full border bg-opacity-10 transition-all active:scale-95 ${isFocus ? 'bg-green-500/10 border-green-500/20 text-accent-focus hover:bg-green-500/20' : 'bg-orange-500/10 border-orange-500/20 text-accent-break hover:bg-orange-500/20'} ${isTimerActive ? 'opacity-50 cursor-not-allowed grayscale' : ''}`}>
            <CurrentIcon size={14} />
            <span className="text-xs font-semibold tracking-wide uppercase">{isFocus ? 'Focus' : 'Break'} ({MODES[mode].minutes}m)</span>
            {!isTimerActive && <RefreshCw size={10} className="opacity-50 group-hover:rotate-180 transition-transform duration-500" />}
        </button>
      </div>

      {/* --- ADD CATEGORY UI --- */}
      <div className={`relative mb-4 z-30 transition-all duration-300 ${isFocus && !isTimerActive ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none h-0 mb-0'}`}>
        <span id="category-label" className={`text-xs text-gray-500 mb-1 block uppercase tracking-wider text-center ${isTimerActive ? 'opacity-50' : ''}`}>Current Category</span>
            
            {/* TOGGLE BETWEEN SELECT MODE AND ADD MODE */}
            {!isAddingCategory ? (
                <div className="flex gap-2 max-w-sm mx-auto">
                    <div className="relative flex-1" ref={dropdownRef}>
                        <button 
                            ref={dropdownTriggerRef}
                            id="category-trigger"
                            type="button"
                            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                            onKeyDown={handleCategoryTriggerKeyDown}
                            disabled={isTimerActive}
                            aria-haspopup="listbox"
                            aria-expanded={isCategoryMenuOpen}
                            aria-controls="category-dropdown"
                            aria-labelledby="category-label category-trigger-value"
                            className={`w-full ${DROPDOWN_TRIGGER_BASE} p-3 font-medium group ${isTimerActive ? 'cursor-not-allowed opacity-50' : ''}`}
                        >
                             <>
                                <span id="category-trigger-value" className={`font-medium truncate ${activeCategory ? '' : 'text-gray-400'}`}>
                                    {activeCategory ? activeCategory.name : 'Default'}
                                </span>
                                <ChevronDown size={16} aria-hidden="true" className={`text-gray-400 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} />
                             </>
                        </button>
                        {createPortal(
                            <div
                                ref={dropdownPanelRef}
                                id="category-dropdown"
                                role="listbox"
                                aria-labelledby="category-label"
                                aria-hidden={!isCategoryMenuOpen}
                                inert={isCategoryMenuOpen ? undefined : true}
                                onKeyDown={handleCategoryPanelKeyDown}
                                style={{
                                    left: dropdownPosition?.left ?? 0,
                                    top: dropdownPosition?.top,
                                    bottom: dropdownPosition?.bottom,
                                    width: dropdownPosition?.width,
                                    maxHeight: dropdownPosition?.maxHeight ?? 256,
                                    transformOrigin: dropdownPosition?.placement === 'up' ? 'bottom' : 'top',
                                    visibility: dropdownPosition ? undefined : 'hidden',
                                }}
                                className={`${DROPDOWN_PANEL_BASE} ${dropdownPanelStateClass(isCategoryMenuOpen)}`}
                            >
                                <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
                                    <div className="border-b border-[#2a2d36] last:border-0">
                                        <button
                                            type="button"
                                            role="option"
                                            aria-selected={!activeCategory}
                                            data-category-option
                                            onClick={() => handleSelectCategory(null)}
                                            className={dropdownOptionClass(!activeCategory)}
                                        >
                                            <span className="truncate">Default</span>
                                            {!activeCategory && <Check size={14} aria-hidden="true" className="text-accent-focus shrink-0" />}
                                        </button>
                                    </div>
                                    {categories.map(cat => {
                                        const isActive = activeCategory?.id === cat.id;
                                        return (
                                        <div key={cat.id} className="group border-b border-[#2a2d36] last:border-0">
                                            {editingCategoryId === cat.id ? (
                                                <div className="flex items-center p-2 gap-2 bg-[#2a2d36]">
                                                    <input 
                                                        aria-label={`Rename ${cat.name}`}
                                                        className="flex-1 bg-[#1a1d24] border border-[#3f434e] rounded px-2 py-1 text-sm text-white focus:outline-none focus:border-accent-focus focus:ring-1 focus:ring-accent-focus/50"
                                                        value={editingName}
                                                        onChange={(e) => setEditingName(e.target.value)}
                                                        autoFocus
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                                e.preventDefault();
                                                                handleEditCategory();
                                                            }
                                                            if (e.key === 'Escape') {
                                                                e.stopPropagation();
                                                                setEditingCategoryId(null);
                                                            }
                                                        }}
                                                        onClick={(e) => e.stopPropagation()}
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={(e) => { e.stopPropagation(); handleEditCategory(); }}
                                                        aria-label={`Save new name for ${cat.name}`}
                                                        className="p-1 text-accent-focus hover:bg-white/5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60"
                                                    >
                                                        <Check size={14} aria-hidden="true" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => { e.stopPropagation(); setEditingCategoryId(null); }}
                                                        aria-label="Cancel renaming category"
                                                        className="p-1 text-gray-400 hover:text-white hover:bg-white/5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60"
                                                    >
                                                        <X size={14} aria-hidden="true" />
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className={`flex items-center justify-between w-full transition-colors ${isActive ? 'bg-accent-focus/10' : 'hover:bg-[#2a2d36]'}`}>
                                                    <button
                                                        type="button"
                                                        role="option"
                                                        aria-selected={isActive}
                                                        data-category-option
                                                        data-category-id={cat.id}
                                                        onClick={() => handleSelectCategory(cat)}
                                                        className={`flex-1 ${DROPDOWN_OPTION_BASE} ${isActive ? 'text-accent-focus' : 'text-gray-200'}`}
                                                    >
                                                        <span className="truncate">{cat.name}</span>
                                                        {isActive && <Check size={14} aria-hidden="true" className="text-accent-focus shrink-0" />}
                                                    </button>
                                                    {!user?.isGuest && (
                                                        <div className="flex items-center gap-1 pr-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity [@media(hover:none)]:opacity-100">
                                                            <button 
                                                                type="button"
                                                                onClick={(e) => { 
                                                                    e.stopPropagation(); 
                                                                    setEditingCategoryId(cat.id); 
                                                                    setEditingName(cat.name); 
                                                                }} 
                                                                className="p-1.5 text-gray-500 hover:text-white rounded-md hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60 focus-visible:text-white"
                                                                title="Rename"
                                                                aria-label={`Rename ${cat.name}`}
                                                            >
                                                                <Edit2 size={12} aria-hidden="true" />
                                                            </button>
                                                            <button 
                                                                type="button"
                                                                onClick={(e) => { 
                                                                    e.stopPropagation(); 
                                                                    handleDeleteCategory(cat.id); 
                                                                }} 
                                                                className="p-1.5 text-gray-500 hover:text-red-400 rounded-md hover:bg-red-500/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60"
                                                                title="Delete"
                                                                aria-label={`Delete ${cat.name}`}
                                                            >
                                                                <Trash2 size={12} aria-hidden="true" />
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        );
                                    })}
                                </div>
                            </div>,
                            document.body
                        )}
                    </div>
                    
                    <button 
                        type="button"
                        onClick={() => { setIsAddingCategory(true); setIsDropdownOpen(false); setNewCategoryTitle(''); setNewCategoryType('focus'); }}
                        disabled={isTimerActive}
                        aria-label="Add new category"
                        className={`bg-[#2a2d36] hover:bg-[#323640] border border-[#3f434e] rounded-lg px-3 flex items-center justify-center text-gray-400 hover:text-accent-focus transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60 ${isTimerActive ? 'cursor-not-allowed opacity-50' : ''}`}
                        title="Add new category"
                    >
                        <Plus size={20} aria-hidden="true" />
                    </button>
                </div>
            ) : (
                /* ADD NEW CATEGORY FORM */
                <div className="category-add-form flex gap-2 max-w-sm mx-auto">
                    <input 
                        type="text" 
                        aria-label="New category name"
                        value={newCategoryTitle}
                        onChange={(e) => setNewCategoryTitle(e.target.value)}
                        placeholder="New category name..."
                        className="flex-1 bg-[#1a1d24] border border-[#3f434e] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-focus focus:ring-1 focus:ring-accent-focus/50 transition-colors placeholder:text-gray-600"
                        autoFocus
                        onKeyDown={(e) => e.key === 'Enter' && handleAddCategory()}
                    />
                    <button 
                        type="button"
                        onClick={handleAddCategory}
                        aria-label="Create category"
                        className="bg-accent-focus/10 border border-accent-focus/30 text-accent-focus hover:bg-accent-focus/20 rounded-lg px-3 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60"
                    >
                        <Check size={18} aria-hidden="true" />
                    </button>
                    <button 
                        type="button"
                        onClick={() => setIsAddingCategory(false)}
                        aria-label="Cancel adding category"
                        className="bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 rounded-lg px-3 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus/60"
                    >
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>
            )}
      </div>

      {/* --- CLIENT / PROJECT SELECTORS --- */}
      <div className={`relative mb-8 z-20 transition-all duration-300 ${isFocus && !isTimerActive ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none h-0 mb-0'}`}>
        <div className="grid grid-cols-2 gap-2 max-w-sm mx-auto">
            <div>
                <label id="focus-client-label" className={`text-[10px] text-gray-500 mb-1 block uppercase tracking-wider text-center ${isTimerActive ? 'opacity-50' : ''}`}>Client (optional)</label>
                <Dropdown
                    value={activeClient?.id ?? ''}
                    onChange={handleSelectClient}
                    options={[
                        { value: '', label: 'No client' },
                        ...activeClients.map(client => ({ value: client.id, label: client.name })),
                    ]}
                    disabled={isTimerActive}
                    placeholder="No client"
                    labelledBy="focus-client-label"
                    triggerClassName="p-2.5 text-sm"
                />
            </div>
            <div>
                <label id="focus-project-label" className={`text-[10px] text-gray-500 mb-1 block uppercase tracking-wider text-center ${isTimerActive ? 'opacity-50' : ''}`}>Project (optional)</label>
                <Dropdown
                    value={activeProject?.id ?? ''}
                    onChange={handleSelectProject}
                    options={[
                        { value: '', label: 'No project' },
                        ...selectableProjects.map(project => ({ value: project.id, label: project.name })),
                    ]}
                    disabled={isTimerActive}
                    placeholder="No project"
                    labelledBy="focus-project-label"
                    triggerClassName="p-2.5 text-sm"
                />
            </div>
        </div>
      </div>

      <div onClick={toggleTimerPause} className={`flex-1 flex flex-col items-center justify-center mb-8 z-10 min-h-[120px] shrink-0 relative group ${timerState !== TimerState.IDLE ? 'cursor-pointer' : ''}`}>
        <div className={`text-7xl sm:text-8xl font-mono font-bold tracking-wider mb-4 transition-all duration-500 select-none ${timerState === TimerState.RUNNING ? `${MODES[mode].color} drop-shadow-[0_0_20px_rgba(0,0,0,0.5)]` : timerState === TimerState.PAUSED ? 'text-gray-500' : 'text-white'}`}>
          {formatTime(timeLeft)}
        </div>
        <p className="text-gray-400 text-base font-medium text-center">{timerState === TimerState.PAUSED ? 'Timer Paused' : timerState === TimerState.RUNNING ? (isFocus ? 'Stay focused.' : 'Take a breath.') : 'Ready to start?'}</p>
      </div>

      {isFocus && timerState === TimerState.RUNNING && (
        <div className="flex justify-center w-full z-40 relative mb-4">
           <button
              onClick={handleExtendTimer}
              title="Extend focus timer by 5 minutes"
              className="px-4 py-2 rounded-lg bg-[#2a2d36] hover:bg-[#323640] border border-[#3f434e] text-accent-focus text-xs font-semibold transition-colors flex items-center gap-1.5 active:scale-95"
           >
              <Plus size={14} /> 5 min
           </button>
        </div>
      )}

      <div className="flex justify-center w-full z-40 mt-auto relative">
         <button onClick={timerState === TimerState.IDLE ? handleStart : handleStop} className={`px-10 py-3 rounded-xl font-bold transition-all shadow-lg hover:brightness-110 active:scale-95 flex items-center gap-2 ${timerState === TimerState.IDLE ? MODES[mode].bg + ' text-black' : 'bg-[#2a2d36] text-white border border-[#3f434e] hover:bg-red-500/10 hover:border-red-500/50 hover:text-red-400'}`}>
            {timerState === TimerState.IDLE ? <><Play size={18} fill="currentColor" /> Start</> : <><Square size={18} fill="currentColor" /> Stop</>}
         </button>
      </div>
      
       {isDevMode && <button onClick={() => sendCommand('START', { minutes: 0.1, mode })} className="absolute bottom-4 left-4 z-50 px-3 py-1.5 bg-yellow-500/10 border border-yellow-500/30 text-yellow-500 text-xs font-mono rounded hover:bg-yellow-500/20 transition-colors flex items-center gap-2"><Zap size={12} /> DEV: TEST COMPLETE</button>}

       {/* Delete Confirmation Modal */}
       {deleteConfirmationId && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                <div className="bg-[#1a1d24] border border-[#2a2d36] rounded-xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
                    <div className="p-6">
                        <div className="flex items-center gap-3 mb-4">
                            <div className="p-3 rounded-full bg-red-500/10 text-red-500 shrink-0">
                                <AlertTriangle size={24} />
                            </div>
                            <h3 className="text-xl font-bold text-white">Delete Category?</h3>
                        </div>
                        
                        <p className="text-gray-400 mb-6 text-sm leading-relaxed">
                            Are you sure you want to delete this category? This action cannot be undone.
                        </p>

                        <div className="flex gap-3 justify-end">
                            <button 
                                onClick={() => setDeleteConfirmationId(null)}
                                className="px-4 py-2 rounded-lg text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={executeDeleteCategory}
                                className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-red-600 hover:bg-red-700 transition-colors shadow-lg flex items-center gap-2"
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            </div>
       )}
    </div>
  );
};
