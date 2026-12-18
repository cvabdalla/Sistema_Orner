import { analyzeSolarBill } from '../../server/solarBillAnalyzer.ts';
import {
  checkConnectorRateLimit,
  getClientIpFromHeaders,
  parseJsonBody,
} from '../../server/monitoramento/validation.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../server/monitoramento/validation.ts';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '20mb',
    },
  },
};

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Método não permitido.' });
    return;
  }

  if (!checkConnectorRateLimit(getClientIpFromHeaders(req))) {
    res.status(429).json({
      error:
        'Limite de requisições de leitura atingido. Aguarde 1 minuto antes de tentar novamente.',
    });
    return;
  }

  try {
    const body = parseJsonBody(req.body);
    const result = await analyzeSolarBill({
      fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      base64Data:
        typeof body.base64Data === 'string' ? body.base64Data : undefined,
    });

    res.setHeader('Cache-Control', 'no-store');
    if (result.ok && result.data) {
      res.status(result.statusCode).json(result.data);
      return;
    }

    res.status(result.statusCode).json({
      error:
        result.error ||
        'Não foi possível analisar a conta de energia enviada.',
    });
  } catch (err) {
    console.error('[vercel/solar-bill/analyze]', err);
    res.status(500).json({
      error: 'Erro interno ao processar a conta de energia.',
    });
  }
}
