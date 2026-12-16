import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ConnectorStatusItem,
  ConnectorSyncResponse,
  ConnectorTestResponse,
  fetchConnectorStatuses,
  testBrandConnector,
} from '../services/connectorApi';
import { BRAND_CATALOG, BRAND_ORDER, SolarBrand } from '../types/solar';
import { formatShortDateTime } from '../utils/formatters';
import { BrandLogo } from './BrandLogo';
import { BrandLabel } from './StatusIndicator';

interface ApiConnectorsViewProps {
  onRunFullSync: () => Promise<ConnectorSyncResponse | null>;
  syncing: boolean;
}

interface CredentialGuide {
  portalUrl: string;
  difficulty: string;
  steps: string[];
  tip: string;
}

const CREDENTIAL_GUIDES: Record<SolarBrand, CredentialGuide> = {
  foxess: {
    portalUrl: 'foxesscloud.com',
    difficulty: 'Mais rápido — gerado na hora no próprio painel',
    steps: [
      'Acesse foxesscloud.com (FoxCloud 2.0) com sua conta de instalador.',
      'Clique no ícone do seu perfil no canto superior direito e abra User Profile (Perfil de Usuário).',
      'Vá na aba API Management (Gerenciamento de API) e clique em Generate API Key.',
      'Copie a chave gerada e adicione como Secret no AI Studio (Settings → Secrets) com o nome FOXESS_API_KEY.',
    ],
    tip: 'O conector já calcula automaticamente a assinatura MD5 com timestamp exigida pelo FoxESS OpenAPI v0.',
  },
  growatt: {
    portalUrl: 'openapi.growatt.com / server.growatt.com',
    difficulty: 'Rápido — gerado em Configurações ou via suporte Growatt',
    steps: [
      'Faça login em server.growatt.com (ou openapi.growatt.com) com sua conta de instalador.',
      'Acesse Settings (Configurações) → Account Management (Gerenciamento de Conta) → API Token.',
      'Se a opção de Token não aparecer habilitada na sua conta OSS, solicite ao suporte Growatt Brasil a liberação do OpenAPI v1 informando seu usuário instalador.',
      'Salve o token nos Secrets do servidor com o nome GROWATT_API_TOKEN.',
    ],
    tip: 'O servidor envia o header oficial token na rota https://openapi.growatt.com/v1/plant/list.',
  },
  deye: {
    portalUrl: 'globalpro.solarmanpv.com / developer.deyecloud.com',
    difficulty: 'SOLARMAN Business (e-mail ao suporte) ou DeyeCloud Developer',
    steps: [
      'Se suas usinas Deye estão no SOLARMAN Business, envie e-mail para customerservice@solarmanpv.com solicitando AppID, AppSecret e OrgID da conta instalador.',
      'Com as credenciais em mãos, cadastre SOLARMAN_APP_ID, SOLARMAN_APP_SECRET, SOLARMAN_EMAIL e SOLARMAN_PASSWORD (e SOLARMAN_ORG_ID se fornecido) em Settings → Secrets.',
      'Alternativamente, para contas DeyeCloud (developer.deyecloud.com), cadastre DEYE_APP_ID, DEYE_APP_SECRET e DEYE_ACCESS_TOKEN (ou DEYE_ACCOUNT_EMAIL + DEYE_ACCOUNT_PASSWORD).',
      'Assim que os Secrets forem salvos, o portal Deye passa a consultar os dados reais automaticamente.',
    ],
    tip: 'O servidor detecta automaticamente se você configurou SOLARMAN Business ou DeyeCloud e converte a senha em SHA-256 apenas no backend.',
  },
  apsystems: {
    portalUrl: 'apsystemsema.com (EMA Manager)',
    difficulty: 'Conta Instalador — ativação OpenAPI no EMA',
    steps: [
      'Entre no portal EMA Manager (apsystemsema.com) com sua conta de instalador.',
      'Abra Config → Serviço OpenAPI para visualizar seu APP ID e APP Secret (plano gratuito Lv0 com 1.000 chamadas/mês).',
      'Configure APSYSTEMS_APP_ID e APSYSTEMS_APP_SECRET nos Secrets do servidor (escopo padrão: installer).',
      'O servidor aplica cache de 20 minutos para manter o consumo bem abaixo do limite mensal gratuito.',
    ],
    tip: 'O conector usa POST /installer/api/v2/systems assinado com HMAC-SHA256 Base64 nos headers X-CA-* conforme o manual APsystems v2.',
  },
  goodwe: {
    portalUrl: 'semsportal.com (SEMS Portal)',
    difficulty: 'Imediato — usa o login da própria conta instalador SEMS',
    steps: [
      'Não é preciso aguardar aprovação nem solicitar chave ao suporte da GoodWe.',
      'Use o mesmo e-mail e senha com os quais você acessa o SEMS Portal (semsportal.com) na sua conta de instalador/organização.',
      'Abra Settings → Secrets no AI Studio e cadastre GOODWE_ACCOUNT (seu e-mail do SEMS) e GOODWE_PASSWORD (sua senha do SEMS).',
      'Clique em Reverificar Secrets e Testar Conexão: assim que conectado, a GoodWe aparece automaticamente na Visão Geral, nos gráficos e no menu lateral.',
    ],
    tip: 'O servidor autentica via CrossLogin oficial do SEMS Portal, descobre o servidor regional da sua conta e consulta todas as usinas em tempo real.',
  },
};

