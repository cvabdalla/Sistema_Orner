import { GoogleGenAI } from '@google/genai';

export interface BillExtractionInput {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
}

export interface ExtractedEconomyBill {
  fileName: string;
  utilityName: string;
  clientName: string;
  consumerUnit: string;
  referenceMonth: string | null; // YYYY-MM
  billingPeriod?: string; // e.g. "14/04/2026 até 13/05/2026"
  accountRole: 'geradora' | 'beneficiaria';
  injectedKwh: number;
  consumedKwh: number;
  compensatedKwh: number;
  creditBalanceKwh: number;
  billPaidBrl: number;
  effectiveTariffBrlPerKwh: number;
  sharePct: number;
  summary: string;
}

export interface BillExtractionResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  bill?: ExtractedEconomyBill;
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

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

function toSafeNumber(value: unknown, max = 1_000_000): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, n);
}

function normalizeMonthKey(raw: unknown): string | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;

  // YYYY-MM or YYYY/MM
  const isoMatch = text.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}`;
  }

  // MM/YYYY or MM-YYYY
  const brFullMatch = text.match(/\b(0?[1-9]|1[0-2])[-/](20\d{2})\b/);
  if (brFullMatch) {
    return `${brFullMatch[2]}-${brFullMatch[1].padStart(2, '0')}`;
  }

  // MM/YY
  const brShortMatch = text.match(/\b(0?[1-9]|1[0-2])[-/](\d{2})\b/);
  if (brShortMatch) {
    return `20${brShortMatch[2]}-${brShortMatch[1].padStart(2, '0')}`;
  }

  // Month name + year (e.g. "AGO/2025", "Agosto 2025", "AGO/25")
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

  const monthPatterns: Array<[RegExp, string]> = [
    [/\bJAN/, '01'],
    [/\bFEV|\bFEB/, '02'],
    [/\bMAR/, '03'],
    [/\bABR|\bAPR/, '04'],
    [/\bMAI|\bMAY/, '05'],
    [/\bJUN/, '06'],
    [/\bJUL/, '07'],
    [/\bAGO|\bAUG/, '08'],
    [/\bSET|\bSEP/, '09'],
    [/\bOUT|\bOCT/, '10'],
    [/\bNOV/, '11'],
    [/\bDEZ|\bDEC/, '12'],
  ];

  let monthCode: string | null = null;
  for (const [rx, code] of monthPatterns) {
    if (rx.test(norm)) {
      monthCode = code;
      break;
    }
  }
  if (!monthCode) return null;

  const fullYear = norm.match(/\b(20\d{2})\b/);
  if (fullYear) {
    return `${fullYear[1]}-${monthCode}`;
  }
  const shortYear = norm.match(/[/\s-](\d{2})\b/);
  if (shortYear) {
    return `20${shortYear[1]}-${monthCode}`;
  }
  return null;
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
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

function toTitleCase(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .toLocaleLowerCase('pt-BR')
    .replace(
      /(^|[\s\-/'(])([\p{L}])/gu,
      (_match, sep: string, ch: string) =>
        `${sep}${ch.toLocaleUpperCase('pt-BR')}`,
    );
}

export async function extractUtilityBillFromFile(
  input: BillExtractionInput,
): Promise<BillExtractionResult> {
  const fileName = String(input.fileName ?? 'conta-energia.pdf')
    .trim()
    .slice(0, 140);
  const rawMime = String(input.mimeType ?? '')
    .trim()
    .toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      statusCode: 400,
      error:
        'Formato não suportado. Envie a conta de energia em PDF, JPG, PNG ou WEBP.',
    };
  }

  const rawBase64 = String(input.base64Data ?? '').trim();
  const cleanBase64 = rawBase64.includes(',')
    ? rawBase64.slice(rawBase64.indexOf(',') + 1)
    : rawBase64;

  if (!cleanBase64) {
    return {
      ok: false,
      statusCode: 400,
      error: 'O arquivo enviado está vazio.',
    };
  }

  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (approxBytes > MAX_BYTES) {
    return {
      ok: false,
      statusCode: 400,
      error: 'O arquivo excede o limite máximo de 10 MB.',
    };
  }

  const prompt = `Você é um especialista em faturas de energia elétrica do Brasil com Geração Distribuída (SCEE / Lei 14.300 — CPFL, Enel, CEMIG, Copel, Energisa, Neoenergia, Equatorial, EDP, Light, Celesc, RGE, Elektro e cooperativas).

Analise a fatura de energia elétrica enviada e extraia os dados exatos para compor o Relatório Mensal de Economia Solar do cliente.

