
import React from 'react';

export type Page = 
  | 'DASHBOARD' 
  | 'ORCAMENTO' 
  | 'NOVO_ORCAMENTO'
  | 'ORCAMENTO_SOLAR_V2'
  | 'CLIENTES'
  | 'RESUMO_VENDAS'
  | 'MANUTENCAO'
  | 'FINANCEIRO_VISAO_GERAL'
  | 'FINANCEIRO_DRE'
  | 'FINANCEIRO_CATEGORIAS'
  | 'FINANCEIRO_BANCOS'
  | 'ESTOQUE_VISAO_GERAL'
  | 'ESTOQUE_NOVO_PRODUTO'
  | 'ESTOQUE_COMPRAS'
  | 'CHECKLIST_CHECKIN'
  | 'CHECKLIST_CHECKOUT'
  | 'CHECKLIST_MANUTENCAO'
  | 'CHECKLIST_HOMOLOGACAO'
  | 'RELATORIOS_VISAO_GERAL'
  | 'RELATORIOS_NOVO'
  | 'RELATORIOS_STATUS'
  | 'RELATORIOS_HISTORICO'
  | 'RELATORIOS_CONFIG'
  | 'INSTALACAO_LAVAGEM_SOLIC'
  | 'INSTALACOES_CALENDARIO'
  | 'INSTALACOES_CADASTRO'
  | 'INSTALACOES_LAVAGEM'
  | 'USUARIOS_GESTAO'
  | 'USUARIOS_PERFIL'
  | 'LOGIN_ACESSO'
  | 'CADASTRO_INSTALADOR'
  | 'CATALOGO_SOLAR'
  | 'MONITORAMENTO'
  | 'MONITORAMENTO_INTEGRACOES'
  | 'MONITORAMENTO_RELATORIO';

export interface Instalador {
    id: string;
    owner_id: string;
    nome: string;
    whatsapp: string;
    documento: string;
    cep: string;
    endereco: string;
    cidade: string;
    uf: string;
    valor_km: number;
    ativo: boolean;
    observacoes?: string;
    bairro?: string;
    numero?: string;
}

export interface User {
    id: string;
    name: string;
    email: string;
    whatsapp?: string;
    password?: string;
    profileId: string;
    avatar?: string;
    active: boolean;
    darkMode?: boolean;
    biometricsEnabled?: boolean;
    instaladorId?: string;
}

export interface AccessLogPageVisit {
    page: string;
    label: string;
    timestamp: string;
}

export interface AccessLogEntry {
    id: string;
    owner_id: string;
    user_name: string;
    user_email: string;
    login_at: string;
    visited_pages: AccessLogPageVisit[];
}

export interface Supplier {
    id: string;
    owner_id: string;
    name: string;
    active: boolean;
    cnpj?: string;
    phone?: string;
    email?: string;
    lead_time_days?: number;
}

export interface UserProfile {
    id: string;
    name: string;
    permissions: string[];
    hasGlobalView?: boolean;
}

export interface MenuItem {
    id: string;
    label: string;
    icon: React.FC<{ className?: string }>;
    children?: MenuItem[];
    hidden?: boolean;
}

export type OrcamentoStatus = 'Em Aberto' | 'Aprovado' | 'Finalizado' | 'Parado' | 'Perdido';

export interface OrcamentoVariant {
    id: string;
    name: string;
    isPrincipal: boolean;
    formState: any;
    calculated: any;
}

export interface SavedOrcamento {
    id: number;
    owner_id: string;
    savedAt: string;
    status: OrcamentoStatus;
    formState?: any;
    calculated?: any;
    variants?: OrcamentoVariant[];
    lavagem_cadastrada?: boolean;
    venda_etapas?: {
        compra_equipamento?: boolean;
        contrato_procuracao?: boolean;
        homologacao?: boolean;
        agendamento_instalacao?: boolean;
        pag_instalacao?: boolean;
        pag_reembolso?: boolean;
        instalacao_finalizada?: boolean;
        instalacao_finalizada_data?: string;
        faturado?: boolean;
        imposto_pago?: boolean;
    };
    custos_estimados?: {
        homologacao?: number;
        deslocamento?: number;
        pedagio?: number;
        adequacao?: number;
        instalacao?: number;
        materiais?: number;
        imposto?: number;
    };
    custos_reais?: {
        homologacao?: number;
        deslocamento?: number;
        pedagio?: number;
        adequacao?: number;
        instalacao?: number;
        materiais?: number;
        imposto?: number;
        deslocamentoDistanceKm?: number;
        deslocamentoValorKm?: number;
        deslocamentoIdaVolta?: boolean;
        deslocamentoHotel?: number;
        deslocamentoMargem?: number;
        linked_checkout_id?: string;
    };
    custos_lancados?: {
        homologacao?: boolean;
        deslocamento?: boolean;
        pedagio?: boolean;
        instalacao?: boolean;
        imposto?: boolean;
        comissao?: boolean;
    };
    motivo_perda?: string;
    instalacao_servico_extra_desc?: string;
    instalacao_servico_extra_valor?: number;
    pular_lavagem?: boolean;
    clienteExistenteId?: string;
    tipo_aprovacao?: 'novo_cliente' | 'cliente_existente' | 'sem_cliente';
    code?: string;
    version?: number;
    owner_name?: string;
    client_id?: string;
    potencia_kwp?: number;
    placas_qtd?: number;
    valor_venda_final?: number;
    preco_validado?: boolean;
}

