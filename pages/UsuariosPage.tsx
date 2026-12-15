
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  AddIcon, EditIcon, UsersIcon, LockClosedIcon, SaveIcon, 
  PhotographIcon, XCircleIcon, ExclamationTriangleIcon, EyeIcon, 
  EyeOffIcon, UploadIcon, CheckCircleIcon, TrashIcon, ClockIcon,
  FingerprintIcon, PlusIcon, SparklesIcon
} from '../assets/icons';
import type { User, UserProfile, UsuariosPageProps, Instalador } from '../types';
import { MENU_ITEMS, MOCK_USERS, MOCK_PROFILES } from '../constants';
import Modal from '../components/Modal';
import { dataService } from '../services/dataService';
import { authService } from '../services/authService';

const cleanText = (s?: string) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

const formatWhatsapp = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 11);
    if (digits.length <= 2) return digits.length ? `(${digits}` : '';
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};

const UsuariosPage: React.FC<UsuariosPageProps> = ({
    view,
    currentUser,
    onUserUpdated,
    autoOpenSelfEdit = false,
    onConsumeAutoOpenSelfEdit,
}) => {
    const [users, setUsers] = useState<User[]>([]);
    const [hasLoadedUsers, setHasLoadedUsers] = useState(false);
    const [profiles, setProfiles] = useState<UserProfile[]>([]);
    const [installers, setInstallers] = useState<Instalador[]>([]);
    
    const [isUserModalOpen, setUserModalOpen] = useState(false);
    const [highlightMissing, setHighlightMissing] = useState(false);
    const [isProfileFormOpen, setProfileFormOpen] = useState(false);
    const [isDeleteProfileModalOpen, setDeleteProfileModalOpen] = useState(false);
    
    const [userToEdit, setUserToEdit] = useState<User | null>(null);
    const [profileToEdit, setProfileToEdit] = useState<UserProfile | null>(null);
    const [profileToDelete, setProfileToDelete] = useState<UserProfile | null>(null);

    const [userData, setUserData] = useState<Partial<User>>({ 
        name: '', email: '', whatsapp: '', password: '', profileId: '', 
        active: true, avatar: '', darkMode: false, biometricsEnabled: false,
        instaladorId: ''
    });
    const [profileData, setProfileData] = useState<Partial<UserProfile>>({ name: '', permissions: [], hasGlobalView: false });
    const [showPassword, setShowPassword] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const nameInputRef = useRef<HTMLInputElement>(null);
    const emailInputRef = useRef<HTMLInputElement>(null);
    const whatsappInputRef = useRef<HTMLInputElement>(null);

    const isAdmin = useMemo(() => {
        const adminProfileIds = ['001', '00000000-0000-0000-0000-000000000001'];
        if (adminProfileIds.includes(String(currentUser.profileId))) return true;
        const currentProfile = profiles.find(p => String(p.id) === String(currentUser.profileId));
        return currentProfile?.permissions?.includes('ALL') || false;
    }, [currentUser, profiles]);

    const loadData = async () => {
        try {
            const [loadedUsers, loadedProfiles, loadedInstallers] = await Promise.all([
                dataService.getAll<User>('system_users'),
                dataService.getAll<UserProfile>('system_profiles'),
                dataService.getAll<Instalador>('instaladores')
            ]);
            const activeInsts = (loadedInstallers || []).filter(i => i.ativo !== false);
            setInstallers(activeInsts);
            setProfiles(loadedProfiles.length > 0 ? loadedProfiles : MOCK_PROFILES);

            let initialUsers = loadedUsers.length > 0 ? loadedUsers : MOCK_USERS;
            // Auto-link Davi e Martin se ainda não tiverem instaladorId configurado
            const updatedUsers = initialUsers.map(u => {
                if (!u.instaladorId) {
                    const emailLower = (u.email || '').toLowerCase().trim();
                    let matched: Instalador | undefined;
                    if (emailLower === 'comercial1@orner.com.br' || emailLower.includes('davi')) {
                        matched = activeInsts.find(i => cleanText(i.nome).includes('davi'));
                    } else if (emailLower === 'martin@orner.com.br' || emailLower.includes('martin')) {
                        matched = activeInsts.find(i => cleanText(i.nome).includes('martin'));
                    }
                    if (matched) {
                        const withLink = { ...u, instaladorId: matched.id };
                        dataService.save('system_users', withLink).catch(console.warn);
                        return withLink;
                    }
                }
                return u;
            });

            setUsers(updatedUsers);
        } catch (error) {
            console.error("Erro ao carregar dados:", error);
        } finally {
            setHasLoadedUsers(true);
        }
    };

    useEffect(() => { loadData(); }, []);

    // Abre automaticamente a edição do próprio usuário quando acionado pelo aviso de cadastro incompleto
    useEffect(() => {
        if (!autoOpenSelfEdit || view !== 'gestao' || !hasLoadedUsers) return;
        const targetUser = users.find(u => String(u.id) === String(currentUser.id)) || currentUser;
        setUserToEdit(targetUser);
        setUserData({
            ...targetUser,
            whatsapp: targetUser.whatsapp || '',
            instaladorId: targetUser.instaladorId || '',
        });
        setShowPassword(false);
        setHighlightMissing(true);
        setUserModalOpen(true);
        onConsumeAutoOpenSelfEdit?.();
    }, [autoOpenSelfEdit, view, hasLoadedUsers, users, currentUser, onConsumeAutoOpenSelfEdit]);

    // Foca automaticamente o primeiro campo pendente quando o modal abre em modo de atualização cadastral
    useEffect(() => {
        if (!isUserModalOpen || !highlightMissing) return;
        const timer = window.setTimeout(() => {
            if (!(userData.name || '').trim()) {
                nameInputRef.current?.focus();
            } else if (!(userData.email || '').trim()) {
                emailInputRef.current?.focus();
            } else if ((userData.whatsapp || '').replace(/\D/g, '').length < 10) {
                whatsappInputRef.current?.focus();
            }
        }, 80);
        return () => window.clearTimeout(timer);
    }, [isUserModalOpen, highlightMissing]);

    const visibleUsers = useMemo(() => {
        if (isAdmin) return users;
        return users.filter(u => String(u.id) === String(currentUser.id));
    }, [users, isAdmin, currentUser]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onloadend = () => {
                const img = new Image();
                img.src = reader.result as string;
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    const MAX_SIZE = 400;
                    let width = img.width;
                    let height = img.height;
                    if (width > height) { if (width > MAX_SIZE) { height *= MAX_SIZE / width; width = MAX_SIZE; } }
                    else { if (height > MAX_SIZE) { width *= MAX_SIZE / height; height = MAX_SIZE; } }
                    canvas.width = width; canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx?.drawImage(img, 0, 0, width, height);
                    setUserData(prev => ({ ...prev, avatar: canvas.toDataURL('image/jpeg', 0.7) }));
                };
            };
            reader.readAsDataURL(file);
        }
    };

    const handleSaveUser = async (e: React.FormEvent) => {
        e.preventDefault();
        const newUser: User = {
            id: userToEdit ? String(userToEdit.id) : Date.now().toString(),
            name: userData.name!, 
            email: userData.email!, 
            whatsapp: (userData.whatsapp || '').trim() || undefined,
            password: userData.password,
            profileId: String(userData.profileId!), 
            active: userData.active ?? true,
            avatar: userData.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(userData.name!)}&background=random`,
            darkMode: userData.darkMode ?? false,
            biometricsEnabled: !!userData.biometricsEnabled,
            instaladorId: userData.instaladorId || undefined
        };
        const savedUser = await dataService.save('system_users', newUser);
        if (String(newUser.id) === String(currentUser.id)) {
            const mergedCurrent = { ...savedUser, whatsapp: newUser.whatsapp };
            authService.saveSession(mergedCurrent);
            onUserUpdated?.(mergedCurrent);
        }
        await loadData();
        setUserModalOpen(false);
        setHighlightMissing(false);
        setShowPassword(false);
    };

    const handleStatusToggle = async (user: User, newActiveState: boolean) => {
        const updatedUser = { ...user, active: newActiveState };
        await dataService.save('system_users', updatedUser);
        await loadData();
    };

    const toggleDarkMode = () => {
        const nextState = !userData.darkMode;
        setUserData({ ...userData, darkMode: nextState });
        if (userToEdit && String(userToEdit.id) === String(currentUser.id)) {
            if (nextState) document.documentElement.classList.add('dark');
            else document.documentElement.classList.remove('dark');
        }
    };

    const toggleBiometrics = () => {
        setUserData(prev => ({ ...prev, biometricsEnabled: !prev.biometricsEnabled }));
    };

    const handleSaveProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        const newProfile: UserProfile = { 
            id: profileToEdit ? String(profileToEdit.id) : Date.now().toString(), 
            name: profileData.name!, 
            permissions: profileData.permissions || [],
            hasGlobalView: !!profileData.hasGlobalView
        };
        await dataService.save('system_profiles', newProfile);
        await loadData();
        setProfileFormOpen(false);
    };

    const handleRequestDeleteProfile = (profile: UserProfile) => {
        if (users.some(u => String(u.profileId) === String(profile.id))) {
            alert('Não é possível excluir um perfil com usuários vinculados.');
            return;
        }
        setProfileToDelete(profile);
        setDeleteProfileModalOpen(true);
    };

    const confirmDeleteProfile = async () => {
        if (profileToDelete) {
            await dataService.delete('system_profiles', profileToDelete.id);
            await loadData();
            setDeleteProfileModalOpen(false);
        }
    };

    const findMenuNode = (items: typeof MENU_ITEMS, id: string): (typeof MENU_ITEMS)[number] | undefined => {
        for (const item of items) {
            if (item.id === id) return item;
            if (item.children) {
                const found = findMenuNode(item.children, id);
                if (found) return found;
            }
        }
        return undefined;
    };

    const collectVisibleDescendantIds = (item: (typeof MENU_ITEMS)[number]): string[] => {
        if (!item.children) return [];
        const ids: string[] = [];
        for (const child of item.children) {
            if (child.hidden) continue;
            ids.push(child.id as string);
            if (child.children) {
                ids.push(...collectVisibleDescendantIds(child));
            }
        }
        return ids;
    };

    const collectVisibleLeafIds = (item: (typeof MENU_ITEMS)[number]): string[] => {
        if (!item.children) return item.hidden ? [] : [item.id as string];
        const leaves: string[] = [];
        for (const child of item.children) {
            if (child.hidden) continue;
            if (child.children) {
                leaves.push(...collectVisibleLeafIds(child));
            } else {
                leaves.push(child.id as string);
            }
        }
        return leaves;
    };

    const isMenuNodeChecked = (node: (typeof MENU_ITEMS)[number], perms: string[]): boolean => {
        if (perms.includes(node.id)) return true;
        if (node.children) {
            const leaves = collectVisibleLeafIds(node);
            return leaves.length > 0 && leaves.every(leafId => perms.includes(leafId));
        }
        return false;
    };

    const findAncestorIds = (items: typeof MENU_ITEMS, targetId: string, ancestors: string[] = []): string[] => {
        for (const item of items) {
            if (item.id === targetId) return ancestors;
            if (item.children) {
                const found = findAncestorIds(item.children, targetId, [...ancestors, item.id]);
                if (found.length > 0) return found;
            }
        }
        return [];
    };

    const togglePermission = (id: string) => {
        let perms = [...(profileData.permissions || [])];
        const menuItem = findMenuNode(MENU_ITEMS, id);
        const isCurrentlyChecked = menuItem ? isMenuNodeChecked(menuItem, perms) : perms.includes(id);

        if (menuItem && menuItem.children) {
            const descendantIds = collectVisibleDescendantIds(menuItem);
            if (isCurrentlyChecked) {
                const ancestorIds = findAncestorIds(MENU_ITEMS, id);
                perms = perms.filter(p => p !== id && !descendantIds.includes(p) && !ancestorIds.includes(p));
            } else {
                perms = Array.from(new Set([...perms, id, ...descendantIds]));
            }
        } else {
            if (isCurrentlyChecked) {
                const ancestorIds = findAncestorIds(MENU_ITEMS, id);
                perms = perms.filter(p => p !== id && !ancestorIds.includes(p));
            } else {
                perms.push(id);
            }
        }
        setProfileData({ ...profileData, permissions: perms });
    };

    if (view === 'gestao') {
        return (
            <div className="space-y-6">
                <div className="flex justify-between items-center bg-white dark:bg-gray-800 p-4 sm:p-6 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700">
                    <div className="flex items-center gap-3">
                        <div className="p-3 bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 rounded-xl">
                            <UsersIcon className="w-6 h-6" />
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-gray-800 dark:text-white leading-none">
                                {isAdmin ? 'Cadastro de Usuários' : 'Meu perfil e acesso'}
                            </h2>
                            <p className="text-[10px] text-gray-400 font-bold mt-1.5 tracking-tight">{visibleUsers.length} registros</p>
                        </div>
                    </div>
                    {isAdmin && (
                        <button onClick={() => { setUserToEdit(null); setUserData({name:'', email:'', whatsapp: '', password: '', profileId:'', active:true, avatar: '', darkMode: false, biometricsEnabled: false, instaladorId: ''}); setShowPassword(false); setUserModalOpen(true); }} className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl font-bold text-xs hover:bg-indigo-700 transition-all shadow-lg active:scale-95"><AddIcon className="w-5 h-5" /> <span className="hidden sm:inline">Novo usuário</span></button>
                    )}
                </div>

                <div className="hidden md:block bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden border border-gray-100 dark:border-gray-700">
                    <table className="min-w-full text-left text-sm">
                        <thead className="bg-gray-50 dark:bg-gray-700/50 text-[10px] text-gray-400 font-black tracking-tight">
                            <tr><th className="px-6 py-4">Usuário</th><th className="px-6 py-4">E-mail / WhatsApp</th><th className="px-6 py-4">Perfil</th><th className="px-6 py-4">Instalador Vinculado</th><th className="px-6 py-4">Acesso</th><th className="px-6 py-4 text-right">Ações</th></tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                            {visibleUsers.map(user => {
                                const linkedInst = installers.find(i => String(i.id) === String(user.instaladorId));
                                return (
                                <tr key={user.id} className="hover:bg-gray-50/50 dark:hover:bg-gray-700/30 transition-colors">
                                    <td className="px-6 py-4 flex items-center gap-3 font-bold text-gray-900 dark:text-white">
                                        <div className="w-10 h-10 rounded-full border-2 border-white dark:border-gray-600 shadow-sm overflow-hidden bg-gray-100">
                                            <img src={user.avatar} className="w-full h-full object-cover" alt="" />
                                        </div>
                                        <div>
                                            <p className="text-[13px]">{user.name}</p>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[8px] text-gray-400 font-black tracking-tighter">{user.darkMode ? '🌙 Dark' : '☀️ Light'}</span>
                                                {user.biometricsEnabled && <FingerprintIcon className="w-3 h-3 text-indigo-500" />}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-gray-500 dark:text-gray-400 font-medium text-[12px]">
                                        <div>{user.email}</div>
                                        {user.whatsapp && (
                                            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums mt-0.5">
                                                {user.whatsapp}
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-6 py-4"><span className="px-2 py-1 bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 rounded-lg text-[10px] font-bold border border-indigo-100 dark:border-indigo-800">{profiles.find(p => String(p.id) === String(user.profileId))?.name || 'N/A'}</span></td>
                                    <td className="px-6 py-4">
                                        {linkedInst ? (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-cyan-50 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-300 rounded-lg text-[11px] font-black border border-cyan-200 dark:border-cyan-800">
                                                🔧 {linkedInst.nome}
                                            </span>
                                        ) : (
                                            <span className="text-[11px] text-gray-400 font-medium italic">Não vinculado</span>
                                        )}
                                    </td>
                                    <td className="px-6 py-4">{isAdmin ? (<select value={user.active ? 'liberado' : 'bloqueado'} onChange={(e) => handleStatusToggle(user, e.target.value === 'liberado')} className={`text-[10px] font-bold rounded-lg border-transparent px-3 py-1.5 focus:ring-0 outline-none transition-all cursor-pointer shadow-sm ${user.active ? 'bg-green-100 text-green-700 border-green-200' : 'bg-red-100 text-red-700 border-red-200'}`}><option value="liberado" className="bg-white text-gray-800">Liberado</option><option value="bloqueado" className="bg-white text-gray-800">Bloqueado</option></select>) : (<span className={`px-3 py-1.5 rounded-lg text-[10px] font-bold ${user.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{user.active ? 'Ativo' : 'Suspenso'}</span>)}</td>
                                    <td className="px-6 py-4 text-right"><button onClick={() => { setUserToEdit(user); setUserData({ ...user, whatsapp: user.whatsapp || '', instaladorId: user.instaladorId || '' }); setShowPassword(false); setUserModalOpen(true); }} className="p-2 text-gray-400 hover:text-indigo-600 transition-colors" title="Editar usuário"><EditIcon className="w-5 h-5" /></button></td>
                                </tr>
                            );
                            })}
                        </tbody>
                    </table>
                </div>

                <div className="md:hidden space-y-4">
                    {visibleUsers.map(user => {
                        const profileName = profiles.find(p => String(p.id) === String(user.profileId))?.name || 'N/A';
                        const linkedInst = installers.find(i => String(i.id) === String(user.instaladorId));
                        return (
                            <div key={user.id} className="bg-white dark:bg-gray-800 p-5 rounded-3xl shadow-md border border-gray-100 dark:border-gray-700 space-y-4 relative overflow-hidden">
                                {user.biometricsEnabled && (
                                    <div className="absolute top-0 right-0 bg-indigo-600 text-white p-2 rounded-bl-2xl shadow-sm">
                                        <FingerprintIcon className="w-4 h-4" />
                                    </div>
                                )}
                                <div className="flex items-center gap-4">
                                    <div className="w-16 h-16 rounded-full border-4 border-gray-50 dark:border-gray-700 shadow-sm overflow-hidden bg-gray-100">
                                        <img src={user.avatar} className="w-full h-full object-cover" alt="" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <h3 className="text-lg font-black text-gray-900 dark:text-white truncate">{user.name}</h3>
                                        <p className="text-xs text-gray-500 font-bold truncate">{user.email}</p>
                                        {user.whatsapp && (
                                            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-bold tabular-nums truncate mt-0.5">{user.whatsapp}</p>
                                        )}
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-3 pt-4 border-t dark:border-gray-700">
                                    <div className="space-y-1">
                                        <span className="text-[9px] font-black text-gray-400 tracking-tight">Perfil</span>
                                        <p className="text-xs font-bold text-gray-700 dark:text-gray-200">{profileName}</p>
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-[9px] font-black text-gray-400 tracking-tight">Status</span>
                                        <div className="flex">
                                            <span className={`px-3 py-1 rounded-full text-[10px] font-black ${user.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                {user.active ? 'Acesso Liberado' : 'Bloqueado'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                {linkedInst && (
                                    <div className="flex items-center gap-2 p-2.5 bg-cyan-50 dark:bg-cyan-900/30 rounded-xl text-cyan-800 dark:text-cyan-200 text-xs font-bold border border-cyan-100 dark:border-cyan-800">
                                        <span>🔧 Instalador Vinculado:</span>
                                        <span className="font-black text-cyan-600 dark:text-cyan-400">{linkedInst.nome}</span>
                                    </div>
                                )}
                                <button 
                                    onClick={() => { setUserToEdit(user); setUserData({ ...user, whatsapp: user.whatsapp || '', instaladorId: user.instaladorId || '' }); setShowPassword(false); setUserModalOpen(true); }} 
                                    className="w-full py-3.5 bg-gray-50 dark:bg-gray-700 text-indigo-600 dark:text-indigo-400 rounded-2xl font-black text-xs tracking-tight flex items-center justify-center gap-2 hover:bg-indigo-50 transition-all border border-gray-100 dark:border-gray-600"
                                >
                                    <EditIcon className="w-4 h-4" /> Editar usuário
                                </button>
                            </div>
                        );
                    })}
                </div>

                {isUserModalOpen && (() => {
                    const isNameMissing = highlightMissing && !(userData.name || '').trim();
                    const isEmailMissing = highlightMissing && !(userData.email || '').trim();
                    const isWhatsappMissing = highlightMissing && (userData.whatsapp || '').replace(/\D/g, '').length < 10;
                    const hasAnyMissing = isNameMissing || isEmailMissing || isWhatsappMissing;

                    return (
                    <Modal title={userToEdit ? 'Editar usuário' : 'Novo usuário'} onClose={() => { setUserModalOpen(false); setHighlightMissing(false); }}>
                        <form onSubmit={handleSaveUser} className="space-y-4 pt-2">
                            {hasAnyMissing && (
                                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-100">
                                    <ExclamationTriangleIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                    <p className="leading-snug font-medium">
                                        Complete os campos destacados abaixo e clique em <span className="font-bold">Salvar alterações</span> para atualizar seu cadastro.
                                    </p>
                                </div>
                            )}

                            <div className="flex flex-col items-center gap-4 py-4 border-b dark:border-gray-700 mb-4">
                                <div className="relative group">
                                    <div className="w-24 h-24 rounded-full border-4 border-white dark:border-gray-800 shadow-xl overflow-hidden bg-gray-100">
                                        {userData.avatar ? <img src={userData.avatar} className="w-full h-full object-cover" alt="Avatar" /> : <div className="w-full h-full flex items-center justify-center text-gray-300"><PhotographIcon className="w-12 h-12" /></div>}
                                    </div>
                                    <button type="button" onClick={() => fileInputRef.current?.click()} className="absolute bottom-0 right-0 p-2 bg-indigo-600 text-white rounded-full shadow-lg hover:bg-indigo-700 transition-all border-2 border-white dark:border-gray-800"><UploadIcon className="w-4 h-4" /></button>
                                </div>
                                <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
                            </div>

                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-xs font-bold text-gray-500">Nome completo</label>
                                    {isNameMissing && <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">Pendente</span>}
                                </div>
                                <input
                                    ref={nameInputRef}
                                    required
                                    type="text"
                                    value={userData.name}
                                    onChange={e => setUserData({...userData, name:e.target.value})}
                                    className={`w-full rounded-xl p-3 text-sm font-bold text-gray-900 dark:text-white outline-none transition-all ${
                                        isNameMissing
                                            ? 'border-2 border-amber-400 bg-amber-50/50 dark:bg-amber-950/20 ring-4 ring-amber-400/15'
                                            : 'border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 focus:ring-4 focus:ring-indigo-500/10'
                                    }`}
                                    placeholder="Ex: Maria Oliveira"
                                />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="block text-xs font-bold text-gray-500">E-mail de acesso</label>
                                        {isEmailMissing && <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">Pendente</span>}
                                    </div>
                                    <input
                                        ref={emailInputRef}
                                        required
                                        type="email"
                                        value={userData.email}
                                        onChange={e => setUserData({...userData, email:e.target.value})}
                                        className={`w-full rounded-xl px-3.5 py-3 text-sm font-semibold text-gray-700 dark:text-white outline-none transition-all placeholder:text-gray-300 ${
                                            isEmailMissing
                                                ? 'border-2 border-amber-400 bg-amber-50/50 dark:bg-amber-950/20 ring-4 ring-amber-400/15'
                                                : 'border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500'
                                        }`}
                                        placeholder="usuario@orner.com.br"
                                    />
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="block text-xs font-bold text-gray-500">WhatsApp</label>
                                        {isWhatsappMissing && <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">Pendente</span>}
                                    </div>
                                    <input
                                        ref={whatsappInputRef}
                                        type="tel"
                                        value={userData.whatsapp || ''}
                                        onChange={e => setUserData({...userData, whatsapp: formatWhatsapp(e.target.value)})}
                                        className={`w-full rounded-xl px-3.5 py-3 text-sm font-semibold tabular-nums text-gray-700 dark:text-white outline-none transition-all placeholder:text-gray-300 ${
                                            isWhatsappMissing
                                                ? 'border-2 border-amber-400 bg-amber-50/50 dark:bg-amber-950/20 ring-4 ring-amber-400/15'
                                                : 'border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500'
                                        }`}
                                        placeholder="(19) 99999-9999"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-500 mb-1">Senha</label>
                                <div className="relative">
                                    <input required={!userToEdit} type={showPassword ? "text" : "password"} value={userData.password} onChange={e => setUserData({...userData, password:e.target.value})} className="w-full rounded-xl border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 p-3 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-4 focus:ring-indigo-500/10 transition-all pr-12" placeholder={userToEdit ? "••••••••" : "Mínimo 6 caracteres"} />
                                    <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-indigo-600 transition-colors p-1">{showPassword ? <EyeOffIcon className="w-5 h-5" /> : <EyeIcon className="w-5 h-5" />}</button>
                                </div>
                            </div>
                            
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 mb-1">Perfil de acesso</label>
                                    <select required disabled={!isAdmin} value={userData.profileId} onChange={e => setUserData({...userData, profileId:e.target.value})} className="w-full rounded-xl border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 p-3 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-4 focus:ring-indigo-500/10 transition-all disabled:opacity-50 disabled:cursor-not-allowed appearance-none"><option value="">Selecione um perfil...</option>{profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                                </div>

                                {isAdmin && (
                                    <div className="bg-cyan-50/70 dark:bg-cyan-950/20 p-3.5 rounded-2xl border border-cyan-100 dark:border-cyan-800/40">
                                        <label className="block text-xs font-black text-cyan-900 dark:text-cyan-200 mb-1">
                                            Instalador Vinculado (Reembolso de Instalação)
                                        </label>
                                        <p className="text-[11px] text-cyan-700 dark:text-cyan-300 font-medium mb-2 leading-snug">
                                            Vincule este usuário ao instalador correspondente. Usuários instaladores (não-administradores) só terão acesso às instalações liberadas deste parceiro.
                                        </p>
                                        <select 
                                            value={userData.instaladorId || ''} 
                                            onChange={e => setUserData({ ...userData, instaladorId: e.target.value })} 
                                            className="w-full rounded-xl border border-cyan-200 dark:border-cyan-700 bg-white dark:bg-gray-900 p-2.5 text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500/20 transition-all"
                                        >
                                            <option value="">Nenhum / Não vinculado (Acesso padrão conforme perfil)</option>
                                            {installers.map(inst => (
                                                <option key={inst.id} value={inst.id}>
                                                    {inst.nome} {inst.cidade ? `(${inst.cidade} - ${inst.uf})` : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="bg-gray-50 dark:bg-gray-700/30 p-3.5 rounded-2xl border border-gray-100 dark:border-gray-600 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <div className="p-2 bg-white dark:bg-gray-800 rounded-xl shadow-sm text-amber-500 border border-gray-100 dark:border-gray-700">
                                                <PhotographIcon className="w-4 h-4" />
                                            </div>
                                            <span className="text-[11px] font-black text-gray-700 dark:text-white tracking-tighter">Modo noturno</span>
                                        </div>
                                        <button type="button" onClick={toggleDarkMode} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${userData.darkMode ? 'bg-indigo-600' : 'bg-gray-200 dark:bg-gray-600'}`}><span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform duration-200 ease-in-out ${userData.darkMode ? 'translate-x-6' : 'translate-x-1'}`} /></button>
                                    </div>

                                    <div className="bg-gray-50 dark:bg-gray-700/30 p-3.5 rounded-2xl border border-gray-100 dark:border-gray-600 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <div className={`p-2 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700 transition-colors ${userData.biometricsEnabled ? 'text-indigo-600' : 'text-gray-400'}`}>
                                                <FingerprintIcon className="w-4 h-4" />
                                            </div>
                                            <span className="text-[11px] font-black text-gray-700 dark:text-white tracking-tighter">Acesso FaceID</span>
                                        </div>
                                        <button 
                                            type="button" 
                                            onClick={toggleBiometrics} 
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${userData.biometricsEnabled ? 'bg-indigo-600' : 'bg-gray-200 dark:bg-gray-600'}`}
                                        >
                                            <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform duration-200 ease-in-out ${userData.biometricsEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-3 pt-6 border-t dark:border-gray-700">
                                <button type="button" onClick={() => { setUserModalOpen(false); setHighlightMissing(false); }} className="flex-1 py-4 bg-gray-100 dark:bg-gray-700 rounded-2xl font-black text-xs text-gray-500 dark:text-gray-300 hover:bg-gray-200 transition-all">Cancelar</button>
                                <button type="submit" className="flex-[2] py-4 bg-indigo-600 text-white rounded-2xl font-black text-xs shadow-xl shadow-indigo-600/20 hover:bg-indigo-700 transition-all active:scale-95">Salvar alterações</button>
                            </div>
                        </form>
                    </Modal>
                    );
                })()}
            </div>
        );
    }
    
    return (
        <div className="p-4 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 animate-fade-in">
          <h2 className="text-xl font-black mb-6 text-gray-800 dark:text-white flex items-center gap-3">
              <LockClosedIcon className="w-6 h-6 text-indigo-600" /> Gestão de Perfis e Permissões
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
             {profiles.map(p => (
               <div key={p.id} className="p-5 bg-gray-50 dark:bg-gray-900/50 border border-gray-100 dark:border-gray-700 rounded-3xl flex justify-between items-center group hover:border-indigo-200 transition-all shadow-sm">
                 <div>
                   <h3 className="font-black text-gray-800 dark:text-white text-sm">{p.name}</h3>
                   <div className="flex items-center gap-2 mt-1">
                        <p className="text-[10px] text-gray-400 font-bold tracking-tight">{p.permissions.length} permissões</p>
                        {p.hasGlobalView && <span className="text-[8px] bg-indigo-600 text-white px-1.5 py-0.5 rounded font-black">Visão Global</span>}
                   </div>
                 </div>
                 <div className="flex gap-1">
                    <button onClick={() => { setProfileToEdit(p); setProfileData(p); setProfileFormOpen(true); }} className="p-2 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/40 rounded-xl transition-all"><EditIcon className="w-5 h-5"/></button>
                    <button onClick={() => handleRequestDeleteProfile(p)} className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/40 rounded-xl transition-all"><TrashIcon className="w-5 h-5"/></button>
                 </div>
               </div>
             ))}
             <button onClick={() => { setProfileToEdit(null); setProfileData({name: '', permissions: [], hasGlobalView: false}); setProfileFormOpen(true); }} className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-3xl text-gray-400 hover:text-indigo-600 hover:border-indigo-300 hover:bg-indigo-50/10 transition-all group">
                 <PlusIcon className="w-8 h-8 mb-2 group-hover:scale-110 transition-transform" />
                 <span className="text-xs font-black tracking-tight">Novo perfil</span>
             </button>
          </div>

          {isProfileFormOpen && (
            <Modal title={profileToEdit ? 'Editar Perfil' : 'Novo Perfil'} onClose={() => setProfileFormOpen(false)}>
              <form onSubmit={handleSaveProfile} className="space-y-6 pt-2">
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 ml-1">Nome identificador do perfil</label>
                  <input required value={profileData.name} onChange={e => setProfileData({...profileData, name: e.target.value})} className="w-full rounded-2xl border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 p-3.5 text-sm font-bold text-gray-800 dark:text-white outline-none focus:ring-4 focus:ring-indigo-500/10 transition-all shadow-sm" placeholder="Ex: Vendedor Externo" />
                </div>

                <div className="space-y-3">
                  <label className="block text-xs font-bold text-gray-500 ml-1">Mapa de acessos</label>
                  <div className="max-h-[500px] overflow-y-auto border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 rounded-2xl p-3 space-y-4 custom-scrollbar shadow-inner">
                    <label className="flex items-center gap-3 p-3 bg-white dark:bg-gray-800 rounded-xl cursor-pointer shadow-sm border border-transparent hover:border-indigo-200 group transition-all">
                        <input type="checkbox" checked={profileData.permissions?.includes('ALL')} onChange={() => togglePermission('ALL')} className="w-5 h-5 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500" />
                        <div className="flex flex-col">
                            <span className="text-sm font-black text-indigo-600 tracking-tight">Administrador Master</span>
                            <span className="text-[10px] text-gray-400 font-bold leading-none mt-1">Acesso total e irrestrito ao sistema</span>
                        </div>
                    </label>
                    <div className="h-px bg-gray-200 dark:bg-gray-700 my-1 mx-1" />
                    {MENU_ITEMS.filter(item => !item.hidden).map(item => (
                        <div key={item.id} className="space-y-2">
                            <label className="flex items-center gap-3 p-2.5 hover:bg-white dark:hover:bg-gray-800 rounded-xl cursor-pointer group transition-all">
                                <input type="checkbox" checked={isMenuNodeChecked(item, profileData.permissions || [])} onChange={() => togglePermission(item.id)} className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500" />
                                <div className="flex items-center gap-2">
                                    <item.icon className="w-4 h-4 text-gray-400 group-hover:text-indigo-600 transition-colors" />
                                    <span className="text-xs font-black text-gray-700 dark:text-gray-200 tracking-tight">{item.label}</span>
                                </div>
                            </label>

                            {/* NOVO: Toggle de Acesso Global posicionado abaixo do Checklist */}
                            {item.id === 'CHECKLIST_MENU' && (
                                <label className="flex items-center gap-4 p-3.5 ml-6 bg-indigo-50 dark:bg-indigo-900/20 rounded-xl cursor-pointer hover:bg-indigo-100/50 transition-all border border-indigo-100 dark:border-indigo-800 group animate-fade-in">
                                    <div className="relative">
                                        <input type="checkbox" checked={profileData.hasGlobalView} onChange={e => setProfileData({...profileData, hasGlobalView: e.target.checked})} className="sr-only peer" />
                                        <div className="w-11 h-6 bg-gray-300 dark:bg-gray-600 rounded-full peer peer-checked:bg-indigo-600 transition-all after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white"></div>
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="text-[11px] font-black text-indigo-700 dark:text-indigo-300 leading-tight">Liberar acesso 100% do menu checklists para esse usuário?</span>
                                        <span className="text-[9px] text-gray-400 font-bold mt-0.5">Permite ver todos os projetos de terceiros.</span>
                                    </div>
                                </label>
                            )}

                            {item.children?.filter(child => !child.hidden).map(child => (
                                child.children && child.children.length > 0 ? (
                                    <div key={child.id} className="space-y-1.5 ml-6">
                                        <label className="flex items-center gap-3 p-2 bg-white/80 dark:bg-gray-800/80 rounded-lg cursor-pointer border border-gray-100 dark:border-gray-700/70 hover:border-indigo-200 group transition-all">
                                            <input type="checkbox" checked={isMenuNodeChecked(child, profileData.permissions || [])} onChange={() => togglePermission(child.id as string)} className="w-3.5 h-3.5 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500" />
                                            <child.icon className="w-3.5 h-3.5 text-gray-400 group-hover:text-indigo-600 transition-colors" />
                                            <span className="text-[11px] font-black text-gray-700 dark:text-gray-200">{child.label}</span>
                                        </label>
                                        <div className="space-y-1.5 ml-6">
                                            {child.children.filter(grandChild => !grandChild.hidden).map(grandChild => (
                                                <label key={grandChild.id} className="flex items-center gap-3 p-2 bg-white/50 dark:bg-gray-800/50 rounded-lg cursor-pointer border border-transparent hover:border-indigo-100 group transition-all">
                                                    <input type="checkbox" checked={profileData.permissions?.includes(grandChild.id as string)} onChange={() => togglePermission(grandChild.id as string)} className="w-3.5 h-3.5 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500" />
                                                    <span className="text-[11px] font-bold text-gray-600 dark:text-gray-400">{grandChild.label}</span>
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                ) : (
                                    <label key={child.id} className="flex items-center gap-3 p-2 ml-10 bg-white/50 dark:bg-gray-800/50 rounded-lg cursor-pointer border border-transparent hover:border-indigo-100 group transition-all">
                                        <input type="checkbox" checked={profileData.permissions?.includes(child.id as string)} onChange={() => togglePermission(child.id as string)} className="w-3.5 h-3.5 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500" />
                                        <span className="text-[11px] font-bold text-gray-600 dark:text-gray-400">{child.label}</span>
                                    </label>
                                )
                            ))}
                        </div>
                    ))}
                  </div>
                </div>
                <div className="flex gap-3 pt-6 border-t dark:border-gray-700">
                  <button type="button" onClick={() => setProfileFormOpen(false)} className="flex-1 py-4 bg-gray-100 dark:bg-gray-700 rounded-2xl font-black text-xs tracking-tight text-gray-500 dark:text-gray-300">Cancelar</button>
                  <button type="submit" className="flex-[2] py-4 bg-indigo-600 text-white rounded-2xl font-black text-xs tracking-tight shadow-xl shadow-indigo-600/20 hover:bg-indigo-700 active:scale-95 transition-all">Salvar configurações</button>
                </div>
              </form>
            </Modal>
          )}

          {isDeleteProfileModalOpen && (
              <Modal title="Excluir Perfil" onClose={() => setDeleteProfileModalOpen(false)} maxWidth="max-w-sm">
                  <div className="text-center p-4 space-y-6">
                      <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-red-50 text-red-600"><ExclamationTriangleIcon className="w-10 h-10" /></div>
                      <div className="space-y-2">
                        <p className="font-black text-gray-800 dark:text-white leading-relaxed">Deseja remover o perfil <span className="text-red-600">"{profileToDelete?.name}"</span>?</p>
                        <p className="text-[11px] text-gray-400 font-bold leading-tight">Certifique-se de que não existam usuários vinculados a este perfil.</p>
                      </div>
                      <div className="flex gap-3 pt-4">
                          <button onClick={() => setDeleteProfileModalOpen(false)} className="flex-1 py-3.5 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-2xl font-black text-xs">Não</button>
                          <button onClick={confirmDeleteProfile} className="flex-1 py-3.5 bg-red-600 text-white rounded-2xl font-black text-xs shadow-lg shadow-red-600/20 hover:bg-red-700 transition-all active:scale-95">Sim, excluir</button>
                      </div>
                  </div>
              </Modal>
          )}
        </div>
    );
};

export default UsuariosPage;