Regras importantes:
1. "isElectricityBill": true somente se for uma conta/fatura de energia elétrica legível; caso contrário false.
2. "referenceMonth": mês/ano de referência da fatura no formato estrito "YYYY-MM" (ex.: se for "AGO/2025" ou "08/2025", retorne "2025-08").
3. "consumerUnit": número da Unidade Consumidora (UC / Instalação / Código do Cliente / Conta Contrato), apenas código limpo.
4. "clientName": nome completo ou razão social do titular da fatura.
5. "utilityName": nome da concessionária (ex.: "CPFL Paulista", "Enel SP", "CEMIG", "Copel", "Energisa").
6. "accountRole":
   - "geradora" se a fatura indicar geração própria / medidor de energia injetada / "Energia Ativa Injetada" / "Geração no Ciclo" / "Unidade Geradora".
   - "beneficiaria" se a unidade apenas receber créditos compensados ("Energia Compensada", "Créditos Recebidos", "Beneficiária") sem geração própria.
7. "injectedKwh": total de energia elétrica INJETADA na rede / gerada pela usina nesta fatura (kWh). Procure por "Energia Ativa Injetada", "Energia Injetada", "Geração no Ciclo", "Energia Injetada HFP/HP" ou medição do posto de injeção. Some postos se houver Ponta + Fora Ponta, mas NÃO duplique TE + TUSD (use a quantidade física em kWh apenas uma vez!). Se for unidade beneficiária sem injeção, retorne 0.
8. "consumedKwh": total de energia elétrica CONSUMIDA da rede no mês (kWh). Procure por "Energia Ativa Fornecida", "Consumo Ativo", "Consumo Medido/Faturado". Não duplique TE + TUSD.
9. "compensatedKwh": total de energia elétrica COMPENSADA por créditos solares SCEE no mês (kWh). Procure por "Energia Ativa Injetada Compensada", "Energia Compensada SCEE", "Energia Injetada mUC/oUC", "Crédito Utilizado no Ciclo". Não duplique TE + TUSD.
10. "creditBalanceKwh": saldo acumulado de créditos de energia SCEE disponível ao final do ciclo (kWh). Procure por "Saldo Atual de Energia", "Saldo Acumulado SCEE", "Saldo de Créditos", "Saldo a Expirar".
11. "billPaidBrl": valor total a pagar da fatura em Reais (R$).
12. "effectiveTariffBrlPerKwh": tarifa efetiva final de energia com tributos (R$/kWh). Se TE e TUSD aparecerem em linhas separadas com preços unitários com impostos, SOME o preço unitário da TE + TUSD para obter a tarifa cheia em R$/kWh (normalmente entre 0.55 e 1.45 R$/kWh).
13. "sharePct": percentual de rateio / excedente alocado a esta UC, se informado na fatura (0 a 100); caso não conste, retorne 0.
14. "billingPeriod": período de leitura da fatura no formato "DD/MM/AAAA até DD/MM/AAAA" (ex.: "14/04/2026 até 13/05/2026") obtido a partir de "Leitura Anterior" e "Leitura Atual"; caso não conste, retorne "".
15. Use 0 para valores numéricos ausentes e "" para textos ausentes.`;

  const schema = {
    type: 'object',
    properties: {
      isElectricityBill: { type: 'boolean' },
      utilityName: { type: 'string' },
      clientName: { type: 'string' },
      consumerUnit: { type: 'string' },
      referenceMonth: { type: 'string' },
      billingPeriod: { type: 'string' },
      accountRole: { type: 'string' },
      injectedKwh: { type: 'number' },
      consumedKwh: { type: 'number' },
      compensatedKwh: { type: 'number' },
      creditBalanceKwh: { type: 'number' },
      billPaidBrl: { type: 'number' },
      effectiveTariffBrlPerKwh: { type: 'number' },
      sharePct: { type: 'number' },
    },
    required: [
      'isElectricityBill',
      'referenceMonth',
      'consumerUnit',
      'accountRole',
      'injectedKwh',
      'consumedKwh',
      'compensatedKwh',
      'creditBalanceKwh',
      'billPaidBrl',
      'effectiveTariffBrlPerKwh',
    ],
  };

  try {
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

    const attempts: Array<{ model: string; thinkingLow: boolean }> = [
      { model: 'gemini-4-hydrogen', thinkingLow: true },
      { model: 'gemini-3.5-flash-lite', thinkingLow: false },
    ];

    let outputText = '';
    let lastError: unknown = null;

    for (let i = 0; i < attempts.length; i += 1) {
      const attempt = attempts[i];
      try {
        const interaction = await ai.interactions.create({
          model: attempt.model,
          input: [
            mediaBlock,
            {
              type: 'text',
              text: prompt,
            },
          ],
          store: false,
          ...(attempt.thinkingLow
            ? { generation_config: { thinking_level: 'low' as const } }
            : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
        });
        outputText = interaction.output_text?.trim() ?? '';
        if (outputText) {
          lastError = null;
          break;
        }
      } catch (err) {
        lastError = err;
        const msgUpper = err instanceof Error ? err.message.toUpperCase() : '';
        const isRetryable =
          msgUpper.includes('RESOURCE_EXHAUSTED') ||
          msgUpper.includes('429') ||
          msgUpper.includes('QUOTA') ||
          msgUpper.includes('503') ||
          msgUpper.includes('UNAVAILABLE') ||
          msgUpper.includes('OVERLOADED') ||
          msgUpper.includes('404') ||
          msgUpper.includes('NOT_FOUND');
        if (!isRetryable || i === attempts.length - 1) {
          throw err;
        }
      }
    }

    if (!outputText) {
      throw lastError ?? new Error('Nenhuma resposta recebida ao ler a conta.');
    }

    const parsed = extractJsonObject(outputText);
    const isBill = parsed.isElectricityBill !== false;
    const injectedKwh = Number(toSafeNumber(parsed.injectedKwh).toFixed(2));
    const consumedKwh = Number(toSafeNumber(parsed.consumedKwh).toFixed(2));
    const compensatedKwh = Number(
      toSafeNumber(parsed.compensatedKwh).toFixed(2),
    );
    const creditBalanceKwh = Number(
      toSafeNumber(parsed.creditBalanceKwh).toFixed(2),
    );
    const billPaidBrl = Number(toSafeNumber(parsed.billPaidBrl).toFixed(2));
    const rawTariff = toSafeNumber(parsed.effectiveTariffBrlPerKwh, 10);
    const effectiveTariffBrlPerKwh =
      rawTariff >= 0.3 && rawTariff <= 3.5
        ? Number(rawTariff.toFixed(2))
        : 0;
    const sharePct = Number(toSafeNumber(parsed.sharePct, 100).toFixed(1));

    if (
      !isBill &&
      injectedKwh === 0 &&
      consumedKwh === 0 &&
      compensatedKwh === 0 &&
      billPaidBrl === 0
    ) {
      return {
        ok: false,
        statusCode: 422,
        error: `O arquivo "${fileName}" não foi reconhecido como uma conta de energia elétrica legível.`,
      };
    }

    const rawRole = String(parsed.accountRole ?? '')
      .trim()
      .toLowerCase();
    const accountRole: 'geradora' | 'beneficiaria' =
      rawRole.includes('benef') || (injectedKwh === 0 && compensatedKwh > 0)
        ? 'beneficiaria'
        : 'geradora';

    const utilityName = String(parsed.utilityName ?? '')
      .trim()
      .slice(0, 60);
    const clientName = toTitleCase(parsed.clientName).slice(0, 120);
    const consumerUnit = String(parsed.consumerUnit ?? '')
      .trim()
      .slice(0, 40);
    const referenceMonth = normalizeMonthKey(parsed.referenceMonth);
    const billingPeriod = String(parsed.billingPeriod ?? '')
      .trim()
      .slice(0, 60);

    const summaryParts: string[] = [];
    if (utilityName) summaryParts.push(utilityName);
    if (referenceMonth) {
      const [y, m] = referenceMonth.split('-');
      summaryParts.push(`Ref. ${m}/${y}`);
    }
    if (consumerUnit) summaryParts.push(`UC ${consumerUnit}`);
    if (injectedKwh > 0) summaryParts.push(`Injetada ${injectedKwh} kWh`);
    if (compensatedKwh > 0) summaryParts.push(`Compensada ${compensatedKwh} kWh`);
    if (billPaidBrl > 0) {
      summaryParts.push(
        `Fatura R$ ${billPaidBrl.toFixed(2).replace('.', ',')}`,
      );
    }

    return {
      ok: true,
      statusCode: 200,
      bill: {
        fileName,
        utilityName,
        clientName,
        consumerUnit,
        referenceMonth,
        ...(billingPeriod ? { billingPeriod } : {}),
        accountRole,
        injectedKwh,
        consumedKwh,
        compensatedKwh,
        creditBalanceKwh,
        billPaidBrl,
        effectiveTariffBrlPerKwh,
        sharePct,
        summary: summaryParts.join(' · ') || 'Fatura lida com sucesso',
      },
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Erro inesperado ao ler a conta de energia.';
    const upper = rawMsg.toUpperCase();

    if (upper.includes('RÓTULO MASCARADO') || upper.includes('CARACTERES INVÁLIDOS')) {
      return {
        ok: false,
        statusCode: 500,
        error: rawMsg,
      };
    }
    if (upper.includes('GEMINI_API_KEY')) {
      return {
        ok: false,
        statusCode: 500,
        error:
          'A chave GEMINI_API_KEY não está configurada no servidor. Verifique em Settings > Secrets.',
      };
    }
    if (
      upper.includes('RESOURCE_EXHAUSTED') ||
      upper.includes('429') ||
      upper.includes('QUOTA')
    ) {
      return {
        ok: false,
        statusCode: 429,
        error:
          'Limite temporário de leitura atingido (429). Aguarde alguns instantes e tente novamente.',
      };
    }
    if (
      upper.includes('PERMISSION_DENIED') ||
      upper.includes('API_KEY_INVALID') ||
      upper.includes('403')
    ) {
      return {
        ok: false,
        statusCode: 403,
        error:
          'Chave de API sem permissão ou inválida. Verifique em Settings > Secrets.',
      };
    }

    console.error('[monitoramento/extract-bill]', rawMsg);
    return {
      ok: false,
      statusCode: 500,
      error: `Não foi possível ler o PDF da conta agora (${rawMsg.slice(0, 140)}).`,
    };
  }
}