export interface SalesSummaryItem {
    id: number;
    orcamentoId: number;
    owner_id: string;
    clientName: string;
    date: string;
    closedValue: number;
    systemCost: number;
    supplier: string;
    visitaTecnica?: number;
    homologation?: number;
    installation?: number;
    travelCost?: number;
    deslocamento?: number;
    pedagio?: number;
    adequationCost?: number;
    materialCost?: number;
    invoicedTax?: number;
    commission?: number;
    bankFees?: number;
    totalCost: number;
    netProfit: number;
    finalMargin: number;
    status?: string;
}

export interface LavagemClient {
    id: string;
    owner_id: string;
    name: string;
    phone?: string;
    cep: string;
    address: string;
    address_number: string;
    neighborhood?: string;
    complement: string;
    city: string;
    uf?: string;
    plates_count: number;
    document?: string;
    email?: string;
    consumer_unit?: string;
    segment?: 'Residencial' | 'Comercial' | 'Industrial' | 'Rural' | string;
    observations?: string;
    installation_end_date?: string;
    package_id?: string;
    contract_wash_qty?: number;
    contract_price_per_plate?: number;
    package_launch_date?: string;
    travel_cost?: number;
    is_negotiated?: boolean;
    is_courtesy?: boolean;
    negotiated_total_value?: number;
    is_archived?: boolean;
    archived_at?: string;
    archived_reason?: string;
}

export interface ChecklistEntry {
    id: string;
    owner_id: string;
    type: 'checkin' | 'checkout' | 'manutencao';
    project: string;
    responsible: string;
    date: string;
    status: 'Aberto' | 'Efetivado' | 'Finalizado' | 'Perdido';
    details: any;
}

export interface HomologacaoEntry {
    id: string;
    owner_id: string;
    responsible_user_id?: string;
    checkinId?: string;
    clientName: string;
    date: string;
    status: 'Em Análise' | 'Aprovada' | 'Pendente';
    files: {
        procuracao?: ExpenseAttachment[];
        contaEnergia?: ExpenseAttachment[];
        documentoFoto?: ExpenseAttachment[];
        outrosDocumentos?: ExpenseAttachment[];
    };
    observations?: string;
}

export interface StockItem {
    id: string | number;
    owner_id: string;
    name: string;
    ncm?: string;
    quantity: number;
    reservedQuantity?: number;
    minQuantity: number;
    unit: string;
    description?: string;
    image?: string;
    averagePrice: number;
    isFixedInBudget: boolean;
    priceHistory?: PriceHistoryEntry[];
    lineStatus?: 'Em linha' | 'Fora de Linha';
}

export type PurchaseRequestStatus = 'Aberto' | 'Aprovado' | 'Comprado' | 'Em trânsito' | 'Concluído' | 'Cancelado';

export interface PurchaseRequest {
    id: string;
    owner_id: string;
    itemName: string;
    quantity: number;
    unit: string;
    requester: string;
    date: string;
    priority: 'Baixa' | 'Média' | 'Alta';
    status: PurchaseRequestStatus;
    clientName?: string;
    purchaseLink?: string;
    purchaseType?: string;
    observation?: string;
    invoiceFile?: string;
    invoiceKey?: string;
    invoiceNumber?: string;
    invoiceFileName?: string;
}

export interface StockMovement {
    id: string;
    owner_id: string;
    itemId: string;
    quantity: number;
    type: 'entrada' | 'saida';
    date: string;
    projectName?: string;
    observation?: string;
}

