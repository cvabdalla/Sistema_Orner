import { GoogleGenAI } from '@google/genai';

export interface SolarBillAnalyzeInput {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
}

export interface BillAuditCheckServer {
  id: string;
  label: string;
  status: 'ok' | 'alerta' | 'info';
  detail: string;
}

export type BillBillingType =
  | 'leitura_real'
  | 'media_estimada'
  | 'custo_disponibilidade'
  | 'impedimento_leitura'
  | 'desconhecido';

export interface SolarBillAuditPayload {
  status: 'ok' | 'alerta';
  summary: string;
  recommendation: string;
  fileName: string;
  analyzedAt: string;
  utilityName?: string;
  referenceMonth?: string;
  consumerUnit?: string;
  clientName?: string;
  clientDocument?: string;
  clientPhone?: string;
  clientEmail?: string;
  clientCep?: string;
  clientAddress?: string;
  clientAddressNumber?: string;
  clientNeighborhood?: string;
  clientComplement?: string;
  clientCity?: string;
  clientUf?: string;
  connectionPhase?: 'monofasico' | 'bifasico' | 'trifasico';
  segment?: 'Residencial' | 'Comercial' | 'Industrial' | 'Rural';
  currentMonthKwh?: number;
  measuredKwh?: number;
  avgConsumptionKwh?: number;
  monthlyHistoryKwh?: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  monthsDetectedCount: number;
  totalAmountBrl?: number;
  cipBrl?: number;
  effectiveTariffBrlPerKwh?: number;
  lateFeesOrFinesBrl?: number;
  tariffFlag?: string;
  hasSolarGdCredits: boolean;
  billingType: BillBillingType;
  checks: BillAuditCheckServer[];
}

export interface SolarBillAnalyzeResult {
  ok: boolean;
  statusCode: number;
  data?: SolarBillAuditPayload;
  error?: string;
}

interface RawExtractedBill {
  isElectricityBill?: boolean;
  utilityName?: string;
  referenceMonth?: string;
  consumerUnit?: string;
  clientName?: string;
  clientDocument?: string;
  clientPhone?: string;
  clientEmail?: string;
  clientCep?: string;
  clientAddress?: string;
  clientAddressNumber?: string;
  clientNeighborhood?: string;
  clientComplement?: string;
  clientCity?: string;
  clientUf?: string;
  connectionPhase?: string;
  segment?: string;
  billingType?: string;
  currentMonthKwh?: number;
  measuredKwh?: number;
  previousReading?: number;
  currentReading?: number;
  meterConstant?: number;
  monthlyHistory?: Array<{
    monthLabel?: string;
    monthNumber?: number;
    kwh?: number;
  }>;
  totalAmountBrl?: number;
  cipBrl?: number;
  effectiveTariffBrlPerKwh?: number;
  lateFeesOrFinesBrl?: number;
  tariffFlag?: string;
  hasSolarGdCredits?: boolean;
  lineItems?: Array<{
    description?: string;
    quantityKwh?: number;
    unitPriceBrl?: number;
    totalBrl?: number;
  }>;
  billingAnomalies?: string[];
}

