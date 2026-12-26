import React, { useMemo, useState } from 'react';
import { FolderKanban, Plus, Edit2, Trash2, Check, X } from 'lucide-react';
import { Client, Project } from '../types';

interface ProjectsPageProps {
    projects: Project[];
    clients: Client[];
    onAdd: (name: string, clientId: string | null) => Promise<void>;
    onUpdate: (id: string, name: string, clientId: string | null) => Promise<void>;
    onDelete: (id: string) => Promise<void>;
}

const selectClass = 'w-full bg-[#1a1d24] border border-[#3f434e] rounded px-2 py-1.5 text-sm text-white focus:outline-none focus:border-accent-focus';

export const ProjectsPage: React.FC<ProjectsPageProps> = ({ projects, clients, onAdd, onUpdate, onDelete }) => {
    const [newName, setNewName] = useState('');
    const [newClientId, setNewClientId] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [editingClientId, setEditingClientId] = useState('');
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const activeClients = useMemo(() => clients.filter(c => !c.isDeleted), [clients]);
    const activeProjects = useMemo(() => projects.filter(p => !p.isDeleted), [projects]);
    const clientNames = useMemo(() => new Map(clients.map(c => [c.id, c.name])), [clients]);

    const run = async (fn: () => Promise<void>) => {
        setError(null);
        setBusy(true);
        try {
            await fn();
        } catch (e: any) {
            setError(e?.message || 'Something went wrong');
        } finally {
            setBusy(false);
        }
    };

    const handleAdd = () => {
        const name = newName.trim();
        if (!name) return;
        return run(async () => {
            await onAdd(name, newClientId || null);
            setNewName('');
            setNewClientId('');
        });
    };

    const handleSaveEdit = () => {
        if (!editingId) return;
        const name = editingName.trim();
        if (!name) return;
        return run(async () => {
            await onUpdate(editingId, name, editingClientId || null);
            setEditingId(null);
            setEditingName('');
            setEditingClientId('');
        });
    };

    const handleDelete = (id: string) => {
        return run(async () => {
            await onDelete(id);
            setDeletingId(null);
        });
    };

    return (
        <div className="max-w-3xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="bg-card border border-border rounded-xl p-8 shadow-2xl">
                <div className="flex items-center gap-5 mb-8 pb-6 border-b border-border">
                    <div className="p-4 bg-[#0f1117] border border-border rounded-xl shadow-inner">
                        <FolderKanban className="text-gray-300" size={32} />
                    </div>
                    <div>
                        <h2 className="text-2xl font-bold text-white tracking-tight">Projects</h2>
                        <p className="text-gray-400 mt-1">Manage projects and optionally link each one to a client.</p>
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 mb-6">
                    <input
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleAdd(); }}
                        placeholder="New project name..."
                        className="flex-1 bg-[#0f1117] border border-[#2a2d36] rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-accent-focus transition-colors placeholder:text-gray-600"
                    />
                    <select
                        value={newClientId}
                        onChange={(e) => setNewClientId(e.target.value)}
                        className="sm:w-48 bg-[#0f1117] border border-[#2a2d36] rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-accent-focus"
                        title="Client (optional)"
                    >
                        <option value="">No client</option>
                        {activeClients.map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                    <button
                        onClick={handleAdd}
                        disabled={busy || !newName.trim()}
                        className="bg-accent-focus/10 border border-accent-focus/30 text-accent-focus hover:bg-accent-focus/20 rounded-lg px-4 py-2.5 flex items-center justify-center gap-2 text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <Plus size={16} /> Add Project
                    </button>
                </div>

                {error && (
                    <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
                        {error}
                    </div>
                )}

                <div className="space-y-2">
                    {activeProjects.length === 0 && (
                        <p className="text-gray-500 text-sm text-center py-8">No projects yet. Create one above, then attach it to a focus session.</p>
                    )}
                    {activeProjects.map(project => {
                        const clientName = project.clientId ? (clientNames.get(project.clientId) ?? 'Unknown client') : null;
                        const isEditing = editingId === project.id;
                        const isDeleting = deletingId === project.id;
                        return (
                            <div key={project.id} className="flex items-center justify-between gap-3 p-3 bg-[#0f1117] border border-border rounded-lg group">
                                {isEditing ? (
                                    <>
                                        <input
                                            type="text"
                                            value={editingName}
                                            onChange={(e) => setEditingName(e.target.value)}
                                            autoFocus
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') handleSaveEdit();
                                                if (e.key === 'Escape') setEditingId(null);
                                            }}
                                            className="flex-1 bg-[#1a1d24] border border-[#3f434e] rounded px-2 py-1.5 text-sm text-white focus:outline-none focus:border-accent-focus"
                                        />
                                        <select
                                            value={editingClientId}
                                            onChange={(e) => setEditingClientId(e.target.value)}
                                            className={`${selectClass} sm:w-44`}
                                            title="Client (optional)"
                                        >
                                            <option value="">No client</option>
                                            {activeClients.map(c => (
                                                <option key={c.id} value={c.id}>{c.name}</option>
                                            ))}
                                        </select>
                                        <button onClick={handleSaveEdit} disabled={busy} className="p-1.5 text-accent-focus hover:bg-white/5 rounded shrink-0" title="Save">
                                            <Check size={16} />
                                        </button>
                                        <button onClick={() => setEditingId(null)} className="p-1.5 text-gray-400 hover:text-white hover:bg-white/5 rounded shrink-0" title="Cancel">
                                            <X size={16} />
                                        </button>
                                    </>
                                ) : isDeleting ? (
                                    <>
                                        <span className="text-sm text-red-300">Delete "{project.name}"? Historical sessions keep its name.</span>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <button onClick={() => handleDelete(project.id)} disabled={busy} className="px-3 py-1.5 rounded-md text-xs font-bold bg-red-600 hover:bg-red-700 text-white transition-colors">
                                                Delete
                                            </button>
                                            <button onClick={() => setDeletingId(null)} className="px-3 py-1.5 rounded-md text-xs font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors">
                                                Cancel
                                            </button>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="min-w-0">
                                            <div className="text-sm font-medium text-white truncate">{project.name}</div>
                                            <div className="text-xs text-gray-500">{clientName ?? 'No client'}</div>
                                        </div>
                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                            <button
                                                onClick={() => {
                                                    setEditingId(project.id);
                                                    setEditingName(project.name);
                                                    setEditingClientId(project.clientId || '');
                                                    setDeletingId(null);
                                                }}
                                                className="p-1.5 text-gray-500 hover:text-white rounded-md hover:bg-white/10 transition-colors"
                                                title="Edit"
                                            >
                                                <Edit2 size={14} />
                                            </button>
                                            <button
                                                onClick={() => { setDeletingId(project.id); setEditingId(null); }}
                                                className="p-1.5 text-gray-500 hover:text-red-400 rounded-md hover:bg-red-500/10 transition-colors"
                                                title="Delete"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};