export type ExpenseReportStatus = 'Rascunho' | 'Transferido' | 'Env. p/ Pagamento' | 'Pago' | 'Cancelado';

export interface ExpenseReportItem {
    id: string;
    date: string;
    description: string;
    km: number;
    toll: number;
    food: number;
    components: number;
    others: number;
}

export interface ExpenseAttachment {
    name: string;
    data: string;
}

export interface ExpenseReport {
    id: string;
    owner_id: string;
    requester: string;
    sector: string;
    period: string;
    periodStart: string;
    periodEnd: string;
    items: ExpenseReportItem[];
    attachments: ExpenseAttachment[];
    kmValueUsed: number;
    status: ExpenseReportStatus;
    createdAt: string;
    totalValue: number;
    cancelReason?: string;
    isInstallmentWash?: boolean;
}

export type FinancialTransactionType = 'receita' | 'despesa' | 'resultado';
export type FinancialTransactionStatus = 'pendente' | 'pago' | 'cancelado';

export interface FinancialTransaction {
    id: string;
    owner_id: string;
    description: string;
    amount: number;
    type: FinancialTransactionType;
    dueDate: string;
    launchDate: string;
    paymentDate?: string;
    categoryId: string;
    bankId?: string;
    status: FinancialTransactionStatus;
    cancelReason?: string;
    relatedReportId?: string;
    invoiceSent?: boolean;
}

export interface FinancialCategory {
    id: string;
    name: string;
    type: FinancialTransactionType;
    classification: string;
    group: string;
    showInDre: boolean;
    active: boolean;
    code?: string;
}

export interface CreditCard {
    id: string;
    owner_id: string;
    name: string;
    lastDigits: string;
    closingDay: number;
    dueDay: number;
    active: boolean;
}

export interface BankAccount {
    id: string;
    owner_id: string;
    accountName: string;
    bankName: string;
    bankCode: string;
    agency: string;
    accountNumber: string;
    initialBalance: number;
    initialBalanceDate: string;
    active: boolean;
}

export interface PriceHistoryEntry {
    date: string;
    price: number;
    invoiceNumber?: string;
}

export interface FinancialGroup {
    id: string;
    name: string;
    type: FinancialTransactionType;
}

export interface FinancialClassification {
    id: string;
    name: string;
    type: FinancialTransactionType;
}

export interface LavagemRecord {
    id: string;
    owner_id: string;
    client_id: string;
    date: string;
    status: 'scheduled' | 'executed' | 'cancelled';
    created_at?: string;
    notes?: string;
}

export interface LavagemPackage {
    id: string;
    owner_id: string;
    name: string;
    color: string;
    wash_qty: number;
    price_per_plate: number;
    is_negotiated?: boolean;
    is_courtesy?: boolean;
}

export interface LavagemContract {
    id: string;
    client_id: string;
    package_name: string;
    total_value: number;
    travel_cost: number;
    created_at: string;
}

export interface ActivityCatalogEntry {
    id: string;
    owner_id: string;
    title: string;
    color: string;
    personalSchedule: boolean;
}

export interface PainelConfig {
    id: string;
    linhas: number;
    modulos: number;
    orientacao: string;
}

export interface ActivityAppointment {
    id: string;
    owner_id: string;
    activityId: string;
    clientName: string;
    startDate: string;
    endDate: string;
    startTime?: string;
    endTime?: string;
    isAllDay: boolean;
    cep?: string;
    address: string;
    number?: string;
    complement?: string;
    city?: string;
    platesCount?: number;
    panelsConfig?: PainelConfig[];
    arrangement?: string;
    observations?: string;
    participantIds: string[];
    notifyByEmail?: boolean;
}

export interface AppointmentLogEntry {
    id: string;
    owner_id: string;
    deletedAt: string;
    deletedBy: string;
    deletedById: string;
    cancelReason: string;
    originalAppointment: ActivityAppointment;
}

/* Page Props Interfaces */
export interface OrcamentoPageProps {
    setCurrentPage: (page: Page) => void;
    onEdit: (orcamento: SavedOrcamento) => void;
    onConsult?: (orcamento: SavedOrcamento) => void;
    currentUser: User;
    hasGlobalView?: boolean;
}

export interface FinanceiroPageProps {
    view: 'dashboard' | 'dre' | 'categorias' | 'bancos';
    currentUser: User;
    hasGlobalView?: boolean;
}