const ALLOWED_BILL_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_BILL_BYTES = 10 * 1024 * 1024; // 10 MB

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no ambiente do servidor.',
    );
  }
  if (/[^\x21-\x7E]/.test(apiKey) || apiKey.includes('...')) {
    throw new Error(
      'A variável GEMINI_API_KEY configurada no servidor contém o rótulo mascarado ou caracteres inválidos em vez da chave real (que começa com "AIza..."). Copie a chave completa em aistudio.google.com/apikey e atualize a variável na Vercel.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeBillMimeType(
  rawMime?: string,
  fileName?: string,
  rawBase64?: string,
): string {
  const mapAlias = (value: string): string => {
    const clean = value.split(';')[0].trim().toLowerCase();
    if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
    if (clean === 'image/x-png') return 'image/png';
    if (clean === 'application/x-pdf' || clean === 'application/acrobat') {
      return 'application/pdf';
    }
    return clean;
  };

  const direct = mapAlias(String(rawMime ?? ''));
  if (ALLOWED_BILL_MIME_TYPES.has(direct)) return direct;

  if (rawBase64 && rawBase64.startsWith('data:')) {
    const header = rawBase64.slice(5, rawBase64.indexOf(','));
    const fromDataUrl = mapAlias(header);
    if (ALLOWED_BILL_MIME_TYPES.has(fromDataUrl)) return fromDataUrl;
  }

  const lowerName = String(fileName ?? '').trim().toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';

  // Fallback por assinatura mágica do base64
  const cleanB64 = rawBase64?.includes(',')
    ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
    : String(rawBase64 ?? '').trim();
  if (cleanB64.startsWith('JVBERi0')) return 'application/pdf';
  if (cleanB64.startsWith('/9j/')) return 'image/jpeg';
  if (cleanB64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (cleanB64.startsWith('UklGR')) return 'image/webp';

  return direct;
}

function formatBrlServer(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseMonthNumberFromLabel(label?: string): number | null {
  if (!label) return null;
  const norm = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  const map: Array<[RegExp, number]> = [
    [/\bJAN/, 1],
    [/\bFEV|\bFEB/, 2],
    [/\bMAR/, 3],
    [/\bABR|\bAPR/, 4],
    [/\bMAI|\bMAY/, 5],
    [/\bJUN/, 6],
    [/\bJUL/, 7],
    [/\bAGO|\bAUG/, 8],
    [/\bSET|\bSEP/, 9],
    [/\bOUT|\bOCT/, 10],
    [/\bNOV/, 11],
    [/\bDEZ|\bDEC/, 12],
  ];
  for (const [rx, num] of map) {
    if (rx.test(norm)) return num;
  }
  const numericMatch = norm.match(/(?:^|\D)(0?[1-9]|1[0-2])(?:\/|\D|$)/);
  if (numericMatch) return Number(numericMatch[1]);
  return null;
}

function normalizeBillConnectionPhase(
  raw?: string,
): 'monofasico' | 'bifasico' | 'trifasico' | undefined {
  const s = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (s.includes('tri')) return 'trifasico';
  if (s.includes('bi')) return 'bifasico';
  if (s.includes('mono')) return 'monofasico';
  return undefined;
}

function normalizeBillSegment(
  raw?: string,
): 'Residencial' | 'Comercial' | 'Industrial' | 'Rural' | undefined {
  const s = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (s.includes('resid') || s.includes('b1')) return 'Residencial';
  if (s.includes('comer') || s.includes('b3')) return 'Comercial';
  if (s.includes('rural') || s.includes('b2')) return 'Rural';
  if (s.includes('indust')) return 'Industrial';
  return undefined;
}

function normalizeBillingType(raw?: string): BillBillingType {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'leitura_real') return 'leitura_real';
  if (s === 'media_estimada') return 'media_estimada';
  if (s === 'custo_disponibilidade') return 'custo_disponibilidade';
  if (s === 'impedimento_leitura') return 'impedimento_leitura';
  return 'desconhecido';
}

function toSafePositive(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function toTitleCaseWords(raw?: unknown): string | undefined {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return undefined;
  return cleaned
    .toLocaleLowerCase('pt-BR')
    .replace(
      /(^|[\s\-/'(])([\p{L}])/gu,
      (_match, sep: string, ch: string) =>
        `${sep}${ch.toLocaleUpperCase('pt-BR')}`,
    );
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Não foi possível interpretar os dados extraídos da fatura.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<
    string,
    unknown
  >;
}

const BILL_PROMPT = `Você é um auditor técnico especialista em faturas de energia elétrica do Brasil (ANEEL REN 1000, Lei 14.300 / SCEE, CPFL, Enel, CEMIG, Copel, Neoenergia, Energisa, Equatorial, Light, Celesc, RGE, EDP e cooperativas).

Analise o documento enviado (PDF ou imagem de conta de energia elétrica) e extraia com máxima precisão todos os dados de consumo, tarifa e faturamento.

Instruções críticas:
1. Defina "isElectricityBill": true somente se o documento for de fato uma conta/fatura de energia elétrica legível; caso contrário false.
2. Em "monthlyHistory", extraia TODOS os meses visíveis na tabela ou gráfico de "Histórico de Consumo" (até 12 meses), informando "monthNumber" (1=Jan ... 12=Dez), "monthLabel" (ex: "JAN/26") e "kwh" (valor numérico em kWh).
3. Extraia "currentMonthKwh" (consumo faturado no mês atual em kWh), "measuredKwh" (consumo apurado/medido no medidor se constar), "previousReading" (leitura anterior), "currentReading" (leitura atual) e "meterConstant" (constante do medidor; use 1 se não constar).
4. Identifique "billingType":
   - "leitura_real": medição normal executada no medidor.
   - "media_estimada": fatura calculada pela média dos últimos meses / consumo estimado / faturamento por média.
   - "impedimento_leitura": aviso de impedimento de acesso / medidor inacessível / autoleitura não realizada.
   - "custo_disponibilidade": faturada apenas no mínimo / custo de disponibilidade (30/50/100 kWh).
   - "desconhecido": quando não for possível confirmar.
5. Extraia "totalAmountBrl" (valor total a pagar R$), "cipBrl" (CIP/COSIP/Contribuição de Iluminação Pública R$), "lateFeesOrFinesBrl" (soma de multas, juros de mora, atualização monetária ou parcelamentos em R$) e "effectiveTariffBrlPerKwh" (tarifa efetiva final com tributos em R$/kWh — some TE + TUSD com impostos se estiverem separados na descrição do faturamento).
6. Em "lineItems", liste os itens principais da tabela "Descrição do Faturamento" (ex.: Consumo TUSD, Consumo TE, Bandeira, CIP/COSIP, Energia Injetada com valor negativo, Multas/Juros, Outros), sem incluir a linha de Total Geral.
7. Em "billingAnomalies", liste APENAS problemas reais ou indícios objetivos de faturamento incorreto/atípico observados diretamente na fatura (ex.: "Faturamento realizado pela média por impedimento de leitura", "Cobrança em duplicidade", "Divergência entre leitura do medidor e consumo faturado", "Cobrança de débito anterior incluída no total", "Troca de medidor ou faturamento retroativo", "Erro de compensação de créditos GD/SCEE", "Tarifa ou alíquota fora do padrão"). Se estiver tudo regular, retorne lista vazia [].
8. Extraia também os dados cadastrais do titular presentes na fatura: "clientName" (nome completo ou razão social), "clientDocument" (CPF ou CNPJ exatamente como aparece — se estiver mascarado com asteriscos, mantenha os asteriscos para sinalizar que está incompleto), "clientPhone" (telefone se constar), "clientEmail" (e-mail se constar), "clientCep" (CEP), "clientAddress" (rua/avenida/estrada sem o número), "clientAddressNumber" (número do imóvel), "clientNeighborhood" (bairro), "clientComplement" (complemento como apto, casa, bloco, sala), "clientCity" (cidade) e "clientUf" (sigla de 2 letras do estado, ex.: SP).
9. Use 0 para valores numéricos ausentes e "" para textos ausentes.`;

const BILL_JSON_SCHEMA = {
  type: 'object',
  properties: {
    isElectricityBill: { type: 'boolean' },
    utilityName: { type: 'string' },
    referenceMonth: { type: 'string' },
    consumerUnit: { type: 'string' },
    clientName: { type: 'string' },
    clientDocument: { type: 'string' },
    clientPhone: { type: 'string' },
    clientEmail: { type: 'string' },
    clientCep: { type: 'string' },
    clientAddress: { type: 'string' },
    clientAddressNumber: { type: 'string' },
    clientNeighborhood: { type: 'string' },
    clientComplement: { type: 'string' },
    clientCity: { type: 'string' },
    clientUf: { type: 'string' },
    connectionPhase: { type: 'string' },
    segment: { type: 'string' },
    billingType: { type: 'string' },
    currentMonthKwh: { type: 'number' },
    measuredKwh: { type: 'number' },
    previousReading: { type: 'number' },
    currentReading: { type: 'number' },
    meterConstant: { type: 'number' },
    monthlyHistory: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          monthLabel: { type: 'string' },
          monthNumber: { type: 'number' },
          kwh: { type: 'number' },
        },
        required: ['monthLabel', 'monthNumber', 'kwh'],
      },
    },
    totalAmountBrl: { type: 'number' },
    cipBrl: { type: 'number' },
    effectiveTariffBrlPerKwh: { type: 'number' },
    lateFeesOrFinesBrl: { type: 'number' },
    tariffFlag: { type: 'string' },
    hasSolarGdCredits: { type: 'boolean' },
    lineItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          quantityKwh: { type: 'number' },
          unitPriceBrl: { type: 'number' },
          totalBrl: { type: 'number' },
        },
        required: ['description', 'totalBrl'],
      },
    },
    billingAnomalies: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: [
    'isElectricityBill',
    'billingType',
    'currentMonthKwh',
    'totalAmountBrl',
    'monthlyHistory',
    'billingAnomalies',
  ],
};