export function ApiConnectorsView({
  onRunFullSync,
  syncing,
}: ApiConnectorsViewProps) {
  const [connectors, setConnectors] = useState<ConnectorStatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [testingBrand, setTestingBrand] = useState<SolarBrand | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<SolarBrand, ConnectorTestResponse>>
  >({});
  const [lastSyncSummary, setLastSyncSummary] =
    useState<ConnectorSyncResponse | null>(null);
  const [selectedGuide, setSelectedGuide] = useState<SolarBrand>('foxess');
  const [copiedVar, setCopiedVar] = useState<string | null>(null);

  const loadStatuses = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchConnectorStatuses();
      setConnectors(data.connectors);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar o servidor de conectores.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatuses();
  }, []);

  const handleTest = async (brand: SolarBrand) => {
    setTestingBrand(brand);
    try {
      const res = await testBrandConnector(brand);
      setTestResults((prev) => ({ ...prev, [brand]: res }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [brand]: {
          ok: false,
          brand,
          configured: false,
          plantCount: 0,
          syncedAt: new Date().toISOString(),
          message:
            err instanceof Error ? err.message : 'Erro ao testar conector.',
        },
      }));
    } finally {
      setTestingBrand(null);
    }
  };

  const handleFullSyncClick = async () => {
    const result = await onRunFullSync();
    if (result) {
      setLastSyncSummary(result);
    }
  };

  const copyEnvName = async (envName: string) => {
    try {
      await navigator.clipboard.writeText(envName);
      setCopiedVar(envName);
      setTimeout(() => setCopiedVar(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const configuredCount = connectors.filter((c) => c.configured).length;
  const activeGuide = CREDENTIAL_GUIDES[selectedGuide];
  const activeConnector = connectors.find((c) => c.brand === selectedGuide);

  return (
    <div className="space-y-6">
      {/* Header Summary Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Conectores Oficiais no Servidor (OpenAPI)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              As rotas <code className="font-mono">/api/connectors/*</code> já
              estão ativas no backend para FoxESS, Growatt, APsystems, GoodWe
              (SEMS Portal) e Deye (SOLARMAN Business / DeyeCloud). Adicione as
              chaves em <strong>Settings → Secrets</strong> no AI Studio — assim
              que configurada, a marca é ativada automaticamente no painel sem
              precisar mexer em código.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={loadStatuses}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reverificar Secrets</span>
            </button>

            <button
              type="button"
              onClick={handleFullSyncClick}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>
                {syncing
                  ? 'Sincronizando...'
                  : 'Sincronizar Portais Configurados'}
              </span>
            </button>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck
              className="w-4 h-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <span>
              <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {configuredCount}/{connectors.length || BRAND_ORDER.length}
              </strong>{' '}
              fabricantes com credenciais configuradas no servidor
            </span>
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span>
            Hosts oficiais fixos no backend · Limite de 20 sincronizações/minuto
          </span>
        </div>

        {lastSyncSummary && (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
            <p className="font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Resultado da última sincronização (
              {formatShortDateTime(lastSyncSummary.syncedAt)}):
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {lastSyncSummary.results.map((r) => (
                <div
                  key={r.brand}
                  className="flex items-start justify-between gap-3 py-1.5 px-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg"
                >
                  <BrandLabel brand={r.brand} />
                  <span
                    className={`text-right ${
                      r.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {r.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {loadError && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-4 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      {/* 4 Manufacturer Connector Cards */}
      <section aria-label="Status dos conectores por fabricante">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {loading
            ? Array.from({ length: BRAND_ORDER.length }).map((_, i) => (
                <div
                  key={i}
                  className="h-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
                />
              ))
            : connectors.map((conn) => {
                const testRes = testResults[conn.brand];
                const isTesting = testingBrand === conn.brand;
                return (
                  <div
                    key={conn.brand}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <BrandLabel brand={conn.brand} showPortal size="md" />
                        {conn.configured ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Pronto no Servidor</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Aguardando Secrets</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                        {conn.authMethod}
                      </p>

                      {/* Required Env Vars */}
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Variáveis obrigatórias (Secrets do servidor):
                        </p>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {conn.requiredEnvVars.map((envVar) => {
                            const isMissing = conn.missingEnvVars.includes(envVar);
                            return (
                              <button
                                key={envVar}
                                type="button"
                                onClick={() => copyEnvName(envVar)}
                                title="Clique para copiar o nome da variável"
                                className="inline-flex items-center gap-1 text-xs font-mono text-slate-800 dark:text-slate-200 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                              >
                                <span>{envVar}</span>
                                <span className="text-[11px] text-slate-400">
                                  ({isMissing ? 'pendente' : 'ok'})
                                </span>
                                {copiedVar === envVar ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3 text-slate-400" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {testRes && (
                        <p
                          className={`mt-3 text-xs ${
                            testRes.ok
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {testRes.message}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setSelectedGuide(conn.brand)}
                        className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                      >
                        Onde conseguir a chave?
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTest(conn.brand)}
                        disabled={isTesting}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{isTesting ? 'Testando...' : 'Testar Conexão'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
        </div>
      </section>

      {/* Step-by-Step Guide: Where to Obtain Each Manufacturer's API Keys */}
      <section
        aria-label="Guia passo a passo de onde conseguir as credenciais de API"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound
              className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0"
              aria-hidden="true"
            />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Passo a Passo: Onde Conseguir as Chaves de API
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Selecione um fabricante para ver exatamente onde gerar o token no portal oficial
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Escolher guia do fabricante"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg w-fit"
          >
            {(
              ['foxess', 'growatt', 'apsystems', 'goodwe', 'deye'] as SolarBrand[]
            ).map((brand) => (
              <button
                key={brand}
                type="button"
                role="tab"
                aria-selected={selectedGuide === brand}
                onClick={() => setSelectedGuide(brand)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  selectedGuide === brand
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <BrandLogo brand={brand} size="xs" />
                <span>{BRAND_CATALOG[brand].name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <BrandLabel brand={selectedGuide} size="md" />
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {activeGuide.portalUrl}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {activeGuide.difficulty}
              </span>
            </div>

            <ol className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
              {activeGuide.steps.map((step, index) => (
                <li key={index} className="flex items-start gap-3">
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0 w-5">
                    0{index + 1}.
                  </span>
                  <span className="leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>

            <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
              Observação técnica: {activeGuide.tip}
            </p>
          </div>

          <div className="lg:col-span-5 lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:pl-6 space-y-4">
            <div>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Onde colar essas chaves no AI Studio
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Nunca coloque chaves de API no chat ou no código-fonte. Abra o
                painel <strong>Settings → Secrets</strong> deste projeto e
                adicione os nomes abaixo para que o servidor consulte os portais
                em tempo real:
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
              {(activeConnector?.requiredEnvVars ?? []).map((v) => (
                <div
                  key={v}
                  className="flex items-center justify-between gap-2 text-xs font-mono"
                >
                  <span className="text-slate-900 dark:text-slate-100">{v}</span>
                  <button
                    type="button"
                    onClick={() => copyEnvName(v)}
                    className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {copiedVar === v ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              ))}
              {(activeConnector?.optionalEnvVars ?? []).length > 0 && (
                <div className="pt-2 mt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                  <p className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Opcionais:
                  </p>
                  {(activeConnector?.optionalEnvVars ?? []).map((v) => (
                    <div
                      key={v}
                      className="flex items-center justify-between gap-2 text-xs font-mono text-slate-600 dark:text-slate-400"
                    >
                      <span>{v}</span>
                      <button
                        type="button"
                        onClick={() => copyEnvName(v)}
                        className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {copiedVar === v ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