export interface RelatoriosPageProps {
    view: 'analise' | 'reembolso' | 'status' | 'historico' | 'config';
    reportToEdit?: ExpenseReport | null;
    onSave?: () => void;
    onEditReport?: (report: ExpenseReport) => void;
    currentUser: User;
    userPermissions: string[];
    hasGlobalView?: boolean;
}

export interface UnifiedPricingSnapshot {
    variants: OrcamentoVariant[];
    activeVariantId: string;
    activeFormState: any;
    activeCalculated: any;
}

export interface UnifiedPricingControlHandle {
    selectVariant: (id: string) => void;
    addVariant: () => string | null;
    removeVariant: (id: string) => void;
    setPrincipal: (id: string) => void;
    startRename: () => void;
    patchActiveFormState: (partial: Record<string, any>) => void;
    loadVariants: (variants: OrcamentoVariant[], activeId?: string) => void;
    resetVariants: () => void;
    getSnapshot: () => UnifiedPricingSnapshot;
}

export interface UnifiedPricingBridge {
    hideVariantBar?: boolean;
    controlRef?: React.MutableRefObject<UnifiedPricingControlHandle | null>;
    onStateChange?: (snapshot: UnifiedPricingSnapshot) => void;
    onCustomSave?: (budget: SavedOrcamento) => Promise<void>;
}

export interface NovoOrcamentoPageProps {
    setCurrentPage: (page: Page) => void;
    orcamentoToEdit: SavedOrcamento | null;
    clearEditingOrcamento: () => void;
    currentUser: User;
    isReadOnly?: boolean;
    unifiedBridge?: UnifiedPricingBridge;
}

export interface EstoquePageProps {
    view: 'visao_geral' | 'cadastro' | 'compras';
    setCurrentPage: (page: Page) => void;
    currentUser: User;
    userPermissions: string[];
    hasGlobalView?: boolean;
    companyLogo?: string | null;
}

export interface UsuariosPageProps {
    view: 'gestao' | 'perfil';
    currentUser: User;
    onUserUpdated?: (user: User) => void;
    autoOpenSelfEdit?: boolean;
    onConsumeAutoOpenSelfEdit?: () => void;
}

export interface CheckListPageProps {
    view: 'checkin' | 'checkout' | 'manutencao';
    currentUser: User;
    userPermissions: string[];
    hasGlobalView?: boolean;
}

export interface InstalacoesPageProps {
    currentUser: User;
    hasGlobalView?: boolean;
}

export interface InstalacaoLavagemPageProps {
    currentUser: User;
    reportToEdit?: ExpenseReport | null;
    onSave?: () => void;
    hasGlobalView?: boolean;
    userPermissions?: string[];
}

export interface ManutencaoServiceItem {
    id: string;
    date?: string;
    description: string;
    qty: number;
    unitCost: number;
    unitPrice: number;
    isEditing?: boolean;
}

export interface ManutencaoMaterialItem {
    id: string;
    date?: string;
    description: string;
    qty: number;
    unitCost: number;
    unitPrice: number;
    category?: string;
    isEditing?: boolean;
}

export interface ManutencaoRecord {
    id: string;
    owner_id: string;
    clientName: string;
    phone?: string;
    cep?: string;
    address?: string;
    numero?: string;
    bairro?: string;
    complemento?: string;
    city?: string;
    estado?: string;
    status: 'Especulação' | 'Aprovado' | 'Finalizado' | 'Perdido';
    title: string;
    description?: string;
    startDate?: string;
    endDate?: string;
    services: ManutencaoServiceItem[];
    materials: ManutencaoMaterialItem[];
    categories?: string[];
    materialsSource?: 'manual' | 'checklist';
    selectedChecklists?: string[];
    deslocamento?: number;
    pedagio?: number;
    instaladorId?: string;
    distanciaObraKM?: number | string;
    quantidadeDiasViagem?: number;
    considerarIdaVolta?: boolean;
    deslocamentoValorKm?: number | string;
    deslocamentoHotel?: number | string;
    deslocamentoMargem?: number | string;
    totalCost: number;
    totalPrice: number;
    totalToCharge?: number;
    notes?: string;
    motivoPerdido?: string;
    createdAt: string;
    approvalDate?: string;
}

export interface HistoricalRevenue {
    id: string;
    owner_id: string;
    year: number;
    month: number;
    client_name?: string;
    venda_sistema: number;
    custo_sistema: number;
    manutencao: number;
    lavagem: number;
    created_at?: string;
}