export async function analyzeSolarBill(
  input: SolarBillAnalyzeInput,
): Promise<SolarBillAnalyzeResult> {
  try {
    const fileName = String(input.fileName ?? 'conta-energia')
      .trim()
      .slice(0, 140);
    const rawBase64 = String(input.base64Data ?? '').trim();
    const mimeType = normalizeBillMimeType(
      input.mimeType,
      fileName,
      rawBase64,
    );

    if (!ALLOWED_BILL_MIME_TYPES.has(mimeType)) {
      return {
        ok: false,
        statusCode: 400,
        error:
          'Formato de arquivo não suportado. Envie a conta de energia em PDF, JPG, PNG ou WEBP.',
      };
    }

    const cleanBase64 = rawBase64.includes(',')
      ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
      : rawBase64;

    if (!cleanBase64) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Conteúdo do arquivo vazio.',
      };
    }

    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > MAX_BILL_BYTES) {
      return {
        ok: false,
        statusCode: 400,
        error:
          'Arquivo excede o limite de 10 MB para leitura da conta de energia.',
      };
    }

    const ai = createGeminiClient();
    const mediaBlock =
      mimeType === 'application/pdf'
        ? {
            type: 'document' as const,
            mime_type: 'application/pdf',
            data: cleanBase64,
          }
        : {
            type: 'image' as const,
            mime_type: mimeType,
            data: cleanBase64,
          };

    const candidateModels: Array<{ model: string; thinkingLow: boolean }> = [
      { model: 'gemini-4-hydrogen', thinkingLow: true },
      { model: 'gemini-3.5-flash-lite', thinkingLow: false },
      { model: 'gemini-helium', thinkingLow: false },
    ];

    let extracted: RawExtractedBill | null = null;
    let lastErr: unknown = null;

    for (let i = 0; i < candidateModels.length; i += 1) {
      const candidate = candidateModels[i];
      try {
        const interaction = await ai.interactions.create({
          model: candidate.model,
          input: [
            mediaBlock,
            {
              type: 'text',
              text: BILL_PROMPT,
            },
          ],
          store: false,
          ...(candidate.thinkingLow
            ? { generation_config: { thinking_level: 'low' as const } }
            : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: BILL_JSON_SCHEMA,
          },
        });

        const rawText = interaction.output_text?.trim() ?? '';
        if (!rawText) {
          throw new Error('Nenhuma resposta obtida na leitura da conta.');
        }

        extracted = extractJsonObject(rawText) as unknown as RawExtractedBill;
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const msgUpper = err instanceof Error ? err.message.toUpperCase() : '';
        const isFatalAuth =
          msgUpper.includes('GEMINI_API_KEY') ||
          msgUpper.includes('PERMISSION_DENIED') ||
          msgUpper.includes('API_KEY_INVALID') ||
          msgUpper.includes('403');
        if (isFatalAuth || i === candidateModels.length - 1) {
          throw err;
        }
      }
    }

    if (!extracted) {
      throw lastErr ?? new Error('Nenhuma resposta obtida na leitura da conta.');
    }

    const currentMonthKwh = Math.round(toSafePositive(extracted.currentMonthKwh));
    const measuredKwh = Math.round(toSafePositive(extracted.measuredKwh));
    const totalAmountBrl = Number(
      toSafePositive(extracted.totalAmountBrl).toFixed(2),
    );
    const cipBrl = Number(toSafePositive(extracted.cipBrl).toFixed(2));
    const lateFeesOrFinesBrl = Number(
      toSafePositive(extracted.lateFeesOrFinesBrl).toFixed(2),
    );
    const previousReading = toSafePositive(extracted.previousReading);
    const currentReading = toSafePositive(extracted.currentReading);
    const meterConstant =
      toSafePositive(extracted.meterConstant) > 0
        ? toSafePositive(extracted.meterConstant)
        : 1;
    const hasSolarGdCredits = Boolean(extracted.hasSolarGdCredits);
    const billingType = normalizeBillingType(extracted.billingType);
    const connectionPhase = normalizeBillConnectionPhase(
      extracted.connectionPhase,
    );
    const segment = normalizeBillSegment(extracted.segment);

    const utilityName = String(extracted.utilityName ?? '').trim() || undefined;
    const referenceMonth =
      String(extracted.referenceMonth ?? '').trim() || undefined;
    const consumerUnit =
      String(extracted.consumerUnit ?? '').trim() || undefined;
    const clientName = toTitleCaseWords(extracted.clientName);
    const clientDocument =
      String(extracted.clientDocument ?? '').trim() || undefined;
    const clientPhone =
      String(extracted.clientPhone ?? '').trim() || undefined;
    const clientEmail =
      String(extracted.clientEmail ?? '')
        .trim()
        .toLocaleLowerCase('pt-BR') || undefined;
    const rawCepDigits = String(extracted.clientCep ?? '').replace(/\D/g, '');
    const clientCep =
      rawCepDigits.length === 8
        ? `${rawCepDigits.slice(0, 5)}-${rawCepDigits.slice(5)}`
        : String(extracted.clientCep ?? '').trim() || undefined;
    const clientAddress = toTitleCaseWords(extracted.clientAddress);
    const clientAddressNumber =
      String(extracted.clientAddressNumber ?? '').trim() || undefined;
    const clientNeighborhood = toTitleCaseWords(extracted.clientNeighborhood);
    const clientComplement = toTitleCaseWords(extracted.clientComplement);
    const clientCity = toTitleCaseWords(extracted.clientCity);
    const rawUf = String(extracted.clientUf ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
    const clientUf = rawUf.length === 2 ? rawUf : undefined;
    const tariffFlag = String(extracted.tariffFlag ?? '').trim() || undefined;

    // Monta histórico mensal alinhado de Jan (0) a Dez (11)
    const monthSlots: Array<number | null> = Array(12).fill(null);
    if (Array.isArray(extracted.monthlyHistory)) {
      for (const entry of extracted.monthlyHistory) {
        const kwh = Math.round(toSafePositive(entry?.kwh));
        if (kwh <= 0) continue;
        let monthNum = Math.round(Number(entry?.monthNumber ?? 0));
        if (monthNum < 1 || monthNum > 12) {
          monthNum = parseMonthNumberFromLabel(entry?.monthLabel) ?? 0;
        }
        if (monthNum >= 1 && monthNum <= 12) {
          monthSlots[monthNum - 1] = kwh;
        }
      }
    }

    const detectedHistoryValues = monthSlots.filter(
      (v): v is number => v !== null && v > 0,
    );
    const monthsDetectedCount = detectedHistoryValues.length;

    if (
      extracted.isElectricityBill === false &&
      currentMonthKwh === 0 &&
      totalAmountBrl === 0 &&
      monthsDetectedCount === 0
    ) {
      return {
        ok: false,
        statusCode: 422,
        error:
          'O arquivo enviado não foi reconhecido como uma conta de energia elétrica legível. Envie o PDF original ou uma foto mais nítida da fatura.',
      };
    }

    const historyAvg =
      monthsDetectedCount > 0
        ? Math.round(
            detectedHistoryValues.reduce((acc, v) => acc + v, 0) /
              monthsDetectedCount,
          )
        : 0;

    const avgConsumptionKwh =
      monthsDetectedCount >= 3
        ? historyAvg
        : currentMonthKwh > 0
          ? currentMonthKwh
          : measuredKwh > 0
            ? measuredKwh
            : historyAvg;

    const monthlyHistoryKwh:
      | [
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
        ]
      | undefined =
      monthsDetectedCount >= 3
        ? (monthSlots.map((v) =>
            v !== null && v > 0 ? v : Math.max(1, historyAvg),
          ) as [
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
          ])
        : undefined;

    // Calcula tarifa efetiva
    const extractedTariff = Number(
      toSafePositive(extracted.effectiveTariffBrlPerKwh).toFixed(4),
    );
    const netEnergyAmount = Math.max(
      0,
      totalAmountBrl - cipBrl - lateFeesOrFinesBrl,
    );
    const impliedTariff =
      currentMonthKwh > 0 && netEnergyAmount > 0 && !hasSolarGdCredits
        ? Number((netEnergyAmount / currentMonthKwh).toFixed(4))
        : 0;

    const effectiveTariffBrlPerKwh =
      extractedTariff >= 0.35 && extractedTariff <= 2.8
        ? Number(extractedTariff.toFixed(2))
        : impliedTariff >= 0.35 && impliedTariff <= 2.8
          ? Number(impliedTariff.toFixed(2))
          : undefined;

    // Auditoria determinística de faturamento
    const checks: BillAuditCheckServer[] = [];

    // 1. Tipo de faturamento / leitura
    if (
      billingType === 'media_estimada' ||
      billingType === 'impedimento_leitura'
    ) {
      checks.push({
        id: 'billing_type',
        label: 'Faturamento por média ou impedimento de leitura',
        status: 'alerta',
        detail:
          billingType === 'impedimento_leitura'
            ? 'A concessionária registrou impedimento de leitura nesta fatura. O consumo faturado pode não refletir o uso real.'
            : 'Esta conta foi faturada por média/estimativa, e não por leitura real do medidor. Analise outras contas para evitar distorção no dimensionamento.',
      });
    } else if (billingType === 'custo_disponibilidade') {
      checks.push({
        id: 'billing_type',
        label: 'Fatura no custo de disponibilidade (mínimo)',
        status: 'alerta',
        detail:
          'A conta foi faturada pelo mínimo da rede (custo de disponibilidade). Confira outros meses para avaliar o perfil real de consumo.',
      });
    } else if (billingType === 'leitura_real') {
      checks.push({
        id: 'billing_type',
        label: 'Leitura real do medidor',
        status: 'ok',
        detail:
          'Faturamento baseado em leitura efetiva do medidor (sem estimativa por média).',
      });
    } else {
      checks.push({
        id: 'billing_type',
        label: 'Tipo de leitura',
        status: 'info',
        detail:
          'Não foi possível confirmar no texto da fatura se a leitura foi real ou estimada.',
      });
    }

    // 2. Conferência leitura do medidor x consumo faturado
    const availFloor =
      connectionPhase === 'trifasico'
        ? 100
        : connectionPhase === 'monofasico'
          ? 30
          : 50;

    if (
      currentReading > 0 &&
      previousReading > 0 &&
      currentReading >= previousReading
    ) {
      const readingDeltaKwh = Math.round(
        (currentReading - previousReading) * meterConstant,
      );
      if (currentMonthKwh > 0) {
        const diffKwh = Math.abs(readingDeltaKwh - currentMonthKwh);
        const toleranceKwh = Math.max(8, Math.round(readingDeltaKwh * 0.05));
        const isAvailabilityFloorMatch =
          readingDeltaKwh < availFloor &&
          Math.abs(currentMonthKwh - availFloor) <= 3;

        if (isAvailabilityFloorMatch) {
          checks.push({
            id: 'reading_vs_billed',
            label: 'Leitura × consumo faturado',
            status: 'ok',
            detail: `Medição de ${readingDeltaKwh} kWh enquadrada corretamente no mínimo de disponibilidade (${availFloor} kWh).`,
          });
        } else if (diffKwh > toleranceKwh && !hasSolarGdCredits) {
          checks.push({
            id: 'reading_vs_billed',
            label: 'Divergência entre leitura e consumo faturado',
            status: 'alerta',
            detail: `Diferença de leituras indica ${readingDeltaKwh} kWh (${previousReading} → ${currentReading}), mas foram faturados ${currentMonthKwh} kWh.`,
          });
        } else {
          checks.push({
            id: 'reading_vs_billed',
            label: 'Leitura × consumo faturado',
            status: 'ok',
            detail: `Diferença de leituras (${readingDeltaKwh} kWh) compatível com o consumo faturado (${currentMonthKwh} kWh).`,
          });
        }
      }
    } else if (measuredKwh > 0 && currentMonthKwh > 0) {
      const diffKwh = Math.abs(measuredKwh - currentMonthKwh);
      const toleranceKwh = Math.max(8, Math.round(measuredKwh * 0.05));
      const isAvailabilityFloorMatch =
        measuredKwh < availFloor && Math.abs(currentMonthKwh - availFloor) <= 3;

      if (isAvailabilityFloorMatch) {
        checks.push({
          id: 'reading_vs_billed',
          label: 'Medido × consumo faturado',
          status: 'ok',
          detail: `Consumo medido (${measuredKwh} kWh) ajustado ao custo de disponibilidade (${availFloor} kWh).`,
        });
      } else if (diffKwh > toleranceKwh && !hasSolarGdCredits) {
        checks.push({
          id: 'reading_vs_billed',
          label: 'Divergência entre consumo medido e faturado',
          status: 'alerta',
          detail: `Consta ${measuredKwh} kWh medidos, porém ${currentMonthKwh} kWh faturados — recomenda-se conferir o motivo na fatura e em meses anteriores.`,
        });
      } else {
        checks.push({
          id: 'reading_vs_billed',
          label: 'Medido × consumo faturado',
          status: 'ok',
          detail: `Consumo medido (${measuredKwh} kWh) consistente com o consumo faturado (${currentMonthKwh} kWh).`,
        });
      }
    }

    // 3. Soma dos itens discriminados x total da fatura
    const rawItems = Array.isArray(extracted.lineItems)
      ? extracted.lineItems
      : [];
    const validLineItems = rawItems.filter((item) => {
      const desc = String(item?.description ?? '').toLowerCase();
      const val = Number(item?.totalBrl);
      if (!desc || !Number.isFinite(val) || val === 0) return false;
      return !/\btotal\b|\bsubtotal\b|valor a pagar/.test(desc);
    });

    if (validLineItems.length >= 2 && totalAmountBrl > 0) {
      const sumItems = Number(
        validLineItems
          .reduce((acc, item) => acc + Number(item.totalBrl || 0), 0)
          .toFixed(2),
      );
      const diffBrl = Math.abs(sumItems - totalAmountBrl);
      const toleranceBrl = Math.max(5, totalAmountBrl * 0.035);

      if (diffBrl > toleranceBrl) {
        checks.push({
          id: 'items_sum',
          label: 'Divergência na soma dos itens da fatura',
          status: 'alerta',
          detail: `A soma dos itens discriminados (${formatBrlServer(sumItems)}) difere do valor total cobrado (${formatBrlServer(totalAmountBrl)}). Pode haver débito anterior, encargo oculto ou erro de soma.`,
        });
      } else {
        checks.push({
          id: 'items_sum',
          label: 'Conferência da soma dos itens',
          status: 'ok',
          detail: `Itens discriminados (${formatBrlServer(sumItems)}) conferem com o total da fatura (${formatBrlServer(totalAmountBrl)}).`,
        });
      }
    }

    // 4. Consistência da tarifa efetiva (R$/kWh)
    if (
      impliedTariff > 0 &&
      !hasSolarGdCredits &&
      billingType !== 'custo_disponibilidade'
    ) {
      if (impliedTariff < 0.45 || impliedTariff > 1.85) {
        checks.push({
          id: 'tariff_check',
          label: 'Tarifa efetiva fora da faixa esperada',
          status: 'alerta',
          detail: `O valor cobrado dividido pelo consumo resulta em ${formatBrlServer(impliedTariff)}/kWh (descontando CIP e multas), fora da faixa usual no Brasil (R$ 0,55 a R$ 1,55/kWh). Verifique tributos, bandeira ou cobranças adicionais.`,
        });
      } else if (
        extractedTariff >= 0.35 &&
        extractedTariff <= 2.5 &&
        Math.abs(impliedTariff - extractedTariff) > 0.28
      ) {
        checks.push({
          id: 'tariff_check',
          label: 'Diferença entre tarifa unitária e custo efetivo',
          status: 'alerta',
          detail: `Tarifa discriminada de ${formatBrlServer(extractedTariff)}/kWh, mas o custo efetivo líquido da fatura equivale a ${formatBrlServer(impliedTariff)}/kWh. Vale conferir encargos ou impostos cobrados.`,
        });
      } else {
        checks.push({
          id: 'tariff_check',
          label: 'Tarifa efetiva consistente',
          status: 'ok',
          detail: `Tarifa efetiva de ${formatBrlServer(effectiveTariffBrlPerKwh ?? impliedTariff)}/kWh dentro do padrão regulatório.`,
        });
      }
    } else if (effectiveTariffBrlPerKwh) {
      checks.push({
        id: 'tariff_check',
        label: 'Tarifa identificada',
        status: 'ok',
        detail: `Tarifa identificada na fatura: ${formatBrlServer(effectiveTariffBrlPerKwh)}/kWh.`,
      });
    }

    // 5. Estabilidade do consumo atual vs histórico
    if (monthsDetectedCount >= 3 && currentMonthKwh > 0 && historyAvg > 0) {
      const deviationPct = Math.round(
        ((currentMonthKwh - historyAvg) / historyAvg) * 100,
      );
      if (Math.abs(deviationPct) >= 45) {
        const direction = deviationPct > 0 ? 'acima' : 'abaixo';
        checks.push({
          id: 'history_variance',
          label: 'Consumo do mês fora do padrão histórico',
          status: 'alerta',
          detail: `O consumo atual (${currentMonthKwh} kWh) está ${Math.abs(deviationPct)}% ${direction} da média histórica (${historyAvg} kWh/mês em ${monthsDetectedCount} meses). Analise outras faturas para confirmar a causa.`,
        });
      } else {
        checks.push({
          id: 'history_variance',
          label: 'Histórico de consumo consistente',
          status: 'ok',
          detail: `Consumo atual (${currentMonthKwh} kWh) alinhado à média dos ${monthsDetectedCount} meses do histórico (${historyAvg} kWh/mês).`,
        });
      }
    }

    // 6. Multas, juros ou parcelamentos
    if (lateFeesOrFinesBrl > 0) {
      checks.push({
        id: 'late_fees',
        label: 'Multas, juros ou parcelamentos na fatura',
        status: 'alerta',
        detail: `Identificado ${formatBrlServer(lateFeesOrFinesBrl)} em encargos financeiros/parcelamentos (desconsiderados no cálculo da tarifa de energia).`,
      });
    }

    // 7. Anomalias observadas diretamente no documento
    const rawAnomalies = Array.isArray(extracted.billingAnomalies)
      ? extracted.billingAnomalies
          .map((s) => String(s ?? '').trim())
          .filter((s) => s.length >= 8)
      : [];

    for (let i = 0; i < Math.min(rawAnomalies.length, 3); i += 1) {
      const note = rawAnomalies[i];
      const lower = note.toLowerCase();
      const alreadyMentioned =
        (lower.includes('média') &&
          checks.some(
            (c) => c.id === 'billing_type' && c.status === 'alerta',
          )) ||
        (lower.includes('impedimento') &&
          checks.some(
            (c) => c.id === 'billing_type' && c.status === 'alerta',
          )) ||
        ((lower.includes('multa') || lower.includes('juros')) &&
          checks.some((c) => c.id === 'late_fees'));
      if (!alreadyMentioned) {
        checks.push({
          id: `doc_anomaly_${i}`,
          label: 'Ponto de atenção identificado na fatura',
          status: 'alerta',
          detail: note,
        });
      }
    }

    const hasAlert = checks.some((c) => c.status === 'alerta');
    const overallStatus: 'ok' | 'alerta' = hasAlert ? 'alerta' : 'ok';

    return {
      ok: true,
      statusCode: 200,
      data: {
        status: overallStatus,
        summary: hasAlert
          ? 'Alerta de faturamento: identificamos inconsistências ou pontos de atenção nesta conta.'
          : 'Faturamento correto: leitura, consumo e cobrança conferidos sem divergências.',
        recommendation: hasAlert
          ? 'Recomendamos analisar outras contas de energia deste cliente antes de finalizar o dimensionamento.'
          : 'Os dados de consumo e tarifa foram importados automaticamente para o orçamento.',
        fileName,
        analyzedAt: new Date().toISOString(),
        utilityName,
        referenceMonth,
        consumerUnit,
        clientName,
        clientDocument,
        clientPhone,
        clientEmail,
        clientCep,
        clientAddress,
        clientAddressNumber,
        clientNeighborhood,
        clientComplement,
        clientCity,
        clientUf,
        connectionPhase,
        segment,
        currentMonthKwh: currentMonthKwh || undefined,
        measuredKwh: measuredKwh || undefined,
        avgConsumptionKwh: avgConsumptionKwh || undefined,
        monthlyHistoryKwh,
        monthsDetectedCount,
        totalAmountBrl: totalAmountBrl || undefined,
        cipBrl: cipBrl || undefined,
        effectiveTariffBrlPerKwh,
        lateFeesOrFinesBrl: lateFeesOrFinesBrl || undefined,
        tariffFlag,
        hasSolarGdCredits,
        billingType,
        checks,
      },
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Erro inesperado ao analisar a conta de energia.';
    const upper = rawMsg.toUpperCase();
    if (upper.includes('RÓTULO MASCARADO') || upper.includes('CARACTERES INVÁLIDOS')) {
      console.warn('[solar-bill/analyze] GEMINI_API_KEY contém caracteres inválidos/rótulo mascarado.');
      return {
        ok: false,
        statusCode: 500,
        error: rawMsg,
      };
    }
    if (upper.includes('GEMINI_API_KEY')) {
      console.warn(
        '[solar-bill/analyze] GEMINI_API_KEY não configurada no ambiente.',
      );
      return {
        ok: false,
        statusCode: 500,
        error:
          'A chave GEMINI_API_KEY não está configurada no servidor. Verifique as variáveis de ambiente do servidor e tente importar a conta novamente.',
      };
    }
    if (
      upper.includes('RESOURCE_EXHAUSTED') ||
      upper.includes('429') ||
      upper.includes('QUOTA')
    ) {
      console.warn('[solar-bill/analyze] Cota da API Gemini atingida (429).');
      return {
        ok: false,
        statusCode: 429,
        error:
          'Limite de cota da API atingido no momento (429). Tente novamente em instantes.',
      };
    }
    if (
      upper.includes('503') ||
      upper.includes('UNAVAILABLE') ||
      upper.includes('OVERLOADED') ||
      upper.includes('HIGH DEMAND')
    ) {
      console.warn(
        '[solar-bill/analyze] Modelo temporariamente sobrecarregado (503).',
      );
      return {
        ok: false,
        statusCode: 503,
        error:
          'O serviço de leitura automática está com alta demanda temporária no momento. Aguarde alguns segundos e tente importar novamente.',
      };
    }
    if (
      upper.includes('PERMISSION_DENIED') ||
      upper.includes('API_KEY_INVALID') ||
      upper.includes('403')
    ) {
      console.warn(
        '[solar-bill/analyze] Chave Gemini sem permissão ou inválida (403).',
      );
      return {
        ok: false,
        statusCode: 403,
        error:
          'Chave de API sem permissão ou inválida. Verifique a configuração de GEMINI_API_KEY no servidor.',
      };
    }
    console.error('[solar-bill/analyze]', rawMsg);
    return {
      ok: false,
      statusCode: 500,
      error: `Não foi possível ler a conta de energia agora (${rawMsg.slice(0, 160)}).`,
    };
  }
}
