
import React, { useState, useEffect, useCallback, useRef } from 'react';
import Sidebar from './components/Sidebar';
import TopNavbar from './components/TopNavbar';
import Header from './components/Header';
import DashboardPage from './pages/DashboardPage';
import WelcomePage from './pages/WelcomePage';
import OrcamentoPage from './pages/OrcamentoPage';
import FinanceiroPage from './pages/FinanceiroPage';
import RelatoriosPage from './pages/RelatoriosPage';
import NovoOrcamentoPage from './pages/NovoOrcamentoPage';
import OrcamentoSolarV2Page from './pages/OrcamentoSolarV2Page';
import ResumoVendasPage from './pages/ResumoVendasPage';
import ManutencaoPage from './pages/ManutencaoPage';
import EstoquePage from './pages/EstoquePage';
import CheckListPage from './pages/CheckListPage';
import HomologacaoPage from './pages/HomologacaoPage';
import UsuariosPage from './pages/UsuariosPage';
import LoginPage from './pages/LoginPage';
import InstalacoesPage from './pages/InstalacoesPage';
import InstalacoesCadastroPage from './pages/InstalacoesCadastroPage';
import LavagemPage from './pages/LavagemPage';
import InstalacaoLavagemPage from './pages/InstalacaoLavagemPage';
import LoginAcessoPage from './pages/LoginAcessoPage';
import CadastroInstaladorPage from './pages/CadastroInstaladorPage';
import CatalogoSolarPage from './pages/CatalogoSolarPage';
import ClientesPage from './pages/ClientesPage';
import MonitoramentoPage from './pages/MonitoramentoPage';
import IntegracoesMonitoramentoPage from './pages/IntegracoesMonitoramentoPage';
import RelatorioEconomiaPage from './pages/RelatorioEconomiaPage';
import { LockClosedIcon, ExclamationTriangleIcon } from './assets/icons';
import type { Page, SavedOrcamento, ExpenseReport, User, UserProfile } from './types';
import { dataService } from './services/dataService';
import { authService } from './services/authService';
import { accessLogService } from './services/accessLogService';
import { testSupabaseConnection } from './supabaseClient';
import { MOCK_PROFILES } from './constants';
import Modal from './components/Modal';
import { triggerDailyAdminApSystemsPrefetchIfNeeded } from './src/modules/monitoramento/services/monitoringCache';

const getMissingProfileFields = (user: User | null): { key: 'name' | 'email' | 'whatsapp'; label: string }[] => {
  if (!user) return [];
  const missing: { key: 'name' | 'email' | 'whatsapp'; label: string }[] = [];
  if (!(user.name || '').trim()) {
    missing.push({ key: 'name', label: 'Nome completo' });
  }
  if (!(user.email || '').trim()) {
    missing.push({ key: 'email', label: 'E-mail de acesso' });
  }
  const whatsappDigits = (user.whatsapp || '').replace(/\D/g, '');
  if (whatsappDigits.length < 10) {
    missing.push({ key: 'whatsapp', label: 'WhatsApp' });
  }
  return missing;
};

const getProfilePromptDismissKey = (userId: string) =>
  `orner_profile_prompt_dismissed_${userId}`;

