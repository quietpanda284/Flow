
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Sidebar } from './components/Sidebar';
import { MetricsBar } from './components/MetricsBar';
import { CategoryBreakdown } from './components/CategoryBreakdown';
import { FocusTimer } from './components/FocusTimer';
import { VerticalTimeline } from './components/VerticalTimeline';
import { WeeklyView } from './components/WeeklyView';
import { DateController } from './components/DateController';
import { TrendsView } from './components/TrendsView';
import { ProjectsPage } from './components/ProjectsPage';
import { ClientsPage } from './components/ClientsPage';
import { BackendTest } from './components/BackendTest';
import { SettingsPage } from './components/SettingsPage';
import { AccountPage } from './components/AccountPage';
import { ConnectionWarning } from './components/ConnectionWarning';
import { LoginPage } from './components/LoginPage';
import { WindowControls } from './components/WindowControls';
import { TimeBlock, Category, Client, Project } from './types';
import {
    getCategories, getActualBlocks, getPlannedBlocks, addTimeBlock, updateTimeBlock, deleteTimeBlock,
    getClients, getProjects, addClient, updateClient, deleteClient,
    addProject, updateProject, deleteProject
} from './services/api';
import { calculateScheduleMetrics } from './utils/analytics';
import { MASTER_CATEGORIES } from './constants';
import { Loader2 } from 'lucide-react';
import { useAuth } from './context/AuthContext';