const App: React.FC = () => {
  const [currentPage, setCurrentPage] = useState<Page>('DASHBOARD');
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [editingOrcamento, setEditingOrcamento] = useState<SavedOrcamento | null>(null);
  const [isReadOnlyOrcamento, setIsReadOnlyOrcamento] = useState(false);
  const [solarV2SessionKey, setSolarV2SessionKey] = useState(0);
  const [editingReport, setEditingReport] = useState<ExpenseReport | null>(null);
  
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userPermissions, setUserPermissions] = useState<string[]>([]);
  const [hasGlobalView, setHasGlobalView] = useState(false);
  const [isUserInitialized, setIsUserInitialized] = useState(false);
  const [isProfileSynced, setIsProfileSynced] = useState(false);
  const [showIncompleteProfileModal, setShowIncompleteProfileModal] = useState(false);
  const [autoOpenSelfEdit, setAutoOpenSelfEdit] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [navLayout, setNavLayout] = useState<'horizontal' | 'sidebar'>(() => {
    try {
      const saved = localStorage.getItem('orner_nav_layout');
      if (saved === 'sidebar' || saved === 'horizontal') return saved;
    } catch {
      // ignore storage errors
    }
    return 'horizontal';
  });

  const handleToggleNavLayout = useCallback(() => {
    setNavLayout((prev) => {
      const next = prev === 'horizontal' ? 'sidebar' : 'horizontal';
      try {
        localStorage.setItem('orner_nav_layout', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const ADMIN_PROFILE_IDS = ['001', '00000000-0000-0000-0000-000000000001'];
  const IDLE_TIMEOUT = 30 * 60 * 1000; // 30 minutos em milissegundos
  // Fix: use ReturnType<typeof setTimeout> instead of NodeJS.Timeout to avoid namespace error in browser environments
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainContentRef = useRef<HTMLElement | null>(null);

  const fetchCompanyLogo = async () => {
    try {
      const configs = await dataService.getAll<any>('system_configs', undefined, true);
      const logoConfig = configs.find(c => c.id === 'company_logo');
      if (logoConfig && logoConfig.value) {
        setCompanyLogo(logoConfig.value);
      }
    } catch (e) {
      console.warn("Erro ao carregar logo da empresa:", e);
    }
  };

  const handleLogout = useCallback(() => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      const activeSession = authService.getSession();
      if (activeSession?.id) {
        try {
          sessionStorage.removeItem(getProfilePromptDismissKey(String(activeSession.id)));
        } catch {
          // ignore storage errors
        }
      }
      authService.logout();
      setCurrentUser(null);
      setUserPermissions([]);
      setHasGlobalView(false);
      setIsProfileSynced(false);
      setShowIncompleteProfileModal(false);
      setAutoOpenSelfEdit(false);
      setCurrentPage('DASHBOARD');
  }, []);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    
    // Só ativa o timer se houver um usuário logado
    if (currentUser) {
        idleTimerRef.current = setTimeout(() => {
            console.log("Sessão expirada por inatividade.");
            handleLogout();
            alert("Sua sessão expirou por inatividade. Por favor, entre novamente.");
        }, IDLE_TIMEOUT);
    }
  }, [currentUser, handleLogout]);

  // Efeito para monitorar atividade do usuário
  useEffect(() => {
    if (!currentUser) return;

    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
    
    const handleActivity = () => resetIdleTimer();

    events.forEach(event => {
        window.addEventListener(event, handleActivity);
    });

    // Inicia o timer pela primeira vez ao logar
    resetIdleTimer();

    return () => {
        events.forEach(event => {
            window.removeEventListener(event, handleActivity);
        });
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [currentUser, resetIdleTimer]);

  useEffect(() => {
    if (currentUser?.darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [currentUser?.darkMode]);

  const handleToggleDarkMode = useCallback(async () => {
    if (!currentUser) return;
    const updatedUser: User = {
      ...currentUser,
      darkMode: !currentUser.darkMode,
    };
    setCurrentUser(updatedUser);
    authService.saveSession(updatedUser);
    try {
      await dataService.save('system_users', updatedUser);
    } catch (e) {
      console.warn('Erro ao salvar preferência de modo noturno:', e);
    }
  }, [currentUser]);

  // Registra as janelas/páginas que o usuário acessa no sistema
  useEffect(() => {
    if (currentUser) {
      accessLogService.logPageVisit(currentUser, currentPage).catch(err => {
        console.warn("Erro ao salvar log de acesso:", err);
      });
    }
  }, [currentPage, currentUser]);

  const isAdmin = userPermissions.includes('ALL');

  // Atualiza APsystems no máximo 1x por dia na primeira abertura do sistema por um Administrador
  useEffect(() => {
    if (currentUser && currentUser.active && isAdmin) {
      void triggerDailyAdminApSystemsPrefetchIfNeeded(true);
    }
  }, [currentUser, isAdmin]);

  // Garante que toda tela (incluindo Orçamento Solar V2) abra sempre no topo
  useEffect(() => {
    const scrollToTop = () => {
      if (mainContentRef.current) {
        mainContentRef.current.scrollTop = 0;
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    };
    scrollToTop();
    const frameId = window.requestAnimationFrame(scrollToTop);
    return () => window.cancelAnimationFrame(frameId);
  }, [currentPage]);

  const fetchPermissions = async (user: User) => {
    const profileId = user.profileId;
    const isSuperAdminEmail = user.email.toLowerCase() === 'cvabdalla@gmail.com';

    try {
      const profiles = await dataService.getAll<UserProfile>('system_profiles', undefined, true);
      let profile = profiles.find(p => String(p.id) === String(profileId));
      
      if (!profile) profile = MOCK_PROFILES.find(p => String(p.id) === String(profileId));

      if (isSuperAdminEmail) {
          setUserPermissions(['ALL']);
          setHasGlobalView(true);
      } else if (profile) {
          setUserPermissions(profile.permissions || []);
          setHasGlobalView(!!profile.hasGlobalView);
      } else if (ADMIN_PROFILE_IDS.includes(String(profileId))) {
          setUserPermissions(['ALL']);
          setHasGlobalView(true);
      } else {
          setUserPermissions([]);
          setHasGlobalView(false);
      }
    } catch (e) {
      console.warn("Utilizando permissões de fallback devido a erro de conexão.");
      if (ADMIN_PROFILE_IDS.includes(String(profileId)) || isSuperAdminEmail) {
          setUserPermissions(['ALL']);
          setHasGlobalView(true);
      } else {
          setUserPermissions([]);
          setHasGlobalView(false);
      }
    }
  };

  useEffect(() => {
    const init = async () => {
      console.log("[INIT] Iniciando sistema...");
      const startTime = Date.now();
      
      try {
        console.log("[INIT] Testando conexão com Supabase...");
        const conn = await testSupabaseConnection();
        if (!conn.ok) {
            console.warn("Falha na conexão inicial com o Supabase. O sistema iniciará no modo offline local.");
        }

        const session = authService.getSession();
        if (session) {
            console.log("[INIT] Sessão encontrada para:", session.email, "Perfil:", session.profileId);
            setCurrentUser(session);
            await fetchPermissions(session);
            // Atualiza dados do usuário logado antes de validar campos pendentes
            try {
              const freshUser = await dataService.getById<User>('system_users', session.id);
              if (freshUser) {
                const merged = { ...session, ...freshUser };
                authService.saveSession(merged);
                setCurrentUser(merged);
              }
            } catch {
              // mantém sessão atual se offline
            }
            setIsProfileSynced(true);
        } else {
            console.log("[INIT] Nenhuma sessão ativa.");
            setIsProfileSynced(true);
        }
        
        console.log("[INIT] Carregando logo da empresa...");
        await fetchCompanyLogo();
        
      } catch (error) {
        console.error("[INIT ERROR] Erro fatal durante a inicialização:", error);
      } finally {
        const duration = Date.now() - startTime;
        console.log(`[INIT] Inicialização concluída em ${duration}ms`);
        setIsUserInitialized(true);
      }
    };
    init();
    
    // Timeout de segurança: 10 segundos para inicializar ou libera a tela
    const timer = setTimeout(() => {
      setIsUserInitialized((current) => {
        if (!current) {
          console.warn("[INIT TIMEOUT] O carregamento está demorando muito. Liberando UI...");
          return true;
        }
        return current;
      });
    }, 10000);
    
    return () => clearTimeout(timer);
  }, [handleLogout]);

  // Verifica se o usuário logado possui informações essenciais pendentes (uma vez por sessão)
  useEffect(() => {
    if (!currentUser || !isUserInitialized || !isProfileSynced || !currentUser.active) return;
    const missing = getMissingProfileFields(currentUser);
    if (missing.length === 0) {
      setShowIncompleteProfileModal(false);
      return;
    }
    if (currentPage === 'USUARIOS_GESTAO') return;
    try {
      const dismissed = sessionStorage.getItem(getProfilePromptDismissKey(String(currentUser.id)));
      if (!dismissed) {
        setShowIncompleteProfileModal(true);
      }
    } catch {
      setShowIncompleteProfileModal(true);
    }
  }, [currentUser, isUserInitialized, isProfileSynced, currentPage]);

  const handleDismissProfilePrompt = () => {
    if (currentUser?.id) {
      try {
        sessionStorage.setItem(getProfilePromptDismissKey(String(currentUser.id)), '1');
      } catch {
        // ignore storage errors
      }
    }
    setShowIncompleteProfileModal(false);
  };

  const handleGoUpdateProfile = () => {
    if (currentUser?.id) {
      try {
        sessionStorage.setItem(getProfilePromptDismissKey(String(currentUser.id)), '1');
      } catch {
        // ignore storage errors
      }
    }
    setShowIncompleteProfileModal(false);
    setAutoOpenSelfEdit(true);
    setCurrentPage('USUARIOS_GESTAO');
  };

  const handleLoginSuccess = (user: User) => {
      try {
        sessionStorage.removeItem(getProfilePromptDismissKey(String(user.id)));
      } catch {
        // ignore storage errors
      }
      setCurrentUser(user);
      setIsProfileSynced(true);
      fetchPermissions(user);
      accessLogService.logLogin(user).catch(err => {
          console.warn("Erro ao registrar log de login:", err);
      });
  };

  const isSolarV2Orcamento = (orcamento: SavedOrcamento): boolean =>
    Boolean(
      orcamento.formState?.solarV2 ||
        orcamento.variants?.some((v) => v.formState?.solarV2FormState),
    );

  const handleSetCurrentPage = (page: Page) => {
    const resolvedPage: Page = page === 'NOVO_ORCAMENTO' ? 'ORCAMENTO_SOLAR_V2' : page;
    setEditingOrcamento(null);
    setIsReadOnlyOrcamento(false);
    setEditingReport(null);
    if (resolvedPage === 'ORCAMENTO_SOLAR_V2') {
      setSolarV2SessionKey((k) => k + 1);
    }
    setCurrentPage(resolvedPage);
  };

  const handleEditOrcamento = (orcamento: SavedOrcamento) => {
    setEditingOrcamento(orcamento);
    setIsReadOnlyOrcamento(false);
    if (isSolarV2Orcamento(orcamento)) {
      setSolarV2SessionKey((k) => k + 1);
      setCurrentPage('ORCAMENTO_SOLAR_V2');
    } else {
      setCurrentPage('NOVO_ORCAMENTO');
    }
  };

  const handleConsultOrcamento = (orcamento: SavedOrcamento) => {
    setEditingOrcamento(orcamento);
    setIsReadOnlyOrcamento(true);
    if (isSolarV2Orcamento(orcamento)) {
      setSolarV2SessionKey((k) => k + 1);
      setCurrentPage('ORCAMENTO_SOLAR_V2');
    } else {
      setCurrentPage('NOVO_ORCAMENTO');
    }
  };

  const handleEditReport = (report: ExpenseReport) => {
      setEditingReport(report);
      if (report.isInstallmentWash || (report.id && report.id.startsWith('tech-'))) {
          setCurrentPage('INSTALACAO_LAVAGEM_SOLIC');
      } else {
          setCurrentPage('RELATORIOS_NOVO');
      }
  }

  const handleSaveReport = () => {
      setEditingReport(null);
      setCurrentPage('RELATORIOS_HISTORICO');
  }

  const hasPermission = (page: Page) => {
      if (userPermissions.includes('ALL')) return true;
      // Permite que qualquer usuário acesse seu próprio cadastro (UsuariosPage já restringe a visualização para não-admins)
      if (page === 'USUARIOS_GESTAO') return true;
      // Permite abrir/consultar orçamentos legados V1 já salvos na Lista de Orçamentos
      if (page === 'NOVO_ORCAMENTO' && editingOrcamento) {
          return (
              userPermissions.includes('ORCAMENTO') ||
              userPermissions.includes('ORCAMENTO_SOLAR_V2') ||
              userPermissions.includes('NOVO_ORCAMENTO')
          );
      }
      if (
          (page === 'MONITORAMENTO_RELATORIO' || page === 'MONITORAMENTO_INTEGRACOES') &&
          userPermissions.includes('MONITORAMENTO')
      ) {
          return true;
      }
      return userPermissions.includes(page);
  };

  const renderPage = () => {
    if (!currentUser) return null;

    if (!currentUser.active) {
        return (
            <div className="flex flex-col items-center justify-center h-full space-y-6 text-center px-4">
                <div className="p-6 bg-red-100 rounded-full text-red-600 shadow-xl">
                    <LockClosedIcon className="w-20 h-20" />
                </div>
                <h2 className="text-3xl font-black text-gray-900 dark:text-white">Acesso bloqueado</h2>
                <button onClick={handleLogout} className="text-xs text-indigo-600 font-bold hover:underline">Sair</button>
            </div>
        );
    }

    if (currentPage === 'DASHBOARD' && !hasPermission('DASHBOARD')) {
        return <WelcomePage currentUser={currentUser} userPermissions={userPermissions} onNavigate={handleSetCurrentPage} />;
    }

    if (!hasPermission(currentPage)) {
        return (
            <div className="flex flex-col items-center justify-center h-full space-y-4 text-center">
                <ExclamationTriangleIcon className="w-16 h-16 text-amber-500" />
                <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Acesso restrito</h2>
                <button onClick={() => setCurrentPage('DASHBOARD')} className="mt-4 px-6 py-2 bg-indigo-600 text-white rounded-lg font-bold">Voltar</button>
            </div>
        );
    }

    switch (currentPage) {
      case 'DASHBOARD': return <DashboardPage setCurrentPage={handleSetCurrentPage} userPermissions={userPermissions} />;
      case 'ORCAMENTO': return <OrcamentoPage setCurrentPage={handleSetCurrentPage} onEdit={handleEditOrcamento} onConsult={handleConsultOrcamento} currentUser={currentUser} hasGlobalView={hasGlobalView} />;
      case 'NOVO_ORCAMENTO': return <NovoOrcamentoPage setCurrentPage={handleSetCurrentPage} orcamentoToEdit={editingOrcamento} clearEditingOrcamento={() => setEditingOrcamento(null)} currentUser={currentUser} isReadOnly={isReadOnlyOrcamento} />;
      case 'ORCAMENTO_SOLAR_V2': return <OrcamentoSolarV2Page key={`solar-v2-${solarV2SessionKey}-${editingOrcamento?.id ?? 'new'}`} currentUser={currentUser} setCurrentPage={handleSetCurrentPage} orcamentoToEdit={editingOrcamento} clearEditingOrcamento={() => setEditingOrcamento(null)} isReadOnly={isReadOnlyOrcamento} />;
      case 'CLIENTES': return <ClientesPage currentUser={currentUser} setCurrentPage={handleSetCurrentPage} onEditOrcamento={handleEditOrcamento} onConsultOrcamento={handleConsultOrcamento} hasGlobalView={hasGlobalView} />;
      case 'RESUMO_VENDAS': return <ResumoVendasPage currentUser={currentUser} />;
      case 'MANUTENCAO': return <ManutencaoPage currentUser={currentUser} hasGlobalView={hasGlobalView} />;
      case 'FINANCEIRO_VISAO_GERAL': return <FinanceiroPage view="dashboard" currentUser={currentUser} hasGlobalView={hasGlobalView} />;
      case 'FINANCEIRO_DRE': return <FinanceiroPage view="dre" currentUser={currentUser} hasGlobalView={hasGlobalView} />;
      case 'FINANCEIRO_CATEGORIAS': return <FinanceiroPage view="categorias" currentUser={currentUser} />;
      case 'FINANCEIRO_BANCOS': return <FinanceiroPage view="bancos" currentUser={currentUser} hasGlobalView={hasGlobalView} />;
      case 'ESTOQUE_VISAO_GERAL': return <EstoquePage view="visao_geral" setCurrentPage={handleSetCurrentPage} currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} companyLogo={companyLogo} />;
      case 'ESTOQUE_NOVO_PRODUTO': return <EstoquePage view="cadastro" setCurrentPage={handleSetCurrentPage} currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} companyLogo={companyLogo} />;
      case 'ESTOQUE_COMPRAS': return <EstoquePage view="compras" setCurrentPage={handleSetCurrentPage} currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} companyLogo={companyLogo} />;
      case 'CHECKLIST_CHECKIN': return <CheckListPage view="checkin" currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'CHECKLIST_CHECKOUT': return <CheckListPage view="checkout" currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'CHECKLIST_MANUTENCAO': return <CheckListPage view="manutencao" currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'CHECKLIST_HOMOLOGACAO': return <HomologacaoPage currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'RELATORIOS_VISAO_GERAL': return <RelatoriosPage view="analise" currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'RELATORIOS_NOVO': return <RelatoriosPage view="reembolso" reportToEdit={editingReport} onSave={handleSaveReport} currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'RELATORIOS_STATUS': return <RelatoriosPage view="status" onEditReport={handleEditReport} currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'RELATORIOS_HISTORICO': return <RelatoriosPage view="historico" onEditReport={handleEditReport} currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} />;
      case 'RELATORIOS_CONFIG': return <RelatoriosPage view="config" currentUser={currentUser} userPermissions={userPermissions} hasGlobalView={hasGlobalView} onLogoUpdated={fetchCompanyLogo} />;
      case 'INSTALACAO_LAVAGEM_SOLIC': return <InstalacaoLavagemPage currentUser={currentUser} reportToEdit={editingReport} onSave={handleSaveReport} hasGlobalView={hasGlobalView} userPermissions={userPermissions} />;
      case 'INSTALACOES_CALENDARIO': return <InstalacoesPage currentUser={currentUser} hasGlobalView={hasGlobalView} />;
      case 'INSTALACOES_CADASTRO': return <InstalacoesCadastroPage currentUser={currentUser} />;
      case 'INSTALACOES_LAVAGEM': return <LavagemPage currentUser={currentUser} />;
      case 'USUARIOS_GESTAO': return <UsuariosPage view="gestao" currentUser={currentUser} onUserUpdated={setCurrentUser} autoOpenSelfEdit={autoOpenSelfEdit} onConsumeAutoOpenSelfEdit={() => setAutoOpenSelfEdit(false)} />;
      case 'USUARIOS_PERFIL': return <UsuariosPage view="perfil" currentUser={currentUser} onUserUpdated={setCurrentUser} />;
      case 'LOGIN_ACESSO': return <LoginAcessoPage currentUser={currentUser} />;
      case 'CADASTRO_INSTALADOR': return <CadastroInstaladorPage currentUser={currentUser} />;
      case 'CATALOGO_SOLAR': return <CatalogoSolarPage currentUser={currentUser} setCurrentPage={handleSetCurrentPage} />;
      case 'MONITORAMENTO': return <MonitoramentoPage isAdmin={isAdmin} />;
      case 'MONITORAMENTO_INTEGRACOES': return <IntegracoesMonitoramentoPage isAdmin={isAdmin} onOpenMyPlants={() => handleSetCurrentPage('MONITORAMENTO')} />;
      case 'MONITORAMENTO_RELATORIO': return <RelatorioEconomiaPage companyLogo={companyLogo} isAdmin={isAdmin} />;
      default: return <DashboardPage setCurrentPage={handleSetCurrentPage} userPermissions={userPermissions} />;
    }
  };

  if (!isUserInitialized) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center flex-col gap-4">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
        <p className="text-gray-500 font-medium animate-pulse">Iniciando sistema...</p>
      </div>
    );
  }

  if (dbError && !currentUser) {
    return (
        <div className="min-h-screen bg-red-50 flex items-center justify-center p-4">
            <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 border border-red-100 text-center">
                <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
                    <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Erro de Conexão</h2>
                <p className="text-gray-600 mb-6 text-sm">
                    Não foi possível conectar ao banco de dados. {dbError}
                </p>
                <button 
                    onClick={() => window.location.reload()}
                    className="w-full bg-gray-800 text-white rounded-xl py-3 font-bold hover:bg-gray-700 transition-colors"
                >
                    Tentar Novamente
                </button>
                <p className="mt-4 text-[10px] text-gray-400">
                    Se o problema persistir, revise o arquivo <b>supabaseClient.ts</b>
                </p>
            </div>
        </div>
    );
  }

  if (!currentUser) return <LoginPage onLoginSuccess={handleLoginSuccess} companyLogo={companyLogo} />;

  const missingProfileFields = getMissingProfileFields(currentUser);

  return (
    <div
      className={`flex h-screen bg-gray-100 dark:bg-gray-900 text-gray-800 dark:text-gray-200 transition-colors duration-300 ${
        navLayout === 'horizontal' ? 'flex-col' : ''
      }`}
    >
      {navLayout === 'horizontal' ? (
        <>
          <TopNavbar
            currentPage={currentPage}
            setCurrentPage={handleSetCurrentPage}
            currentUser={currentUser}
            userPermissions={userPermissions}
            onLogout={handleLogout}
            onToggleDarkMode={handleToggleDarkMode}
            onToggleNavLayout={handleToggleNavLayout}
            companyLogo={companyLogo}
          />
          <main
            ref={mainContentRef}
            className="flex-1 overflow-x-hidden overflow-y-auto p-4 sm:p-5 md:p-6 print:p-0 print:overflow-visible font-sans"
          >
            {renderPage()}
          </main>
        </>
      ) : (
        <>
          <Sidebar
            currentPage={currentPage}
            setCurrentPage={handleSetCurrentPage}
            isSidebarOpen={isSidebarOpen}
            setSidebarOpen={setSidebarOpen}
            currentUser={currentUser}
            userPermissions={userPermissions}
            onLogout={handleLogout}
            onToggleDarkMode={handleToggleDarkMode}
            onToggleNavLayout={handleToggleNavLayout}
            companyLogo={companyLogo}
          />
          <div className="flex-1 flex flex-col overflow-hidden min-w-0 font-sans">
            <Header title="Sistema Orner" onMenuClick={() => setSidebarOpen(!isSidebarOpen)} />
            <main
              ref={mainContentRef}
              className="flex-1 overflow-x-hidden overflow-y-auto p-4 sm:p-6 md:p-8 print:p-0 print:overflow-visible"
            >
              {renderPage()}
            </main>
          </div>
        </>
      )}

      {showIncompleteProfileModal && missingProfileFields.length > 0 && (
        <Modal
          title="Atualize seu cadastro"
          onClose={handleDismissProfilePrompt}
          maxWidth="max-w-md"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
              <ExclamationTriangleIcon className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
                <p className="font-semibold">
                  Alguns dados do seu perfil ainda não estão preenchidos.
                </p>
                <p className="mt-1 text-amber-800/90 dark:text-amber-200/80">
                  Essas informações são usadas automaticamente nas propostas comerciais e comunicações do sistema.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                Campos pendentes no seu usuário:
              </p>
              <ul className="space-y-1.5">
                {missingProfileFields.map((field) => (
                  <li
                    key={field.key}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-800 dark:text-gray-100"
                  >
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    {field.label}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100 dark:border-gray-700">
              <button
                type="button"
                onClick={handleDismissProfilePrompt}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                Lembrar depois
              </button>
              <button
                type="button"
                onClick={handleGoUpdateProfile}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm transition-colors"
              >
                Atualizar cadastro
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default App;