export default function App() {
  const { user, isLoading: isAuthLoading, logout } = useAuth();
  const [currentPage, setCurrentPage] = useState('Home');
  
  const [isDevMode, setIsDevMode] = useState(() => {
    try {
      return localStorage.getItem('flowstate_dev_mode') === 'true';
    } catch (e) {
      return false;
    }
  });

  useEffect(() => {
    localStorage.setItem('flowstate_dev_mode', String(isDevMode));
  }, [isDevMode]);

  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<'day' | 'week'>('day');

  const [actualBlocks, setActualBlocks] = useState<TimeBlock[]>([]);
  const [liveSessionBlock, setLiveSessionBlock] = useState<TimeBlock | null>(null);
  const [plannedBlocks, setPlannedBlocks] = useState<TimeBlock[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [isDataLoading, setIsDataLoading] = useState(true);
  
  const [connectionError, setConnectionError] = useState(false);
  const [showWarning, setShowWarning] = useState(false);

  const homeScrollRef = useRef<number | null>(null);
  const planScrollRef = useRef<number | null>(null);
  const lastFetchIdRef = useRef(0);

  const toDateStr = (d: Date) => {
    const offset = d.getTimezoneOffset();
    const local = new Date(d.getTime() - (offset * 60 * 1000));
    return local.toISOString().split('T')[0];
  };

  const currentDateStr = toDateStr(currentDate);
  const dayName = currentDate.toLocaleDateString('en-US', { weekday: 'long' });
  const fullDate = currentDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  useEffect(() => {
    if (!user) {
      setCurrentPage('Home');
      // Avoid leaking one account's clients/projects into Guest Mode or another account.
      setClients([]);
      setProjects([]);
    }
  }, [user]);

  const fetchData = async (background = false) => {
    if (!user) return; 
    
    if (user.isGuest) {
        if (!background) {
            setCategories(MASTER_CATEGORIES);
            setIsDataLoading(false);
        }
        return;
    }

    const fetchId = ++lastFetchIdRef.current;

    if (!background) setIsDataLoading(true);
    setConnectionError(false);
    
    let startStr = currentDateStr;
    let endStr = undefined;

    if (viewMode === 'week') {
        const day = currentDate.getDay();
        const diff = currentDate.getDate() - day + (day === 0 ? -6 : 1);
        const monday = new Date(currentDate);
        monday.setDate(diff);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        startStr = toDateStr(monday);
        endStr = toDateStr(sunday);
    }

    try {
        const [cats, clientList, projectList, actual, planned] = await Promise.all([
            getCategories(),
            getClients(),
            getProjects(),
            getActualBlocks(startStr, endStr),
            getPlannedBlocks(startStr, endStr)
        ]);

        if (fetchId !== lastFetchIdRef.current) return;

        setCategories(cats);
        setClients(clientList);
        setProjects(projectList);
        setActualBlocks(actual);
        setPlannedBlocks(planned);
        setShowWarning(false);
    } catch (error) {
        if (fetchId !== lastFetchIdRef.current) return;
        console.error("Failed to fetch data:", error);
        setConnectionError(true);
        if (!background) setShowWarning(true);
    } finally {
        if (fetchId === lastFetchIdRef.current) {
            setIsDataLoading(false);
        }
    }
  };

  useEffect(() => {
    if (user) {
        fetchData(); 
    }
  }, [currentPage, user, currentDateStr, viewMode]); 
  
  useEffect(() => {
      if (!user) return;
      const intervalId = setInterval(() => {
            fetchData(true);
      }, 30000); 
      return () => clearInterval(intervalId);
  }, [user, currentDateStr, viewMode]);

  const { missedMinutes, unplannedMinutes, adherenceRate, totalPlannedMinutes, totalActualMinutes } = useMemo(() => calculateScheduleMetrics(plannedBlocks, actualBlocks), [plannedBlocks, actualBlocks]);

  const timelineActualBlocks = useMemo(() => {
      if (!liveSessionBlock) return actualBlocks;
      const liveDate = liveSessionBlock.date;
      if (viewMode === 'day') {
          if (liveDate && liveDate !== currentDateStr) return actualBlocks;
      } else if (liveDate) {
          const day = currentDate.getDay();
          const diff = currentDate.getDate() - day + (day === 0 ? -6 : 1);
          const monday = new Date(currentDate);
          monday.setDate(diff);
          const sunday = new Date(monday);
          sunday.setDate(monday.getDate() + 6);
          if (liveDate < toDateStr(monday) || liveDate > toDateStr(sunday)) return actualBlocks;
      }
      if (actualBlocks.some(block => block.id === liveSessionBlock.id)) return actualBlocks;
      return [...actualBlocks, liveSessionBlock];
  }, [actualBlocks, liveSessionBlock, currentDateStr, currentDate, viewMode]);

  // --- CLIENT / PROJECT CRUD (API for accounts, in-memory for guests) ---

  const handleAddClient = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name required');
    if (user?.isGuest) {
      const existing = clients.find(c => c.name.trim().toLowerCase() === trimmed.toLowerCase());
      if (existing) {
        if (!existing.isDeleted) throw new Error('Client already exists');
        setClients(prev => prev.map(c => c.id === existing.id ? { ...c, name: trimmed, isDeleted: false } : c));
        return;
      }
      setClients(prev => [...prev, { id: `guest-client-${Date.now()}`, name: trimmed, isDeleted: false }]);
      return;
    }
    await addClient(trimmed);
    await fetchData(true);
  };

  const handleUpdateClient = async (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name required');
    if (user?.isGuest) {
      const collision = clients.find(c => c.id !== id && c.name.trim().toLowerCase() === trimmed.toLowerCase());
      if (collision) throw new Error('Client name already exists');
      setClients(prev => prev.map(c => c.id === id ? { ...c, name: trimmed } : c));
      return;
    }
    await updateClient(id, trimmed);
    await fetchData(true);
  };

  const handleDeleteClient = async (id: string) => {
    if (user?.isGuest) {
      setClients(prev => prev.map(c => c.id === id ? { ...c, isDeleted: true } : c));
      setProjects(prev => prev.map(p => (p.clientId === id && !p.isDeleted) ? { ...p, clientId: null } : p));
      return;
    }
    await deleteClient(id);
    await fetchData(true);
  };

  const handleAddProject = async (name: string, clientId: string | null) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name required');
    if (user?.isGuest) {
      if (clientId && !clients.some(c => c.id === clientId && !c.isDeleted)) throw new Error('Client not found');
      const existing = projects.find(p => p.name.trim().toLowerCase() === trimmed.toLowerCase());
      if (existing) {
        if (!existing.isDeleted) throw new Error('Project already exists');
        setProjects(prev => prev.map(p => p.id === existing.id ? { ...p, name: trimmed, clientId: clientId || null, isDeleted: false } : p));
        return;
      }
      setProjects(prev => [...prev, { id: `guest-project-${Date.now()}`, name: trimmed, clientId: clientId || null, isDeleted: false }]);
      return;
    }
    await addProject(trimmed, clientId);
    await fetchData(true);
  };

  const handleUpdateProject = async (id: string, name: string, clientId: string | null) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name required');
    if (user?.isGuest) {
      if (clientId && !clients.some(c => c.id === clientId && !c.isDeleted)) throw new Error('Client not found');
      const collision = projects.find(p => p.id !== id && p.name.trim().toLowerCase() === trimmed.toLowerCase());
      if (collision) throw new Error('Project name already exists');
      setProjects(prev => prev.map(p => p.id === id ? { ...p, name: trimmed, clientId: clientId || null } : p));
      return;
    }
    await updateProject(id, trimmed, clientId);
    await fetchData(true);
  };

  const handleDeleteProject = async (id: string) => {
    if (user?.isGuest) {
      setProjects(prev => prev.map(p => p.id === id ? { ...p, isDeleted: true } : p));
      return;
    }
    await deleteProject(id);
    await fetchData(true);
  };

  const handleAddBlock = async (newBlock: TimeBlock) => {
    const blockWithDate = { ...newBlock, date: currentDateStr };
    const tempBlock = { ...blockWithDate };

    if (user?.isGuest) {
        setPlannedBlocks((prev) => [...prev, { ...tempBlock, id: `guest-${Date.now()}` }]);
        return;
    }

    setPlannedBlocks((prev) => [...prev, tempBlock]);
    try {
        const savedBlock = await addTimeBlock(blockWithDate, true);
        setPlannedBlocks((prev) => prev.map(b => b.id === tempBlock.id ? savedBlock : b));
    } catch (e) {
        console.error("Failed to save block", e);
        setPlannedBlocks((prev) => prev.filter(b => b.id !== tempBlock.id));
        setConnectionError(true);
        setShowWarning(true);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    const prevBlocks = [...plannedBlocks];
    setPlannedBlocks((prev) => prev.filter((b) => b.id !== blockId));
    if (user?.isGuest) return;

    try {
        const success = await deleteTimeBlock(blockId);
        if (!success) throw new Error("Delete failed");
    } catch (e) {
        setPlannedBlocks(prevBlocks);
        setConnectionError(true);
        setShowWarning(true);
    }
  };

  const handleUpdateBlock = async (updatedBlock: TimeBlock) => {
    const prevBlocks = [...plannedBlocks];
    setPlannedBlocks((prev) => prev.map((b) => (b.id === updatedBlock.id ? updatedBlock : b)));
    if (user?.isGuest) return;

    try {
        const success = await updateTimeBlock(updatedBlock);
        if (!success) throw new Error("Update failed");
    } catch (e) {
        setPlannedBlocks(prevBlocks);
        setConnectionError(true);
        setShowWarning(true);
    }
  };

  const handleTimerComplete = (newBlock?: TimeBlock) => {
      if (newBlock) {
          setActualBlocks(prev => (
              prev.some(block => block.id === newBlock.id) ? prev : [...prev, newBlock]
          ));
      }
      if (!user?.isGuest) {
          fetchData(true);
      }
  };

  if (isAuthLoading) {
      return (
          <div className="min-h-screen bg-[#0f1117] flex items-center justify-center app-drag-region">
              <Loader2 className="animate-spin text-accent-focus" size={32} />
          </div>
      );
  }

  if (!user) {
      return <LoginPage />;
  }

  return (
    <div className="min-h-screen bg-background text-gray-200 font-sans selection:bg-accent-focus selection:text-black">
      {/* Draggable Title Bar Area */}
      <div className="fixed top-0 left-0 right-0 h-8 z-50 app-drag-region" />
      
      {/* Window Controls */}
      <WindowControls />

      <Sidebar activePage={currentPage} onNavigate={setCurrentPage} isDevMode={isDevMode} />
      
      <main
        className={
          currentPage === 'Trends'
            ? 'relative flex h-screen flex-col overflow-hidden pt-9 pb-4 pl-[4.75rem] pr-4'
            : 'pl-20 pr-8 py-8 min-h-screen max-w-[1600px] mx-auto relative pt-16'
        }
      >
        
        <header className="flex shrink-0 justify-between items-center mb-8">
            <div>
                <h1 className="text-3xl font-display font-bold text-white tracking-wide">
                    {currentPage === 'Home' ? 'Mission Control' : 
                     currentPage === 'Trends' ? 'Productivity' : 
                     currentPage === 'Plan' ? 'Daily Planning' : 
                     currentPage === 'Projects' ? 'Projects' :
                     currentPage === 'Clients' ? 'Clients' :
                     currentPage === 'Test' ? 'System Tools' : 
                     currentPage === 'Settings' ? 'Preferences' : 
                     currentPage === 'Account' ? 'Account' :
                     'Focus Session'}
                </h1>
            </div>
            <div className="flex items-center gap-4">
                {!isDataLoading && connectionError && (
                    <div className="flex items-center gap-2 px-3 py-1 bg-red-500/10 rounded-full border border-red-500/20 animate-in fade-in">
                        <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                        <span className="text-xs text-red-400">Offline</span>
                    </div>
                )}
                {user.isGuest && (
                    <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-accent-focus/10 rounded-full border border-accent-focus/20">
                        <div className="w-2 h-2 rounded-full bg-accent-focus" />
                        <span className="text-xs text-accent-focus font-bold uppercase tracking-wider">Guest Mode</span>
                    </div>
                )}
                <div className="text-right hidden sm:block border-l border-border pl-4">
                    <div className="text-sm font-medium text-white">{dayName}</div>
                    <div className="text-xs text-gray-500">{fullDate}</div>
                </div>
            </div>
        </header>

        {currentPage === 'Home' && (
            <>
                {viewMode === 'day' && (
                    <MetricsBar 
                        plannedMinutes={totalPlannedMinutes} 
                        actualMinutes={totalActualMinutes}
                        missedMinutes={missedMinutes}
                        unplannedMinutes={unplannedMinutes}
                        adherenceRate={adherenceRate}
                    />
                )}
                <DateController 
                    currentDate={currentDate} 
                    onDateChange={setCurrentDate} 
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                />
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 h-[600px]">
                        {viewMode === 'week' ? (
                            <WeeklyView 
                                blocks={timelineActualBlocks} 
                                currentDate={currentDate} 
                                categories={categories} 
                                clients={clients}
                                projects={projects}
                            />
                        ) : (
                            <VerticalTimeline 
                                plannedBlocks={plannedBlocks} 
                                actualBlocks={timelineActualBlocks}
                                categories={categories}
                                clients={clients}
                                projects={projects}
                                onAddBlock={() => {}}
                                isInteractive={false}
                                viewMode="review"
                                initialScrollTop={homeScrollRef.current}
                                onScroll={(scrollTop) => { homeScrollRef.current = scrollTop; }}
                            />
                        )}
                    </div>
                    <div className="lg:col-span-1 h-[600px] flex flex-col">
                        <CategoryBreakdown timeBlocks={actualBlocks} categories={categories} />
                    </div>
                </div>
            </>
        )}

        {currentPage === 'Plan' && (
             <div className="flex flex-col h-[700px]">
                 <DateController 
                    currentDate={currentDate} 
                    onDateChange={setCurrentDate} 
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                />
                {viewMode === 'week' ? (
                    <div className="flex-1">
                        <WeeklyView 
                            blocks={plannedBlocks} 
                            currentDate={currentDate} 
                            categories={categories} 
                            clients={clients}
                            projects={projects}
                        />
                         <p className="text-xs text-center text-gray-500 mt-2">Switch to Day view to edit blocks</p>
                    </div>
                ) : (
                     <VerticalTimeline 
                        plannedBlocks={plannedBlocks} 
                        actualBlocks={[]} 
                        categories={categories}
                        clients={clients}
                        projects={projects}
                        onAddBlock={handleAddBlock} 
                        onDeleteBlock={handleDeleteBlock}
                        onUpdateBlock={handleUpdateBlock}
                        isInteractive={true}
                        viewMode="plan"
                        initialScrollTop={planScrollRef.current}
                        onScroll={(scrollTop) => { planScrollRef.current = scrollTop; }}
                     />
                )}
             </div>
        )}

        {currentPage === 'Trends' && (
            <TrendsView
                currentActualBlocks={actualBlocks}
                guestBlocks={actualBlocks}
                isGuest={!!user.isGuest}
            />
        )}

        {currentPage === 'Projects' && (
            <ProjectsPage
                projects={projects}
                clients={clients}
                onAdd={handleAddProject}
                onUpdate={handleUpdateProject}
                onDelete={handleDeleteProject}
            />
        )}

        {currentPage === 'Clients' && (
            <ClientsPage
                clients={clients}
                projects={projects}
                onAdd={handleAddClient}
                onUpdate={handleUpdateClient}
                onDelete={handleDeleteClient}
            />
        )}

        <div className={`transition-opacity duration-300 ${currentPage === 'Focus' ? 'block opacity-100' : 'hidden opacity-0 h-0 overflow-hidden'}`}>
             <div className="flex items-center justify-center min-h-[600px] h-[calc(100vh-160px)]">
                <div className="w-full max-w-3xl h-full">
                    <FocusTimer 
                        onTimerComplete={handleTimerComplete} 
                        onLiveSessionChange={setLiveSessionBlock}
                        isDevMode={isDevMode} 
                        categories={categories} 
                        clients={clients}
                        projects={projects}
                        isDataLoaded={!isDataLoading}
                        onCategoryChange={() => fetchData(true)}
                    />
                </div>
            </div>
        </div>

        {currentPage === 'Test' && isDevMode && !user.isGuest && (
            <div className="flex items-center justify-center min-h-[600px] h-[calc(100vh-160px)]">
                <BackendTest onDataChanged={() => fetchData()} />
            </div>
        )}
        
        {currentPage === 'Settings' && (
            <div className="flex items-center justify-center min-h-[600px] h-[calc(100vh-160px)]">
                <SettingsPage isDevMode={isDevMode} onToggleDevMode={setIsDevMode} />
            </div>
        )}

        {currentPage === 'Account' && (
            <div className="flex items-center justify-center min-h-[600px] h-[calc(100vh-160px)]">
                <AccountPage />
            </div>
        )}

      </main>

      {showWarning && <ConnectionWarning onClose={() => setShowWarning(false)} />}
    </div>
  );
}
